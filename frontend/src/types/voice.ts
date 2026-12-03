export type VoiceState =
  | "standby"
  | "listening"
  | "uploading"
  | "transcribing"
  | "thinking"
  | "speaking"
  | "interrupted"
  | "completed"
  | "error";

export type ModuleReadiness = "active" | "config_required" | "stub";

export interface VoiceModuleStatus {
  id: string;
  name: string;
  readiness: ModuleReadiness;
  provider: string;
  description: string;
  phase_target: string;
}

export interface LanguageOption {
  code: string;
  label: string;
  verified: boolean;
  is_default: boolean;
}

export interface BackendHealth {
  status: string;
  service: string;
  version: string;
  phase: string;
  environment: string;
  ai_connected: boolean;
  speech_connected: boolean;
  missing_keys: string[];
  timestamp: string;
  modules: VoiceModuleStatus[];
}

export interface VoiceCapabilities {
  phase: string;
  ai_connected: boolean;
  speech_connected: boolean;
  gemini_model: string;
  sarvam_stt_model: string;
  sarvam_tts_model: string;
  default_language: string;
  supported_languages: LanguageOption[];
  missing_keys: string[];
  message: string;
  modules: VoiceModuleStatus[];
}

export interface CandidateProfile {
  name: string | null;
  current_role: string | null;
  years_experience: string | null;
  key_skills: string[];
  availability: string | null;
  motivation_summary: string | null;
}

export interface InterviewInsights {
  strengths_observed: string[];
  areas_to_probe: string[];
  evidence_quotes: string[];
  recommended_next_topic: string | null;
}

export interface TranscribeResponse {
  transcript: string;
  is_empty: boolean;
  language_code: string | null;
  language_probability: number | null;
  request_id: string | null;
  provider: string;
  chunk_count?: number;
}

export interface TurnResponse {
  session_id: string;
  user_text: string;
  assistant_reply: string;
  follow_up_intent: string;
  turn_count: number;
  interview_completed: boolean;
  candidate_profile: CandidateProfile;
  interview_insights: InterviewInsights;
  model: string;
  timestamp: string;
}

export interface SynthesizeResponse {
  audio_base64: string;
  mime_type: string;
  language_code: string;
  speaker: string;
  model: string;
  request_id: string | null;
  provider: string;
}

export interface SessionStartResponse {
  session_id: string;
  assistant_reply: string;
  follow_up_intent: string;
  turn_count: number;
  language_code: string;
  model: string;
  timestamp: string;
}

export interface SessionStateSnapshot {
  session_id: string;
  state: VoiceState;
  updated_at: string;
  turn_count: number;
  ai_connected: boolean;
  interview_completed: boolean;
  candidate_profile: CandidateProfile;
  interview_insights: InterviewInsights;
}

export type TranscriptRole = "user" | "assistant" | "system";

export interface TranscriptEntry {
  id: string;
  role: TranscriptRole;
  content: string;
  timestamp: string;
  tag?: string;
}

export type RecommendationTier =
  | "Strong Match"
  | "Potential Match"
  | "Further Evaluation Needed";

export interface ReportCandidateInfo {
  candidate_name: string;
  target_role: string;
  current_role: string;
  years_experience: string;
  availability: string;
}

export interface SkillAssessment {
  skill: string;
  status: "Demonstrated" | "Claimed" | "Not assessed";
  evidence: string;
}

export interface EvidenceObservation {
  observation: string;
  evidence: string;
}

export interface CommunicationAssessment {
  clarity_and_structure: string;
  responsiveness: string;
  evidence: string[];
}

export interface QuestionEvaluation {
  question: string;
  candidate_response_summary: string;
  evaluation: string;
  evidence_quote: string;
}

export interface RecruiterReport {
  session_id: string;
  generated_at: string;
  model: string;
  turn_count: number;
  candidate_turn_count: number;
  cached: boolean;
  human_review_notice: string;
  candidate_info: ReportCandidateInfo;
  interview_summary: string;
  technical_skills_demonstrated: SkillAssessment[];
  relevant_experience: string;
  strengths: EvidenceObservation[];
  areas_requiring_further_assessment: string[];
  communication_assessment: CommunicationAssessment;
  question_by_question_evaluation: QuestionEvaluation[];
  important_candidate_responses: string[];
  suggested_follow_up_questions: string[];
  overall_assessment: string;
  recommendation: RecommendationTier;
}
