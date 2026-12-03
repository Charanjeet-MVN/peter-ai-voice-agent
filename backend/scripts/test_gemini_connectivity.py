"""Minimal live connectivity test for Google Gemini using PETER backend config."""

import asyncio
import sys
from pathlib import Path

# Ensure backend/app is importable regardless of invocation path
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings
from app.core.exceptions import PeterServiceError
from app.services.conversation_state import ConversationSession
from app.services.gemini_intelligence import GeminiIntelligenceService

TEST_PROMPT = "Introduce yourself as PETER, an AI voice interview assistant."


async def main() -> int:
    get_settings.cache_clear()
    settings = get_settings()

    print(f"Configured model: {settings.gemini_model}")
    print(f"GEMINI_API_KEY configured: {settings.is_gemini_configured}")

    if not settings.is_gemini_configured:
        print("ERROR: GEMINI_API_KEY is missing in backend/.env")
        return 1

    service = GeminiIntelligenceService(settings)
    session = ConversationSession(session_id="gemini-connectivity-check")

    try:
        result = await service.generate_reply(session, TEST_PROMPT)
    except PeterServiceError as exc:
        print(f"FAILED [{exc.status_code} {exc.error_code}]: {exc.message}")
        return 1
    except Exception as exc:
        print(f"FAILED [{type(exc).__name__}]: {exc}")
        return 1

    print("\n--- Generated Gemini Response ---")
    print(result.assistant_reply)
    print("---------------------------------")
    print(f"Follow-up intent: {result.follow_up_intent}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))

