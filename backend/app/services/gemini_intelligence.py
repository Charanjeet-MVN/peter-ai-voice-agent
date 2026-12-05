"""Google Gemini conversational intelligence and report engine using google-genai."""

import asyncio
import json
import logging
from typing import TypeVar
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel
from app.core.config import Settings
from app.core.exceptions import (
    ProviderAuthError,
    ProviderConfigError,
    ProviderTimeoutError,
    ProviderUpstreamError,
)
from app.core.prompts import (
    DEFAULT_PETER_RECRUITMENT_PROMPT,
    RECRUITER_REPORT_SYSTEM_PROMPT,
)
from app.models.schemas import (
    GeminiRecruiterReportPayload,
    GeminiStructuredResponse,
    ModuleReadiness,
    VoiceModuleStatus,
)
from app.services.conversation_state import ConversationSession

logger = logging.getLogger(__name__)

SchemaT = TypeVar("SchemaT", bound=BaseModel)


class GeminiIntelligenceService:
    """Orchestrates contextual recruitment interviews and recruiter reports via Google Gemini."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client: genai.Client | None = None
        self._configured_key: str | None = None

    def _get_client(self) -> genai.Client:
        if not self._settings.is_gemini_configured:
            raise ProviderConfigError(
                "GEMINI_API_KEY is missing. Configure it in backend/.env to enable AI conversation."
            )
        api_key = self._settings.gemini_api_key.strip()  # type: ignore[union-attr]
        if self._client is None or self._configured_key != api_key:
            self._client = genai.Client(api_key=api_key)
            self._configured_key = api_key
        return self._client

    def _build_system_instruction(self, session: ConversationSession) -> str:
        base_prompt = (
            self._settings.peter_system_prompt.strip()
            if self._settings.peter_system_prompt
            else DEFAULT_PETER_RECRUITMENT_PROMPT
        )
        profile_json = session.candidate_profile.model_dump_json()
        return (
            f"{base_prompt}\n\n"
            f"Session Context:\n"
            f"- Target Role Focus: {session.role_title}\n"
            f"- Active Language Code: {session.language_code}\n"
            f"- Confirmed Candidate Facts So Far: {profile_json}\n"
            f"- Turns Completed So Far: {len(session.turns)}\n"
        )

    def _build_contents(
        self,
        session: ConversationSession,
        user_text: str,
    ) -> list[types.Content]:
        contents: list[types.Content] = []
        for turn in session.turns[-16:]:
            role = "user" if turn.speaker == "user" else "model"
            contents.append(
                types.Content(
                    role=role,
                    parts=[types.Part.from_text(text=turn.text)],
                )
            )
        contents.append(
            types.Content(
                role="user",
                parts=[types.Part.from_text(text=user_text)],
            )
        )
        return contents

    async def generate_opening_turn(
        self,
        session: ConversationSession,
    ) -> GeminiStructuredResponse:
        """Ask Gemini to generate PETER's natural opening introduction and first question."""
        prompt = (
            f"Start a new recruitment pre-screening conversation for the role '{session.role_title}'. "
            f"Introduce yourself warmly as PETER and ask one natural opening question."
        )
        return await self._invoke_gemini(session, prompt)

    async def generate_reply(
        self,
        session: ConversationSession,
        user_text: str,
    ) -> GeminiStructuredResponse:
        """Generate a contextual recruitment reply given prior history and candidate input."""
        return await self._invoke_gemini(session, user_text)

    async def generate_recruiter_report(
        self,
        session: ConversationSession,
    ) -> GeminiRecruiterReportPayload:
        """Synthesize a grounded, recruiter-facing evaluation report from the full transcript."""
        transcript_lines = [
            f"[Turn {idx} | {'Candidate' if turn.speaker == 'user' else 'PETER'}]: {turn.text}"
            for idx, turn in enumerate(session.turns, start=1)
        ]
        transcript_block = "\n".join(transcript_lines)
        profile_json = session.candidate_profile.model_dump_json(indent=2)
        insights_json = session.interview_insights.model_dump_json(indent=2)

        prompt = (
            f"Generate the structured Recruiter Interview Report from this completed pre-screening session.\n\n"
            f"Target Role: {session.role_title}\n"
            f"Session Language: {session.language_code}\n"
            f"Total Turns: {len(session.turns)}\n\n"
            f"Extracted Session Candidate Profile:\n{profile_json}\n\n"
            f"Accumulated Session Observations:\n{insights_json}\n\n"
            f"Complete Interview Transcript:\n{transcript_block}\n\n"
            f"Remember: mark unavailable details as 'Not assessed', distinguish Demonstrated vs Claimed skills, "
            f"cite verbatim transcript evidence, and never fabricate qualifications or auto-reject."
        )

        contents = [
            types.Content(
                role="user",
                parts=[types.Part.from_text(text=prompt)],
            )
        ]
        report = await self._execute_structured(
            contents=contents,
            system_instruction=RECRUITER_REPORT_SYSTEM_PROMPT,
            schema=GeminiRecruiterReportPayload,
            temperature=0.25,
        )
        if not report.interview_summary.strip() or not report.overall_assessment.strip():
            raise ProviderUpstreamError(
                "Google Gemini returned an incomplete recruiter report."
            )
        return _normalize_report_defaults(report, session.role_title)

    async def _invoke_gemini(
        self,
        session: ConversationSession,
        prompt_text: str,
    ) -> GeminiStructuredResponse:
        contents = self._build_contents(session, prompt_text)
        result = await self._execute_structured(
            contents=contents,
            system_instruction=self._build_system_instruction(session),
            schema=GeminiStructuredResponse,
            temperature=0.65,
        )
        if not result.assistant_reply.strip():
            raise ProviderUpstreamError(
                "Google Gemini returned an empty conversational response."
            )
        return result

    async def _execute_structured(
        self,
        *,
        contents: list[types.Content],
        system_instruction: str,
        schema: type[SchemaT],
        temperature: float,
    ) -> SchemaT:
        client = self._get_client()
        config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            temperature=temperature,
            response_mime_type="application/json",
            response_schema=schema,
        )

        try:
            response = await asyncio.wait_for(
                client.aio.models.generate_content(
                    model=self._settings.gemini_model,
                    contents=contents,
                    config=config,
                ),
                timeout=self._settings.peter_api_timeout_seconds,
            )
        except asyncio.TimeoutError as exc:
            logger.warning(
                "Gemini request timed out after %ss",
                self._settings.peter_api_timeout_seconds,
            )
            raise ProviderTimeoutError(
                "Gemini intelligence request timed out. Please try again."
            ) from exc
        except genai_errors.APIError as exc:
            status = getattr(exc, "code", None) or 502
            err_status = getattr(exc, "status", None) or ""
            raw_msg = str(getattr(exc, "message", "") or exc)
            safe_msg = _sanitize_error_message(raw_msg, self._settings.gemini_api_key)
            logger.warning(
                "Gemini APIError code=%s status=%s message=%s",
                status,
                err_status,
                safe_msg,
            )
            lowered = safe_msg.lower()
            if (
                status in (401, 403)
                or "api_key_invalid" in lowered
                or "api key not valid" in lowered
                or "api key expired" in lowered
            ):
                raise ProviderAuthError(
                    f"Google Gemini rejected the API key: {safe_msg}"
                    if safe_msg
                    else "Google Gemini rejected the API key. Verify GEMINI_API_KEY."
                ) from exc
            if status == 429:
                raise ProviderUpstreamError(
                    "Google Gemini rate limit exceeded. Please wait briefly and try again.",
                    status_code=429,
                    error_code="rate_limit_exceeded",
                ) from exc
            if status == 404:
                raise ProviderUpstreamError(
                    f"Configured Gemini model '{self._settings.gemini_model}' was not found. Check GEMINI_MODEL.",
                    status_code=400,
                    error_code="invalid_model",
                ) from exc
            detail = (
                f"Google Gemini request failed ({status}): {safe_msg}"
                if safe_msg
                else f"Google Gemini request failed ({status})."
            )
            raise ProviderUpstreamError(
                detail,
                status_code=502 if status >= 500 else 400,
            ) from exc
        except Exception as exc:
            logger.warning("Unexpected Gemini failure: %s", type(exc).__name__)
            raise ProviderUpstreamError(
                "Unable to reach Google Gemini service."
            ) from exc

        parsed = getattr(response, "parsed", None)
        if isinstance(parsed, schema):
            return parsed

        raw_text = (getattr(response, "text", None) or "").strip()
        if raw_text:
            try:
                return schema.model_validate(json.loads(raw_text))
            except Exception:
                pass

        raise ProviderUpstreamError(
            "Google Gemini returned an empty or invalid structured response."
        )

    def get_status(self) -> VoiceModuleStatus:
        configured = self._settings.is_gemini_configured
        return VoiceModuleStatus(
            id="gemini_intelligence",
            name="Google Gemini Intelligence",
            readiness=ModuleReadiness.ACTIVE if configured else ModuleReadiness.CONFIG_REQUIRED,
            provider=f"Google Gen AI ({self._settings.gemini_model})",
            description=(
                "Maintains interview context, generates adaptive follow-ups, and produces evidence-based recruiter reports."
                if configured
                else "Set GEMINI_API_KEY in backend/.env to activate Gemini intelligence."
            ),
            phase_target="Phase 2",
        )


def _sanitize_error_message(message: str, api_key: str | None) -> str:
    """Strip any secret key material and truncate upstream error message safely."""
    cleaned = " ".join(message.split()).strip()
    if api_key and api_key.strip():
        cleaned = cleaned.replace(api_key.strip(), "[REDACTED]")
    return cleaned[:300]


def _normalize_report_defaults(
    report: GeminiRecruiterReportPayload,
    default_role: str,
) -> GeminiRecruiterReportPayload:
    """Ensure blank candidate/assessment fields consistently report 'Not assessed'."""
    info = report.candidate_info
    info.candidate_name = info.candidate_name.strip() or "Not assessed"
    info.target_role = info.target_role.strip() or default_role
    info.current_role = info.current_role.strip() or "Not assessed"
    info.years_experience = info.years_experience.strip() or "Not assessed"
    info.availability = info.availability.strip() or "Not assessed"
    report.relevant_experience = report.relevant_experience.strip() or "Not assessed"
    comm = report.communication_assessment
    comm.clarity_and_structure = comm.clarity_and_structure.strip() or "Not assessed"
    comm.responsiveness = comm.responsiveness.strip() or "Not assessed"
    return report
