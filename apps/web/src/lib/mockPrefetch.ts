import { daysUntil, detachDrills, digestProfile, goalMismatches, mockPrefetchKey, recommendMock, roomForPrefetch, shouldPrefetchMock, topWeaknesses, usablePrefetch, withCoverLetter, localDay, type Goal, type InterviewQuestion, type InterviewTarget, type MockPrefetch, type PrefetchWhy } from '@cc/core';
import { api } from './api.ts';
import { fetchPlan } from './plan.ts';
import { recentAskedQuestions } from './recentQuestions.ts';
import { readGoals, readProfile, readSessions, readSettings, readWeakness, updateGoals } from './store.ts';
import { targetOf } from './goalPrep.ts';
import { serverIso } from './serverClock.ts';

/**
 * 다음 모의면접 질문을 뒤에서 미리 만들어 목표에 둔다 (규칙은 core mockPrefetch.ts).
 * - 언제: 회사 알아보기나 나와 비교하기가 끝난 직후(goalPrep.ts), 앞으로 면접 날짜가 있는 목표가 있을 때 앱을 열면(App.tsx)
 * - 어떤 설정으로: 모의면접 화면이 추천하는 설정(recommendMock) 그대로. 시작할 때 설정이 같고 7일 안이면 바로 쓴다
 * - 한 목표에 하루 한 번. AI 없이 쓰기, 남은 몫이 모의면접 한 번 값보다 적으면 하지 않는다
 * - 영어로 답하기와 토론은 미리 만들지 않는다
 */

/** 모의면접 질문을 만들 때 서버에 넘기는 재료. 모의면접 화면(PracticeArea)과 미리 만들기가 같은 것을 써야 열쇠가 맞는다 */
export function mockInputs(goal: Goal) {
  const profile = readProfile();
  const profileDigest = withCoverLetter(digestProfile(profile), goal);
  const weaknesses = topWeaknesses(readWeakness(), 3).map((w) => w.label);
  // 공고 비교에서 비어 있거나 약했던 요건을 면접관처럼 파고들게 넘긴다
  const gaps = (goal.roadmap?.gaps ?? []).filter((g) => g.coverage !== 'covered').map((g) => g.meaning || g.target).slice(0, 8);
  // 서류끼리 어긋난 곳 (자소서 규칙, 찌를 곳 지도의 AI 어긋남, 경험 카드와 이력서). 하나를 꼭 묻게 넘긴다
  const mismatches = goalMismatches(goal, { cards: profile.experiences, resumeText: profile.resumeText });
  return { profileDigest, weaknesses, gaps, avoid: recentAskedQuestions(goal.id), mismatches };
}

type MockInputs = ReturnType<typeof mockInputs>;

/** 이 목표, 이 설정으로 쓸 열쇠. 어긋난 곳이 바뀌면(찌를 곳 지도를 AI로 다시 읽었으면) 미리 만든 질문을 쓰지 않는다 */
export const mockKeyOf = (goal: Goal, target: InterviewTarget, inputs: Pick<MockInputs, 'profileDigest' | 'mismatches'>) =>
  mockPrefetchKey(target, { insight: goal.research ?? null, profileDigest: [inputs.profileDigest, ...inputs.mismatches.map((m) => m.quote)].join('\n') });

/**
 * 시작할 때 미리 만든 질문을 꺼낸다. 설정이 같고 7일 안이면 질문을 돌려주고 목표에서 지운다 (같은 질문으로 두 번 하지 않게).
 * 없으면 null (지금처럼 새로 만든다)
 */
export function takePrefetched(goalId: string, target: InterviewTarget, inputs: Pick<MockInputs, 'profileDigest' | 'mismatches'>): InterviewQuestion[] | null {
  const goal = readGoals().find((g) => g.id === goalId);
  if (!goal) return null;
  const ready = usablePrefetch(goal.mockPrefetch, mockKeyOf(goal, target, inputs));
  if (!ready) return null;
  updateGoals((list) => list.map((g) => (g.id === goalId ? { ...g, mockPrefetch: { ...g.mockPrefetch, ready: undefined } } : g)));
  return ready.questions;
}

/** 모의면접 화면이 처음 보여 주는 추천 설정으로 만든 면접 대상. 토론과 영어는 null */
function plannedTarget(goal: Goal): InterviewTarget | null {
  const plan = recommendMock(goal, detachDrills(readSessions()));
  if (plan.format === 'debate') return null;
  return targetOf(goal, { interviewType: plan.type, focus: plan.format === 'one' || plan.format === 'panel' ? (plan.focus ?? undefined) : undefined, questionCount: plan.count, format: plan.format, interviewerStyle: plan.style });
}

const running = new Set<string>();

/** 이 목표의 다음 모의면접 질문을 미리 만든다. 조건이 맞지 않으면 아무것도 하지 않는다 */
export async function prefetchMock(goalId: string, why: PrefetchWhy): Promise<void> {
  if (running.has(goalId)) return;
  const goal = readGoals().find((g) => g.id === goalId);
  const provider = readSettings().provider;
  if (!goal) return;
  const target = plannedTarget(goal);
  if (!target) return;
  const inputs = mockInputs(goal);
  const key = mockKeyOf(goal, target, inputs);
  if (!shouldPrefetchMock(goal, { why, aiOn: provider !== 'demo', key })) return;
  running.add(goalId);
  try {
    // 커리어센터 AI는 주간 몫에서 센다. 모의면접 한 번 값이 남아 있을 때만 (한도에 막혀 안내 창이 뜨지 않게)
    if (provider === 'anthropic-api' && !roomForPrefetch(await fetchPlan().catch(() => null))) return;
    // 해 본 날을 먼저 적는다. 실패해도 그날은 다시 하지 않는다
    const today = localDay();
    updateGoals((list) => list.map((g) => (g.id === goalId ? { ...g, mockPrefetch: { ...g.mockPrefetch, triedOn: today } } : g)));
    const { questions } = await api.questions(provider, target, goal.research!, inputs.profileDigest, inputs.weaknesses, undefined, inputs.gaps, inputs.avoid, inputs.mismatches);
    if (!questions?.length) return;
    const ready: MockPrefetch = {
      at: serverIso(),
      key,
      settings: { format: target.format ?? 'one', style: target.interviewerStyle ?? '', type: target.interviewType, count: target.questionCount },
      questions,
    };
    updateGoals((list) => list.map((g) => (g.id === goalId ? { ...g, mockPrefetch: { ...g.mockPrefetch, triedOn: today, ready } } : g)));
  } catch {
    // 뒤에서 하는 일이라 조용히 넘어간다. 시작할 때 새로 만든다
  } finally {
    running.delete(goalId);
  }
}

/** 앱을 열 때: 앞으로 면접 날짜가 있는 목표의 다음 모의면접 질문을 미리 만든다. 가까운 면접부터, 한 번에 하나씩 */
export async function prefetchOnOpen(): Promise<void> {
  if (readSettings().provider === 'demo') return;
  const goals = readGoals()
    .filter((g) => !g.archivedAt && g.research && g.interviewDate && daysUntil(g.interviewDate) >= 0)
    .sort((a, b) => a.interviewDate.localeCompare(b.interviewDate));
  for (const g of goals) await prefetchMock(g.id, 'interview');
}
