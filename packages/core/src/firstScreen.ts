import { daysUntil } from './date.ts';
import { goalSessions, type Goal } from './journey.ts';
import { hasRealSource, isUserPastQuestion, pastQuestionNote } from './pastQuestion.ts';
import { isDevRole } from './codeAsk.ts';
import type { InterviewSession, InterviewTarget } from './types.ts';

/**
 * 서류 합격 직후 첫 화면: 공고로 목표를 막 만들었거나 면접 날짜가 생겼는데 아직 이 회사로 연습하지 않았으면
 * 목표 화면 맨 위에 그 회사 기출(출처가 있는 것만)과 "면접까지 며칠"을 먼저 보여 주고, 첫 질문까지 바로 간다.
 * 회사 알아보기와 자소서 고칠 곳은 다음 날이어도 된다
 */
export interface FirstScreen {
  /** 면접까지 남은 날. 날짜를 모르면 null */
  daysLeft: number | null;
  /** 'passed'는 면접 날짜가 생긴 것(서류 합격), 'new'는 막 만든 목표 */
  reason: 'passed' | 'new';
  /** 출처가 있는 기출만, 많아야 3개 */
  past: { question: string; note: string }[];
  /** 개발 직무면 기술 면접으로 시작한다 */
  tech: boolean;
}

/** 막 만든 목표로 보는 기간 */
const FRESH_DAYS = 3;

export function firstScreenFor(goal: Goal, sessions: InterviewSession[], today = new Date()): FirstScreen | null {
  if (goal.archivedAt) return null;
  // 이 회사로 한 문항이라도 답했으면 원래 목표 화면으로 돌아간다
  if (goalSessions(sessions, goal.id).some((s) => s.answers.length > 0)) return null;
  const left = goal.interviewDate ? daysUntil(goal.interviewDate, today) : null;
  const passed = left !== null && left >= 0;
  const age = (today.getTime() - Date.parse(goal.createdAt)) / 86_400_000;
  const fresh = Number.isFinite(age) && age >= 0 && age <= FRESH_DAYS;
  if (!passed && !fresh) return null;
  const past = (goal.research?.pastQuestions ?? [])
    .filter((q) => q.question.trim() && (hasRealSource(q) || isUserPastQuestion(q)))
    .slice(0, 3)
    .map((q) => ({ question: q.question.trim(), note: pastQuestionNote(q) ?? '' }));
  return { daysLeft: passed ? left : null, reason: passed ? 'passed' : 'new', past, tech: isDevRole(goal.role) };
}

/** 첫 연습 설정: 짧게 3문항, 다정한 면접관, 1:1. 개발 직무면 기술 면접 */
export function firstMockTarget(first: Pick<FirstScreen, 'tech'>): Partial<InterviewTarget> {
  return { interviewType: first.tech ? 'technical' : 'mixed', questionCount: 3, format: 'one', interviewerStyle: 'warm' };
}
