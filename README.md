# PETER — Multi-Provider AI Conversational Voice Agent

**Phase 2: Multi-Provider AI Conversational Engine**

PETER combines a Next.js + TypeScript voice interface with a FastAPI backend integrating:
- **Google Gemini (`google-genai`)** — Conversational recruitment intelligence, context retention, structured candidate profile extraction, and evidence-based insights.
- **Sarvam AI Saaras (`saaras:v3`)** — Microphone speech-to-text recognition.
- **Sarvam AI Bulbul (`bulbul:v3`)** — Natural text-to-speech playback synchronized with the browser `SPEAKING` state.

## Environment Setup

Create `backend/.env` from `backend/.env.example`:

```env
GEMINI_API_KEY=your_google_gemini_api_key
SARVAM_API_KEY=your_sarvam_api_key
GEMINI_MODEL=gemini-2.5-flash
SARVAM_STT_MODEL=saaras:v3
SARVAM_TTS_MODEL=bulbul:v3
SARVAM_TTS_SPEAKER=shubh
PETER_DEFAULT_LANGUAGE=en-IN
```

Never commit `backend/.env` or expose API keys in frontend code.

## Running Locally

### 1. Backend (FastAPI)

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 2. Frontend (Next.js)

```powershell
cd frontend
npm run dev
```

Open `http://localhost:3000`.
