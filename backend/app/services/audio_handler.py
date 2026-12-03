"""Audio validation and normalization utilities for PETER voice intake."""

from dataclasses import dataclass
from pathlib import Path
from app.core.exceptions import AudioValidationError

MIN_AUDIO_BYTES = 512
MAX_AUDIO_BYTES = 15 * 1024 * 1024  # 15 MB

SUPPORTED_MIME_TYPES = {
    "audio/webm",
    "video/webm",
    "audio/wav",
    "audio/x-wav",
    "audio/wave",
    "audio/mpeg",
    "audio/mp3",
    "audio/ogg",
    "audio/opus",
    "audio/mp4",
    "audio/m4a",
    "audio/x-m4a",
    "audio/flac",
}

SUPPORTED_EXTENSIONS = {
    ".webm",
    ".wav",
    ".mp3",
    ".ogg",
    ".opus",
    ".m4a",
    ".mp4",
    ".flac",
}


@dataclass(frozen=True)
class ValidatedAudio:
    """Normalized audio payload ready for Sarvam speech recognition."""

    data: bytes
    filename: str
    content_type: str
    byte_length: int


def _normalize_mime(content_type: str | None) -> str:
    if not content_type:
        return ""
    return content_type.split(";", 1)[0].strip().lower()


def validate_audio_upload(
    data: bytes,
    filename: str | None = None,
    content_type: str | None = None,
) -> ValidatedAudio:
    """Validate uploaded microphone audio bytes, size, and container format."""
    if not data:
        raise AudioValidationError(
            "Audio recording is empty. Please speak into your microphone and try again."
        )

    byte_length = len(data)
    if byte_length < MIN_AUDIO_BYTES:
        raise AudioValidationError(
            "Recorded audio is too short or silent. Please hold your turn slightly longer and speak clearly."
        )

    if byte_length > MAX_AUDIO_BYTES:
        raise AudioValidationError(
            "Audio recording exceeds the 15 MB limit. Please keep each turn under 30 seconds.",
            status_code=413,
            error_code="audio_too_large",
        )

    safe_name = (filename or "recording.webm").strip() or "recording.webm"
    ext = Path(safe_name).suffix.lower()
    normalized_mime = _normalize_mime(content_type)

    if normalized_mime and normalized_mime not in SUPPORTED_MIME_TYPES:
        raise AudioValidationError(
            f"Unsupported audio MIME type '{normalized_mime}'. Supported formats: WebM, WAV, MP3, OGG, M4A, FLAC.",
            status_code=415,
            error_code="unsupported_audio_format",
        )

    if ext and ext not in SUPPORTED_EXTENSIONS:
        raise AudioValidationError(
            f"Unsupported audio file extension '{ext}'. Supported formats: WebM, WAV, MP3, OGG, M4A, FLAC.",
            status_code=415,
            error_code="unsupported_audio_format",
        )

    resolved_mime = normalized_mime or "audio/webm"
    if resolved_mime == "video/webm":
        resolved_mime = "audio/webm"

    return ValidatedAudio(
        data=data,
        filename=safe_name,
        content_type=resolved_mime,
        byte_length=byte_length,
    )

