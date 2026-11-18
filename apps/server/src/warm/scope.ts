import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * 캐시 데우기와 회사 정보 조회(company/sources.ts) 사이의 얇은 연결.
 * - 데우기 작업은 warmScope 안에서 돈다. 그 안에서 나가는 공공 API 호출만 데우기 몫으로 센다.
 * - 데우기가 켜져 있을 때만 훅이 걸린다. 꺼져 있으면 아무것도 하지 않는다.
 * 의존이 없는 파일이라 sources.ts가 불러도 순환이 생기지 않는다.
 */

export type WarmSource = 'nps' | 'dart' | 'reader';

/** 데우기 몫의 하루 호출 예산을 다 써서 멈춘 호출 (저장하지 않고, 이 회사는 다음 기회에) */
export class WarmBudgetError extends Error {
  constructor(source: WarmSource) {
    super(`warm budget: ${source}`);
  }
}

interface Scope {
  /** 이 작업 중 예산에 걸린 적이 있는지 */
  budgetHit: boolean;
  /** 이 작업 중 받아 오기에 실패한 것이 있는지 (저장되지 않아 다음에 다시 물어야 한다) */
  failed: boolean;
}
const scope = new AsyncLocalStorage<Scope>();

interface Hooks {
  /** 공공 API를 한 번 부르기 직전. warm이면 예산을 넘었을 때 WarmBudgetError를 던진다 */
  onCall(source: WarmSource, warm: boolean): void;
  /** 데우기가 새 호출을 시작해도 되는 때까지 기다린다 (사용자 요청이 먼저) */
  waitTurn(): Promise<void>;
}
let hooks: Hooks | null = null;
export const setWarmHooks = (h: Hooks | null) => {
  hooks = h;
};

export const inWarm = () => !!scope.getStore();
export function runWarm<T>(job: () => Promise<T>): Promise<{ value: T; budgetHit: boolean; failed: boolean }> {
  const s: Scope = { budgetHit: false, failed: false };
  return scope.run(s, async () => {
    const value = await job();
    return { value, budgetHit: s.budgetHit, failed: s.failed };
  });
}

/** 캐시에 넣을 것을 받아 오다 실패했을 때 (데우기 작업이면 그 회사를 하루 쉬게) */
export function noteLoadFailure() {
  const s = scope.getStore();
  if (s) s.failed = true;
}

/** sources.ts가 공공 API를 부르기 직전에 부른다 */
export function noteSourceCall(source: WarmSource) {
  if (!hooks) return;
  const s = scope.getStore();
  try {
    hooks.onCall(source, !!s);
  } catch (err) {
    if (s && err instanceof WarmBudgetError) s.budgetHit = true;
    throw err;
  }
}

/** sources.ts의 캐시가 새로 받기 직전. 데우기 작업이면 사용자 요청이 끝날 때까지 기다린다 */
export async function warmTurn(): Promise<void> {
  if (hooks && scope.getStore()) await hooks.waitTurn();
}
