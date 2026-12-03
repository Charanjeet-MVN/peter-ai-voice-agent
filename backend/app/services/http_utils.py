"""Shared HTTP response helpers for external provider clients."""

import httpx


def extract_http_error_detail(response: httpx.Response) -> str:
    """Safely extract a concise error description without leaking secrets."""
    try:
        body = response.json()
        if isinstance(body, dict):
            return str(
                body.get("message")
                or body.get("detail")
                or body.get("error")
                or response.text[:200]
            )
    except ValueError:
        pass
    return response.text[:200] or "Upstream provider error"

