import type {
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
    if (!res.ok) throw new Error('서버에 연결할 수 없습니다.');
    return res.json();
  },
  research: (provider: ProviderId, target: InterviewTarget, profileDigest: string, signal?: AbortSignal) =>
    post<CompanyInsight>('/api/research', { provider, target, profileDigest }, signal),
  questions: (provider: ProviderId, target: InterviewTarget, insight: CompanyInsight, profileDigest: string, signal?: AbortSignal) =>
    post<{ questions: InterviewQuestion[] }>('/api/questions', { provider, target, insight, profileDigest }, signal),
  evaluate: (args: {
    provider: ProviderId;
    target: InterviewTarget;
    insight: CompanyInsight;
    question: InterviewQuestion;
    transcript: string;
    metrics: SpeechMetrics;
    profileDigest: string;
  }) => post<AnswerFeedback>('/api/evaluate', args),
  summary: (provider: ProviderId, target: InterviewTarget, insight: CompanyInsight, answers: AnswerRecord[]) =>
    post<SessionSummary>('/api/summary', { provider, target, insight, answers }),
};
