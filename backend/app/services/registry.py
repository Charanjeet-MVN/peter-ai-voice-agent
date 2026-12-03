"""Voice service container aggregating modular Phase 2 AI & Speech services."""

from functools import lru_cache
from app.core.config import Settings, get_settings
from app.models.schemas import VoiceModuleStatus
from app.services.conversation_state import ConversationManager
from app.services.gemini_intelligence import GeminiIntelligenceService
from app.services.speech_recognition import (
    SarvamSpeechRecognitionService,
    SpeechRecognitionService,
)
from app.services.speech_synthesis import (
    SarvamSpeechSynthesisService,
    SpeechSynthesisService,
)


class VoiceServiceRegistry:
    """Holds modular voice and AI service instances for dependency injection."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.speech_recognition: SpeechRecognitionService = SarvamSpeechRecognitionService(
            settings
        )
        self.speech_synthesis: SpeechSynthesisService = SarvamSpeechSynthesisService(
            settings
        )
        self.conversation_manager: ConversationManager = ConversationManager(
            default_language=settings.peter_default_language
        )
        self.gemini_intelligence: GeminiIntelligenceService = GeminiIntelligenceService(
            settings
        )

    def module_statuses(self) -> list[VoiceModuleStatus]:
        """Collect readiness metadata from every voice and AI module."""
        return [
            self.conversation_manager.get_status(),
            self.gemini_intelligence.get_status(),
            self.speech_recognition.get_status(),
            self.speech_synthesis.get_status(),
        ]


@lru_cache
def get_voice_registry() -> VoiceServiceRegistry:
    """Return singleton voice service registry."""
    return VoiceServiceRegistry(get_settings())
