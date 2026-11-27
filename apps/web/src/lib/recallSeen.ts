import { localDay } from '@cc/core';

/**
 * 내 기록 인용 칩이 화면에 보인 횟수. 이 기기에만 하루 단위로 센다 (기록 저장소와 보관함에는 넣지 않는다).
 * 나 › 설정의 개발 모드 칸에서만 숫자를 본다. 일반 사용자 화면에는 드러내지 않는다.
 */

const KEY = 'cc.recallSeen.v1';
const KEEP_DAYS = 14;

/** 날짜마다 화면별 횟수 */
export type RecallSeen = Record<string, Record<string, number>>;

export function readRecallSeen(): RecallSeen {
  try {
    return (JSON.parse(localStorage.getItem(KEY) || '{}') as RecallSeen) ?? {};
  } catch {
    return {};
  }
}

/** 한 화면에 칩이 여러 개 있거나(보고서 질문마다) 개발 모드에서 두 번 그려져도 한 번으로 센다 */
const lastAt: Record<string, number> = {};
const SAME_VIEW_MS = 3000;

export function markRecallSeen(screen: string, now = new Date()) {
  const t = now.getTime();
  if (t - (lastAt[screen] ?? -Infinity) < SAME_VIEW_MS) return;
  lastAt[screen] = t;
  try {
    const all = readRecallSeen();
    const day = localDay(now);
    const today = { ...(all[day] ?? {}) };
    today[screen] = (today[screen] ?? 0) + 1;
    const days = Object.keys({ ...all, [day]: today }).sort().slice(-KEEP_DAYS);
    const next: RecallSeen = {};
    for (const d of days) next[d] = d === day ? today : all[d];
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* 세지 못해도 칩은 그대로 보인다 */
  }
}

export function clearRecallSeen() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 지우지 못하면 그대로 둔다 */
  }
}
