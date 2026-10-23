import type { AnswerFeedback, CompanyInsight, InterviewQuestion, SessionSummary } from './schemas.ts';
import type { SpeechMetrics } from './speech.ts';

export type ProviderId = 'claude-subscription' | 'chatgpt-subscription' | 'anthropic-api' | 'demo';

export interface ProviderStatus {
  id: ProviderId;
  label: string;
  available: boolean;
  detail: string;
  /** 회사 조사 시 웹 검색을 사용할 수 있는지 */
  webResearch: boolean;
}

export interface Experience {
  id: string;
  title: string;
  org: string;
  period: string;
  situation: string;
  action: string;
  result: string;
  skills: string[];
}

export interface Profile {
  name: string;
  careerStage: 'student' | 'new-grad' | 'junior' | 'mid' | 'senior' | '';
  desiredRoles: string[];
  strengths: string[];
  workStyle: string[];
  motivation: string;
  experiences: Experience[];
  skills: string[];
  resumeText: string;
  portfolioText: string;
  updatedAt: string;
}

export interface InterviewTarget {
  company: string;
  role: string;
  jobPostingText: string;
  /** 사용자가 직접 붙여넣은 인재상/기출 메모 */
  extraNotes: string;
  interviewType: 'personality' | 'technical' | 'mixed';
  questionCount: number;
}

export interface TimedSegment {
  text: string;
  startMs: number;
  endMs: number;
}

export interface PauseSpan {
  startMs: number;
  durationMs: number;
}

export interface AnswerRecord {
  questionId: string;
  question: InterviewQuestion;
  transcript: string;
  /** 음성 인식 중간 결과까지 포함한 원문(필러가 최종 결과에서 지워지는 경우 대비) */
  rawTranscript: string;
  segments: TimedSegment[];
  pauses: PauseSpan[];
  durationMs: number;
  metrics: SpeechMetrics;
  feedback?: AnswerFeedback;
  feedbackError?: string;
}

export interface InterviewSession {
  id: string;
  createdAt: string;
  provider: ProviderId;
  target: InterviewTarget;
  insight: CompanyInsight;
  questions: InterviewQuestion[];
  answers: AnswerRecord[];
  summary?: SessionSummary;
  status: 'in-progress' | 'completed';
}

export interface ProfileDigest {
  text: string;
}

/** 프롬프트에 넣을 프로필 요약. 비어 있으면 빈 문자열 — 이력서 없이도 면접은 가능해야 한다. */
export function digestProfile(p: Profile | null | undefined): string {
  if (!p) return '';
  const lines: string[] = [];
  if (p.name) lines.push(`이름: ${p.name}`);
  if (p.careerStage) lines.push(`경력 단계: ${p.careerStage}`);
  if (p.desiredRoles.length) lines.push(`희망 직무: ${p.desiredRoles.join(', ')}`);
  if (p.strengths.length) lines.push(`스스로 꼽은 강점: ${p.strengths.join(', ')}`);
  if (p.workStyle.length) lines.push(`일하는 방식: ${p.workStyle.join(', ')}`);
  if (p.skills.length) lines.push(`기술/도구: ${p.skills.join(', ')}`);
  if (p.motivation) lines.push(`지원 동기/커리어 목표: ${p.motivation}`);
  for (const e of p.experiences) {
    lines.push(
      `경험 - ${e.title} (${e.org}${e.period ? `, ${e.period}` : ''}): 상황 ${e.situation || '-'} / 행동 ${e.action || '-'} / 결과 ${e.result || '-'}`,
    );
  }
  if (p.resumeText) lines.push(`이력서 원문:\n${p.resumeText.slice(0, 12000)}`);
  if (p.portfolioText) lines.push(`포트폴리오 원문:\n${p.portfolioText.slice(0, 12000)}`);
  return lines.join('\n');
}

export function emptyProfile(): Profile {
  return {
    name: '',
    careerStage: '',
    desiredRoles: [],
    strengths: [],
    workStyle: [],
    motivation: '',
    experiences: [],
    skills: [],
    resumeText: '',
    portfolioText: '',
    updatedAt: new Date(0).toISOString(),
  };
}
