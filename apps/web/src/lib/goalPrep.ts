import { useSyncExternalStore } from 'react';
import { digestProfile, finalizeRoadmap, topWeaknesses, type Experience, type Goal, type InterviewTarget } from '@cc/core';
import { api } from './api.ts';
import { readCompanyPicks, readGoals, readProfile, readSettings, readWeakness, uid, updateGoals, updateQuests } from './store.ts';
import { serverIso, serverNow } from './serverClock.ts';
import { prefetchMock } from './mockPrefetch.ts';

/**
 * 목표 준비: 회사 알아보기 → 나와 비교하기를 화면과 따로 돌린다.
 * - 목표를 만들면 바로 시작하고, 조사가 끝나면 비교까지 이어서 한다
 * - 단계를 접거나 다른 화면으로 가도 멈추지 않는다 (결과는 목표에 바로 저장된다)
 * - 목표마다 한 번에 하나만 돈다
 */

export type PrepStep = 'research' | 'compare';
export interface PrepState {
  step: PrepStep | null;
  error: string;
}

const IDLE: PrepState = { step: null, error: '' };
const states = new Map<string, PrepState>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();
const set = (goalId: string, s: PrepState) => {
  states.set(goalId, s);
  listeners.forEach((l) => l());
};

export function usePrep(goalId: string): PrepState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    () => states.get(goalId) ?? IDLE,
  );
}

export function targetOf(goal: Goal, extra: Partial<InterviewTarget> = {}): InterviewTarget {
  // 실제 면접에서 받은 질문(복기)도 기출로 함께 넘긴다
  const debriefQs = (goal.debriefs ?? []).flatMap((d) => d.questions.map((q) => `${q.text} (${d.round}에서 실제로 받은 질문)`));
  const extraNotes = [goal.extraNotes, ...debriefQs].filter(Boolean).join('\n');
  return { company: goal.company, role: goal.role, jobPostingText: goal.postingText, extraNotes, interviewType: 'mixed', questionCount: 6, ...extra };
}

/**
 * 어느 기기가 언제 준비를 시작했는지. 목표에 적어 두면 동기화로 다른 기기에도 가서, 두 기기가 같은 조사를 두 번 돌리지 않는다
 */
type PrepMark = { at: string; by: string };
type GoalWithPrep = Goal & { prepStarted?: PrepMark };
/** 다른 기기가 시작한 지 이만큼 안 됐으면 기다린다 (조사와 비교가 보통 몇 분 안에 끝난다) */
const PREP_LOCK_MS = 10 * 60_000;
const DEVICE_KEY = 'cc.deviceId.v1';
const deviceId = (() => {
  let id = '';
  try {
    id = localStorage.getItem(DEVICE_KEY) ?? '';
    if (!id) localStorage.setItem(DEVICE_KEY, (id = uid()));
  } catch {
    id ||= uid();
  }
  return () => id;
})();

/** 다른 기기가 방금 이 목표 준비를 시작했는지 */
export function prepRunningElsewhere(goal: Goal): boolean {
  const mark = (goal as GoalWithPrep).prepStarted;
  if (!mark || mark.by === deviceId()) return false;
  const age = serverNow() - Date.parse(mark.at);
  return Number.isFinite(age) && age >= 0 && age < PREP_LOCK_MS;
}

const cardSummary = (c: Experience) => [c.situation, c.action, c.result].filter(Boolean).join(' / ').slice(0, 300);
const goalOf = (id: string) => readGoals().find((g) => g.id === id);

/** 목표 준비를 시작한다. from을 주면 그 단계부터 (다시 알아보기, 다시 비교하기) */
export async function runPrep(goalId: string, from?: PrepStep): Promise<void> {
  if (states.get(goalId)?.step) return;
  const ctrl = new AbortController();
  controllers.set(goalId, ctrl);
  const provider = readSettings().provider;
  try {
    let goal = goalOf(goalId);
    if (!goal) return;
    // 시작한다고 먼저 적어 둔다. 동기화로 다른 기기가 보면 같은 조사를 다시 돌리지 않는다
    const mark: PrepMark = { at: serverIso(), by: deviceId() };
    updateGoals((list) => list.map((g) => (g.id === goalId ? ({ ...g, prepStarted: mark } as GoalWithPrep) : g)));
    if (from === 'research' || (!from && !goal.research)) {
      set(goalId, { step: 'research', error: '' });
      const research = await api.research(provider, targetOf(goal), digestProfile(readProfile()), ctrl.signal, { pick: readCompanyPicks()[goal.company], location: goal.posting?.location });
      updateGoals((list) => list.map((g) => (g.id === goalId ? { ...g, research } : g)));
      goal = goalOf(goalId);
      // 다시 알아본 경우는 비교를 새로 하지 않는다 (사용자가 원할 때 다시 비교). 새 조사로 다음 모의면접 질문을 미리 만든다
      if (from === 'research') return (set(goalId, IDLE), void prefetchMock(goalId, 'prepared'));
    }
    if (!goal?.research) return set(goalId, IDLE);
    if (from === 'compare' || !goal.roadmap) {
      set(goalId, { step: 'compare', error: '' });
      const profile = readProfile();
      const cards = profile.experiences;
      const plan = await api.roadmap(
        {
          provider,
          goal: { company: goal.company, role: goal.role, postingText: goal.postingText },
          insight: goal.research,
          cards: cards.map((c) => ({ title: c.title, summary: cardSummary(c) })),
          weaknesses: topWeaknesses(readWeakness(), 3).map((w) => w.label),
        },
        ctrl.signal,
      );
      const fresh = goalOf(goalId);
      if (!fresh) return set(goalId, IDLE);
      const { roadmap, quests } = finalizeRoadmap(plan, fresh, cards, uid);
      updateGoals((list) => list.map((g) => (g.id === goalId ? { ...g, roadmap } : g)));
      // 아직 담지 않은 예전 제안은 새 제안으로 바꾼다
      updateQuests((list) => [...list.filter((q) => !(q.goalId === goalId && q.status === 'suggested')), ...quests]);
    }
    set(goalId, IDLE);
    // 조사와 비교가 끝났으니 다음 모의면접 질문을 뒤에서 미리 만든다 (lib/mockPrefetch.ts, 하루 한 번)
    void prefetchMock(goalId, 'prepared');
  } catch (e) {
    if (ctrl.signal.aborted) return set(goalId, IDLE);
    set(goalId, { step: null, error: (e as Error).message });
  } finally {
    controllers.delete(goalId);
  }
}

/** 기다리기를 그만둔다 */
export function cancelPrep(goalId: string) {
  controllers.get(goalId)?.abort();
  set(goalId, IDLE);
}

// 자동으로 했다가 실패한 목표 (같은 목표를 열 때마다 실패를 되풀이하지 않게). 중간에 끊긴 것(새로고침)은 다음에 다시 시작한다
const FAILED_KEY = 'cc.prep.failed';
const failedList = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(FAILED_KEY) || '[]');
  } catch {
    return [];
  }
};

/** 목표를 열 때, 아직 조사나 비교가 없으면 알아서 시작한다. AI를 고르지 않았으면 시작하지 않는다 */
export function autoPrep(goal: Goal) {
  if (goal.research && goal.roadmap) return;
  if (readSettings().provider === 'demo') return;
  if (failedList().includes(goal.id)) return;
  // 다른 기기가 10분 안에 시작했으면 그쪽 결과가 동기화로 오기를 기다린다
  if (prepRunningElsewhere(goal)) return;
  void runPrep(goal.id).then(() => {
    if (!states.get(goal.id)?.error) return;
    try {
      sessionStorage.setItem(FAILED_KEY, JSON.stringify([...failedList(), goal.id].slice(-50)));
    } catch {
      /* noop */
    }
  });
}
