"""Tests for RecruiterReport schema, endpoint safeguards, caching, and error handling."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors
from app.core.config import Settings
from app.main import app
from app.models.schemas import (
    CommunicationAssessment,
    EvidenceObservation,
    GeminiRecruiterReportPayload,
    QuestionEvaluation,
    RecommendationTier,
    ReportCandidateInfo,
    SkillAssessment,
)
from app.services.registry import VoiceServiceRegistry, get_voice_registry


def _make_registry() -> VoiceServiceRegistry:
    settings = Settings(
        gemini_api_key="test-gemini-key",
        sarvam_api_key="test-sarvam-key",
        gemini_model="gemini-3.5-flash-lite",
        peter_api_timeout_seconds=5.0,
    )
    return VoiceServiceRegistry(settings)


def test_report_missing_session_returns_404() -> None:
    registry = _make_registry()
    app.dependency_overrides[get_voice_registry] = lambda: registry
    try:
        client = TestClient(app)
        resp = client.post("/api/voice/session/nonexistent-id/report")
        assert resp.status_code == 404
        assert resp.json()["error"] == "session_not_found"
    finally:
        app.dependency_overrides.clear()


def test_report_empty_transcript_returns_400() -> None:
    registry = _make_registry()
    registry.conversation_manager.get_or_create("empty-session")
    # Even if assistant greeted, 0 candidate responses must still be rejected
    registry.conversation_manager.record_turn(
        "empty-session", "assistant", "Hello, I am PETER. Tell me about yourself."
    )
    app.dependency_overrides[get_voice_registry] = lambda: registry
    try:
        client = TestClient(app)
        resp = client.post("/api/voice/session/empty-session/report")
        assert resp.status_code == 400
        assert resp.json()["error"] == "insufficient_transcript"
    finally:
        app.dependency_overrides.clear()


def test_report_generation_success_and_duplicate_caching() -> None:
    registry = _make_registry()
    session = registry.conversation_manager.get_or_create(
        "cand-1", role_title="Senior Backend Engineer"
    )
    registry.conversation_manager.record_turn(
        "cand-1", "assistant", "Hi, tell me about your Python backend experience."
    )
    registry.conversation_manager.record_turn(
        "cand-1",
        "user",
        "I am Arjun. I built FastAPI microservices handling 5k RPS and used Kubernetes.",
    )

    sample_payload = GeminiRecruiterReportPayload(
        candidate_info=ReportCandidateInfo(
            candidate_name="Arjun",
            target_role="Senior Backend Engineer",
            current_role="Not assessed",
            years_experience="Not assessed",
            availability="Not assessed",
        ),
        interview_summary="Candidate discussed building high-throughput FastAPI microservices.",
        technical_skills_demonstrated=[
            SkillAssessment(
                skill="FastAPI",
                status="Demonstrated",
                evidence="Built FastAPI microservices handling 5k RPS.",
            ),
            SkillAssessment(
                skill="Kubernetes",
                status="Claimed",
                evidence="Mentioned using Kubernetes without architectural depth yet.",
            ),
        ],
        relevant_experience="Built FastAPI microservices handling 5k RPS.",
        strengths=[
            EvidenceObservation(
                observation="Experience with high-throughput Python APIs",
                evidence="I built FastAPI microservices handling 5k RPS",
            )
        ],
        areas_requiring_further_assessment=[
            "Years of experience and notice period not covered",
            "Depth of Kubernetes production operations",
        ],
        communication_assessment=CommunicationAssessment(
            clarity_and_structure="Clear and concise",
            responsiveness="Directly answered the prompt",
            evidence=["I am Arjun. I built FastAPI microservices handling 5k RPS and used Kubernetes."],
        ),
        question_by_question_evaluation=[
            QuestionEvaluation(
                question="Hi, tell me about your Python backend experience.",
                candidate_response_summary="Shared FastAPI 5k RPS experience and Kubernetes usage.",
                evaluation="Provided concrete scale metric for FastAPI; Kubernetes needs probing.",
                evidence_quote="I built FastAPI microservices handling 5k RPS and used Kubernetes.",
            )
        ],
        important_candidate_responses=[
            "I am Arjun. I built FastAPI microservices handling 5k RPS and used Kubernetes."
        ],
        suggested_follow_up_questions=[
            "How did you handle horizontal scaling and autoscaling in Kubernetes for 5k RPS?"
        ],
        overall_assessment="Promising FastAPI backend signal; further technical depth needed.",
        recommendation=RecommendationTier.POTENTIAL_MATCH,
    )

    fake_generate = AsyncMock(
        return_value=SimpleNamespace(parsed=sample_payload, text="")
    )
    fake_client = MagicMock()
    fake_client.aio.models.generate_content = fake_generate

    app.dependency_overrides[get_voice_registry] = lambda: registry
    try:
        client = TestClient(app)
        with patch.object(
            registry.gemini_intelligence, "_get_client", return_value=fake_client
        ):
            r1 = client.post("/api/voice/session/cand-1/report")
            assert r1.status_code == 200
            d1 = r1.json()
            assert d1["session_id"] == "cand-1"
            assert d1["cached"] is False
            assert d1["candidate_turn_count"] == 1
            assert d1["recommendation"] == "Potential Match"
            assert d1["candidate_info"]["current_role"] == "Not assessed"
            assert d1["technical_skills_demonstrated"][0]["status"] == "Demonstrated"
            assert d1["technical_skills_demonstrated"][1]["status"] == "Claimed"

            # Second call with unchanged transcript returns cached report without calling Gemini again
            r2 = client.post("/api/voice/session/cand-1/report")
            assert r2.status_code == 200
            assert r2.json()["cached"] is True
            assert fake_generate.await_count == 1
            assert session.interview_completed is True
    finally:
        app.dependency_overrides.clear()


def test_report_gemini_failure_preserves_session_state() -> None:
    registry = _make_registry()
    session = registry.conversation_manager.get_or_create("cand-err")
    registry.conversation_manager.record_turn(
        "cand-err", "assistant", "Tell me about your background."
    )
    registry.conversation_manager.record_turn(
        "cand-err", "user", "I work on TypeScript and Next.js web applications."
    )

    fake_client = MagicMock()
    fake_client.aio.models.generate_content = AsyncMock(
        side_effect=genai_errors.APIError(
            503, {"error": {"message": "Model temporarily unavailable"}}
        )
    )

    app.dependency_overrides[get_voice_registry] = lambda: registry
    try:
        client = TestClient(app)
        with patch.object(
            registry.gemini_intelligence, "_get_client", return_value=fake_client
        ):
            resp = client.post("/api/voice/session/cand-err/report")
            assert resp.status_code == 502
            assert resp.json()["error"] == "provider_upstream_error"
            # Session transcript and turns remain intact so user can retry safely
            assert len(session.turns) == 2
            assert session.cached_report is None
    finally:
        app.dependency_overrides.clear()

