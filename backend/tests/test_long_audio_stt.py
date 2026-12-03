"""Tests for short and >30s long-audio chunking, ordering, and error handling."""

import asyncio
import io
from unittest.mock import AsyncMock, patch
import wave
import av
import httpx
from fastapi.testclient import TestClient
from app.core.config import Settings
from app.main import app
from app.services.audio_handler import split_audio_for_stt, validate_audio_upload
from app.services.registry import VoiceServiceRegistry, get_voice_registry


def _make_wav_bytes(seconds: float, sample_rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(b"\x00\x00" * int(seconds * sample_rate))
    return buf.getvalue()


def _make_webm_opus_bytes(seconds: float, sample_rate: int = 48000) -> bytes:
    """Encode a real valid WebM/Opus stream in memory using PyAV."""
    buf = io.BytesIO()
    container = av.open(buf, mode="w", format="webm")
    stream = container.add_stream("libopus", rate=sample_rate)
    stream.layout = "mono"

    frame_samples = 960  # 20ms at 48kHz
    total_frames = int((seconds * sample_rate) / frame_samples)
    pts = 0
    for _ in range(total_frames):
        frame = av.AudioFrame(format="s16", layout="mono", samples=frame_samples)
        frame.sample_rate = sample_rate
        frame.pts = pts
        pts += frame_samples
        frame.planes[0].update(b"\x00\x00" * frame_samples)
        for packet in stream.encode(frame):
            container.mux(packet)
    for packet in stream.encode(None):
        container.mux(packet)
    container.close()
    return buf.getvalue()


def _wav_duration(wav_bytes: bytes) -> float:
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        return wf.getnframes() / float(wf.getframerate())


def _make_registry() -> VoiceServiceRegistry:
    settings = Settings(
        gemini_api_key="test-gemini-key",
        sarvam_api_key="test-sarvam-key",
        peter_api_timeout_seconds=5.0,
    )
    return VoiceServiceRegistry(settings)


def test_short_audio_under_30s_kept_as_single_chunk() -> None:
    wav_12s = _make_wav_bytes(12.0)
    validated_wav = validate_audio_upload(wav_12s, filename="short.wav", content_type="audio/wav")
    wav_chunks = split_audio_for_stt(validated_wav)
    assert len(wav_chunks) == 1
    assert wav_chunks[0].data == wav_12s

    webm_10s = _make_webm_opus_bytes(10.0)
    validated_webm = validate_audio_upload(webm_10s, filename="short.webm", content_type="audio/webm")
    webm_chunks = split_audio_for_stt(validated_webm)
    assert len(webm_chunks) == 1
    assert webm_chunks[0].data == webm_10s


def test_long_audio_over_30s_splits_at_valid_boundaries() -> None:
    # 38s WebM/Opus must decode and split cleanly into 2 valid WAV chunks <= 25s
    webm_38s = _make_webm_opus_bytes(38.0)
    validated = validate_audio_upload(webm_38s, filename="long.webm", content_type="audio/webm")
    chunks = split_audio_for_stt(validated)

    assert len(chunks) == 2
    durations = [_wav_duration(c.data) for c in chunks]
    assert all(0 < d <= 25.0 for d in durations)
    assert abs(sum(durations) - 38.0) < 0.25


def test_multiple_chunks_preserve_transcript_ordering() -> None:
    registry = _make_registry()
    app.dependency_overrides[get_voice_registry] = lambda: registry
    try:
        client = TestClient(app)
        wav_58s = _make_wav_bytes(58.0)

        responses_by_name = {
            "chunk-01.wav": httpx.Response(200, json={"transcript": "First segment.", "language_code": "en-IN", "request_id": "r1"}),
            "chunk-02.wav": httpx.Response(200, json={"transcript": "Second segment.", "language_code": "en-IN", "request_id": "r2"}),
            "chunk-03.wav": httpx.Response(200, json={"transcript": "Third segment.", "language_code": "en-IN", "request_id": "r3"}),
        }
        uploaded_names: list[str] = []

        async def fake_post(self, url, **kwargs):
            fname = kwargs["files"]["file"][0]
            uploaded_names.append(fname)
            # Force chunk-01 to finish slower than chunk-02 to prove order preservation
            if fname == "chunk-01.wav":
                await asyncio.sleep(0.05)
            return responses_by_name[fname]

        with patch("httpx.AsyncClient.post", new=fake_post):
            resp = client.post(
                "/api/voice/transcribe",
                files={"audio": ("answer-58s.wav", wav_58s, "audio/wav")},
            )
            assert resp.status_code == 200
            data = resp.json()
            assert data["chunk_count"] == 3
            assert data["timings"]["concurrency"] == 2
            assert set(uploaded_names) == {"chunk-01.wav", "chunk-02.wav", "chunk-03.wav"}
            assert data["transcript"] == "First segment. Second segment. Third segment."
            assert data["is_empty"] is False
    finally:
        app.dependency_overrides.clear()


def test_retry_only_failed_chunk_succeeds_without_retrying_others() -> None:
    registry = _make_registry()
    app.dependency_overrides[get_voice_registry] = lambda: registry
    try:
        client = TestClient(app)
        wav_38s = _make_wav_bytes(38.0)
        attempts: dict[str, int] = {"chunk-01.wav": 0, "chunk-02.wav": 0}

        async def fake_post(self, url, **kwargs):
            fname = kwargs["files"]["file"][0]
            attempts[fname] += 1
            if fname == "chunk-02.wav" and attempts[fname] == 1:
                return httpx.Response(503, json={"message": "Transient error"})
            text = "First half." if fname == "chunk-01.wav" else "Second half."
            return httpx.Response(200, json={"transcript": text, "request_id": fname})

        with patch("httpx.AsyncClient.post", new=fake_post):
            resp = client.post(
                "/api/voice/transcribe",
                files={"audio": ("answer-38s.wav", wav_38s, "audio/wav")},
            )
            assert resp.status_code == 200
            data = resp.json()
            assert attempts == {"chunk-01.wav": 1, "chunk-02.wav": 2}
            assert data["timings"]["retry_count"] == 1
            assert data["transcript"] == "First half. Second half."
    finally:
        app.dependency_overrides.clear()


def test_individual_chunk_failure_reports_segment_without_silent_loss() -> None:
    registry = _make_registry()
    app.dependency_overrides[get_voice_registry] = lambda: registry
    try:
        client = TestClient(app)
        wav_38s = _make_wav_bytes(38.0)

        async def fake_post(self, url, **kwargs):
            fname = kwargs["files"]["file"][0]
            if fname == "chunk-01.wav":
                return httpx.Response(200, json={"transcript": "Opening sentence.", "request_id": "r1"})
            return httpx.Response(502, json={"message": "Upstream error"})

        with patch("httpx.AsyncClient.post", new=fake_post):
            resp = client.post(
                "/api/voice/transcribe",
                files={"audio": ("answer-38s.wav", wav_38s, "audio/wav")},
            )
            assert resp.status_code == 502
            assert "segment 2 of 2" in resp.json()["detail"].lower()
    finally:
        app.dependency_overrides.clear()


def test_empty_and_corrupt_audio_rejected_cleanly() -> None:
    registry = _make_registry()
    app.dependency_overrides[get_voice_registry] = lambda: registry
    try:
        client = TestClient(app)

        empty_resp = client.post(
            "/api/voice/transcribe",
            files={"audio": ("empty.webm", b"", "audio/webm")},
        )
        assert empty_resp.status_code == 400
        assert empty_resp.json()["error"] == "invalid_audio_input"

        corrupt_webm = client.post(
            "/api/voice/transcribe",
            files={"audio": ("corrupt.webm", b"not-a-valid-webm" * 100, "audio/webm")},
        )
        assert corrupt_webm.status_code == 400
        assert corrupt_webm.json()["error"] == "invalid_audio_input"

        empty_wav = _make_wav_bytes(0.0)
        # Pad invalid 0-frame wav header to pass MIN_AUDIO_BYTES
        padded_empty_wav = empty_wav + (b"\x00" * 600)
        zero_frames_resp = client.post(
            "/api/voice/transcribe",
            files={"audio": ("zero.wav", padded_empty_wav, "audio/wav")},
        )
        assert zero_frames_resp.status_code == 400
    finally:
        app.dependency_overrides.clear()

