"use client";

import {
  AlertTriangle,
  AudioLines,
  CheckCircle2,
  Cpu,
  FileAudio,
  Mic,
  PauseCircle,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { VOICE_STATE_META } from "@/lib/voice-states";
import type { VoiceState } from "@/types/voice";

interface VoiceStatePillProps {
  state: VoiceState;
  isMicActive?: boolean;
  elapsedSeconds?: number | null;
}

const STATE_ICONS: Record<VoiceState, React.ReactNode> = {
  standby: <Sparkles className="h-3.5 w-3.5 text-cyan-300/80" />,
  listening: <Mic className="h-3.5 w-3.5 text-cyan-300" />,
  uploading: <UploadCloud className="h-3.5 w-3.5 text-sky-300 animate-pulse" />,
  transcribing: <FileAudio className="h-3.5 w-3.5 text-teal-300 animate-pulse" />,
  thinking: <Cpu className="h-3.5 w-3.5 text-blue-300 animate-pulse" />,
  speaking: <AudioLines className="h-3.5 w-3.5 text-sky-300" />,
  interrupted: <PauseCircle className="h-3.5 w-3.5 text-amber-300" />,
  completed: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />,
  error: <AlertTriangle className="h-3.5 w-3.5 text-rose-300" />,
};

export function VoiceStatePill({
  state,
  isMicActive = false,
  elapsedSeconds = null,
}: VoiceStatePillProps) {
  const meta = VOICE_STATE_META[state];
  const showTimer =
    elapsedSeconds !== null &&
    (state === "listening" ||
      state === "uploading" ||
      state === "transcribing" ||
      state === "thinking");

  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <div
        className={`inline-flex items-center gap-2.5 rounded-full border px-4 py-1.5 backdrop-blur-md transition-all duration-300 ${meta.badgeClass}`}
      >
        <span className="relative flex h-2 w-2 items-center justify-center">
          <span
            className={`absolute inline-flex h-full w-full rounded-full ${meta.dotClass}`}
          />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-current" />
        </span>
        {STATE_ICONS[state]}
        <span className="font-mono text-[11px] font-medium uppercase tracking-[0.2em]">
          {meta.label}
        </span>
        {isMicActive && state === "listening" && (
          <span className="rounded-full bg-cyan-400/15 px-2 py-0.5 font-mono text-[10px] tracking-wider text-cyan-200">
            MIC LIVE
          </span>
        )}
        {showTimer && (
          <span className="rounded-full bg-slate-900/70 px-2 py-0.5 font-mono text-[10px] tabular-nums text-slate-200">
            {elapsedSeconds.toFixed(1)}s
          </span>
        )}
      </div>

      <div className="space-y-0.5">
        <h1 className="font-[family-name:var(--font-display)] text-lg font-medium tracking-tight text-slate-100 sm:text-xl">
          {meta.headline}
        </h1>
        <p className="text-xs text-slate-400/90 sm:text-[13px]">
          {meta.subtitle}
        </p>
      </div>
    </div>
  );
}
