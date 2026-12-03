"""FastAPI entrypoint for PETER Voice Intelligence backend."""

from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.api.routes.health import router as health_router
from app.api.routes.voice import router as voice_router
from app.core.config import get_settings
from app.core.exceptions import PeterServiceError
from app.services.registry import get_voice_registry

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    registry = get_voice_registry()
    close_fn = getattr(registry.speech_recognition, "close", None)
    if callable(close_fn):
        await close_fn()


def create_app() -> FastAPI:
    """Construct and configure the FastAPI application."""
    settings = get_settings()

    application = FastAPI(
        title=settings.peter_app_name,
        version=settings.peter_app_version,
        description=(
            "Multi-provider AI Voice Agent backend for PETER "
            "(Google Gemini Intelligence + Sarvam Saaras STT + Sarvam Bulbul TTS)."
        ),
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.peter_cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.exception_handler(PeterServiceError)
    async def peter_service_exception_handler(
        _request: Request, exc: PeterServiceError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": exc.error_code,
                "detail": exc.message,
            },
        )

    application.include_router(health_router)
    application.include_router(voice_router)

    return application


app = create_app()
