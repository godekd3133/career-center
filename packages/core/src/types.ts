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
  /** 어디서 만들어졌는지: 온보딩/경험 발굴 인터뷰/퀘스트 완료/직접 입력 */
  origin?: 'discovery' | 'quest' | 'manual' | 'resume';
  traits?: string[];
  questId?: string;
  evidenceUrl?: string;
  createdAt?: string;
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
  /** 퀘스트로 제출하거나 직접 적은 자격증. 앱이 진위를 확인하지 않는다 */
  certifications?: { name: string; date: string; questId?: string }[];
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
  /** 면접관 스타일: 다정함, 꼬리를 무는, 무표정 */
  interviewerStyle?: 'warm' | 'deep' | 'poker';
  /** 면접 형식: 1:1, PT 발표, 다대일 */
  format?: 'one' | 'pt' | 'panel';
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
  goalId?: string;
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
  if (p.certifications?.length) lines.push(`자격증: ${p.certifications.map((c) => `${c.name}${c.date ? ` (${c.date})` : ''}`).join(', ')}`);
  if (p.motivation) lines.push(`지원 동기/커리어 목표: ${p.motivation}`);
  for (const e of p.experiences) {
    lines.push(
      `경험 - ${e.title} (${e.org}${e.period ? `, ${e.period}` : ''}): 상황 ${e.situation || '-'} / 행동 ${e.action || '-'} / 결과 ${e.result || '-'}${e.evidenceUrl ? ` / 링크 ${e.evidenceUrl}` : ''}`,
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
