"use client";

import {
  ClipboardCheck,
  Loader2,
  MessageSquare,
  Mic,
  Play,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { VoiceState } from "@/types/voice";

interface MicrophoneControlsProps {
  state: VoiceState;
  hasStartedInterview: boolean;
  canEndInterview: boolean;
  isGeneratingReport: boolean;
  isMicRequesting: boolean;
  isSpeakerMuted: boolean;
  isTranscriptOpen: boolean;
  onStartOrResetInterview: () => void;
  onRequestEndInterview: () => void;
  onPrimaryMicAction: () => void;
  onCancelRecording: () => void;
  onInterruptPlayback: () => void;
  onToggleSpeaker: () => void;
  onToggleTranscript: () => void;
}

export function MicrophoneControls({
  state,
  hasStartedInterview,
  canEndInterview,
  isGeneratingReport,
  isMicRequesting,
  isSpeakerMuted,
  isTranscriptOpen,
  onStartOrResetInterview,
  onRequestEndInterview,
  onPrimaryMicAction,
  onCancelRecording,
  onInterruptPlayback,
  onToggleSpeaker,
  onToggleTranscript,
}: MicrophoneControlsProps) {
  const isBusyProcessing =
    state === "uploading" ||
    state === "transcribing" ||
    state === "thinking" ||
    isGeneratingReport;
  const isListening = state === "listening";
  const isSpeaking = state === "speaking";

  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-3">
      <div className="flex flex-wrap items-center justify-center gap-2.5 rounded-full border border-slate-800/80 bg-[#091124]/85 px-3.5 py-2 shadow-[0_12px_40px_rgba(2,6,23,0.75)] backdrop-blur-xl">
        {/* Speaker Mute Toggle */}
        <button
          type="button"
          onClick={onToggleSpeaker}
          title={
            isSpeakerMuted
              ? "Unmute Sarvam Bulbul speech output"
              : "Mute Sarvam Bulbul speech output"
          }
          aria-label={isSpeakerMuted ? "Unmute speech" : "Mute speech"}
          className={`flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border transition-all duration-200 ${
            isSpeakerMuted
              ? "border-slate-700/70 bg-slate-900/70 text-slate-400 hover:border-slate-600 hover:text-slate-200"
              : "border-cyan-500/30 bg-cyan-950/40 text-cyan-300 hover:border-cyan-400/50 hover:bg-cyan-950/60"
          }`}
        >
          {isSpeakerMuted ? (
            <VolumeX className="h-4 w-4" />
          ) : (
            <Volume2 className="h-4 w-4" />
          )}
        </button>

        {/* Primary Action Button */}
        {isSpeaking ? (
          <button
            type="button"
            onClick={onInterruptPlayback}
            aria-label="Interrupt speaking"
            className="flex h-12 cursor-pointer items-center gap-2.5 rounded-full border border-amber-400/45 bg-amber-500/15 px-5 font-medium text-amber-100 shadow-[0_0_24px_rgba(251,191,36,0.2)] transition-all duration-200 hover:bg-amber-500/25 active:scale-[0.97]"
          >
            <Square className="h-4 w-4 fill-amber-300 text-amber-300" />
            <span className="text-sm tracking-tight">Interrupt</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onPrimaryMicAction}
            disabled={isMicRequesting || isBusyProcessing}
            aria-label={
              isListening ? "Stop recording and send turn" : "Speak into microphone"
            }
            className={`relative flex h-12 cursor-pointer items-center gap-2.5 rounded-full px-5 font-medium transition-all duration-300 active:scale-[0.97] disabled:cursor-wait disabled:opacity-65 ${
              isListening
                ? "border border-cyan-300/65 bg-gradient-to-r from-cyan-500/30 to-blue-500/30 text-cyan-50 shadow-[0_0_28px_rgba(34,211,238,0.35)]"
                : "border border-cyan-400/35 bg-cyan-500/12 text-cyan-100 hover:border-cyan-300/55 hover:bg-cyan-500/22 hover:shadow-[0_0_20px_rgba(34,211,238,0.2)]"
            }`}
          >
            {isMicRequesting || isBusyProcessing ? (
              <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
            ) : isListening ? (
              <Square className="h-3.5 w-3.5 fill-cyan-200 text-cyan-200" />
            ) : (
              <Mic className="h-4 w-4 text-cyan-300" />
            )}
            <span className="text-sm tracking-tight">
              {isMicRequesting
                ? "Requesting Mic..."
                : state === "uploading"
                  ? "Uploading..."
                  : state === "transcribing"
                    ? "Transcribing..."
                    : state === "thinking"
                      ? "Thinking..."
                      : isListening
                        ? "Send Turn"
                        : "Speak"}
            </span>
          </button>
        )}

        {/* Cancel active recording */}
        {isListening && (
          <button
            type="button"
            onClick={onCancelRecording}
            title="Discard recording"
            aria-label="Discard recording"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-slate-700/70 bg-slate-900/75 text-slate-300 transition-colors hover:border-rose-400/40 hover:text-rose-200"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        {/* Start or Reset Interview */}
        <button
          type="button"
          onClick={onStartOrResetInterview}
          disabled={isBusyProcessing}
          className="flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-slate-700/70 bg-slate-900/70 px-3.5 text-xs font-medium text-slate-200 transition-all duration-200 hover:border-cyan-400/40 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {hasStartedInterview ? (
            <>
              <RotateCcw className="h-3.5 w-3.5 text-cyan-300/80" />
              <span>New Interview</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 text-cyan-300" />
              <span>Start Interview</span>
            </>
          )}
        </button>

        {/* End Interview & Generate Report */}
        {canEndInterview && (
          <button
            type="button"
            onClick={onRequestEndInterview}
            disabled={isBusyProcessing}
            className="flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-3.5 text-xs font-medium text-emerald-100 transition-all duration-200 hover:border-emerald-300/55 hover:bg-emerald-500/22 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ClipboardCheck className="h-3.5 w-3.5 text-emerald-300" />
            <span>{isGeneratingReport ? "Generating..." : "End Interview"}</span>
          </button>
        )}

        {/* Mobile Transcript Drawer Toggle */}
        <button
          type="button"
          onClick={onToggleTranscript}
          aria-label="Toggle live conversation transcript"
          className={`flex h-10 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-all duration-200 lg:hidden ${
            isTranscriptOpen
              ? "border-cyan-400/45 bg-cyan-950/50 text-cyan-200"
              : "border-slate-700/70 bg-slate-900/70 text-slate-300 hover:border-slate-600"
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>Transcript</span>
        </button>
      </div>
    </div>
  );
}
