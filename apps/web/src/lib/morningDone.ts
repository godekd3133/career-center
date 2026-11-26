import { localDay } from '@cc/core';

/** 면접 당일 아침 10분을 끝낸 날. 답은 기록으로 저장하지 않아서 끝낸 날만 이 기기에 남긴다 */
const doneKey = (goalId: string) => `cc.morning.done.${goalId}`;

/** 오늘 이 목표로 아침 10분을 끝냈는지 (이 기기 기준) */
export function morningDoneToday(goalId: string): boolean {
  try {
    return localStorage.getItem(doneKey(goalId)) === localDay();
  } catch {
    return false;
  }
}

export function markMorningDone(goalId: string) {
  try {
    localStorage.setItem(doneKey(goalId), localDay());
  } catch {
    /* 저장 공간이 없으면 표시만 못 남긴다 */
  }
}
