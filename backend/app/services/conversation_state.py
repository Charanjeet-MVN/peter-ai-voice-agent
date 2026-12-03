"""Modular conversation session and state manager for PETER."""

from dataclasses import dataclass, field
from datetime import datetime, timezone
import uuid
from app.models.schemas import (
    CandidateProfile,
    InterviewInsights,
    ModuleReadiness,
    VoiceModuleStatus,
    VoiceState,
)


@dataclass
class ConversationTurn:
    """Represents a single conversational utterance."""

    speaker: str  # "user" | "assistant"
    text: str
    timestamp: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


@dataclass
class ConversationSession:
    """Holds full state, history, and extracted recruitment signal for one session."""

    session_id: str
    language_code: str = "en-IN"
    role_title: str = "Software / General Pre-Screening"
    state: VoiceState = VoiceState.STANDBY
    updated_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    turns: list[ConversationTurn] = field(default_factory=list)
    candidate_profile: CandidateProfile = field(default_factory=CandidateProfile)
    interview_insights: InterviewInsights = field(default_factory=InterviewInsights)
    interview_completed: bool = False


class ConversationManager:
    """Manages multi-session conversation history, state, and structured insights."""

    def __init__(self, default_language: str = "en-IN") -> None:
        self._default_language = default_language
        self._sessions: dict[str, ConversationSession] = {}
        self.default_session_id = "default"
        self.get_or_create(self.default_session_id)

    def get_or_create(
        self,
        session_id: str | None = None,
        *,
        language_code: str | None = None,
        role_title: str | None = None,
    ) -> ConversationSession:
        resolved_id = (session_id or "").strip() or f"session-{uuid.uuid4().hex[:10]}"
        session = self._sessions.get(resolved_id)
        if session is None:
            session = ConversationSession(
                session_id=resolved_id,
                language_code=(language_code or self._default_language).strip(),
                role_title=(role_title or "General Role Pre-Screening").strip(),
            )
            self._sessions[resolved_id] = session
        else:
            if language_code:
                session.language_code = language_code.strip()
            if role_title:
                session.role_title = role_title.strip()
        return session

    def reset_session(
        self,
        session_id: str,
        *,
        language_code: str | None = None,
        role_title: str | None = None,
    ) -> ConversationSession:
        session = ConversationSession(
            session_id=session_id,
            language_code=(language_code or self._default_language).strip(),
            role_title=(role_title or "General Role Pre-Screening").strip(),
        )
        self._sessions[session_id] = session
        return session

    def transition(self, session_id: str, next_state: VoiceState) -> ConversationSession:
        session = self.get_or_create(session_id)
        session.state = next_state
        session.updated_at = datetime.now(timezone.utc)
        return session

    def record_turn(self, session_id: str, speaker: str, text: str) -> ConversationSession:
        session = self.get_or_create(session_id)
        session.turns.append(ConversationTurn(speaker=speaker, text=text))
        session.updated_at = datetime.now(timezone.utc)
        return session

    def merge_structured_signals(
        self,
        session: ConversationSession,
        profile: CandidateProfile,
        insights: InterviewInsights,
        interview_completed: bool,
    ) -> None:
        """Merge extracted facts conservatively so earlier confirmed facts are preserved."""
        existing = session.candidate_profile
        session.candidate_profile = CandidateProfile(
            name=profile.name or existing.name,
            current_role=profile.current_role or existing.current_role,
            years_experience=profile.years_experience or existing.years_experience,
            key_skills=_dedupe_preserve_order([*existing.key_skills, *profile.key_skills]),
            availability=profile.availability or existing.availability,
            motivation_summary=profile.motivation_summary or existing.motivation_summary,
        )
        session.interview_insights = InterviewInsights(
            strengths_observed=_dedupe_preserve_order(
                [*session.interview_insights.strengths_observed, *insights.strengths_observed]
            ),
            areas_to_probe=insights.areas_to_probe or session.interview_insights.areas_to_probe,
            evidence_quotes=_dedupe_preserve_order(
                [*session.interview_insights.evidence_quotes, *insights.evidence_quotes]
            ),
            recommended_next_topic=insights.recommended_next_topic,
        )
        session.interview_completed = session.interview_completed or interview_completed
        session.updated_at = datetime.now(timezone.utc)

    def get_status(self) -> VoiceModuleStatus:
        return VoiceModuleStatus(
            id="conversation_state",
            name="Conversation & Context Engine",
            readiness=ModuleReadiness.ACTIVE,
            provider="Session Memory & State Machine",
            description="Tracks turn history, voice interaction states, and evidence-based candidate signals.",
            phase_target="Phase 2",
        )


def _dedupe_preserve_order(items: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for item in items:
        cleaned = item.strip()
        if not cleaned:
            continue
        key = cleaned.lower()
        if key not in seen:
            seen.add(key)
            result.append(cleaned)
    return result
