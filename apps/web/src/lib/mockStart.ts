import { recommendMock, type Goal, type InterviewQuestion, type InterviewTarget, type ProviderId } from '@cc/core';
import { api } from './api.ts';
import { mockInputs, takePrefetched } from './mockPrefetch.ts';
import { saveSession, uid } from './store.ts';
import { targetOf } from './goalPrep.ts';
import type { useJourney } from './journey.ts';

type Sessions = ReturnType<typeof useJourney>['sessions'];

/** 추천대로 볼 모의면접 대상. 토론은 따로 된 화면이라 null */
export function plannedMockTarget(goal: Goal, sessions: Sessions): InterviewTarget | null {
  const plan = recommendMock(goal, sessions);
  if (plan.format === 'debate') return null;
  return targetOf(goal, { interviewType: plan.type, focus: plan.format === 'one' || plan.format === 'panel' ? (plan.focus ?? undefined) : undefined, questionCount: plan.count, format: plan.format, interviewerStyle: plan.style });
}

/** 면접 기록을 만들어 두고 id를 돌려준다 */
export function saveMockSession(goal: Goal, target: InterviewTarget, questions: InterviewQuestion[], provider: ProviderId): string {
  const id = uid();
  saveSession({ id, createdAt: new Date().toISOString(), provider, target, insight: goal.research!, questions, answers: [], status: 'in-progress', goalId: goal.id, kind: 'goal' });
  return id;
}

/**
 * 질문을 받아 면접 기록을 만든다. 같은 설정으로 미리 만든 질문이 있으면 기다리지 않고 바로 쓴다.
 * 그만뒀으면 null
 */
export async function createMockSession(goal: Goal, target: InterviewTarget, provider: ProviderId, signal: AbortSignal, prefetched = true): Promise<string | null> {
  // 공고 비교에서 비어 있거나 약했던 요건, 지난 약점, 최근에 물은 질문을 함께 넘긴다 (mockInputs)
  const inputs = mockInputs(goal);
  const ready = prefetched ? takePrefetched(goal.id, target, inputs) : null;
  const { questions } = ready ? { questions: ready } : await api.questions(provider, target, goal.research!, inputs.profileDigest, inputs.weaknesses, signal, inputs.gaps, inputs.avoid, inputs.mismatches);
  if (signal.aborted) return null;
  return saveMockSession(goal, target, questions, provider);
}
