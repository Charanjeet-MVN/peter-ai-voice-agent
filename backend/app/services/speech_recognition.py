"""Sarvam Saaras speech recognition service with bounded concurrency and timing instrumentation."""

from abc import ABC, abstractmethod
import asyncio
from dataclasses import dataclass, field
import logging
import time
import httpx
from app.core.config import Settings
from app.core.exceptions import (
    PeterServiceError,
    ProviderAuthError,
    ProviderConfigError,
    ProviderTimeoutError,
    ProviderUpstreamError,
)
from app.models.schemas import (
    ChunkTiming,
    ModuleReadiness,
    TranscriptionTimings,
    VoiceModuleStatus,
)
from app.services.audio_handler import ValidatedAudio, split_audio_with_metrics
from app.services.http_utils import extract_http_error_detail

logger = logging.getLogger(__name__)

SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text"


@dataclass(frozen=True)
class TranscriptionResult:
    """Structured speech-to-text result with timing diagnostics."""

    transcript: str
    is_empty: bool
    language_code: str | None = None
    language_probability: float | None = None
    request_id: str | None = None
    chunk_count: int = 1
    timings: TranscriptionTimings = field(default_factory=TranscriptionTimings)


@dataclass(frozen=True)
class _ChunkAttemptResult:
    chunk_index: int
    transcript: str
    language_code: str | None
    language_probability: float | None
    request_id: str | None
    timing: ChunkTiming


class SpeechRecognitionService(ABC):
    """Abstract interface for streaming or chunked speech-to-text."""

    @abstractmethod
    async def transcribe_audio(
        self,
        audio: ValidatedAudio,
        language_code: str | None = None,
    ) -> TranscriptionResult:
        """Transcribe validated audio bytes into text."""

    @abstractmethod
    def get_status(self) -> VoiceModuleStatus:
        """Return readiness metadata for this module."""


class SarvamSpeechRecognitionService(SpeechRecognitionService):
    """Sarvam Saaras REST API implementation with persistent pooling and bounded concurrency."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._http_client: httpx.AsyncClient | None = None

    def _get_http_client(self) -> httpx.AsyncClient:
        if self._http_client is None or self._http_client.is_closed:
            read_timeout = min(28.0, float(self._settings.peter_api_timeout_seconds))
            self._http_client = httpx.AsyncClient(
                timeout=httpx.Timeout(
                    connect=8.0,
                    read=read_timeout,
                    write=15.0,
                    pool=8.0,
                ),
                limits=httpx.Limits(
                    max_connections=6,
                    max_keepalive_connections=4,
                    keepalive_expiry=20.0,
                ),
            )
        return self._http_client

    async def close(self) -> None:
        """Close the shared persistent HTTP client gracefully."""
        if self._http_client is not None and not self._http_client.is_closed:
            await self._http_client.aclose()
            self._http_client = None

    async def transcribe_audio(
        self,
        audio: ValidatedAudio,
        language_code: str | None = None,
    ) -> TranscriptionResult:
        if not self._settings.is_sarvam_configured:
            raise ProviderConfigError(
                "SARVAM_API_KEY is missing. Configure it in backend/.env to enable speech recognition."
            )

        stt_started = time.perf_counter()
        split_result = split_audio_with_metrics(audio)
        chunks = split_result.chunks
        total_chunks = len(chunks)
        target_language = (language_code or self._settings.peter_default_language).strip()
        api_key = self._settings.sarvam_api_key.strip()  # type: ignore[union-attr]
        concurrency = max(1, min(self._settings.sarvam_stt_concurrency, total_chunks))

        client = self._get_http_client()

        if total_chunks == 1:
            ordered_results = [
                await self._transcribe_chunk(
                    client=client,
                    api_key=api_key,
                    chunk=chunks[0],
                    chunk_index=1,
                    target_language=target_language,
                )
            ]
        else:
            semaphore = asyncio.Semaphore(concurrency)

            async def _run_indexed(idx: int, chunk: ValidatedAudio) -> _ChunkAttemptResult:
                async with semaphore:
                    try:
                        return await self._transcribe_chunk(
                            client=client,
                            api_key=api_key,
                            chunk=chunk,
                            chunk_index=idx,
                            target_language=target_language,
                        )
                    except PeterServiceError as exc:
                        logger.warning(
                            "Sarvam STT failed on chunk %s/%s: %s",
                            idx,
                            total_chunks,
                            exc.error_code,
                        )
                        raise PeterServiceError(
                            f"Speech recognition failed on audio segment {idx} of {total_chunks}: {exc.message}",
                            status_code=exc.status_code,
                            error_code=exc.error_code,
                        ) from exc

            raw_results = await asyncio.gather(
                *(_run_indexed(idx, chunk) for idx, chunk in enumerate(chunks, start=1))
            )
            ordered_results = sorted(raw_results, key=lambda r: r.chunk_index)

        combine_started = time.perf_counter()
        ordered_transcripts = [r.transcript for r in ordered_results if r.transcript]
        combined_transcript = " ".join(ordered_transcripts).strip()
        combine_ms = round((time.perf_counter() - combine_started) * 1000, 2)

        detected_language = next(
            (r.language_code for r in ordered_results if r.language_code),
            target_language,
        )
        last_probability = next(
            (
                r.language_probability
                for r in reversed(ordered_results)
                if r.language_probability is not None
            ),
            None,
        )
        request_ids = [r.request_id for r in ordered_results if r.request_id]
        chunk_timings = [r.timing for r in ordered_results]
        total_retry_ms = round(sum(t.retry_ms for t in chunk_timings), 2)
        total_retries = sum(t.retry_count for t in chunk_timings)
        total_stt_ms = round((time.perf_counter() - stt_started) * 1000, 2)

        timings = TranscriptionTimings(
            decode_split_ms=split_result.decode_split_ms,
            combine_ms=combine_ms,
            total_stt_ms=total_stt_ms,
            total_retry_ms=total_retry_ms,
            retry_count=total_retries,
            audio_duration_seconds=split_result.duration_seconds,
            chunk_count=total_chunks,
            concurrency=concurrency,
            chunks=chunk_timings,
        )
        logger.info(
            "Sarvam STT completed | duration=%ss chunks=%s concurrency=%s decode_split_ms=%s total_stt_ms=%s retries=%s",
            split_result.duration_seconds,
            total_chunks,
            concurrency,
            split_result.decode_split_ms,
            total_stt_ms,
            total_retries,
        )

        return TranscriptionResult(
            transcript=combined_transcript,
            is_empty=len(combined_transcript) == 0,
            language_code=detected_language,
            language_probability=last_probability,
            request_id=",".join(request_ids) if request_ids else None,
            chunk_count=total_chunks,
            timings=timings,
        )

    async def _transcribe_chunk(
        self,
        *,
        client: httpx.AsyncClient,
        api_key: str,
        chunk: ValidatedAudio,
        chunk_index: int,
        target_language: str,
    ) -> _ChunkAttemptResult:
        files = {
            "file": (chunk.filename, chunk.data, chunk.content_type),
        }
        data = {
            "model": self._settings.sarvam_stt_model,
            "mode": "transcribe",
            "language_code": target_language,
        }

        last_exc: Exception | None = None
        response: httpx.Response | None = None
        retry_count = 0
        retry_ms = 0.0
        chunk_started = time.perf_counter()

        for attempt in range(2):
            attempt_started = time.perf_counter()
            headers = {"api-subscription-key": api_key}
            if attempt > 0:
                # Force a fresh socket on retry to avoid stalled keep-alive connections
                headers["Connection"] = "close"

            try:
                response = await client.post(
                    SARVAM_STT_URL,
                    headers=headers,
                    files=files,
                    data=data,
                )
                if response.status_code in (429, 502, 503, 504) and attempt == 0:
                    retry_count += 1
                    await asyncio.sleep(0.35)
                    retry_ms += (time.perf_counter() - attempt_started) * 1000
                    continue
                break
            except httpx.TimeoutException as exc:
                last_exc = exc
                elapsed = (time.perf_counter() - attempt_started) * 1000
                logger.warning(
                    "Sarvam STT chunk %s timed out (attempt %s/2)",
                    chunk_index,
                    attempt + 1,
                )
                if attempt == 0:
                    retry_count += 1
                    retry_ms += elapsed
                    continue
                raise ProviderTimeoutError(
                    "Sarvam speech recognition timed out. Please try again."
                ) from exc
            except httpx.RequestError as exc:
                last_exc = exc
                elapsed = (time.perf_counter() - attempt_started) * 1000
                logger.warning("Sarvam STT network failure: %s", type(exc).__name__)
                if attempt == 0:
                    retry_count += 1
                    await asyncio.sleep(0.25)
                    retry_ms += elapsed
                    continue
                raise ProviderUpstreamError(
                    "Unable to connect to Sarvam speech recognition service."
                ) from exc

        total_chunk_ms = round((time.perf_counter() - chunk_started) * 1000, 2)

        if response is None:
            raise ProviderTimeoutError(
                "Sarvam speech recognition timed out. Please try again."
            ) from last_exc

        if response.status_code in (401, 403):
            raise ProviderAuthError(
                "Sarvam AI rejected the subscription key for speech recognition. Verify SARVAM_API_KEY."
            )

        if response.status_code == 429:
            raise ProviderUpstreamError(
                "Sarvam speech recognition rate limit reached. Please wait a moment and retry.",
                status_code=429,
                error_code="rate_limit_exceeded",
            )

        if response.status_code >= 400:
            detail = extract_http_error_detail(response)
            raise ProviderUpstreamError(
                f"Sarvam speech recognition failed ({response.status_code}): {detail}",
                status_code=502 if response.status_code >= 500 else 400,
            )

        try:
            payload = response.json()
        except ValueError as exc:
            raise ProviderUpstreamError(
                "Sarvam speech recognition returned an invalid JSON payload."
            ) from exc

        transcript = str(payload.get("transcript") or "").strip()
        return _ChunkAttemptResult(
            chunk_index=chunk_index,
            transcript=transcript,
            language_code=payload.get("language_code") or target_language,
            language_probability=payload.get("language_probability"),
            request_id=payload.get("request_id"),
            timing=ChunkTiming(
                chunk_index=chunk_index,
                filename=chunk.filename,
                byte_length=chunk.byte_length,
                duration_seconds=chunk.duration_seconds,
                request_ms=total_chunk_ms,
                retry_ms=round(retry_ms, 2),
                retry_count=retry_count,
                status="ok" if transcript else "empty",
            ),
        )

    def get_status(self) -> VoiceModuleStatus:
        configured = self._settings.is_sarvam_configured
        return VoiceModuleStatus(
            id="speech_recognition",
            name="Sarvam Saaras STT",
            readiness=ModuleReadiness.ACTIVE if configured else ModuleReadiness.CONFIG_REQUIRED,
            provider=f"Sarvam AI ({self._settings.sarvam_stt_model})",
            description=(
                "Captures microphone audio and transcribes candidate speech via Sarvam Saaras."
                if configured
                else "Set SARVAM_API_KEY in backend/.env to activate speech recognition."
            ),
            phase_target="Phase 2",
        )
