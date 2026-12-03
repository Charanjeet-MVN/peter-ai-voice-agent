"""Reproducible 10s, 25s, 40s, 60s real Sarvam STT + Gemini latency benchmark."""

import asyncio
import base64
import io
import json
from pathlib import Path
import sys
import time
import wave
import av
import httpx

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings
from app.services.speech_synthesis import SarvamSpeechSynthesisService

SCRATCH_SAMPLES = Path(
    r"C:\Users\chara\.gemini\antigravity\brain\146f54fe-f0ef-462e-8ff7-4c82cae24bdb\scratch\bench_samples"
)

SENTENCE_POOL = [
    "Hello PETER, my name is Vikram and I have five years of backend engineering experience.",
    "I primarily build Python microservices using FastAPI, PostgreSQL, and Redis caching.",
    "In my last project, I redesigned our ingestion pipeline to handle ten thousand events per second.",
    "We reduced database p99 latency by sixty percent using read replicas and connection pooling.",
    "I also implemented structured observability with OpenTelemetry and Prometheus alerting.",
    "For deployment, I manage Docker containers and Kubernetes clusters with automated rollbacks.",
    "I enjoy collaborating closely with product teams and mentoring junior developers on code quality.",
    "My current notice period is thirty days and I am excited about joining a voice AI team.",
]


def _encode_pcm_to_webm_opus(pcm_bytes: bytes, sample_rate: int = 48000) -> bytes:
    buf = io.BytesIO()
    container = av.open(buf, mode="w", format="webm")
    stream = container.add_stream("libopus", rate=sample_rate)
    stream.layout = "mono"
    frame_samples = 960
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


async def ensure_samples() -> dict[int, tuple[Path, str]]:
    """Build or reuse cached 10s, 25s, 40s, 60s real WebM/Opus speech samples."""
    SCRATCH_SAMPLES.mkdir(parents=True, exist_ok=True)
    meta_path = SCRATCH_SAMPLES / "manifest.json"
    targets = [10, 25, 40, 60]

    if meta_path.exists():
        manifest = json.loads(meta_path.read_text(encoding="utf-8"))
        if all((SCRATCH_SAMPLES / f"sample_{t}s.webm").exists() for t in targets):
            return {
                t: (SCRATCH_SAMPLES / f"sample_{t}s.webm", manifest[str(t)])
                for t in targets
            }

    get_settings.cache_clear()
    settings = get_settings()
    tts = SarvamSpeechSynthesisService(settings)

    # Synthesize sentence pool once into 48kHz mono PCM clips
    clips_48k: list[tuple[bytes, str]] = []
    for sentence in SENTENCE_POOL:
        resampler = av.AudioResampler(format="s16", layout="mono", rate=48000)
        synth = await tts.synthesize(sentence)
        wav_bytes = base64.b64decode(synth.audio_base64)
        with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
            src_rate = wf.getframerate()
            raw = wf.readframes(wf.getnframes())
        frame = av.AudioFrame(format="s16", layout="mono", samples=len(raw) // 2)
        frame.sample_rate = src_rate
        frame.planes[0].update(raw)
        clip_buf = bytearray()
        for out in resampler.resample(frame):
            clip_buf.extend(bytes(out.planes[0])[: out.samples * 2])
        for out in resampler.resample(None):
            clip_buf.extend(bytes(out.planes[0])[: out.samples * 2])
        clip_buf.extend(b"\x00\x00" * int(48000 * 0.25))
        clips_48k.append((bytes(clip_buf), sentence))

    manifest_out: dict[str, str] = {}
    result: dict[int, tuple[Path, str]] = {}
    bytes_per_sec = 48000 * 2

    for target_s in targets:
        target_bytes = target_s * bytes_per_sec
        pcm = bytearray()
        texts: list[str] = []
        idx = 0
        while len(pcm) < target_bytes:
            clip_bytes, sentence = clips_48k[idx % len(clips_48k)]
            remaining = target_bytes - len(pcm)
            if len(clip_bytes) <= remaining or len(pcm) == 0:
                pcm.extend(clip_bytes[: max(remaining, len(clip_bytes))] if len(pcm) == 0 and len(clip_bytes) > target_bytes else clip_bytes)
                texts.append(sentence)
            else:
                # Fit remaining duration cleanly by padding silence instead of mid-word chop
                pcm.extend(b"\x00\x00" * (remaining // 2))
                break
            idx += 1
        # Ensure exact target length when still slightly short
        if len(pcm) < target_bytes:
            pcm.extend(b"\x00" * (target_bytes - len(pcm)))
        webm_bytes = _encode_pcm_to_webm_opus(bytes(pcm[:target_bytes]), sample_rate=48000)
        out_path = SCRATCH_SAMPLES / f"sample_{target_s}s.webm"
        out_path.write_bytes(webm_bytes)
        expected_text = " ".join(texts)
        manifest_out[str(target_s)] = expected_text
        result[target_s] = (out_path, expected_text)

    meta_path.write_text(json.dumps(manifest_out, indent=2), encoding="utf-8")
    return result


async def run_benchmark(base_url: str, label: str) -> None:
    samples = await ensure_samples()
    print(f"\n================ BENCHMARK: {label} ================")
    async with httpx.AsyncClient(timeout=180.0, trust_env=False) as client:
        for target_s in [10, 25, 40, 60]:
            sample_path, expected_text = samples[target_s]
            audio_bytes = sample_path.read_bytes()
            t0 = time.perf_counter()
            resp = await client.post(
                f"{base_url}/api/voice/transcribe",
                files={"audio": (sample_path.name, audio_bytes, "audio/webm")},
                data={"session_id": f"bench-{label}-{target_s}s"},
            )
            e2e_ms = round((time.perf_counter() - t0) * 1000, 2)
            resp.raise_for_status()
            data = resp.json()
            timings = data["timings"]
            chunk_times = [c["request_ms"] for c in timings["chunks"]]
            word_count_expected = len(expected_text.split())
            word_count_actual = len(data["transcript"].split())
            print(
                json.dumps(
                    {
                        "target_seconds": target_s,
                        "actual_audio_seconds": timings["audio_duration_seconds"],
                        "chunks": data["chunk_count"],
                        "concurrency": timings["concurrency"],
                        "e2e_http_ms": e2e_ms,
                        "upload_read_ms": timings["upload_read_ms"],
                        "validation_ms": timings["validation_ms"],
                        "decode_split_ms": timings["decode_split_ms"],
                        "total_stt_ms": timings["total_stt_ms"],
                        "combine_ms": timings["combine_ms"],
                        "retry_count": timings["retry_count"],
                        "total_retry_ms": timings["total_retry_ms"],
                        "chunk_request_ms": chunk_times,
                        "words_actual_vs_expected": f"{word_count_actual}/{word_count_expected}",
                        "transcript_preview": data["transcript"][:140],
                    }
                )
            )

        # Measure 1 Gemini turn latency
        turn_resp = await client.post(
            f"{base_url}/api/voice/turn",
            json={
                "session_id": f"bench-{label}-gemini",
                "user_text": "I am Vikram, a Python backend engineer with 5 years of FastAPI and PostgreSQL experience.",
            },
        )
        turn_resp.raise_for_status()
        td = turn_resp.json()
        print("GEMINI_TURN_TIMINGS:", json.dumps(td["timings"]))


if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8003"
    tag = sys.argv[2] if len(sys.argv) > 2 else "baseline"
    asyncio.run(run_benchmark(url, tag))
