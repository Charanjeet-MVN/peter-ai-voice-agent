"""Application configuration for the PETER backend."""

from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed environment settings for PETER FastAPI service."""

    peter_env: str = "development"
    peter_app_name: str = "PETER Voice Intelligence API"
    peter_app_version: str = "0.2.0-phase2"
    peter_phase: str = "phase-2"
    peter_host: str = "127.0.0.1"
    peter_port: int = 8000
    peter_cors_origins: list[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]

    # AI & Speech provider keys (never expose to frontend or logs)
    gemini_api_key: str | None = None
    sarvam_api_key: str | None = None

    # Provider models & multilingual-ready defaults
    gemini_model: str = "gemini-3.5-flash-lite"
    sarvam_stt_model: str = "saaras:v3"
    sarvam_tts_model: str = "bulbul:v3"
    sarvam_tts_speaker: str = "shubh"
    peter_default_language: str = "en-IN"
    peter_api_timeout_seconds: float = 30.0
    sarvam_stt_concurrency: int = 2
    peter_system_prompt: str | None = None

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def is_gemini_configured(self) -> bool:
        return bool(self.gemini_api_key and self.gemini_api_key.strip())

    @property
    def is_sarvam_configured(self) -> bool:
        return bool(self.sarvam_api_key and self.sarvam_api_key.strip())

    def missing_provider_keys(self) -> list[str]:
        missing: list[str] = []
        if not self.is_gemini_configured:
            missing.append("GEMINI_API_KEY")
        if not self.is_sarvam_configured:
            missing.append("SARVAM_API_KEY")
        return missing


@lru_cache
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
