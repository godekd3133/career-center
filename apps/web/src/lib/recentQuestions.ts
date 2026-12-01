import type { InterviewSession } from '@cc/core';
import { readSessions } from './store.ts';

/** 질문 만들기에 "지난번에 물은 질문"으로 넘기는 최대 개수 */
export const AVOID_QUESTION_COUNT = 40;

/**
 * 최근 연습에서 이미 물은 질문 문구. 같은 목표의 연습이 있으면 그것부터, 모자라면 다른 연습에서 채운다.
 * 꼬리질문은 그 답에서 나온 질문이라 넣지 않는다. 최근 것부터 40개까지
 */
export function recentAskedQuestions(goalId?: string, sessions: InterviewSession[] = readSessions()): string[] {
  const recent = [...sessions].filter((s) => s.answers.length > 0).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const ordered = goalId ? [...recent.filter((s) => s.goalId === goalId), ...recent.filter((s) => s.goalId !== goalId)] : recent;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of ordered) {
    for (const q of s.questions) {
      if (q.id.includes('-f') || !s.answers.some((a) => a.questionId === q.id)) continue;
      const t = q.text.trim();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      out.push(t);
      if (out.length >= AVOID_QUESTION_COUNT) return out;
    }
  }
  return out;
}
