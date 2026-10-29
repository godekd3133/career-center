import type {
  DebateFeedback,
  DebateSetup,
  CardDraft,
  DiscoveryTurn,
  RoadmapPlan,
  AnswerFeedback,
  AnswerRecord,
  CompanyInsight,
  InterviewQuestion,
  InterviewTarget,
  ProviderId,
  ProviderStatus,
  SessionSummary,
  SpeechMetrics,
  PostingFromImage,
} from '@cc/core';

import { deviceHeader, rememberTrial } from './trial.ts';

const OFFLINE = '서버에 연결하지 못했어요. 잠시 후 다시 해 주세요.';

/** 서버가 오류 문구 없이 실패했을 때 보여 줄 말 */
function statusMessage(status: number): string {
  if (status === 413) return '보낸 내용이 너무 길어요. 조금 줄여서 다시 해 주세요.';
  if (status === 429) return '요청이 많이 몰렸어요. 잠시 후 다시 해 주세요.';
  if (status >= 500) return '서버에서 문제가 생겼어요. 잠시 후 다시 해 주세요.';
  return '요청을 처리하지 못했어요. 다시 한 번 해 주세요.';
}

/** fetch가 연결 단계에서 실패하면 TypeError를 던진다. 취소(AbortError)는 그대로 둔다 */
async function send(path: string, init?: RequestInit): Promise<Response> {
  try {
    const res = await fetch(path, { ...init, headers: { ...(init?.headers as Record<string, string>), ...deviceHeader() } });
    // 체험 모드 요청이면 남은 횟수를 기억해 둔다
    const trial = res.headers.get('x-cc-trial');
    if (trial) {
      try {
        rememberTrial(JSON.parse(trial));
      } catch {
        /* noop */
      }
    }
    return res;
  } catch (err) {
    if (err instanceof TypeError) throw new Error(OFFLINE);
    throw err;
  }
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await send(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || statusMessage(res.status));
  return data as T;
}

export const api = {
  providers: async (): Promise<ProviderStatus[]> => {
    const res = await send('/api/providers');
    if (!res.ok) throw new Error(OFFLINE);
    return res.json();
  },
  /** 그림으로 올린 채용공고를 AI가 글로 옮긴다 */
  postingImage: (provider: ProviderId, company: string, role: string, images: string[], signal?: AbortSignal) =>
    post<PostingFromImage>('/api/posting-image', { provider, company, role, images: images.slice(0, 6) }, signal),
  research: (provider: ProviderId, target: InterviewTarget, profileDigest: string, signal?: AbortSignal) =>
    post<CompanyInsight>('/api/research', { provider, target, profileDigest }, signal),
  questions: (provider: ProviderId, target: InterviewTarget, insight: CompanyInsight, profileDigest: string, weaknesses: string[], signal?: AbortSignal) =>
    post<{ questions: InterviewQuestion[] }>('/api/questions', { provider, target, insight, profileDigest, weaknesses }, signal),
  discovery: (args: { provider: ProviderId; messages: { role: 'coach' | 'user'; text: string }[]; profileDigest: string; existingTitles: string[]; goalHint: string }) =>
    post<DiscoveryTurn>('/api/discovery', args),
  roadmap: (args: { provider: ProviderId; goal: { company: string; role: string; postingText: string }; insight: CompanyInsight; cards: { title: string; summary: string }[]; weaknesses: string[] }, signal?: AbortSignal) =>
    post<RoadmapPlan>('/api/roadmap', args, signal),
  reverseQuestions: (args: { provider: ProviderId; company: string; role: string; insight: CompanyInsight; postingText: string }) =>
    post<{ items: { question: string; why: string }[] }>('/api/reverse-questions', args),
  answerVersion: (args: { provider: ProviderId; company: string; role: string; kind: string; seconds: number; question: string; insight: CompanyInsight; profileDigest: string; styleSample: string }) =>
    post<{ text: string; keywords: string[]; usedCards: string[] }>('/api/answer-version', args),
  docFollowUps: (args: { provider: ProviderId; company: string; role: string; docText: string }) =>
    post<{ items: { sentence: string; question: string; prepare: string }[] }>('/api/doc-followups', args),
  debateSetup: (args: { provider: ProviderId; company: string; role: string; insight: CompanyInsight }) => post<DebateSetup>('/api/debate/setup', args),
  debateTurn: (args: { provider: ProviderId; setup: DebateSetup; history: { speaker: string; text: string }[]; speaker: string; round: number }) =>
    post<{ utterance: string }>('/api/debate/turn', args),
  debateEvaluate: (args: { provider: ProviderId; company: string; role: string; setup: DebateSetup; history: { speaker: string; text: string }[] }) =>
    post<DebateFeedback>('/api/debate/evaluate', args),
  questCard: (args: { provider: ProviderId; questTitle: string; questWhy: string; target: string; result: string; company: string; role: string }) =>
    post<CardDraft>('/api/quest-card', args),
  evaluate: (args: {
    provider: ProviderId;
    target: InterviewTarget;
    insight: CompanyInsight;
    question: InterviewQuestion;
    transcript: string;
    metrics: SpeechMetrics;
    profileDigest: string;
    tone?: 'cheer' | 'plain' | 'direct';
    /** 글로 쓴 답변. 말버릇, 말속도, 시간은 평가하지 않는다 */
    typed?: boolean;
    /** 이 면접에서 아직 남은 질문 문구. 꼬리질문이 겹치지 않게 */
    upcoming?: string[];
  }) => post<AnswerFeedback>('/api/evaluate', args),
  summary: (provider: ProviderId, target: InterviewTarget, insight: CompanyInsight, answers: AnswerRecord[], tone?: 'cheer' | 'plain' | 'direct') =>
    post<SessionSummary>('/api/summary', { provider, target, insight, answers, tone }),
};
