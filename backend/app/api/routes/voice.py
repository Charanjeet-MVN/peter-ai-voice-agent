"""Voice pipeline endpoints: STT (Sarvam Saaras), AI (Gemini), TTS (Sarvam Bulbul), and session state."""

from datetime import datetime, timezone
import logging
import time
import uuid
from fastapi import APIRouter, Depends, File, Form, UploadFile
from app.core.config import Settings, get_settings
from app.core.exceptions import AudioValidationError, PeterServiceError
from app.models.schemas import (
    LanguageOption,
    RecruiterReport,
    RecruiterReportRequest,
    SessionStartRequest,
    SessionStartResponse,
    SessionStateResponse,
    SessionStateUpdate,
    SynthesizeRequest,
    SynthesizeResponse,
    TranscribeResponse,
    TurnRequest,
    TurnResponse,
    TurnTimings,
    VoiceCapabilitiesResponse,
    VoiceState,
)
from app.services.audio_handler import validate_audio_upload
from app.services.registry import VoiceServiceRegistry, get_voice_registry

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/voice", tags=["voice"])


@router.get("/capabilities", response_model=VoiceCapabilitiesResponse)
async def get_voice_capabilities(
    settings: Settings = Depends(get_settings),
    registry: VoiceServiceRegistry = Depends(get_voice_registry),
) -> VoiceCapabilitiesResponse:
    """Expose multi-provider readiness and verified language configuration."""
    missing = settings.missing_provider_keys()
    if missing:
        message = (
            "Phase 2 multi-provider voice pipeline initialized, but missing environment keys: "
            + ", ".join(missing)
        )
    else:
        message = (
            "Phase 2 multi-provider voice pipeline active: "
            "Google Gemini intelligence + Sarvam Saaras STT + Sarvam Bulbul TTS."
        )

    return VoiceCapabilitiesResponse(
        phase=settings.peter_phase,
        ai_connected=settings.is_gemini_configured,
        speech_connected=settings.is_sarvam_configured,
        gemini_model=settings.gemini_model,
        sarvam_stt_model=settings.sarvam_stt_model,
        sarvam_tts_model=settings.sarvam_tts_model,
        default_language=settings.peter_default_language,
        supported_languages=[
            LanguageOption(
                code="en-IN",
                label="English",
                verified=True,
                is_default=True,
            ),
            LanguageOption(
                code="hi-IN",
                label="Hindi (Planned)",
                verified=False,
                is_default=False,
            ),
            LanguageOption(
                code="te-IN",
                label="Telugu (Planned)",
                verified=False,
                is_default=False,
            ),
        ],
        missing_keys=missing,
        message=message,
        modules=registry.module_statuses(),
    )


@router.post("/session/start", response_model=SessionStartResponse)
async def start_interview_session(
    payload: SessionStartRequest,
    settings: Settings = Depends(get_settings),
    registry: VoiceServiceRegistry = Depends(get_voice_registry),
) -> SessionStartResponse:
    """Create or reset an interview session and generate PETER's opening turn via Gemini."""
    session_id = (payload.session_id or "").strip() or f"session-{uuid.uuid4().hex[:10]}"
    session = registry.conversation_manager.reset_session(
        session_id,
        language_code=payload.language_code or settings.peter_default_language,
        role_title=payload.role_title,
    )
    registry.conversation_manager.transition(session.session_id, VoiceState.THINKING)

    try:
        opening = await registry.gemini_intelligence.generate_opening_turn(session)
    except Exception:
        registry.conversation_manager.transition(session.session_id, VoiceState.ERROR)
        raise

    registry.conversation_manager.record_turn(
        session.session_id, "assistant", opening.assistant_reply
    )
    registry.conversation_manager.transition(session.session_id, VoiceState.STANDBY)

    return SessionStartResponse(
        session_id=session.session_id,
        assistant_reply=opening.assistant_reply,
        follow_up_intent=opening.follow_up_intent,
        turn_count=len(session.turns),
        language_code=session.language_code,
        model=settings.gemini_model,
        timestamp=datetime.now(timezone.utc),
    )


@router.post("/transcribe", response_model=TranscribeResponse)
async def transcribe_audio(
    audio: UploadFile = File(...),
    session_id: str | None = Form(default=None),
    language_code: str | None = Form(default=None),
    registry: VoiceServiceRegistry = Depends(get_voice_registry),
) -> TranscribeResponse:
    """Validate uploaded microphone audio and transcribe via Sarvam Saaras."""
    read_started = time.perf_counter()
    raw_bytes = await audio.read()
    upload_read_ms = round((time.perf_counter() - read_started) * 1000, 2)

    val_started = time.perf_counter()
    validated = validate_audio_upload(
        raw_bytes,
        filename=audio.filename,
        content_type=audio.content_type,
    )
    validation_ms = round((time.perf_counter() - val_started) * 1000, 2)

    resolved_session = (session_id or "").strip() or registry.conversation_manager.default_session_id
    session = registry.conversation_manager.get_or_create(resolved_session)
    registry.conversation_manager.transition(session.session_id, VoiceState.TRANSCRIBING)

    try:
        result = await registry.speech_recognition.transcribe_audio(
            validated,
            language_code=language_code or session.language_code,
        )
    except Exception:
        registry.conversation_manager.transition(session.session_id, VoiceState.ERROR)
        raise

    timings = result.timings.model_copy(
        update={
            "upload_read_ms": upload_read_ms,
            "validation_ms": validation_ms,
        }
    )

    registry.conversation_manager.transition(session.session_id, VoiceState.STANDBY)
    return TranscribeResponse(
        transcript=result.transcript,
        is_empty=result.is_empty,
        language_code=result.language_code,
        language_probability=result.language_probability,
        request_id=result.request_id,
        chunk_count=result.chunk_count,
        timings=timings,
    )


@router.post("/turn", response_model=TurnResponse)
async def process_conversation_turn(
    payload: TurnRequest,
    settings: Settings = Depends(get_settings),
    registry: VoiceServiceRegistry = Depends(get_voice_registry),
) -> TurnResponse:
    """Process one candidate utterance through Gemini with full session context."""
    cleaned_text = payload.user_text.strip()
    if not cleaned_text:
        raise AudioValidationError(
            "Recognized text is empty. Please speak clearly or type a response.",
            status_code=400,
            error_code="empty_user_text",
        )

    session = registry.conversation_manager.get_or_create(
        payload.session_id,
        language_code=payload.language_code,
    )
    registry.conversation_manager.transition(session.session_id, VoiceState.THINKING)

    turn_started = time.perf_counter()
    try:
        gemini_started = time.perf_counter()
        ai_output = await registry.gemini_intelligence.generate_reply(session, cleaned_text)
        gemini_ms = round((time.perf_counter() - gemini_started) * 1000, 2)
    except Exception:
        registry.conversation_manager.transition(session.session_id, VoiceState.ERROR)
        raise

    registry.conversation_manager.record_turn(session.session_id, "user", cleaned_text)
    registry.conversation_manager.record_turn(
        session.session_id, "assistant", ai_output.assistant_reply
    )
    registry.conversation_manager.merge_structured_signals(
        session,
        ai_output.candidate_profile,
        ai_output.interview_insights,
        ai_output.interview_completed,
    )

    next_state = (
        VoiceState.COMPLETED if session.interview_completed else VoiceState.STANDBY
    )
    registry.conversation_manager.transition(session.session_id, next_state)
    total_turn_ms = round((time.perf_counter() - turn_started) * 1000, 2)
    logger.info(
        "Gemini turn completed | session=%s gemini_ms=%s total_turn_ms=%s",
        session.session_id,
        gemini_ms,
        total_turn_ms,
    )

    return TurnResponse(
        session_id=session.session_id,
        user_text=cleaned_text,
        assistant_reply=ai_output.assistant_reply,
        follow_up_intent=ai_output.follow_up_intent,
        turn_count=len(session.turns),
        interview_completed=session.interview_completed,
        candidate_profile=session.candidate_profile,
        interview_insights=session.interview_insights,
        model=settings.gemini_model,
        timestamp=datetime.now(timezone.utc),
        timings=TurnTimings(gemini_ms=gemini_ms, total_turn_ms=total_turn_ms),
    )


@router.post("/synthesize", response_model=SynthesizeResponse)
async def synthesize_speech(
    payload: SynthesizeRequest,
    registry: VoiceServiceRegistry = Depends(get_voice_registry),
) -> SynthesizeResponse:
    """Convert assistant text into playable speech audio via Sarvam Bulbul."""
    result = await registry.speech_synthesis.synthesize(
        payload.text,
        language_code=payload.language_code,
        speaker=payload.speaker,
    )
    return SynthesizeResponse(
        audio_base64=result.audio_base64,
        mime_type=result.mime_type,
        language_code=result.language_code,
        speaker=result.speaker,
        model=result.model,
        request_id=result.request_id,
    )


@router.get("/session", response_model=SessionStateResponse)
@router.get("/session/{session_id}", response_model=SessionStateResponse)
async def get_session_state(
    session_id: str | None = None,
    settings: Settings = Depends(get_settings),
    registry: VoiceServiceRegistry = Depends(get_voice_registry),
) -> SessionStateResponse:
    """Return current modular conversation state snapshot."""
    resolved = session_id or registry.conversation_manager.default_session_id
    session = registry.conversation_manager.get_or_create(resolved)
    return SessionStateResponse(
        session_id=session.session_id,
        state=session.state,
        updated_at=session.updated_at,
        turn_count=len(session.turns),
        ai_connected=settings.is_gemini_configured,
        interview_completed=session.interview_completed,
        candidate_profile=session.candidate_profile,
        interview_insights=session.interview_insights,
    )


@router.post("/session/state", response_model=SessionStateResponse)
async def update_session_state(
    payload: SessionStateUpdate,
    settings: Settings = Depends(get_settings),
    registry: VoiceServiceRegistry = Depends(get_voice_registry),
) -> SessionStateResponse:
    """Synchronize the session voice state from the frontend pipeline."""
    resolved = payload.session_id or registry.conversation_manager.default_session_id
    session = registry.conversation_manager.transition(resolved, payload.state)
    return SessionStateResponse(
        session_id=session.session_id,
        state=session.state,
        updated_at=session.updated_at,
        turn_count=len(session.turns),
        ai_connected=settings.is_gemini_configured,
        interview_completed=session.interview_completed,
        candidate_profile=session.candidate_profile,
        interview_insights=session.interview_insights,
    )


@router.post("/session/reset", response_model=SessionStateResponse)
async def reset_session_state(
    payload: SessionStartRequest | None = None,
    settings: Settings = Depends(get_settings),
    registry: VoiceServiceRegistry = Depends(get_voice_registry),
) -> SessionStateResponse:
    """Clear conversation history and return session to STANDBY."""
    resolved = (
        (payload.session_id if payload else None)
        or registry.conversation_manager.default_session_id
    )
    session = registry.conversation_manager.reset_session(
        resolved,
        language_code=(payload.language_code if payload else None) or settings.peter_default_language,
        role_title=payload.role_title if payload else None,
    )
    return SessionStateResponse(
        session_id=session.session_id,
        state=session.state,
        updated_at=session.updated_at,
        turn_count=0,
        ai_connected=settings.is_gemini_configured,
        interview_completed=False,
        candidate_profile=session.candidate_profile,
        interview_insights=session.interview_insights,
    )


@router.post("/session/{session_id}/report", response_model=RecruiterReport)
async def generate_session_report(
    session_id: str,
    payload: RecruiterReportRequest | None = None,
    settings: Settings = Depends(get_settings),
    registry: VoiceServiceRegistry = Depends(get_voice_registry),
) -> RecruiterReport:
    """Generate a structured, evidence-based recruiter report from the session transcript."""
    session = registry.conversation_manager.get_session(session_id)
    if session is None:
        raise PeterServiceError(
            f"Interview session '{session_id}' was not found.",
            status_code=404,
            error_code="session_not_found",
        )

    candidate_turns = [t for t in session.turns if t.speaker == "user"]
    if not session.turns or not candidate_turns:
        raise PeterServiceError(
            "Cannot generate a recruiter report because the transcript has no candidate responses yet.",
            status_code=400,
            error_code="insufficient_transcript",
        )

    force_regenerate = bool(payload and payload.force_regenerate)
    lock = registry.conversation_manager.get_report_lock(session.session_id)

    async with lock:
        if (
            not force_regenerate
            and session.cached_report is not None
            and session.report_turn_count == len(session.turns)
        ):
            return session.cached_report.model_copy(update={"cached": True})

        report_payload = await registry.gemini_intelligence.generate_recruiter_report(
            session
        )
        report = RecruiterReport(
            **report_payload.model_dump(),
            session_id=session.session_id,
            generated_at=datetime.now(timezone.utc),
            model=settings.gemini_model,
            turn_count=len(session.turns),
            candidate_turn_count=len(candidate_turns),
            cached=False,
        )
        session.cached_report = report
        session.report_turn_count = len(session.turns)
        session.interview_completed = True
        registry.conversation_manager.transition(session.session_id, VoiceState.COMPLETED)
        return report
