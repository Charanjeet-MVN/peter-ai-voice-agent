"""Audio validation, duration inspection, and valid-boundary splitting for STT."""

from dataclasses import dataclass
import io
import math
from pathlib import Path
import time
import wave
import av
from app.core.exceptions import AudioValidationError

MIN_AUDIO_BYTES = 512
MAX_AUDIO_BYTES = 25 * 1024 * 1024  # 25 MB
MAX_STT_CHUNK_SECONDS = 20.0
TARGET_PCM_SAMPLE_RATE = 16000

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

WAV_MIME_TYPES = {"audio/wav", "audio/x-wav", "audio/wave"}


@dataclass(frozen=True)
class ValidatedAudio:
    """Normalized audio payload ready for Sarvam speech recognition."""

    data: bytes
    filename: str
    content_type: str
    byte_length: int
    duration_seconds: float | None = None


@dataclass(frozen=True)
class SplitAudioResult:
    """Chunked audio payload plus duration and decode/split timing."""

    chunks: list[ValidatedAudio]
    duration_seconds: float | None
    decode_split_ms: float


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
            "Audio recording exceeds the 25 MB limit. Please shorten your response and try again.",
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


def _encode_pcm_wav(
    pcm_bytes: bytes,
    *,
    channels: int,
    sample_width: int,
    sample_rate: int,
) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(sample_width)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes)
    return buf.getvalue()


def _split_pcm_frames(
    pcm_bytes: bytes,
    *,
    channels: int,
    sample_width: int,
    sample_rate: int,
    total_frames: int,
    max_chunk_seconds: float,
) -> list[ValidatedAudio]:
    """Split raw PCM frames into balanced valid WAV chunks <= max_chunk_seconds."""
    duration_seconds = total_frames / float(sample_rate)
    chunk_count = max(1, math.ceil(duration_seconds / max_chunk_seconds))
    frame_byte_size = channels * sample_width
    frames_per_chunk = math.ceil(total_frames / chunk_count)

    chunks: list[ValidatedAudio] = []
    for idx in range(chunk_count):
        start_frame = idx * frames_per_chunk
        end_frame = min(total_frames, (idx + 1) * frames_per_chunk)
        if start_frame >= end_frame:
            continue
        slice_bytes = pcm_bytes[
            start_frame * frame_byte_size : end_frame * frame_byte_size
        ]
        wav_bytes = _encode_pcm_wav(
            slice_bytes,
            channels=channels,
            sample_width=sample_width,
            sample_rate=sample_rate,
        )
        chunk_dur = round((end_frame - start_frame) / float(sample_rate), 3)
        chunks.append(
            ValidatedAudio(
                data=wav_bytes,
                filename=f"chunk-{idx + 1:02d}.wav",
                content_type="audio/wav",
                byte_length=len(wav_bytes),
                duration_seconds=chunk_dur,
            )
        )
    return chunks


def _decode_to_mono_pcm16(audio: ValidatedAudio) -> tuple[bytes, int]:
    """Demux and decode compressed audio (WebM/Opus, MP3, OGG, M4A, FLAC) via PyAV."""
    try:
        container = av.open(io.BytesIO(audio.data))
    except Exception as exc:
        raise AudioValidationError(
            "Unable to decode audio recording. The audio file may be invalid or corrupted."
        ) from exc

    try:
        if not container.streams.audio:
            raise AudioValidationError(
                "Uploaded audio file contains no decodable audio stream."
            )
        audio_stream = container.streams.audio[0]
        resampler = av.AudioResampler(
            format="s16",
            layout="mono",
            rate=TARGET_PCM_SAMPLE_RATE,
        )
        pcm_parts: list[bytes] = []

        for frame in container.decode(audio_stream):
            for resampled in resampler.resample(frame):
                valid_bytes = resampled.samples * 2
                if valid_bytes > 0:
                    pcm_parts.append(bytes(resampled.planes[0])[:valid_bytes])

        for resampled in resampler.resample(None):
            valid_bytes = resampled.samples * 2
            if valid_bytes > 0:
                pcm_parts.append(bytes(resampled.planes[0])[:valid_bytes])
    except AudioValidationError:
        raise
    except Exception as exc:
        raise AudioValidationError(
            "Failed to decode audio frames. Please re-record your response."
        ) from exc
    finally:
        container.close()

    pcm_bytes = b"".join(pcm_parts)
    total_frames = len(pcm_bytes) // 2
    if total_frames == 0:
        raise AudioValidationError(
            "Recorded audio contains no decodable speech frames."
        )
    return pcm_bytes, total_frames


def split_audio_with_metrics(
    audio: ValidatedAudio,
    max_chunk_seconds: float = MAX_STT_CHUNK_SECONDS,
) -> SplitAudioResult:
    """Inspect duration and return single untouched chunk or valid WAV chunks with timing."""
    started = time.perf_counter()
    is_wav = audio.content_type in WAV_MIME_TYPES or audio.filename.lower().endswith(".wav")

    if is_wav:
        try:
            with wave.open(io.BytesIO(audio.data), "rb") as wf:
                channels = wf.getnchannels()
                sample_width = wf.getsampwidth()
                sample_rate = wf.getframerate()
                total_frames = wf.getnframes()
                if sample_rate <= 0 or total_frames <= 0:
                    raise AudioValidationError("WAV recording contains no audio frames.")
                duration = round(total_frames / float(sample_rate), 3)
                if duration <= max_chunk_seconds:
                    single = ValidatedAudio(
                        data=audio.data,
                        filename=audio.filename,
                        content_type=audio.content_type,
                        byte_length=audio.byte_length,
                        duration_seconds=duration,
                    )
                    elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
                    return SplitAudioResult(
                        chunks=[single],
                        duration_seconds=duration,
                        decode_split_ms=elapsed_ms,
                    )
                pcm_bytes = wf.readframes(total_frames)
            chunks = _split_pcm_frames(
                pcm_bytes,
                channels=channels,
                sample_width=sample_width,
                sample_rate=sample_rate,
                total_frames=total_frames,
                max_chunk_seconds=max_chunk_seconds,
            )
            elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
            return SplitAudioResult(
                chunks=chunks,
                duration_seconds=duration,
                decode_split_ms=elapsed_ms,
            )
        except AudioValidationError:
            raise
        except wave.Error:
            pass

    pcm_bytes, total_frames = _decode_to_mono_pcm16(audio)
    duration = round(total_frames / float(TARGET_PCM_SAMPLE_RATE), 3)
    if duration <= max_chunk_seconds:
        single = ValidatedAudio(
            data=audio.data,
            filename=audio.filename,
            content_type=audio.content_type,
            byte_length=audio.byte_length,
            duration_seconds=duration,
        )
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        return SplitAudioResult(
            chunks=[single],
            duration_seconds=duration,
            decode_split_ms=elapsed_ms,
        )

    chunks = _split_pcm_frames(
        pcm_bytes,
        channels=1,
        sample_width=2,
        sample_rate=TARGET_PCM_SAMPLE_RATE,
        total_frames=total_frames,
        max_chunk_seconds=max_chunk_seconds,
    )
    elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
    return SplitAudioResult(
        chunks=chunks,
        duration_seconds=duration,
        decode_split_ms=elapsed_ms,
    )


def split_audio_for_stt(
    audio: ValidatedAudio,
    max_chunk_seconds: float = MAX_STT_CHUNK_SECONDS,
) -> list[ValidatedAudio]:
    """Return original audio when <= max_chunk_seconds, or valid WAV chunks when longer."""
    return split_audio_with_metrics(audio, max_chunk_seconds=max_chunk_seconds).chunks
