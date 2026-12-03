"""Tests for PETER Phase 2 backend health, capabilities, and state transitions."""

from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_endpoint_returns_ok() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["phase"] == "phase-2"
    assert len(data["modules"]) == 4


def test_api_health_alias_returns_ok() -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_voice_capabilities_exposes_models_and_default_language() -> None:
    response = client.get("/api/voice/capabilities")
    assert response.status_code == 200
    data = response.json()
    assert data["default_language"] == "en-IN"
    assert data["gemini_model"]
    assert data["sarvam_stt_model"] == "saaras:v3"
    assert data["sarvam_tts_model"] == "bulbul:v3"
    module_ids = {m["id"] for m in data["modules"]}
    assert module_ids == {
        "conversation_state",
        "gemini_intelligence",
        "speech_recognition",
        "speech_synthesis",
    }


def test_session_state_transitions_all_phase2_states() -> None:
    states = [
        "listening",
        "uploading",
        "transcribing",
        "thinking",
        "speaking",
        "interrupted",
        "completed",
        "error",
        "standby",
    ]
    for state in states:
        response = client.post("/api/voice/session/state", json={"state": state})
        assert response.status_code == 200
        assert response.json()["state"] == state
