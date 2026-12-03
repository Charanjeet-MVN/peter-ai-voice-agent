"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ClipboardCheck, X } from "lucide-react";
import { AudioWaveform } from "@/components/voice/AudioWaveform";
import {
  ConversationTranscript,
  type PanelTab,
} from "@/components/voice/ConversationTranscript";
import { HeaderStatusBar } from "@/components/voice/HeaderStatusBar";
import { MicrophoneControls } from "@/components/voice/MicrophoneControls";
import { RecruiterReportPanel } from "@/components/voice/RecruiterReportPanel";
import { VoiceOrb } from "@/components/voice/VoiceOrb";
import { VoiceStatePill } from "@/components/voice/VoiceStatePill";
import { useAudioPlayback } from "@/hooks/useAudioPlayback";
import { useBackendHealth } from "@/hooks/useBackendHealth";
import { useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import {
  ApiError,
  generateRecruiterReport,
  resetInterviewSession,
  sendConversationTurn,
  startInterviewSession,
  syncSessionState,
  synthesizeSpeech,
  transcribeAudioBlob,
} from "@/lib/api";
import type {
  CandidateProfile,
  InterviewInsights,
  RecruiterReport,
  TranscriptEntry,
  VoiceState,
} from "@/types/voice";

const EMPTY_PROFILE: CandidateProfile = {
  name: null,
  current_role: null,
  years_experience: null,
  key_skills: [],
  availability: null,
  motivation_summary: null,
};

const EMPTY_INSIGHTS: InterviewInsights = {
  strengths_observed: [],
  areas_to_probe: [],
  evidence_quotes: [],
  recommended_next_topic: null,
};

function formatClockTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function createInitialEntries(): TranscriptEntry[] {
  return [
    {
      id: "init-system",
      role: "system",
      content:
        "PETER AI Voice Agent ready. Click Start Interview for an opening introduction, press Speak to talk via Sarvam & Gemini, or use text fallback below.",
      timestamp: "Ready",
      tag: "System",
    },
  ];
}

function createSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `peter-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `peter-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function PeterStage() {
  const [sessionId, setSessionId] = useState<string>("default");
  const [voiceState, setVoiceState] = useState<VoiceState>("standby");
  const [hasStartedInterview, setHasStartedInterview] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [isTranscriptOpen, setIsTranscriptOpen] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [entries, setEntries] = useState<TranscriptEntry[]>(createInitialEntries);
  const [candidateProfile, setCandidateProfile] =
    useState<CandidateProfile>(EMPTY_PROFILE);
  const [interviewInsights, setInterviewInsights] =
    useState<InterviewInsights>(EMPTY_INSIGHTS);
  const [activeTab, setActiveTab] = useState<PanelTab>("transcript");
  const [recruiterReport, setRecruiterReport] =
    useState<RecruiterReport | null>(null);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [showEndConfirmModal, setShowEndConfirmModal] = useState(false);
  const [showExpandedReport, setShowExpandedReport] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number | null>(null);

  const turnSeqRef = useRef(0);
  const reportInFlightRef = useRef(false);
  const isSubmittingTurnRef = useRef(false);

  useEffect(() => {
    const id = createSessionId();
    const timer = window.setTimeout(() => {
      setSessionId(id);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const isTimedState =
      voiceState === "listening" ||
      voiceState === "uploading" ||
      voiceState === "transcribing" ||
      voiceState === "thinking";
    if (!isTimedState) {
      const clearTimer = window.setTimeout(() => setElapsedSeconds(null), 0);
      return () => window.clearTimeout(clearTimer);
    }

    const startedAt = performance.now();
    const intervalId = window.setInterval(() => {
      setElapsedSeconds((performance.now() - startedAt) / 1000);
    }, 100);
    return () => window.clearInterval(intervalId);
  }, [voiceState]);

  const {
    status: backendStatus,
    health,
    latencyMs,
    error: backendError,
    refresh: refreshBackendHealth,
  } = useBackendHealth(15000);

  const {
    isRecording,
    isRequesting: isMicRequesting,
    micError,
    audioLevel: inputLevel,
    frequencyBands: inputBands,
    startRecording,
    stopRecording,
    cancelRecording,
    clearMicError,
  } = useVoiceRecorder();

  const {
    isPlaying,
    outputLevel,
    outputBands,
    playBase64Audio,
    stopPlayback,
  } = useAudioPlayback(isSpeakerMuted);

  const appendEntry = useCallback(
    (role: TranscriptEntry["role"], content: string, tag?: string) => {
      setEntries((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          role,
          content,
          timestamp: formatClockTime(),
          tag,
        },
      ]);
    },
    []
  );

  const setStateSynced = useCallback(
    (next: VoiceState) => {
      setVoiceState(next);
      if (backendStatus === "connected") {
        void syncSessionState(next, sessionId);
      }
    },
    [backendStatus, sessionId]
  );

  const handlePipelineError = useCallback(
    (err: unknown, fallback: string) => {
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : fallback;
      setErrorBanner(message);
      setStateSynced("error");
      appendEntry("system", message, "Error");
    },
    [appendEntry, setStateSynced]
  );

  const handleGenerateReport = useCallback(
    async (forceRegenerate = false) => {
      if (reportInFlightRef.current) return;
      reportInFlightRef.current = true;
      setShowEndConfirmModal(false);
      setIsGeneratingReport(true);
      setReportError(null);
      setActiveTab("report");
      setIsTranscriptOpen(true);

      if (isRecording) {
        cancelRecording();
      }
      if (isPlaying) {
        stopPlayback(false);
      }

      try {
        const report = await generateRecruiterReport(sessionId, forceRegenerate);
        setRecruiterReport(report);
        setStateSynced("completed");
        appendEntry(
          "system",
          `Recruiter interview report generated (${report.recommendation}).`,
          "Report"
        );
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Failed to generate recruiter interview report.";
        setReportError(msg);
        appendEntry("system", `Report error: ${msg}`, "Report Error");
      } finally {
        reportInFlightRef.current = false;
        setIsGeneratingReport(false);
      }
    },
    [
      appendEntry,
      cancelRecording,
      isPlaying,
      isRecording,
      sessionId,
      setStateSynced,
      stopPlayback,
    ]
  );

  const speakAssistantReply = useCallback(
    async (
      replyText: string,
      seqToken: number,
      completionState: VoiceState,
      shouldAutoReport = false
    ) => {
      if (isSpeakerMuted) {
        setStateSynced(completionState);
        if (shouldAutoReport) {
          void handleGenerateReport(false);
        }
        return;
      }

      try {
        const tts = await synthesizeSpeech({ text: replyText });
        if (turnSeqRef.current !== seqToken) return;

        await playBase64Audio(tts.audio_base64, {
          onPlaybackStart: () => {
            if (turnSeqRef.current === seqToken) {
              setStateSynced("speaking");
            }
          },
          onPlaybackEnd: () => {
            if (turnSeqRef.current === seqToken) {
              setStateSynced(completionState);
              if (shouldAutoReport) {
                void handleGenerateReport(false);
              }
            }
          },
          onPlaybackInterrupted: () => {
            setStateSynced("interrupted");
          },
          onPlaybackError: (msg) => {
            setErrorBanner(msg);
            setStateSynced("error");
            appendEntry("system", msg, "Audio Error");
          },
        });
      } catch (err) {
        if (turnSeqRef.current !== seqToken) return;
        const msg =
          err instanceof Error
            ? err.message
            : "Sarvam speech generation failed.";
        setErrorBanner(msg);
        appendEntry("system", `${msg} (Text response shown above.)`, "TTS Error");
        setStateSynced(completionState);
        if (shouldAutoReport) {
          void handleGenerateReport(false);
        }
      }
    },
    [
      appendEntry,
      handleGenerateReport,
      isSpeakerMuted,
      playBase64Audio,
      setStateSynced,
    ]
  );

  const runGeminiTurn = useCallback(
    async (userText: string, sourceTag: string) => {
      const seqToken = ++turnSeqRef.current;
      setErrorBanner(null);
      setReportError(null);
      setHasStartedInterview(true);
      appendEntry("user", userText, sourceTag);
      setStateSynced("thinking");

      try {
        const turn = await sendConversationTurn({
          sessionId,
          userText,
        });
        if (turnSeqRef.current !== seqToken) return;

        setCandidateProfile(turn.candidate_profile);
        setInterviewInsights(turn.interview_insights);
        appendEntry("assistant", turn.assistant_reply, "Gemini");

        const nextTerminalState: VoiceState = turn.interview_completed
          ? "completed"
          : "standby";
        await speakAssistantReply(
          turn.assistant_reply,
          seqToken,
          nextTerminalState,
          turn.interview_completed
        );
      } catch (err) {
        if (turnSeqRef.current !== seqToken) return;
        handlePipelineError(err, "Gemini conversational turn failed.");
      }
    },
    [
      appendEntry,
      handlePipelineError,
      sessionId,
      setStateSynced,
      speakAssistantReply,
    ]
  );

  const handleStartOrResetInterview = useCallback(async () => {
    const seqToken = ++turnSeqRef.current;
    stopPlayback(false);
    cancelRecording();
    setErrorBanner(null);
    setReportError(null);
    setRecruiterReport(null);
    setShowEndConfirmModal(false);
    setShowExpandedReport(false);
    setActiveTab("transcript");
    clearMicError();

    const nextSessionId = hasStartedInterview ? createSessionId() : sessionId;
    if (hasStartedInterview) {
      setSessionId(nextSessionId);
      setCandidateProfile(EMPTY_PROFILE);
      setInterviewInsights(EMPTY_INSIGHTS);
      setEntries([
        {
          id: `reset-${Date.now()}`,
          role: "system",
          content: "Starting a new recruitment pre-screening session...",
          timestamp: formatClockTime(),
          tag: "Session",
        },
      ]);
      await resetInterviewSession({ sessionId: nextSessionId }).catch(
        () => undefined
      );
    }

    setStateSynced("thinking");
    try {
      const opening = await startInterviewSession({ sessionId: nextSessionId });
      if (turnSeqRef.current !== seqToken) return;

      setHasStartedInterview(true);
      appendEntry("assistant", opening.assistant_reply, "Gemini");
      await speakAssistantReply(opening.assistant_reply, seqToken, "standby");
    } catch (err) {
      if (turnSeqRef.current !== seqToken) return;
      handlePipelineError(err, "Failed to start interview session.");
    }
  }, [
    appendEntry,
    cancelRecording,
    clearMicError,
    handlePipelineError,
    hasStartedInterview,
    sessionId,
    setStateSynced,
    speakAssistantReply,
    stopPlayback,
  ]);

  const handlePrimaryMicAction = useCallback(async () => {
    if (isSubmittingTurnRef.current) return;
    setErrorBanner(null);
    clearMicError();

    if (!isRecording) {
      if (isPlaying) {
        stopPlayback(true);
      }
      const started = await startRecording();
      if (started) {
        setStateSynced("listening");
      } else {
        setStateSynced("error");
      }
      return;
    }

    isSubmittingTurnRef.current = true;
    try {
      const recorded = await stopRecording();
      if (!recorded || recorded.blob.size < 512 || recorded.durationMs < 300) {
        setErrorBanner(
          "Recording was too short or empty. Please hold your turn and speak clearly."
        );
        setStateSynced("standby");
        return;
      }

      const seqToken = ++turnSeqRef.current;
      setStateSynced("uploading");

      const stt = await transcribeAudioBlob({
        audioBlob: recorded.blob,
        sessionId,
        onUploadComplete: () => {
          if (turnSeqRef.current === seqToken) {
            setStateSynced("transcribing");
          }
        },
      });
      if (turnSeqRef.current !== seqToken) return;

      if (stt.is_empty || !stt.transcript.trim()) {
        setErrorBanner(
          "No speech detected in audio. Please speak clearly or use text input below."
        );
        setStateSynced("standby");
        return;
      }

      await runGeminiTurn(stt.transcript, "Sarvam STT");
    } catch (err) {
      handlePipelineError(err, "Sarvam speech recognition failed.");
    } finally {
      isSubmittingTurnRef.current = false;
    }
  }, [
    clearMicError,
    handlePipelineError,
    isPlaying,
    isRecording,
    runGeminiTurn,
    sessionId,
    setStateSynced,
    startRecording,
    stopPlayback,
    stopRecording,
  ]);

  const handleCancelRecording = useCallback(() => {
    cancelRecording();
    setStateSynced("standby");
    appendEntry("system", "Recording discarded.", "Audio");
  }, [appendEntry, cancelRecording, setStateSynced]);

  const handleInterruptPlayback = useCallback(() => {
    turnSeqRef.current += 1;
    stopPlayback(true);
    setStateSynced("interrupted");
    appendEntry("system", "PETER speech playback interrupted by candidate.", "Audio");
  }, [appendEntry, setStateSynced, stopPlayback]);

  const handleToggleSpeaker = useCallback(() => {
    setIsSpeakerMuted((prev) => {
      const next = !prev;
      appendEntry(
        "system",
        next
          ? "Sarvam Bulbul audio output muted."
          : "Sarvam Bulbul audio output unmuted.",
        "Audio"
      );
      return next;
    });
  }, [appendEntry]);

  const handleOrbClick = useCallback(() => {
    if (
      voiceState === "uploading" ||
      voiceState === "transcribing" ||
      voiceState === "thinking"
    ) {
      return;
    }
    if (voiceState === "speaking") {
      handleInterruptPlayback();
      return;
    }
    void handlePrimaryMicAction();
  }, [handleInterruptPlayback, handlePrimaryMicAction, voiceState]);

  const candidateTurnCount = entries.filter((e) => e.role === "user").length;
  const activeError = micError || errorBanner;
  const activeLevel =
    voiceState === "speaking" ? outputLevel : inputLevel;
  const activeBands =
    voiceState === "speaking" ? outputBands : inputBands;
  const isLiveAudio =
    (voiceState === "listening" && isRecording) ||
    (voiceState === "speaking" && isPlaying);
  const isPipelineBusy =
    voiceState === "uploading" ||
    voiceState === "transcribing" ||
    voiceState === "thinking" ||
    voiceState === "listening" ||
    isGeneratingReport;

  return (
    <div className="relative flex min-h-screen flex-col">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.035]"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(148,163,184,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.35) 1px, transparent 1px)",
          backgroundSize: "56px 56px",
        }}
      />

      <HeaderStatusBar
        status={backendStatus}
        health={health}
        latencyMs={latencyMs}
        error={backendError}
        onRefreshHealth={() => void refreshBackendHealth()}
      />

      <main className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 items-stretch gap-6 px-4 pb-6 pt-2 sm:px-8">
        {/* Central Voice Experience Stage */}
        <section
          aria-label="PETER voice interaction stage"
          className="relative flex flex-1 flex-col items-center justify-between gap-6 py-4 sm:py-6"
        >
          <VoiceStatePill
            state={voiceState}
            isMicActive={isRecording}
            elapsedSeconds={elapsedSeconds}
          />

          {activeError && (
            <div className="flex max-w-md items-center gap-2.5 rounded-2xl border border-rose-400/35 bg-rose-950/55 px-3.5 py-2 text-xs text-rose-200 backdrop-blur-md">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span className="flex-1">{activeError}</span>
              <button
                type="button"
                onClick={() => {
                  clearMicError();
                  setErrorBanner(null);
                  if (voiceState === "error") {
                    setStateSynced("standby");
                  }
                }}
                aria-label="Dismiss error"
                className="cursor-pointer rounded-full p-1 text-rose-300/80 hover:bg-rose-900/60 hover:text-rose-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="flex w-full flex-col items-center justify-center gap-6">
            <VoiceOrb
              state={voiceState}
              audioLevel={activeLevel}
              isMicActive={isRecording}
              disabled={
                voiceState === "uploading" ||
                voiceState === "transcribing" ||
                voiceState === "thinking"
              }
              onClick={handleOrbClick}
            />

            <AudioWaveform
              state={voiceState}
              frequencyBands={activeBands}
              isLiveAudio={isLiveAudio}
            />
          </div>

          <MicrophoneControls
            state={voiceState}
            hasStartedInterview={hasStartedInterview}
            canEndInterview={hasStartedInterview || candidateTurnCount > 0}
            isGeneratingReport={isGeneratingReport}
            isMicRequesting={isMicRequesting}
            isSpeakerMuted={isSpeakerMuted}
            isTranscriptOpen={isTranscriptOpen}
            onStartOrResetInterview={() => void handleStartOrResetInterview()}
            onRequestEndInterview={() => setShowEndConfirmModal(true)}
            onPrimaryMicAction={() => void handlePrimaryMicAction()}
            onCancelRecording={handleCancelRecording}
            onInterruptPlayback={handleInterruptPlayback}
            onToggleSpeaker={handleToggleSpeaker}
            onToggleTranscript={() => setIsTranscriptOpen((prev) => !prev)}
          />
        </section>

        {/* Live Transcript, Candidate Insights & Recruiter Report */}
        <ConversationTranscript
          entries={entries}
          candidateProfile={candidateProfile}
          interviewInsights={interviewInsights}
          recruiterReport={recruiterReport}
          isGeneratingReport={isGeneratingReport}
          reportError={reportError}
          canGenerateReport={candidateTurnCount > 0}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onGenerateOrRetryReport={() => void handleGenerateReport(false)}
          onExpandReport={() => setShowExpandedReport(true)}
          isBusy={isPipelineBusy}
          isOpenMobile={isTranscriptOpen}
          onCloseMobile={() => setIsTranscriptOpen(false)}
          onSubmitTextTurn={(text) => void runGeminiTurn(text, "Text Input")}
          onClear={() => setEntries([])}
        />
      </main>

      {/* End Interview Confirmation Modal */}
      {showEndConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="end-interview-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-[#091226] p-6 shadow-[0_24px_70px_rgba(2,6,23,0.9)]">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-emerald-400/30 bg-emerald-500/12 text-emerald-300">
                <ClipboardCheck className="h-5 w-5" />
              </div>
              <div>
                <h2
                  id="end-interview-title"
                  className="font-[family-name:var(--font-display)] text-base font-semibold text-slate-100"
                >
                  End Interview &amp; Generate Report?
                </h2>
                <p className="text-xs text-slate-400">
                  {candidateTurnCount > 0
                    ? `${candidateTurnCount} candidate response${candidateTurnCount === 1 ? "" : "s"} recorded.`
                    : "No candidate responses recorded yet."}
                </p>
              </div>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-slate-300">
              {candidateTurnCount > 0
                ? "PETER will conclude the interview and synthesize an evidence-based Recruiter Report from the full transcript using Google Gemini."
                : "Please record or type at least one candidate response before generating a recruiter report, or continue the interview."}
            </p>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowEndConfirmModal(false)}
                className="cursor-pointer rounded-full border border-slate-700/80 bg-slate-900/70 px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-slate-100"
              >
                Continue Interview
              </button>
              <button
                type="button"
                disabled={candidateTurnCount === 0}
                onClick={() => void handleGenerateReport(false)}
                className="cursor-pointer rounded-full border border-emerald-400/45 bg-emerald-500/20 px-4 py-2 text-xs font-medium text-emerald-100 transition-colors hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Confirm &amp; Generate Report
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Expanded Recruiter Report Modal */}
      {showExpandedReport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Expanded Recruiter Report"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-md"
        >
          <div className="flex h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-800 bg-[#081022] shadow-[0_28px_90px_rgba(2,6,23,0.95)]">
            <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-4">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-base font-semibold text-slate-100">
                  PETER — Recruiter Pre-Screening Report
                </h2>
                <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  Evidence-Grounded Evaluation · Human Review Required
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExpandedReport(false)}
                aria-label="Close expanded report"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-slate-700/70 text-slate-300 transition-colors hover:border-cyan-400/40 hover:text-cyan-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <RecruiterReportPanel
              report={recruiterReport}
              isLoading={isGeneratingReport}
              error={reportError}
              canGenerate={candidateTurnCount > 0}
              isExpanded
              onGenerateOrRetry={() => void handleGenerateReport(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
