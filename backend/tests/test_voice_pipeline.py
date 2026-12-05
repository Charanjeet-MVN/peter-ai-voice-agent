"""Tests for Phase 2 multi-provider voice pipeline, error paths, and session memory."""

import base64
import io
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
import wave
import httpx
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors
from app.core.config import Settings
from app.main import app
from app.models.schemas import (
    CandidateProfile,
    GeminiStructuredResponse,
    InterviewInsights,
)
from app.services.registry import VoiceServiceRegistry, get_voice_registry


def _make_registry(
    *,
    gemini_key: str | None = "test-gemini-key",
    sarvam_key: str | None = "test-sarvam-key",
) -> VoiceServiceRegistry:
    settings = Settings(
        gemini_api_key=gemini_key,
        sarvam_api_key=sarvam_key,
        peter_api_timeout_seconds=5.0,
    )
    return VoiceServiceRegistry(settings)


def _make_valid_wav(seconds: float = 1.0, sample_rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(b"\x00\x00" * int(seconds * sample_rate))
    return buf.getvalue()


def test_missing_api_keys_return_clear_config_errors() -> None:
    registry = _make_registry(gemini_key=None, sarvam_key=None)
    app.dependency_overrides[get_voice_registry] = lambda: registry
    try:
        client = TestClient(app)

        stt_resp = client.post(
            "/api/voice/transcribe",
            files={"audio": ("speech.webm", b"x" * 1024, "audio/webm")},
        )
        assert stt_resp.status_code == 503
        assert stt_resp.json()["error"] == "provider_not_configured"
        assert "SARVAM_API_KEY" in stt_resp.json()["detail"]

        turn_resp = client.post(
            "/api/voice/turn",
            json={"session_id": "s1", "user_text": "Hello PETER"},
        )
        assert turn_resp.status_code == 503
        assert turn_resp.json()["error"] == "provider_not_configured"
        assert "GEMINI_API_KEY" in turn_resp.json()["detail"]

        tts_resp = client.post(
            "/api/voice/synthesize",
            json={"text": "Welcome to the interview."},
        )
        assert tts_resp.status_code == 503
        assert tts_resp.json()["error"] == "provider_not_configured"
        assert "SARVAM_API_KEY" in tts_resp.json()["detail"]
    finally:
        app.dependency_overrides.clear()


def test_audio_validation_rejects_empty_short_and_unsupported() -> None:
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

        short_resp = client.post(
            "/api/voice/transcribe",
            files={"audio": ("short.webm", b"123", "audio/webm")},
        )
        assert short_resp.status_code == 400

        bad_type_resp = client.post(
            "/api/voice/transcribe",
            files={"audio": ("notes.txt", b"a" * 1024, "text/plain")},
        )
        assert bad_type_resp.status_code == 415
        assert bad_type_resp.json()["error"] == "unsupported_audio_format"
    finally:
        app.dependency_overrides.clear()


def test_sarvam_stt_invalid_key_network_error_and_empty_transcript() -> None:
    registry = _make_registry()
    app.dependency_overrides[get_voice_registry] = lambda: registry
    try:
        client = TestClient(app)

        valid_wav = _make_valid_wav(1.0)

        # Invalid Sarvam API key (401)
        mock_401 = httpx.Response(401, json={"message": "Invalid subscription key"})
        with patch("httpx.AsyncClient.post", new=AsyncMock(return_value=mock_401)):
            resp = client.post(
                "/api/voice/transcribe",
                files={"audio": ("sample.wav", valid_wav, "audio/wav")},
            )
            assert resp.status_code == 401
            assert resp.json()["error"] == "provider_authentication_failed"
            assert "test-sarvam-key" not in resp.text

        # Network timeout
        with patch(
            "httpx.AsyncClient.post",
            new=AsyncMock(side_effect=httpx.ReadTimeout("timed out")),
        ):
            resp = client.post(
                "/api/voice/transcribe",
                files={"audio": ("sample.wav", valid_wav, "audio/wav")},
            )
            assert resp.status_code == 504
            assert resp.json()["error"] == "provider_timeout"

        # Silent / empty transcript returned by Sarvam
        mock_empty = httpx.Response(
            200,
            json={"transcript": "   ", "language_code": "en-IN", "request_id": "req-1"},
        )
        with patch("httpx.AsyncClient.post", new=AsyncMock(return_value=mock_empty)):
            resp = client.post(
                "/api/voice/transcribe",
                files={"audio": ("sample.wav", valid_wav, "audio/wav")},
            )
            assert resp.status_code == 200
            assert resp.json()["is_empty"] is True
            assert resp.json()["transcript"] == ""
    finally:
        app.dependency_overrides.clear()


def test_sarvam_tts_success_and_failure_handling() -> None:
    registry = _make_registry()
    app.dependency_overrides[get_voice_registry] = lambda: registry
    try:
        client = TestClient(app)
        wav_b64 = base64.b64encode(b"RIFF....WAVEfmt ").decode("ascii")
        mock_ok = httpx.Response(
            200,
            json={"request_id": "tts-1", "audios": [wav_b64]},
        )
        with patch("httpx.AsyncClient.post", new=AsyncMock(return_value=mock_ok)):
            resp = client.post(
                "/api/voice/synthesize",
                json={"text": "Hello, thanks for joining today."},
            )
            assert resp.status_code == 200
            data = resp.json()
            assert data["audio_base64"] == wav_b64
            assert data["mime_type"] == "audio/wav"
            assert data["provider"] == "sarvam-bulbul"

        # Upstream empty audio array failure
        mock_bad = httpx.Response(200, json={"request_id": "tts-2", "audios": []})
        with patch("httpx.AsyncClient.post", new=AsyncMock(return_value=mock_bad)):
            resp = client.post(
                "/api/voice/synthesize",
                json={"text": "Testing failure."},
            )
            assert resp.status_code == 502
            assert resp.json()["error"] == "provider_upstream_error"
    finally:
        app.dependency_overrides.clear()


def test_gemini_multiturn_context_and_invalid_key_handling() -> None:
    registry = _make_registry()
    app.dependency_overrides[get_voice_registry] = lambda: registry
    try:
        client = TestClient(app)

        turn1_output = GeminiStructuredResponse(
            assistant_reply="Thanks Priya. Could you tell me about a Python backend system you recently built?",
            follow_up_intent="Explore hands-on Python backend experience.",
            candidate_profile=CandidateProfile(
                name="Priya",
                current_role="Backend Engineer",
                years_experience="4 years",
                key_skills=["Python", "FastAPI"],
            ),
            interview_insights=InterviewInsights(
                strengths_observed=["4 years of backend engineering with Python and FastAPI"],
                evidence_quotes=["I am Priya, a Backend Engineer with 4 years of Python and FastAPI experience."],
                recommended_next_topic="System architecture",
            ),
            interview_completed=False,
        )

        turn2_output = GeminiStructuredResponse(
            assistant_reply="That caching layer sounds impactful. What kind of latency improvement did you measure?",
            follow_up_intent="Verify measurable impact on the FastAPI service.",
            candidate_profile=CandidateProfile(key_skills=["Redis", "PostgreSQL"]),
            interview_insights=InterviewInsights(
                strengths_observed=["Built distributed caching with Redis"],
                evidence_quotes=["I scaled our FastAPI service with Redis and PostgreSQL."],
                recommended_next_topic="Availability",
            ),
            interview_completed=False,
        )

        fake_aio_generate = AsyncMock(
            side_effect=[
                SimpleNamespace(parsed=turn1_output, text=""),
                SimpleNamespace(parsed=turn2_output, text=""),
            ]
        )
        fake_client = MagicMock()
        fake_client.aio.models.generate_content = fake_aio_generate

        with patch.object(
            registry.gemini_intelligence, "_get_client", return_value=fake_client
        ):
            r1 = client.post(
                "/api/voice/turn",
                json={
                    "session_id": "interview-42",
                    "user_text": "I am Priya, a Backend Engineer with 4 years of Python and FastAPI experience.",
                },
            )
            assert r1.status_code == 200
            d1 = r1.json()
            assert d1["turn_count"] == 2
            assert d1["candidate_profile"]["name"] == "Priya"
            assert "FastAPI" in d1["candidate_profile"]["key_skills"]

            r2 = client.post(
                "/api/voice/turn",
                json={
                    "session_id": "interview-42",
                    "user_text": "I scaled our FastAPI service with Redis and PostgreSQL.",
                },
            )
            assert r2.status_code == 200
            d2 = r2.json()
            assert d2["turn_count"] == 4
            # Preserved earlier facts + merged new skills
            assert d2["candidate_profile"]["name"] == "Priya"
            assert set(d2["candidate_profile"]["key_skills"]) == {
                "Python",
                "FastAPI",
                "Redis",
                "PostgreSQL",
            }
            # Second call passed full conversation history
            second_call_contents = fake_aio_generate.call_args_list[1].kwargs["contents"]
            assert len(second_call_contents) == 3  # turn1 user, turn1 model, turn2 user

        # Invalid Gemini API key error handling
        fake_bad_client = MagicMock()
        fake_bad_client.aio.models.generate_content = AsyncMock(
            side_effect=genai_errors.APIError(
                401, {"error": {"message": "API key not valid"}}
            )
        )
        with patch.object(
            registry.gemini_intelligence, "_get_client", return_value=fake_bad_client
        ):
            r_err = client.post(
                "/api/voice/turn",
                json={"session_id": "interview-42", "user_text": "Hello?"},
            )
            assert r_err.status_code == 401
            assert r_err.json()["error"] == "provider_authentication_failed"
            assert "test-gemini-key" not in r_err.text

        # Gemini 400 error surfaces sanitized diagnostic reason without leaking keys
        fake_400_client = MagicMock()
        fake_400_client.aio.models.generate_content = AsyncMock(
            side_effect=genai_errors.APIError(
                400,
                {
                    "error": {
                        "message": "User location is not supported for key test-gemini-key"
                    }
                },
            )
        )
        with patch.object(
            registry.gemini_intelligence, "_get_client", return_value=fake_400_client
        ):
            r_400 = client.post("/api/voice/session/start", json={})
            assert r_400.status_code == 400
            assert r_400.json()["error"] == "provider_upstream_error"
            assert "User location is not supported" in r_400.json()["detail"]
            assert "test-gemini-key" not in r_400.text
    finally:
        app.dependency_overrides.clear()

