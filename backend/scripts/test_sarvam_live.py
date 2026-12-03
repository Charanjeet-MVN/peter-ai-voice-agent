"""Live verification script for Sarvam Bulbul TTS and Sarvam Saaras STT."""

import asyncio
import base64
import io
from pathlib import Path
import sys
import wave

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings
from app.core.exceptions import PeterServiceError
from app.services.audio_handler import validate_audio_upload
from app.services.speech_recognition import SarvamSpeechRecognitionService
from app.services.speech_synthesis import SarvamSpeechSynthesisService

TEST_SENTENCE = (
    "Hello, I am PETER, your AI voice interview assistant. "
    "Please tell me about your current role."
)


async def run_tts_test(settings) -> bytes | None:
    print("=== TEST A: Sarvam Bulbul TTS ===")
    print(f"Configured TTS model: {settings.sarvam_tts_model}")
    print(f"Configured TTS speaker: {settings.sarvam_tts_speaker}")
    print(f"Configured language: {settings.peter_default_language}")
    print(f"SARVAM_API_KEY configured: {settings.is_sarvam_configured}")

    service = SarvamSpeechSynthesisService(settings)
    try:
        result = await service.synthesize(TEST_SENTENCE)
    except PeterServiceError as exc:
        print(f"TTS RESULT: FAIL [{exc.status_code} {exc.error_code}] {exc.message}")
        return None
    except Exception as exc:
        print(f"TTS RESULT: FAIL [{type(exc).__name__}] {exc}")
        return None

    raw_bytes = base64.b64decode(result.audio_base64)
    print(f"TTS request_id: {result.request_id}")
    print(f"TTS mime_type: {result.mime_type}")
    print(f"TTS returned bytes: {len(raw_bytes)}")
    print(f"TTS header magic: {raw_bytes[:12]!r}")

    try:
        with wave.open(io.BytesIO(raw_bytes), "rb") as wf:
            channels = wf.getnchannels()
            sample_width = wf.getsampwidth()
            framerate = wf.getframerate()
            frames = wf.getnframes()
            duration_s = frames / float(framerate) if framerate else 0.0
            print(
                f"WAV metadata: channels={channels}, sampwidth={sample_width}B, "
                f"sample_rate={framerate}Hz, frames={frames}, duration={duration_s:.2f}s"
            )
    except wave.Error as exc:
        print(f"TTS RESULT: FAIL (invalid WAV container: {exc})")
        return None

    print("TTS RESULT: PASS")
    return raw_bytes


async def run_stt_test(settings, wav_bytes: bytes, webm_path: Path | None = None) -> None:
    print("\n=== TEST B: Sarvam Saaras STT ===")
    print(f"Configured STT model: {settings.sarvam_stt_model}")
    service = SarvamSpeechRecognitionService(settings)

    # B1: Test WAV speech sample
    try:
        validated_wav = validate_audio_upload(
            wav_bytes,
            filename="bulbul_sample.wav",
            content_type="audio/wav",
        )
        stt_wav = await service.transcribe_audio(validated_wav)
        print(f"STT (WAV) request_id: {stt_wav.request_id}")
        print(f"STT (WAV) language_code: {stt_wav.language_code}")
        print(f"STT (WAV) is_empty: {stt_wav.is_empty}")
        print(f"STT (WAV) transcript: {stt_wav.transcript!r}")
        if stt_wav.is_empty:
            print("STT (WAV) RESULT: FAIL (empty transcript)")
        else:
            print("STT (WAV) RESULT: PASS")
    except PeterServiceError as exc:
        print(f"STT (WAV) RESULT: FAIL [{exc.status_code} {exc.error_code}] {exc.message}")
    except Exception as exc:
        print(f"STT (WAV) RESULT: FAIL [{type(exc).__name__}] {exc}")

    # B2: Test frontend audio/webm format if sample provided
    if webm_path and webm_path.exists():
        webm_bytes = webm_path.read_bytes()
        try:
            validated_webm = validate_audio_upload(
                webm_bytes,
                filename=webm_path.name,
                content_type="audio/webm",
            )
            stt_webm = await service.transcribe_audio(validated_webm)
            print(f"\nSTT (WebM) request_id: {stt_webm.request_id}")
            print(f"STT (WebM) language_code: {stt_webm.language_code}")
            print(f"STT (WebM) is_empty: {stt_webm.is_empty}")
            print(f"STT (WebM) transcript: {stt_webm.transcript!r}")
            if stt_webm.is_empty:
                print("STT (WebM) RESULT: FAIL (empty transcript)")
            else:
                print("STT (WebM) RESULT: PASS")
        except PeterServiceError as exc:
            print(f"STT (WebM) RESULT: FAIL [{exc.status_code} {exc.error_code}] {exc.message}")
        except Exception as exc:
            print(f"STT (WebM) RESULT: FAIL [{type(exc).__name__}] {exc}")
    else:
        print("\nSTT (WebM) RESULT: NOT TESTED (no WebM sample provided)")


async def main() -> int:
    get_settings.cache_clear()
    settings = get_settings()

    wav_bytes = await run_tts_test(settings)
    if wav_bytes is None:
        print("\nSkipping STT test because TTS did not produce audio.")
        return 1

    webm_arg = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    await run_stt_test(settings, wav_bytes, webm_arg)
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))

