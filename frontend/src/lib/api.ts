import type {
  BackendHealth,
  RecruiterReport,
  SessionStartResponse,
  SessionStateSnapshot,
  SynthesizeResponse,
  TranscribeResponse,
  TurnResponse,
  VoiceCapabilities,
  VoiceState,
} from "@/types/voice";

function normalizeBaseUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  // Strip trailing slashes and an accidental trailing /api to prevent /api/api/...
  return trimmed.replace(/\/+$/, "").replace(/\/api$/i, "");
}

export const API_BASE_URL: string | null = normalizeBaseUrl(
  process.env.NEXT_PUBLIC_API_BASE_URL
);

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = "api_error") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function requireApiBaseUrl(): string {
  if (!API_BASE_URL) {
    throw new ApiError(
      "Backend API URL is not configured. Set NEXT_PUBLIC_API_BASE_URL in your environment.",
      0,
      "missing_api_base_url"
    );
  }
  return API_BASE_URL;
}

export function buildApiUrl(path: string): string {
  const base = requireApiBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as {
      detail?: string;
      error?: string;
      message?: string;
    };
    const msg =
      body.detail ||
      body.message ||
      `Request failed with status ${response.status}`;
    return new ApiError(msg, response.status, body.error || "api_error");
  } catch {
    return new ApiError(
      `Request failed with status ${response.status}`,
      response.status
    );
  }
}

export async function fetchBackendHealth(signal?: AbortSignal): Promise<{
  health: BackendHealth;
  latencyMs: number;
}> {
  const startedAt = performance.now();
  const response = await fetch(buildApiUrl("/api/health"), {
    method: "GET",
    cache: "no-store",
    signal,
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const health = (await response.json()) as BackendHealth;
  const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
  return { health, latencyMs };
}

export async function fetchVoiceCapabilities(
  signal?: AbortSignal
): Promise<VoiceCapabilities> {
  const response = await fetch(buildApiUrl("/api/voice/capabilities"), {
    method: "GET",
    cache: "no-store",
    signal,
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as VoiceCapabilities;
}

export async function startInterviewSession(params: {
  sessionId?: string;
  roleTitle?: string;
  languageCode?: string;
}): Promise<SessionStartResponse> {
  const response = await fetch(buildApiUrl("/api/voice/session/start"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      session_id: params.sessionId,
      role_title: params.roleTitle,
      language_code: params.languageCode,
    }),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as SessionStartResponse;
}

export async function resetInterviewSession(params: {
  sessionId?: string;
  roleTitle?: string;
  languageCode?: string;
}): Promise<SessionStateSnapshot> {
  const response = await fetch(buildApiUrl("/api/voice/session/reset"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      session_id: params.sessionId,
      role_title: params.roleTitle,
      language_code: params.languageCode,
    }),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as SessionStateSnapshot;
}

export async function transcribeAudioBlob(params: {
  audioBlob: Blob;
  filename?: string;
  sessionId?: string;
  languageCode?: string;
  onUploadComplete?: () => void;
}): Promise<TranscribeResponse> {
  const endpointUrl = buildApiUrl("/api/voice/transcribe");
  const formData = new FormData();
  const ext = params.audioBlob.type.includes("mp4")
    ? "m4a"
    : params.audioBlob.type.includes("ogg")
      ? "ogg"
      : params.audioBlob.type.includes("wav")
        ? "wav"
        : "webm";
  formData.append(
    "audio",
    params.audioBlob,
    params.filename || `candidate-speech.${ext}`
  );
  if (params.sessionId) {
    formData.append("session_id", params.sessionId);
  }
  if (params.languageCode) {
    formData.append("language_code", params.languageCode);
  }

  return await new Promise<TranscribeResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", endpointUrl, true);

    xhr.upload.onload = () => {
      params.onUploadComplete?.();
    };

    xhr.onerror = () => {
      reject(new ApiError("Network error while uploading audio.", 0, "network_error"));
    };

    xhr.ontimeout = () => {
      reject(new ApiError("Audio transcription request timed out.", 504, "timeout"));
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as TranscribeResponse);
        } catch {
          reject(new ApiError("Invalid transcription response payload.", 502));
        }
        return;
      }

      try {
        const body = JSON.parse(xhr.responseText) as {
          detail?: string;
          error?: string;
          message?: string;
        };
        reject(
          new ApiError(
            body.detail || body.message || `Transcription failed (${xhr.status})`,
            xhr.status,
            body.error || "api_error"
          )
        );
      } catch {
        reject(new ApiError(`Transcription failed (${xhr.status})`, xhr.status));
      }
    };

    xhr.send(formData);
  });
}

export async function sendConversationTurn(params: {
  sessionId: string;
  userText: string;
  languageCode?: string;
}): Promise<TurnResponse> {
  const response = await fetch(buildApiUrl("/api/voice/turn"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      session_id: params.sessionId,
      user_text: params.userText,
      language_code: params.languageCode,
    }),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as TurnResponse;
}

export async function synthesizeSpeech(params: {
  text: string;
  languageCode?: string;
  speaker?: string;
}): Promise<SynthesizeResponse> {
  const response = await fetch(buildApiUrl("/api/voice/synthesize"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: params.text,
      language_code: params.languageCode,
      speaker: params.speaker,
    }),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as SynthesizeResponse;
}

export async function syncSessionState(
  state: VoiceState,
  sessionId?: string
): Promise<SessionStateSnapshot | null> {
  if (!API_BASE_URL) return null;
  try {
    const response = await fetch(buildApiUrl("/api/voice/session/state"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state, session_id: sessionId }),
    });
    if (!response.ok) return null;
    return (await response.json()) as SessionStateSnapshot;
  } catch {
    return null;
  }
}

export async function generateRecruiterReport(
  sessionId: string,
  forceRegenerate = false
): Promise<RecruiterReport> {
  const response = await fetch(
    buildApiUrl(`/api/voice/session/${encodeURIComponent(sessionId)}/report`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force_regenerate: forceRegenerate }),
    }
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as RecruiterReport;
}
