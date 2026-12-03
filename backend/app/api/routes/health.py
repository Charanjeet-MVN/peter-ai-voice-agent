"""Health-check endpoints for PETER backend connectivity and provider readiness."""

from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from app.core.config import Settings, get_settings
from app.models.schemas import HealthResponse
from app.services.registry import VoiceServiceRegistry, get_voice_registry

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
@router.get("/api/health", response_model=HealthResponse)
async def health_check(
    settings: Settings = Depends(get_settings),
    registry: VoiceServiceRegistry = Depends(get_voice_registry),
) -> HealthResponse:
    """Return service health and multi-provider voice infrastructure readiness."""
    return HealthResponse(
        status="ok",
        service=settings.peter_app_name,
        version=settings.peter_app_version,
        phase=settings.peter_phase,
        environment=settings.peter_env,
        ai_connected=settings.is_gemini_configured,
        speech_connected=settings.is_sarvam_configured,
        missing_keys=settings.missing_provider_keys(),
        timestamp=datetime.now(timezone.utc),
        modules=registry.module_statuses(),
    )
