import type { VoiceState } from "@/types/voice";

export interface VoiceStateMeta {
  id: VoiceState;
  label: string;
  headline: string;
  subtitle: string;
  accentHex: string;
  secondaryHex: string;
  badgeClass: string;
  dotClass: string;
}

export const VOICE_STATE_META: Record<VoiceState, VoiceStateMeta> = {
  standby: {
    id: "standby",
    label: "Standby",
    headline: "PETER is ready",
    subtitle: "Start an interview or press Speak to respond",
    accentHex: "#22d3ee",
    secondaryHex: "#3b82f6",
    badgeClass:
      "border-slate-700/70 bg-slate-900/60 text-slate-300 shadow-[0_0_20px_rgba(34,211,238,0.06)]",
    dotClass: "bg-cyan-400/70",
  },
  listening: {
    id: "listening",
    label: "Recording",
    headline: "Recording your response",
    subtitle: "Microphone capture active — click Send Turn when finished",
    accentHex: "#00e5ff",
    secondaryHex: "#0ea5e9",
    badgeClass:
      "border-cyan-400/45 bg-cyan-950/50 text-cyan-200 shadow-[0_0_24px_rgba(34,211,238,0.22)]",
    dotClass: "bg-cyan-300 animate-ping",
  },
  uploading: {
    id: "uploading",
    label: "Uploading",
    headline: "Uploading audio",
    subtitle: "Sending your recorded speech to the transcription pipeline",
    accentHex: "#38bdf8",
    secondaryHex: "#0284c7",
    badgeClass:
      "border-sky-400/40 bg-sky-950/50 text-sky-200 shadow-[0_0_24px_rgba(56,189,248,0.2)]",
    dotClass: "bg-sky-300 animate-pulse",
  },
  transcribing: {
    id: "transcribing",
    label: "Transcribing",
    headline: "Transcribing speech",
    subtitle: "Sarvam Saaras is converting your audio into text",
    accentHex: "#2dd4bf",
    secondaryHex: "#06b6d4",
    badgeClass:
      "border-teal-400/40 bg-teal-950/50 text-teal-200 shadow-[0_0_24px_rgba(45,212,191,0.2)]",
    dotClass: "bg-teal-300 animate-pulse",
  },
  thinking: {
    id: "thinking",
    label: "Thinking",
    headline: "Thinking...",
    subtitle: "Google Gemini is analyzing context and crafting a follow-up",
    accentHex: "#60a5fa",
    secondaryHex: "#818cf8",
    badgeClass:
      "border-blue-400/40 bg-blue-950/50 text-blue-200 shadow-[0_0_24px_rgba(59,130,246,0.24)]",
    dotClass: "bg-blue-400 animate-pulse",
  },
  speaking: {
    id: "speaking",
    label: "Speaking",
    headline: "PETER is speaking",
    subtitle: "Playing generated Sarvam Bulbul speech audio",
    accentHex: "#38bdf8",
    secondaryHex: "#22d3ee",
    badgeClass:
      "border-sky-400/45 bg-sky-950/50 text-sky-100 shadow-[0_0_28px_rgba(56,189,248,0.25)]",
    dotClass: "bg-sky-300 animate-pulse",
  },
  interrupted: {
    id: "interrupted",
    label: "Interrupted",
    headline: "Playback interrupted",
    subtitle: "Audio stopped — press Speak or type your next response",
    accentHex: "#fbbf24",
    secondaryHex: "#f59e0b",
    badgeClass:
      "border-amber-400/40 bg-amber-950/45 text-amber-200 shadow-[0_0_20px_rgba(251,191,36,0.16)]",
    dotClass: "bg-amber-300",
  },
  completed: {
    id: "completed",
    label: "Completed",
    headline: "Pre-screening complete",
    subtitle: "Review the transcript and candidate insights, or start a new session",
    accentHex: "#34d399",
    secondaryHex: "#10b981",
    badgeClass:
      "border-emerald-400/40 bg-emerald-950/45 text-emerald-200 shadow-[0_0_24px_rgba(52,211,153,0.18)]",
    dotClass: "bg-emerald-300",
  },
  error: {
    id: "error",
    label: "Error",
    headline: "Action needed",
    subtitle: "Check the error banner below and retry",
    accentHex: "#fb7185",
    secondaryHex: "#e11d48",
    badgeClass:
      "border-rose-400/45 bg-rose-950/50 text-rose-200 shadow-[0_0_24px_rgba(251,113,133,0.2)]",
    dotClass: "bg-rose-400",
  },
};
