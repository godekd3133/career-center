import { docWait, type Goal } from '@cc/core';

/**
 * 목표가 지금 어떤 상태인지. 목표 화면이 어떤 버튼을 보여 줄지 고를 때 쓴다 (pages/Goal.tsx 표 참고).
 * - active: 준비하는 중 (마감 전, 면접 전, 다음 면접 날짜를 기다리는 중)
 * - waiting: 서류나 면접 결과를 기다리는 중
 * - passed: 이 공고의 마지막 전형까지 붙었다
 * - failed: 서류나 면접에서 떨어졌다
 * - archived: 보관했다
 */
export type GoalPhase = 'active' | 'waiting' | 'passed' | 'failed' | 'archived';

export function goalPhase(goal: Goal, today = new Date()): GoalPhase {
  if (goal.archivedAt) return 'archived';
  const last = [...(goal.debriefs ?? [])].sort((a, b) => b.date.localeCompare(a.date))[0];
  // 다음 면접 날짜가 잡혔으면 지난 결과와 상관없이 준비하는 중이다
  const nextAhead = !!goal.interviewDate && (!last || goal.interviewDate > last.date);
  if (!nextAhead) {
    if (last?.outcome === 'fail' || goal.application?.result === 'fail') return 'failed';
    if (last?.outcome === 'pass' && last.final) return 'passed';
    if (last?.outcome === 'waiting') return 'waiting';
  }
  if (docWait(goal, today)) return 'waiting';
  return 'active';
}

/** 끝난 목표(붙음, 떨어짐, 보관)에는 연습하러 가는 버튼을 두지 않는다 */
export const phaseEnded = (p: GoalPhase) => p === 'passed' || p === 'failed' || p === 'archived';
