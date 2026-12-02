import type { InterviewSession } from '@cc/core';

/** 답한 질문 수(같은 질문을 다시 답한 것은 한 번), 답한 꼬리질문 수, 면접 시간(분), 가장 점수가 높은 답의 번호 */
export function finaleStats(session: Pick<InterviewSession, 'answers' | 'questions' | 'createdAt'>): { answered: number; follows: number; minutes: number; best: number | null } {
  const firstOf = new Map<string, InterviewSession['answers'][number]>();
  for (const a of session.answers) if (a.transcript.trim() && !firstOf.has(a.questionId)) firstOf.set(a.questionId, a);
  const ids = [...firstOf.keys()];
  const follows = ids.filter((id) => id.includes('-f')).length;
  const stamps = session.answers.map((a) => Date.parse(a.answeredAt ?? '')).filter(Number.isFinite);
  const end = stamps.length ? Math.max(...stamps) : Date.now();
  const start = Date.parse(session.createdAt);
  const minutes = Number.isFinite(start) ? Math.max(1, Math.round((end - start) / 60_000)) : Math.max(1, Math.round(session.answers.reduce((n, a) => n + (a.durationMs || 0), 0) / 60_000));
  // 평가가 둘 넘게 있을 때만 가장 좋은 답을 짚는다 (하나뿐이면 견줄 게 없다)
  const scored = [...firstOf.values()].filter((a) => typeof a.feedback?.contentScore === 'number');
  let best: number | null = null;
  if (scored.length >= 2) {
    const top = scored.reduce((x, a) => (a.feedback!.contentScore > x.feedback!.contentScore ? a : x));
    const at = session.questions.findIndex((q) => q.id === top.questionId);
    best = at >= 0 ? at + 1 : null;
  }
  return { answered: ids.length, follows, minutes: Math.min(minutes, 180), best };
}
