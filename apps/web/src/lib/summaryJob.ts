import { useSyncExternalStore } from 'react';
import { decideNextOne, type InterviewSession } from '@cc/core';
import { api } from './api.ts';
import { getSession, readSettings, readWeakness, saveSession } from './store.ts';

/**
 * 모의면접 전체 정리(/api/summary)를 화면과 따로 돌린다.
 * - 면접이 끝나면 정리를 기다리지 않고 보고서로 넘어간다. 말하기 기록과 질문별 평가는 바로 보이고, 정리는 오는 대로 채운다
 * - 보고서를 떠났다 돌아와도 이어서 기다린다 (결과는 기록에 바로 저장된다)
 * - 면접마다 한 번에 하나만 돈다. 요청은 예전과 같은 /api/summary 한 번이라 주간 사용량도 똑같이 센다
 */

export interface SummaryJob {
  busy: boolean;
  error: string;
}

const IDLE: SummaryJob = { busy: false, error: '' };
const jobs = new Map<string, SummaryJob>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();
const set = (id: string, s: SummaryJob) => {
  jobs.set(id, s);
  listeners.forEach((l) => l());
};

export function useSummaryJob(sessionId: string): SummaryJob {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    () => jobs.get(sessionId) ?? IDLE,
  );
}

/** 정리를 받아 저장된 최신 기록에 붙인다. 기다리는 사이 다른 답을 다시 했을 수 있어서 */
export async function runSummary(sessionId: string): Promise<void> {
  if (jobs.get(sessionId)?.busy) return;
  const s0 = getSession(sessionId);
  if (!s0) return;
  const ctrl = new AbortController();
  controllers.set(sessionId, ctrl);
  set(sessionId, { busy: true, error: '' });
  try {
    const summary = await api.summary(s0.provider, s0.target, s0.insight, s0.answers, readSettings().coachTone, ctrl.signal);
    const latest: InterviewSession = { ...(getSession(sessionId) ?? s0), summary, status: 'completed' };
    saveSession({ ...latest, nextOne: decideNextOne(latest, readWeakness()) ?? undefined });
    set(sessionId, IDLE);
  } catch (e) {
    const err = e as Error;
    // 취소와 주간 한도 안내(RestError, 따로 뜨는 창이 설명한다)는 오류로 보여 주지 않는다
    set(sessionId, { busy: false, error: ctrl.signal.aborted || err.name === 'AbortError' || err.name === 'RestError' ? '' : err.message });
  } finally {
    if (controllers.get(sessionId) === ctrl) controllers.delete(sessionId);
  }
}

/** 기다리기를 그만둔다. 보고서에서 다시 정리할 수 있다 */
export function cancelSummary(sessionId: string) {
  controllers.get(sessionId)?.abort();
  set(sessionId, IDLE);
}
