"""Typed domain exceptions for PETER backend services."""


class PeterServiceError(Exception):
    """Base exception for PETER service errors."""

    status_code: int = 500
    error_code: str = "service_error"

    def __init__(self, message: str, *, status_code: int | None = None, error_code: str | None = None) -> None:
        super().__init__(message)
        self.message = message
        if status_code is not None:
            self.status_code = status_code
        if error_code is not None:
            self.error_code = error_code


class ProviderConfigError(PeterServiceError):
    """Raised when required provider credentials or configuration are missing."""

    status_code = 503
    error_code = "provider_not_configured"


class ProviderAuthError(PeterServiceError):
    """Raised when an upstream provider rejects API credentials."""

    status_code = 401
    error_code = "provider_authentication_failed"


class ProviderTimeoutError(PeterServiceError):
    """Raised when an upstream provider call times out."""

    status_code = 504
    error_code = "provider_timeout"


class ProviderUpstreamError(PeterServiceError):
    """Raised when an upstream provider returns an error or invalid response."""

    status_code = 502
    error_code = "provider_upstream_error"


class AudioValidationError(PeterServiceError):
    """Raised when uploaded audio is empty, too short, or unsupported."""

    status_code = 400
    error_code = "invalid_audio_input"

