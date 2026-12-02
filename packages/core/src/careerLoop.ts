import type { Goal } from './journey.ts';
import { goalSessions } from './journey.ts';
import type { InterviewSession, Profile } from './types.ts';
import { docJourney } from './docJourney.ts';
import { retryHref, retryTarget } from './retry.ts';
import { experienceLoopPick } from './experienceLoop.ts';

/**
 * 이 앱의 큰 고리 세 단계: 서류 만들기 → 모의면접 → 돌아보기. 돌아보기는 다시 경험(서류)으로 돌아간다.
 * - 서류: 대화로 경험 모으기, 공통 이력서, 공고 맞춤 (docJourney의 세 걸음)
 * - 면접: 고른 회사로 모의면접 (인재상, 직무, 내 서류 중심)
 * - 돌아보기: 가장 최근 모의면접에서 약했던 경험 채우기, 약한 질문 다시 답하기
 * 어느 화면에서든 지금 어느 단계이고 다음에 누를 곳이 어디인지를 같은 판단으로 보여 준다.
 * 단계마다 내 기록(카드 수, 회사 이름, 지난 점수, 경험 이름)을 짚어 말한다.
 */
export type LoopStageId = 'docs' | 'interview' | 'review';

export interface LoopStage {
  id: LoopStageId;
  label: string;
  /** 지금 상태를 짧게 ("카드 3개", "토스 2번 봤어요", "'동선 개선' 채우기") */
  status: string;
  done: boolean;
  href: string;
  /** 이 단계로 가는 버튼 말 */
  action: string;
}

export interface CareerLoop {
  stages: LoopStage[];
  /** 지금 할 단계 */
  current: LoopStageId;
  /** 고리를 몇 바퀴 돌았는지: 모의면접을 보고 돌아보기까지 끝낸 횟수 */
  rounds: number;
}

/** 모의면접을 볼 회사: 면접 날짜가 가까운 목표 먼저, 없으면 가장 최근 목표 (MockHero와 같은 판단) */
export function mockGoal(goals: Goal[], today: string): Goal | undefined {
  const live = goals.filter((g) => !g.archivedAt);
  const soon = live.filter((g) => g.interviewDate && g.interviewDate >= today).sort((a, b) => a.interviewDate.localeCompare(b.interviewDate));
  return soon[0] ?? [...live].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

/**
 * 돌아보기에서 할 일이 남았는지와 그 일. 한 면접의 돌아보기는 두 걸음이다:
 * 약했던 답의 경험을 대화로 채우고(loopReview.filledAt), 그 질문에 다시 답한다(같은 결과 안에서 첫 답과 비교).
 * 다시 답했거나 돌아보기를 넘겼으면(loopReview.skippedAt) 끝난 것으로 본다
 */
export function reviewOf(s: InterviewSession, profile: Profile): { status: string; href: string; action: string } | null {
  if (s.loopReview?.skippedAt) return null;
  const pick = experienceLoopPick(s, profile.experiences);
  if (pick && !pick.retried) {
    // 경험부터 채우고(말을 다듬기 전에 재료부터), 채웠으면 그 질문으로 다시 답한다
    if (!s.loopReview?.filledAt)
      return pick.card
        ? { status: `'${pick.card.title}' 채우기`, href: `#/me/discover/from/${s.id}`, action: '경험 더 꺼내기' }
        : { status: '빈 경험 찾기', href: `#/me/discover/from/${s.id}`, action: '대화로 경험 찾기' };
    return { status: `${pick.n}번 질문 다시 답하기`, href: retryHref(s.id, pick.questionId), action: '채운 경험으로 다시 답하기' };
  }
  if (pick) return null;
  // 경험 질문이 아닌 약한 답(지원 동기, 기술 질문)은 다시 답하기만
  const t = retryTarget(s);
  if (t && t.weak && !t.latest) return { status: `${t.n}번 질문 다시 답하기`, href: retryHref(s.id), action: `${t.n}번 질문 다시 답하기` };
  return null;
}

/** focusSessionId를 주면 돌아보기 단계를 그 면접으로 본다 (지난 결과 화면에서 그 결과의 할 일을 보여 주려고) */
export function careerLoop(profile: Profile, goals: Goal[], sessions: InterviewSession[], now = new Date(), focusSessionId?: string): CareerLoop {
  const today = now.toISOString().slice(0, 10);
  const doc = docJourney(profile, goals, now);
  const docStep = doc.steps.find((s) => s.id === doc.current)!;
  const cardsDone = doc.steps[0]!.done;
  const postingDone = doc.steps[2]!.done;
  const goal = mockGoal(goals, today);
  // 모의면접: 목표로 본 면접 (연습 탭의 짧은 연습은 빼고). 한 문항이라도 끝까지 평가받은 것
  const mocks = goals
    .flatMap((g) => goalSessions(sessions, g.id))
    .filter((s) => s.status === 'completed' && s.answers.some((a) => a.transcript.trim()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latest = (focusSessionId && mocks.find((m) => m.id === focusSessionId)) || mocks[0];
  const goalMocks = goal ? mocks.filter((s) => s.goalId === goal.id) : [];
  const open = latest ? reviewOf(latest, profile) : null;
  const rounds = mocks.filter((s) => !reviewOf(s, profile)).length;

  const docs: LoopStage = {
    id: 'docs',
    label: '서류 만들기',
    status: !cardsDone ? '경험 모으기부터' : postingDone ? `카드 ${profile.experiences.length}개` : docStep.status,
    // 경험이 있고 한 곳이라도 맞춰 썼으면 면접으로 넘어갈 수 있다. 공통 이력서 빈칸은 서류 단계 안에서 채운다
    done: cardsDone && postingDone,
    href: docStep.href,
    action: docStep.action,
  };
  const interview: LoopStage = {
    id: 'interview',
    label: '모의면접',
    status: !goal ? '회사 정하기' : goalMocks.length ? `${goal.company} ${goalMocks.length}번 봤어요` : `${goal.company} 아직이에요`,
    done: mocks.length > 0,
    href: goal ? `#/goal/${goal.id}/practice` : '#/jobs',
    action: goal ? `${goal.company} 모의면접 보기` : '공고 골라 목표 만들기',
  };
  const review: LoopStage = {
    id: 'review',
    label: '돌아보기',
    status: !latest ? '면접 뒤에 열려요' : open ? open.status : '다 돌아봤어요',
    done: !!latest && !open,
    href: open?.href ?? (latest ? `#/report/${latest.id}` : '#/practice'),
    action: open?.action ?? '지난 결과 보기',
  };
  const stages = [docs, interview, review];
  // 면접을 이미 봤으면 돌아보기가 먼저다 (서류가 덜 됐어도 방금 본 면접에서 배울 게 크다)
  let current: LoopStageId;
  if (latest && open) current = 'review';
  else if (!docs.done && !mocks.length) current = 'docs';
  else if (!mocks.length) current = 'interview';
  // 한 바퀴를 돌았으면: 서류가 덜 됐으면 서류로, 아니면 채운 경험으로 다시 면접
  else current = docs.done ? 'interview' : 'docs';
  return { stages, current, rounds };
}
