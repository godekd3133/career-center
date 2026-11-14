/**
 * 보관함(기기 간 동기화) 안내. 공들인 기록이 생긴 때에 두 번까지만 묻는다.
 * - 처음: 경험 카드가 3장이 됐을 때
 * - "나중에"를 눌렀으면 한 번 더: 6장, 또는 처음 물었을 때보다 3장 더 쌓였을 때 (이미 많았던 사람에게 바로 다시 묻지 않게)
 * - 켜거나 두 번 다 넘기면 다시 묻지 않는다
 */

export interface SyncNudgeMemo {
  /** 물어본 횟수. 켰으면 더 묻지 않게 MAX로 둔다 */
  times: number;
  /** 마지막으로 물었을 때 카드 수 */
  lastAt: number;
}

export const SYNC_NUDGE_FIRST = 3;
export const SYNC_NUDGE_SECOND = 6;
export const SYNC_NUDGE_MAX = 2;

export const emptySyncNudge = (): SyncNudgeMemo => ({ times: 0, lastAt: 0 });

export function syncNudgeDue(cards: number, synced: boolean, memo: SyncNudgeMemo): boolean {
  if (synced || memo.times >= SYNC_NUDGE_MAX) return false;
  if (memo.times === 0) return cards >= SYNC_NUDGE_FIRST;
  return cards >= Math.max(SYNC_NUDGE_SECOND, memo.lastAt + SYNC_NUDGE_FIRST);
}

/** 물어본 뒤의 기록. turnedOn이면 다시 묻지 않는다 */
export function afterSyncNudge(memo: SyncNudgeMemo, cards: number, turnedOn: boolean): SyncNudgeMemo {
  return { times: turnedOn ? SYNC_NUDGE_MAX : memo.times + 1, lastAt: cards };
}
