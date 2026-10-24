import type {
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
} from '@cc/core';

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `요청 실패 (${res.status})`);
  return data as T;
}

export const api = {
  providers: async (): Promise<ProviderStatus[]> => {
    const res = await fetch('/api/providers');
    if (!res.ok) throw new Error('서버에 연결하지 못했어요. 잠시 후 다시 해 주세요.');
    return res.json();
  },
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
  }) => post<AnswerFeedback>('/api/evaluate', args),
  summary: (provider: ProviderId, target: InterviewTarget, insight: CompanyInsight, answers: AnswerRecord[], tone?: 'cheer' | 'plain' | 'direct') =>
    post<SessionSummary>('/api/summary', { provider, target, insight, answers, tone }),
};
