"""Sarvam Bulbul speech synthesis service and modular interface."""

from abc import ABC, abstractmethod
import base64
from dataclasses import dataclass
import logging
import httpx
from app.core.config import Settings
from app.core.exceptions import (
    PeterServiceError,
    ProviderAuthError,
    ProviderConfigError,
    ProviderTimeoutError,
    ProviderUpstreamError,
)
from app.models.schemas import ModuleReadiness, VoiceModuleStatus
from app.services.http_utils import extract_http_error_detail

logger = logging.getLogger(__name__)

SARVAM_TTS_URL = "https://api.sarvam.ai/text-to-speech"
MAX_TTS_CHARS = 2500


@dataclass(frozen=True)
class SynthesizedAudio:
    """Generated speech audio payload."""

    audio_base64: str
    mime_type: str
    language_code: str
    speaker: str
    model: str
    request_id: str | None = None


class SpeechSynthesisService(ABC):
    """Abstract interface for text-to-speech generation."""

    @abstractmethod
    async def synthesize(
        self,
        text: str,
        language_code: str | None = None,
        speaker: str | None = None,
    ) -> SynthesizedAudio:
        """Convert assistant text into playable speech audio."""

    @abstractmethod
    def get_status(self) -> VoiceModuleStatus:
        """Return readiness metadata for this module."""


class SarvamSpeechSynthesisService(SpeechSynthesisService):
    """Sarvam Bulbul REST API implementation for text-to-speech."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    async def synthesize(
        self,
        text: str,
        language_code: str | None = None,
        speaker: str | None = None,
    ) -> SynthesizedAudio:
        if not self._settings.is_sarvam_configured:
            raise ProviderConfigError(
                "SARVAM_API_KEY is missing. Configure it in backend/.env to enable speech generation."
            )

        cleaned = text.strip()
        if not cleaned:
            raise PeterServiceError(
                "Cannot synthesize empty text.",
                status_code=400,
                error_code="empty_tts_input",
            )

        if len(cleaned) > MAX_TTS_CHARS:
            cleaned = cleaned[: MAX_TTS_CHARS - 3].rstrip() + "..."

        target_language = (language_code or self._settings.peter_default_language).strip()
        target_speaker = (speaker or self._settings.sarvam_tts_speaker).strip()
        api_key = self._settings.sarvam_api_key.strip()  # type: ignore[union-attr]

        headers = {
            "api-subscription-key": api_key,
            "Content-Type": "application/json",
        }
        payload = {
            "text": cleaned,
            "target_language_code": target_language,
            "model": self._settings.sarvam_tts_model,
            "speaker": target_speaker,
            "pace": 1.0,
            "temperature": 0.6,
            "speech_sample_rate": 22050,
            "output_audio_codec": "wav",
        }

        try:
            async with httpx.AsyncClient(
                timeout=self._settings.peter_api_timeout_seconds
            ) as client:
                response = await client.post(
                    SARVAM_TTS_URL,
                    headers=headers,
                    json=payload,
                )
        except httpx.TimeoutException as exc:
            logger.warning("Sarvam TTS request timed out after %ss", self._settings.peter_api_timeout_seconds)
            raise ProviderTimeoutError(
                "Sarvam speech generation timed out. Please try again."
            ) from exc
        except httpx.RequestError as exc:
            logger.warning("Sarvam TTS network failure: %s", type(exc).__name__)
            raise ProviderUpstreamError(
                "Unable to connect to Sarvam speech generation service."
            ) from exc

        if response.status_code in (401, 403):
            raise ProviderAuthError(
                "Sarvam AI rejected the subscription key for speech generation. Verify SARVAM_API_KEY."
            )

        if response.status_code == 429:
            raise ProviderUpstreamError(
                "Sarvam speech generation rate limit reached. Please wait a moment and retry.",
                status_code=429,
                error_code="rate_limit_exceeded",
            )

        if response.status_code >= 400:
            detail = extract_http_error_detail(response)
            raise ProviderUpstreamError(
                f"Sarvam speech generation failed ({response.status_code}): {detail}",
                status_code=502 if response.status_code >= 500 else 400,
            )

        try:
            body = response.json()
        except ValueError as exc:
            raise ProviderUpstreamError(
                "Sarvam speech generation returned an invalid JSON payload."
            ) from exc

        audios = body.get("audios")
        if not isinstance(audios, list) or not audios or not isinstance(audios[0], str):
            raise ProviderUpstreamError(
                "Sarvam speech generation returned no audio data."
            )

        audio_b64 = audios[0].strip()
        try:
            decoded = base64.b64decode(audio_b64, validate=True)
            if not decoded:
                raise ValueError("Empty audio bytes")
        except Exception as exc:
            raise ProviderUpstreamError(
                "Sarvam speech generation returned malformed audio data."
            ) from exc

        return SynthesizedAudio(
            audio_base64=audio_b64,
            mime_type="audio/wav",
            language_code=target_language,
            speaker=target_speaker,
            model=self._settings.sarvam_tts_model,
            request_id=body.get("request_id"),
        )

    def get_status(self) -> VoiceModuleStatus:
        configured = self._settings.is_sarvam_configured
        return VoiceModuleStatus(
            id="speech_synthesis",
            name="Sarvam Bulbul TTS",
            readiness=ModuleReadiness.ACTIVE if configured else ModuleReadiness.CONFIG_REQUIRED,
            provider=f"Sarvam AI ({self._settings.sarvam_tts_model})",
            description=(
                "Generates natural voice playback from PETER responses via Sarvam Bulbul."
                if configured
                else "Set SARVAM_API_KEY in backend/.env to activate speech generation."
            ),
            phase_target="Phase 2",
        )
