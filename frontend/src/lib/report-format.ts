import type { RecruiterReport } from "@/types/voice";

export function formatRecruiterReportMarkdown(report: RecruiterReport): string {
  const lines: string[] = [];

  lines.push("# PETER — Pre-Screening Recruiter Report");
  lines.push("");
  lines.push(`- **Recommendation:** ${report.recommendation}`);
  lines.push(`- **Session ID:** \`${report.session_id}\``);
  lines.push(`- **Generated At:** ${new Date(report.generated_at).toLocaleString()}`);
  lines.push(`- **Model:** ${report.model}`);
  lines.push(`- **Turns:** ${report.turn_count} (${report.candidate_turn_count} candidate responses)`);
  lines.push("");
  lines.push(`> ${report.human_review_notice}`);
  lines.push("");

  lines.push("## Candidate & Role Information");
  lines.push(`- **Candidate Name:** ${report.candidate_info.candidate_name}`);
  lines.push(`- **Target Role:** ${report.candidate_info.target_role}`);
  lines.push(`- **Current Role:** ${report.candidate_info.current_role}`);
  lines.push(`- **Experience:** ${report.candidate_info.years_experience}`);
  lines.push(`- **Availability:** ${report.candidate_info.availability}`);
  lines.push("");

  lines.push("## Interview Summary");
  lines.push(report.interview_summary);
  lines.push("");

  lines.push("## Overall Assessment");
  lines.push(report.overall_assessment);
  lines.push("");

  lines.push("## Technical Skills");
  if (report.technical_skills_demonstrated.length === 0) {
    lines.push("- Not assessed");
  } else {
    for (const s of report.technical_skills_demonstrated) {
      lines.push(`- **${s.skill}** (${s.status}): ${s.evidence}`);
    }
  }
  lines.push("");

  lines.push("## Relevant Experience");
  lines.push(report.relevant_experience);
  lines.push("");

  lines.push("## Strengths (Evidence-Backed)");
  if (report.strengths.length === 0) {
    lines.push("- Not assessed");
  } else {
    for (const st of report.strengths) {
      lines.push(`- **${st.observation}** — Evidence: "${st.evidence}"`);
    }
  }
  lines.push("");

  lines.push("## Areas Requiring Further Assessment");
  if (report.areas_requiring_further_assessment.length === 0) {
    lines.push("- None flagged");
  } else {
    for (const area of report.areas_requiring_further_assessment) {
      lines.push(`- ${area}`);
    }
  }
  lines.push("");

  lines.push("## Communication Assessment");
  lines.push(
    `- **Clarity & Structure:** ${report.communication_assessment.clarity_and_structure}`
  );
  lines.push(
    `- **Responsiveness:** ${report.communication_assessment.responsiveness}`
  );
  if (report.communication_assessment.evidence.length > 0) {
    for (const ev of report.communication_assessment.evidence) {
      lines.push(`  - Evidence: "${ev}"`);
    }
  }
  lines.push("");

  lines.push("## Question-by-Question Evaluation");
  if (report.question_by_question_evaluation.length === 0) {
    lines.push("- Not assessed");
  } else {
    report.question_by_question_evaluation.forEach((item, idx) => {
      lines.push(`### ${idx + 1}. ${item.question}`);
      lines.push(`- **Response Summary:** ${item.candidate_response_summary}`);
      lines.push(`- **Evaluation:** ${item.evaluation}`);
      lines.push(`- **Evidence Quote:** "${item.evidence_quote}"`);
      lines.push("");
    });
  }

  lines.push("## Important Candidate Responses");
  if (report.important_candidate_responses.length === 0) {
    lines.push("- Not assessed");
  } else {
    for (const resp of report.important_candidate_responses) {
      lines.push(`- "${resp}"`);
    }
  }
  lines.push("");

  lines.push("## Suggested Follow-Up Questions for Recruiter");
  if (report.suggested_follow_up_questions.length === 0) {
    lines.push("- None");
  } else {
    for (const q of report.suggested_follow_up_questions) {
      lines.push(`- ${q}`);
    }
  }

  return lines.join("\n");
}

