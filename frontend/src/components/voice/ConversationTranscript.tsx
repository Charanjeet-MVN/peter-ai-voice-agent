"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Briefcase,
  CheckCircle2,
  Info,
  Quote,
  Sparkles,
  Trash2,
  User,
  X,
} from "lucide-react";
import { RecruiterReportPanel } from "@/components/voice/RecruiterReportPanel";
import type {
  CandidateProfile,
  InterviewInsights,
  RecruiterReport,
  TranscriptEntry,
} from "@/types/voice";

export type PanelTab = "transcript" | "insights" | "report";

interface ConversationTranscriptProps {
  entries: TranscriptEntry[];
  candidateProfile: CandidateProfile;
  interviewInsights: InterviewInsights;
  recruiterReport: RecruiterReport | null;
  isGeneratingReport: boolean;
  reportError: string | null;
  canGenerateReport: boolean;
  activeTab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  onGenerateOrRetryReport: () => void;
  onExpandReport: () => void;
  isBusy: boolean;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  onSubmitTextTurn: (text: string) => void;
  onClear: () => void;
}

export function ConversationTranscript({
  entries,
  candidateProfile,
  interviewInsights,
  recruiterReport,
  isGeneratingReport,
  reportError,
  canGenerateReport,
  activeTab,
  onTabChange,
  onGenerateOrRetryReport,
  onExpandReport,
  isBusy,
  isOpenMobile,
  onCloseMobile,
  onSubmitTextTurn,
  onClear,
}: ConversationTranscriptProps) {
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeTab === "transcript" && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries, activeTab]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isBusy) return;
    onSubmitTextTurn(trimmed);
    setDraft("");
  };

  const hasProfileData = Boolean(
    candidateProfile.name ||
      candidateProfile.current_role ||
      candidateProfile.years_experience ||
      candidateProfile.key_skills.length > 0 ||
      candidateProfile.availability ||
      candidateProfile.motivation_summary ||
      interviewInsights.strengths_observed.length > 0 ||
      interviewInsights.evidence_quotes.length > 0
  );

  return (
    <aside
      aria-label="Live conversation transcript and insights"
      className={`${
        isOpenMobile
          ? "fixed inset-x-3 bottom-3 top-20 z-40 flex"
          : "hidden lg:flex"
      } h-full max-h-[calc(100vh-7.5rem)] w-auto flex-col overflow-hidden rounded-3xl border border-slate-800/80 bg-[#080f20]/85 shadow-[0_20px_60px_rgba(2,6,23,0.75)] backdrop-blur-2xl lg:w-[400px] xl:w-[430px]`}
    >
      {/* Header & Tabs */}
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3.5">
        <div className="flex items-center gap-1 rounded-full border border-slate-800/90 bg-slate-950/60 p-1">
          <button
            type="button"
            onClick={() => onTabChange("transcript")}
            className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-all ${
              activeTab === "transcript"
                ? "bg-cyan-500/20 text-cyan-100 shadow-[inset_0_0_0_1px_rgba(34,211,238,0.35)]"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Transcript
          </button>
          <button
            type="button"
            onClick={() => onTabChange("insights")}
            className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all ${
              activeTab === "insights"
                ? "bg-blue-500/20 text-blue-100 shadow-[inset_0_0_0_1px_rgba(96,165,250,0.35)]"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <span>Insights</span>
            {hasProfileData && (
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onTabChange("report")}
            className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all ${
              activeTab === "report"
                ? "bg-emerald-500/20 text-emerald-100 shadow-[inset_0_0_0_1px_rgba(52,211,153,0.4)]"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <span>Report</span>
            {recruiterReport && (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="rounded-full border border-slate-700/70 bg-slate-900/70 px-2 py-0.5 font-mono text-[10px] text-slate-400">
            {entries.length}
          </span>
          <button
            type="button"
            onClick={onClear}
            title="Clear transcript view"
            aria-label="Clear transcript view"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-800/70 hover:text-slate-200"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close transcript"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-800/70 hover:text-slate-200 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {activeTab === "transcript" ? (
        <>
          <div
            ref={scrollRef}
            className="peter-scroll flex-1 space-y-3.5 overflow-y-auto px-4 py-4"
          >
            {entries.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-cyan-500/25 bg-cyan-500/10 text-cyan-300">
                  <Sparkles className="h-4 w-4" />
                </div>
                <p className="text-sm font-medium text-slate-300">
                  Ready for conversation
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Click Start Interview, press Speak, or type a response below
                  to begin with Gemini and Sarvam AI.
                </p>
              </div>
            ) : (
              entries.map((entry) => {
                if (entry.role === "system") {
                  return (
                    <div
                      key={entry.id}
                      className="flex items-start gap-2 rounded-2xl border border-slate-800/70 bg-slate-900/45 px-3.5 py-2.5 text-xs text-slate-400"
                    >
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400/75" />
                      <div className="min-w-0 flex-1">
                        <p className="leading-relaxed text-slate-300/90">
                          {entry.content}
                        </p>
                        <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-slate-500">
                          <span>{entry.timestamp}</span>
                          {entry.tag && (
                            <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-slate-400">
                              {entry.tag}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }

                const isUser = entry.role === "user";
                return (
                  <div
                    key={entry.id}
                    className={`flex flex-col gap-1 ${
                      isUser ? "items-end" : "items-start"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 px-1">
                      {!isUser && (
                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-cyan-500/15 text-cyan-300">
                          <Sparkles className="h-2.5 w-2.5" />
                        </span>
                      )}
                      <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                        {isUser ? "Candidate" : "PETER"}
                      </span>
                      {entry.tag && (
                        <span className="rounded-full border border-cyan-500/20 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-cyan-300/80">
                          {entry.tag}
                        </span>
                      )}
                      <span className="font-mono text-[10px] text-slate-600">
                        {entry.timestamp}
                      </span>
                      {isUser && (
                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-blue-500/15 text-blue-300">
                          <User className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </div>

                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                        isUser
                          ? "rounded-tr-sm border border-blue-500/25 bg-blue-950/45 text-slate-100"
                          : "rounded-tl-sm border border-cyan-500/20 bg-slate-900/75 text-slate-100 shadow-[0_0_20px_rgba(34,211,238,0.05)]"
                      }`}
                    >
                      {entry.content}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Text-Input Fallback Composer */}
          <form
            onSubmit={handleSubmit}
            className="border-t border-slate-800/80 bg-slate-950/55 p-3"
          >
            <div className="flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 px-3 py-1.5 focus-within:border-cyan-400/45">
              <input
                type="text"
                value={draft}
                disabled={isBusy}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Type response (text fallback)..."
                aria-label="Type candidate response"
                className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-50 sm:text-[13px]"
              />
              <button
                type="submit"
                disabled={!draft.trim() || isBusy}
                aria-label="Send text response"
                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-200 transition-all hover:bg-cyan-400/30 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </>
      ) : activeTab === "insights" ? (
        <div className="peter-scroll flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {!hasProfileData ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-blue-500/25 bg-blue-500/10 text-blue-300">
                <Briefcase className="h-4 w-4" />
              </div>
              <p className="text-sm font-medium text-slate-300">
                No candidate data yet
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                PETER extracts structured candidate details and evidence-backed
                observations strictly from what the candidate shares.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
                <h3 className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">
                  Structured Candidate Profile
                </h3>
                <dl className="mt-2.5 space-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Name</dt>
                    <dd className="text-right font-medium text-slate-100">
                      {candidateProfile.name || "Not stated"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Current Role</dt>
                    <dd className="text-right font-medium text-slate-100">
                      {candidateProfile.current_role || "Not stated"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Experience</dt>
                    <dd className="text-right font-medium text-slate-100">
                      {candidateProfile.years_experience || "Not stated"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Availability</dt>
                    <dd className="text-right font-medium text-slate-100">
                      {candidateProfile.availability || "Not stated"}
                    </dd>
                  </div>
                </dl>

                {candidateProfile.key_skills.length > 0 && (
                  <div className="mt-3 border-t border-slate-800/70 pt-2.5">
                    <p className="mb-1.5 text-[11px] text-slate-400">
                      Mentioned Skills
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {candidateProfile.key_skills.map((skill) => (
                        <span
                          key={skill}
                          className="rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2 py-0.5 text-[11px] text-cyan-200"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {interviewInsights.strengths_observed.length > 0 && (
                <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
                  <h3 className="font-mono text-[10px] uppercase tracking-wider text-emerald-300">
                    Evidence-Based Observations
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-xs text-slate-200">
                    {interviewInsights.strengths_observed.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {interviewInsights.evidence_quotes.length > 0 && (
                <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
                  <h3 className="font-mono text-[10px] uppercase tracking-wider text-blue-300">
                    Candidate Evidence Quotes
                  </h3>
                  <ul className="mt-2 space-y-2 text-xs text-slate-300">
                    {interviewInsights.evidence_quotes.map((quote, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 rounded-xl bg-slate-950/50 p-2"
                      >
                        <Quote className="mt-0.5 h-3 w-3 shrink-0 text-blue-400" />
                        <span className="italic">&ldquo;{quote}&rdquo;</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <RecruiterReportPanel
          report={recruiterReport}
          isLoading={isGeneratingReport}
          error={reportError}
          canGenerate={canGenerateReport}
          onGenerateOrRetry={onGenerateOrRetryReport}
          onExpand={onExpandReport}
        />
      )}
    </aside>
  );
}
