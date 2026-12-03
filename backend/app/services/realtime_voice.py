"""Modular real-time voice & Google Gemini integration interface."""

from abc import ABC, abstractmethod
from app.models.schemas import ModuleReadiness, VoiceModuleStatus


class RealtimeVoiceGateway(ABC):
    """Abstract gateway for bidirectional real-time voice + LLM streaming."""

    @abstractmethod
    async def connect(self, session_id: str) -> None:
        """Open a real-time conversational session."""

    @abstractmethod
    async def disconnect(self, session_id: str) -> None:
        """Close an active conversational session."""

    @abstractmethod
    def get_status(self) -> VoiceModuleStatus:
        """Return readiness metadata for this module."""


class GeminiRealtimePlaceholder(RealtimeVoiceGateway):
    """Phase 1 placeholder reserved for Google Gemini API integration in Phase 2."""

    async def connect(self, session_id: str) -> None:
        raise NotImplementedError(
            "Google Gemini real-time integration will be implemented in Phase 2."
        )

    async def disconnect(self, session_id: str) -> None:
        return None

    def get_status(self) -> VoiceModuleStatus:
        return VoiceModuleStatus(
            id="realtime_voice",
            name="Gemini Real-Time Voice Core",
            readiness=ModuleReadiness.PHASE_2,
            provider="Google Gemini API (Planned)",
            description="Reserved bidirectional voice & reasoning adapter for Phase 2.",
            phase_target="Phase 2",
        )

