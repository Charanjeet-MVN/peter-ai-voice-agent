"use client";

import { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  FileText,
  HelpCircle,
  Loader2,
  Maximize2,
  MessageSquareQuote,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { formatRecruiterReportMarkdown } from "@/lib/report-format";
import type { RecommendationTier, RecruiterReport } from "@/types/voice";

interface RecruiterReportPanelProps {
  report: RecruiterReport | null;
  isLoading: boolean;
  error: string | null;
  canGenerate: boolean;
  isExpanded?: boolean;
  onGenerateOrRetry: () => void;
  onExpand?: () => void;
}

const RECOMMENDATION_STYLES: Record<RecommendationTier, string> = {
  "Strong Match":
    "border-emerald-400/45 bg-emerald-500/15 text-emerald-200 shadow-[0_0_20px_rgba(16,185,129,0.18)]",
  "Potential Match":
    "border-cyan-400/45 bg-cyan-500/15 text-cyan-200 shadow-[0_0_20px_rgba(34,211,238,0.16)]",
  "Further Evaluation Needed":
    "border-amber-400/45 bg-amber-500/15 text-amber-200 shadow-[0_0_20px_rgba(251,191,36,0.15)]",
};

const SKILL_BADGE_STYLES: Record<
  "Demonstrated" | "Claimed" | "Not assessed",
  string
> = {
  Demonstrated: "border-emerald-400/35 bg-emerald-500/12 text-emerald-300",
  Claimed: "border-amber-400/35 bg-amber-500/12 text-amber-200",
  "Not assessed": "border-slate-700 bg-slate-800/70 text-slate-400",
};

export function RecruiterReportPanel({
  report,
  isLoading,
  error,
  canGenerate,
  isExpanded = false,
  onGenerateOrRetry,
  onExpand,
}: RecruiterReportPanelProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(formatRecruiterReportMarkdown(report));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleDownload = () => {
    if (!report) return;
    const markdown = formatRecruiterReportMarkdown(report);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `peter-recruiter-report-${report.session_id}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-cyan-400/30 bg-cyan-500/10">
          <Loader2 className="h-5 w-5 animate-spin text-cyan-300" />
        </div>
        <p className="text-sm font-medium text-slate-100">
          Generating Recruiter Report
        </p>
        <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-400">
          Gemini is evaluating the full transcript, distinguishing demonstrated
          skills from claims, and collecting verbatim evidence.
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-rose-400/35 bg-rose-500/10 text-rose-300">
          <AlertCircle className="h-5 w-5" />
        </div>
        <p className="text-sm font-medium text-rose-200">
          Report generation failed
        </p>
        <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-400">
          {error}
        </p>
        {canGenerate && (
          <button
            type="button"
            onClick={onGenerateOrRetry}
            className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-4 py-1.5 text-xs font-medium text-cyan-100 transition-colors hover:bg-cyan-500/25"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry Report</span>
          </button>
        )}
      </div>
    );
  }

  if (!report) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-cyan-500/25 bg-cyan-500/10 text-cyan-300">
          <FileText className="h-5 w-5" />
        </div>
        <p className="text-sm font-medium text-slate-200">
          No Recruiter Report Yet
        </p>
        <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-400">
          {canGenerate
            ? "Click End Interview in the control bar when you are ready to generate the structured recruiter evaluation."
            : "Record or type at least one candidate response, then click End Interview to generate a recruiter report."}
        </p>
        {canGenerate && (
          <button
            type="button"
            onClick={onGenerateOrRetry}
            className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-cyan-400/35 bg-cyan-500/15 px-4 py-1.5 text-xs font-medium text-cyan-100 transition-colors hover:bg-cyan-500/25"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Generate Report Now</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="peter-scroll flex-1 space-y-4 overflow-y-auto px-4 py-4">
      {/* Top Action Bar & Recommendation */}
      <div className="rounded-2xl border border-slate-800/90 bg-slate-900/65 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-medium ${RECOMMENDATION_STYLES[report.recommendation]}`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            {report.recommendation}
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopy()}
              title="Copy report as Markdown"
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-slate-700/80 bg-slate-950/60 px-2.5 py-1 text-[11px] text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-100"
            >
              {copied ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              title="Download report (.md)"
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-slate-700/80 bg-slate-950/60 px-2.5 py-1 text-[11px] text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-100"
            >
              <Download className="h-3 w-3" />
              <span>Download</span>
            </button>
            {!isExpanded && onExpand && (
              <button
                type="button"
                onClick={onExpand}
                title="Expand full report"
                aria-label="Expand full report"
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-slate-700/80 bg-slate-950/60 text-slate-300 transition-colors hover:border-cyan-400/40 hover:text-cyan-100"
              >
                <Maximize2 className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-slate-800/80 bg-slate-950/55 px-2.5 py-2 text-[11px] text-slate-400">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400/80" />
          <span>{report.human_review_notice}</span>
        </div>
      </div>

      {/* Candidate & Role Info */}
      <section className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
        <h3 className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">
          Candidate &amp; Role Information
        </h3>
        <dl className="mt-2.5 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-[11px] text-slate-500">Candidate Name</dt>
            <dd className="font-medium text-slate-100">
              {report.candidate_info.candidate_name}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-slate-500">Target Role</dt>
            <dd className="font-medium text-slate-100">
              {report.candidate_info.target_role}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-slate-500">Current Role</dt>
            <dd className="font-medium text-slate-100">
              {report.candidate_info.current_role}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-slate-500">Experience</dt>
            <dd className="font-medium text-slate-100">
              {report.candidate_info.years_experience}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[11px] text-slate-500">Availability</dt>
            <dd className="font-medium text-slate-100">
              {report.candidate_info.availability}
            </dd>
          </div>
        </dl>
      </section>

      {/* Interview Summary & Overall Assessment */}
      <section className="space-y-3 rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
        <div>
          <h3 className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">
            Interview Summary
          </h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
            {report.interview_summary}
          </p>
        </div>
        <div className="border-t border-slate-800/70 pt-2.5">
          <h3 className="font-mono text-[10px] uppercase tracking-wider text-blue-300">
            Overall Assessment
          </h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
            {report.overall_assessment}
          </p>
        </div>
      </section>

      {/* Technical Skills: Demonstrated vs Claimed */}
      <section className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
        <h3 className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">
          Technical Skills (Demonstrated vs Claimed)
        </h3>
        {report.technical_skills_demonstrated.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">Not assessed</p>
        ) : (
          <div className="mt-2.5 space-y-2">
            {report.technical_skills_demonstrated.map((item, idx) => (
              <div
                key={`${item.skill}-${idx}`}
                className="rounded-xl border border-slate-800/70 bg-slate-950/55 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-100">
                    {item.skill}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider ${SKILL_BADGE_STYLES[item.status]}`}
                  >
                    {item.status}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  {item.evidence}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Relevant Experience */}
      <section className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
        <h3 className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">
          Relevant Experience
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
          {report.relevant_experience}
        </p>
      </section>

      {/* Strengths with Evidence */}
      <section className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
        <h3 className="font-mono text-[10px] uppercase tracking-wider text-emerald-300">
          Strengths &amp; Supporting Evidence
        </h3>
        {report.strengths.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">Not assessed</p>
        ) : (
          <ul className="mt-2.5 space-y-2.5">
            {report.strengths.map((st, idx) => (
              <li
                key={idx}
                className="rounded-xl border border-slate-800/70 bg-slate-950/55 p-2.5 text-xs"
              >
                <div className="flex items-start gap-2 text-slate-100">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="font-medium">{st.observation}</span>
                </div>
                <p className="mt-1 pl-5 text-[11px] italic text-slate-400">
                  Evidence: &ldquo;{st.evidence}&rdquo;
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Areas Requiring Further Assessment */}
      <section className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
        <h3 className="font-mono text-[10px] uppercase tracking-wider text-amber-300">
          Areas Requiring Further Assessment
        </h3>
        {report.areas_requiring_further_assessment.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">None flagged</p>
        ) : (
          <ul className="mt-2 space-y-1.5 text-xs text-slate-200">
            {report.areas_requiring_further_assessment.map((area, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>{area}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Communication Assessment */}
      <section className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
        <h3 className="font-mono text-[10px] uppercase tracking-wider text-sky-300">
          Communication Assessment
        </h3>
        <div className="mt-2 space-y-2 text-xs">
          <div>
            <span className="text-[11px] text-slate-400">
              Clarity &amp; Structure:{" "}
            </span>
            <span className="text-slate-200">
              {report.communication_assessment.clarity_and_structure}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-slate-400">Responsiveness: </span>
            <span className="text-slate-200">
              {report.communication_assessment.responsiveness}
            </span>
          </div>
          {report.communication_assessment.evidence.length > 0 && (
            <div className="space-y-1 pt-1">
              {report.communication_assessment.evidence.map((ev, idx) => (
                <p
                  key={idx}
                  className="rounded-lg bg-slate-950/60 px-2.5 py-1.5 text-[11px] italic text-slate-400"
                >
                  &ldquo;{ev}&rdquo;
                </p>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Question-by-Question Evaluation */}
      <section className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
        <h3 className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">
          Question-by-Question Evaluation
        </h3>
        {report.question_by_question_evaluation.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">Not assessed</p>
        ) : (
          <div className="mt-2.5 space-y-2.5">
            {report.question_by_question_evaluation.map((item, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-800/70 bg-slate-950/55 p-2.5 text-xs"
              >
                <p className="font-medium text-cyan-100">
                  Q{idx + 1}: {item.question}
                </p>
                <p className="mt-1 text-[11px] text-slate-300">
                  <span className="text-slate-500">Summary: </span>
                  {item.candidate_response_summary}
                </p>
                <p className="mt-1 text-[11px] text-slate-300">
                  <span className="text-slate-500">Evaluation: </span>
                  {item.evaluation}
                </p>
                <p className="mt-1 text-[11px] italic text-slate-400">
                  &ldquo;{item.evidence_quote}&rdquo;
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Important Candidate Responses */}
      {report.important_candidate_responses.length > 0 && (
        <section className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
          <h3 className="font-mono text-[10px] uppercase tracking-wider text-blue-300">
            Important Candidate Responses
          </h3>
          <ul className="mt-2 space-y-1.5 text-xs text-slate-300">
            {report.important_candidate_responses.map((resp, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2 rounded-xl bg-slate-950/55 p-2"
              >
                <MessageSquareQuote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-400" />
                <span className="italic">&ldquo;{resp}&rdquo;</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Suggested Follow-Up Questions */}
      <section className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3.5">
        <h3 className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">
          Suggested Recruiter Follow-Up Questions
        </h3>
        {report.suggested_follow_up_questions.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">None</p>
        ) : (
          <ul className="mt-2 space-y-1.5 text-xs text-slate-200">
            {report.suggested_follow_up_questions.map((q, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <HelpCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
                <span>{q}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

