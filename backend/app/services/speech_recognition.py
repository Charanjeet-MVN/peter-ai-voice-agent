"""Sarvam Saaras speech recognition service and modular interface."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
import logging
import httpx
from app.core.config import Settings
from app.core.exceptions import (
    ProviderAuthError,
    ProviderConfigError,
    ProviderTimeoutError,
    ProviderUpstreamError,
)
from app.models.schemas import ModuleReadiness, VoiceModuleStatus
from app.services.audio_handler import ValidatedAudio
from app.services.http_utils import extract_http_error_detail

logger = logging.getLogger(__name__)

SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text"


@dataclass(frozen=True)
class TranscriptionResult:
    """Structured speech-to-text result."""

    transcript: str
    is_empty: bool
    language_code: str | None = None
    language_probability: float | None = None
    request_id: str | None = None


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
    """Sarvam Saaras REST API implementation for speech-to-text."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    async def transcribe_audio(
        self,
        audio: ValidatedAudio,
        language_code: str | None = None,
    ) -> TranscriptionResult:
        if not self._settings.is_sarvam_configured:
            raise ProviderConfigError(
                "SARVAM_API_KEY is missing. Configure it in backend/.env to enable speech recognition."
            )

        target_language = (language_code or self._settings.peter_default_language).strip()
        api_key = self._settings.sarvam_api_key.strip()  # type: ignore[union-attr]

        headers = {"api-subscription-key": api_key}
        files = {
            "file": (audio.filename, audio.data, audio.content_type),
        }
        data = {
            "model": self._settings.sarvam_stt_model,
            "mode": "transcribe",
            "language_code": target_language,
        }

        try:
            async with httpx.AsyncClient(
                timeout=self._settings.peter_api_timeout_seconds
            ) as client:
                response = await client.post(
                    SARVAM_STT_URL,
                    headers=headers,
                    files=files,
                    data=data,
                )
        except httpx.TimeoutException as exc:
            logger.warning("Sarvam STT request timed out after %ss", self._settings.peter_api_timeout_seconds)
            raise ProviderTimeoutError(
                "Sarvam speech recognition timed out. Please try again."
            ) from exc
        except httpx.RequestError as exc:
            logger.warning("Sarvam STT network failure: %s", type(exc).__name__)
            raise ProviderUpstreamError(
                "Unable to connect to Sarvam speech recognition service."
            ) from exc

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
        return TranscriptionResult(
            transcript=transcript,
            is_empty=len(transcript) == 0,
            language_code=payload.get("language_code") or target_language,
            language_probability=payload.get("language_probability"),
            request_id=payload.get("request_id"),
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
