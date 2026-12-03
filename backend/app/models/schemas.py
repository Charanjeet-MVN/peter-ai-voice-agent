"""Pydantic schemas for PETER API requests, responses, and voice state."""

from datetime import datetime
from enum import Enum
from pydantic import BaseModel, Field


class VoiceState(str, Enum):
    """Supported conversational orb and pipeline states."""

    STANDBY = "standby"
    LISTENING = "listening"
    TRANSCRIBING = "transcribing"
    THINKING = "thinking"
    SPEAKING = "speaking"
    INTERRUPTED = "interrupted"
    COMPLETED = "completed"
    ERROR = "error"


class ModuleReadiness(str, Enum):
    """Implementation status of a backend voice service module."""

    ACTIVE = "active"
    CONFIG_REQUIRED = "config_required"
    STUB = "stub"


class VoiceModuleStatus(BaseModel):
    """Metadata describing a modular voice service component."""

    id: str
    name: str
    readiness: ModuleReadiness
    provider: str
    description: str
    phase_target: str


class LanguageOption(BaseModel):
    """Configurable speech language metadata."""

    code: str
    label: str
    verified: bool = False
    is_default: bool = False


class HealthResponse(BaseModel):
    """Health-check response schema."""

    status: str = Field(default="ok")
    service: str
    version: str
    phase: str
    environment: str
    ai_connected: bool = False
    speech_connected: bool = False
    missing_keys: list[str] = Field(default_factory=list)
    timestamp: datetime
    modules: list[VoiceModuleStatus]


class VoiceCapabilitiesResponse(BaseModel):
    """Describes multi-provider voice infrastructure readiness."""

    phase: str
    ai_connected: bool = False
    speech_connected: bool = False
    gemini_model: str
    sarvam_stt_model: str
    sarvam_tts_model: str
    default_language: str
    supported_languages: list[LanguageOption]
    missing_keys: list[str] = Field(default_factory=list)
    message: str
    modules: list[VoiceModuleStatus]


class CandidateProfile(BaseModel):
    """Structured candidate facts extracted strictly from user responses."""

    name: str | None = Field(
        default=None,
        description="Candidate name if explicitly stated; otherwise null.",
    )
    current_role: str | None = Field(
        default=None,
        description="Current or most recent role explicitly stated; otherwise null.",
    )
    years_experience: str | None = Field(
        default=None,
        description="Years of experience explicitly stated; otherwise null.",
    )
    key_skills: list[str] = Field(
        default_factory=list,
        description="Technical or domain skills explicitly mentioned by the candidate.",
    )
    availability: str | None = Field(
        default=None,
        description="Notice period or start availability if stated; otherwise null.",
    )
    motivation_summary: str | None = Field(
        default=None,
        description="Brief summary of role interest/motivation stated by candidate.",
    )


class InterviewInsights(BaseModel):
    """Evidence-based pre-screening observations for human recruiters."""

    strengths_observed: list[str] = Field(
        default_factory=list,
        description="Evidence-backed strengths directly supported by candidate responses.",
    )
    areas_to_probe: list[str] = Field(
        default_factory=list,
        description="Topics or clarifications worth exploring in follow-up.",
    )
    evidence_quotes: list[str] = Field(
        default_factory=list,
        description="Short verbatim or near-verbatim evidence snippets from the candidate.",
    )
    recommended_next_topic: str | None = Field(
        default=None,
        description="Suggested next interview focus area.",
    )


class GeminiStructuredResponse(BaseModel):
    """Structured JSON schema returned by Gemini for each conversational turn."""

    assistant_reply: str = Field(
        description="Natural, concise spoken response ending with at most one focused question."
    )
    follow_up_intent: str = Field(
        description="Brief internal rationale explaining why this question or reply was chosen."
    )
    candidate_profile: CandidateProfile = Field(default_factory=CandidateProfile)
    interview_insights: InterviewInsights = Field(default_factory=InterviewInsights)
    interview_completed: bool = Field(
        default=False,
        description="True only when pre-screening has naturally concluded or candidate asked to finish.",
    )


class TranscribeResponse(BaseModel):
    """Response from Sarvam Saaras speech-to-text."""

    transcript: str
    is_empty: bool = False
    language_code: str | None = None
    language_probability: float | None = None
    request_id: str | None = None
    provider: str = "sarvam-saaras"


class TurnRequest(BaseModel):
    """Request payload for a conversational AI turn."""

    session_id: str = Field(min_length=1, max_length=128)
    user_text: str = Field(min_length=1, max_length=4000)
    language_code: str | None = Field(default=None, max_length=16)


class TurnResponse(BaseModel):
    """Structured conversational turn output from Gemini."""

    session_id: str
    user_text: str
    assistant_reply: str
    follow_up_intent: str
    turn_count: int
    interview_completed: bool
    candidate_profile: CandidateProfile
    interview_insights: InterviewInsights
    model: str
    timestamp: datetime


class SynthesizeRequest(BaseModel):
    """Request payload for Sarvam Bulbul text-to-speech."""

    text: str = Field(min_length=1, max_length=2500)
    language_code: str | None = Field(default=None, max_length=16)
    speaker: str | None = Field(default=None, max_length=64)


class SynthesizeResponse(BaseModel):
    """Response containing base64-encoded audio from Sarvam Bulbul."""

    audio_base64: str
    mime_type: str = "audio/wav"
    language_code: str
    speaker: str
    model: str
    request_id: str | None = None
    provider: str = "sarvam-bulbul"


class SessionStartRequest(BaseModel):
    """Optional configuration to start or reset a recruitment interview session."""

    session_id: str | None = Field(default=None, max_length=128)
    role_title: str | None = Field(default=None, max_length=160)
    language_code: str | None = Field(default=None, max_length=16)


class SessionStartResponse(BaseModel):
    """Opening turn generated by Gemini for a new interview session."""

    session_id: str
    assistant_reply: str
    follow_up_intent: str
    turn_count: int
    language_code: str
    model: str
    timestamp: datetime


class SessionStateUpdate(BaseModel):
    """Request payload for updating the session state."""

    state: VoiceState
    session_id: str | None = None


class SessionStateResponse(BaseModel):
    """Current modular conversation state snapshot."""

    session_id: str
    state: VoiceState
    updated_at: datetime
    turn_count: int
    ai_connected: bool = False
    interview_completed: bool = False
    candidate_profile: CandidateProfile = Field(default_factory=CandidateProfile)
    interview_insights: InterviewInsights = Field(default_factory=InterviewInsights)
