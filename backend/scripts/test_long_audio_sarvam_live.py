"""Live verification of >30s WebM/Opus speech transcription via Sarvam Saaras v3."""

import asyncio
import base64
import io
from pathlib import Path
import sys
import wave
import av

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings
from app.services.audio_handler import validate_audio_upload
from app.services.speech_recognition import SarvamSpeechRecognitionService
from app.services.speech_synthesis import SarvamSpeechSynthesisService

SPOKEN_SEGMENTS = [
    (
        "Hello PETER, my name is Ananya and I am a senior backend engineer "
        "with six years of experience building distributed Python systems."
    ),
    (
        "In my most recent role, I designed FastAPI and PostgreSQL services "
        "with Redis caching and asynchronous background workers handling high traffic."
    ),
    (
        "One major challenge we solved was reducing tail latency during peak traffic spikes "
        "by introducing connection pooling, read replicas, and circuit breakers across services."
    ),
    (
        "I also led observability improvements using structured logging and OpenTelemetry, "
        "which helped our team cut incident resolution time in half."
    ),
    (
        "Outside of core backend work, I enjoy mentoring junior engineers through code reviews "
        "and architecture design sessions. My notice period is thirty days."
    ),
]


def _encode_pcm_to_webm_opus(pcm_bytes: bytes, sample_rate: int = 48000) -> bytes:
    buf = io.BytesIO()
    container = av.open(buf, mode="w", format="webm")
    stream = container.add_stream("libopus", rate=sample_rate)
    stream.layout = "mono"

    frame_samples = 960  # 20ms @ 48kHz
    frame_byte_len = frame_samples * 2
    pts = 0

    for offset in range(0, len(pcm_bytes), frame_byte_len):
        chunk = pcm_bytes[offset : offset + frame_byte_len]
        if len(chunk) < frame_byte_len:
            chunk = chunk + (b"\x00" * (frame_byte_len - len(chunk)))
        frame = av.AudioFrame(format="s16", layout="mono", samples=frame_samples)
        frame.sample_rate = sample_rate
        frame.pts = pts
        pts += frame_samples
        frame.planes[0].update(chunk)
        for packet in stream.encode(frame):
            container.mux(packet)

    for packet in stream.encode(None):
        container.mux(packet)
    container.close()
    return buf.getvalue()


async def main() -> int:
    get_settings.cache_clear()
    settings = get_settings()

    tts = SarvamSpeechSynthesisService(settings)
    stt = SarvamSpeechRecognitionService(settings)

    pcm_buffer = bytearray()
    resampler = av.AudioResampler(format="s16", layout="mono", rate=48000)

    for idx, text in enumerate(SPOKEN_SEGMENTS, start=1):
        synth = await tts.synthesize(text)
        wav_bytes = base64.b64decode(synth.audio_base64)
        with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
            src_rate = wf.getframerate()
            raw = wf.readframes(wf.getnframes())

        sample_count = len(raw) // 2
        frame = av.AudioFrame(format="s16", layout="mono", samples=sample_count)
        frame.sample_rate = src_rate
        frame.planes[0].update(raw)

        for out in resampler.resample(frame):
            pcm_buffer.extend(bytes(out.planes[0])[: out.samples * 2])

        # Add 0.4s pause between sentences
        pcm_buffer.extend(b"\x00\x00" * int(48000 * 0.4))
        print(f"Synthesized spoken segment {idx}/{len(SPOKEN_SEGMENTS)}")

    for out in resampler.resample(None):
        pcm_buffer.extend(bytes(out.planes[0])[: out.samples * 2])

    total_samples = len(pcm_buffer) // 2
    total_duration_s = total_samples / 48000.0
    webm_bytes = _encode_pcm_to_webm_opus(bytes(pcm_buffer), sample_rate=48000)

    print(f"Total spoken WebM duration: {total_duration_s:.2f}s ({len(webm_bytes)} bytes)")
    assert total_duration_s > 30.0, "Sample must exceed 30 seconds!"

    validated = validate_audio_upload(
        webm_bytes,
        filename="long-candidate-answer.webm",
        content_type="audio/webm",
    )
    result = await stt.transcribe_audio(validated)

    print(f"Chunks processed: {result.chunk_count}")
    print(f"Request IDs: {result.request_id}")
    print(f"Language: {result.language_code}")
    print(f"Is empty: {result.is_empty}")
    print(f"Combined transcript:\n{result.transcript}")
    return 0 if not result.is_empty and result.chunk_count >= 2 else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
