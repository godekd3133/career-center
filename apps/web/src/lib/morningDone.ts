/** 면접 당일 아침 10분을 끝낸 날. 답은 기록으로 저장하지 않아서 끝낸 날만 이 기기에 남긴다 */
import { localDay } from '@cc/core';

const doneKey = (goalId: string) => `cc.morning.done.${goalId}`;

/** 이 목표로 아침 10분을 끝낸 날들 ('YYYY-MM-DD'). ddayPlan의 warmupDone으로 넘긴다 */
export function morningDoneDays(goalId: string): string[] {
  try {
    const day = localStorage.getItem(doneKey(goalId));
    return day ? [day] : [];
  } catch {
    return [];
  }
}

/** 목표마다 아침 10분을 끝낸 날 (todayTasks의 warmupDone) */
export function morningDoneByGoal(goals: { id: string }[]): Record<string, string[]> {
  return Object.fromEntries(goals.map((g) => [g.id, morningDoneDays(g.id)]));
}

export function markMorningDone(goalId: string) {
  try {
    localStorage.setItem(doneKey(goalId), localDay());
  } catch {
    /* 저장 공간이 없으면 표시만 못 남긴다 */
  }
}
