import { useEffect } from 'react';
import {
  coverLetterText,
  examForCompany,
  firstAttempts,
  goalSessions,
  isDesignRole,
  isDevRole,
  isExperiencedStage,
  isProductionRole,
  isSalesRole,
  recommendMock,
  retryHref,
  retryTarget,
  type Goal,
  type InterviewSession,
  type Profile,
  type TodayTask,
} from '@cc/core';
import { useSettings } from './store.ts';
import { useJourney } from './journey.ts';

/**
 * 처음 일주일은 핵심 고리만.
 * 공고로 목표 만들기 → 이 회사 서류 → 모의면접 → 약한 질문 다시 답하기.
 * 첫 실행 뒤 7일이 지나거나 고리를 한 바퀴 돌면(먼저 오는 쪽) 연습 탭과 오늘 화면이 다 열린다.
 * 그 전에는 나머지 연습을 "쓸 때"(practiceNeeds)만 꺼내고, 나머지는 "다른 연습 더 보기" 하나에 접어 둔다.
 */

export const FIRST_WEEK_DAYS = 7;

export type LoopStepKey = 'goal' | 'docs' | 'mock' | 'retry';

export interface CoreLoop {
  /** 단계마다 끝냈는지 */
  done: Record<LoopStepKey, boolean>;
  /** 아직 안 한 가장 앞 단계. 다 했으면 null */
  next: LoopStepKey | null;
  /** 다음 단계를 하러 갈 할 일. 오늘 화면과 연습 탭이 같은 것을 쓴다 */
  task: TodayTask | null;
}

export const LOOP_LABEL: Record<LoopStepKey, string> = {
  goal: '공고로 목표 만들기',
  docs: '이 회사 서류 쓰기',
  mock: '모의면접 보기',
  retry: '약한 질문 다시 답하기',
};

const LOOP_ORDER: LoopStepKey[] = ['goal', 'docs', 'mock', 'retry'];

/** 이 목표에 쓴 서류가 있는지: 양식에 맞춘 자소서, 공고에 맞춰 고친 자소서, 이 회사에 맞추기, 회사용 이력서 */
export function hasCompanyDocs(goal: Goal, profile: Profile): boolean {
  return (
    coverLetterText(goal).trim().length > 0 ||
    (goal.tailored?.length ?? 0) > 0 ||
    !!goal.fit ||
    (profile.resumeVersions ?? []).some((v) => v.goalId === goal.id)
  );
}

/** 이 목표로 본 모의면접 (한 문항이라도 답한 것) */
const mocksOf = (sessions: InterviewSession[], goalId: string) => goalSessions(sessions, goalId).filter((s) => s.answers.length > 0);

/** 같은 결과 안에서 한 질문에 두 번 이상 답했는지 (다시 답하기를 한 번이라도 했는지) */
const reanswered = (s: InterviewSession) => firstAttempts(s).length < s.answers.length;

export function coreLoop(goals: Goal[], sessions: InterviewSession[], profile: Profile): CoreLoop {
  const active = goals.filter((g) => !g.archivedAt);
  // 고리를 가장 멀리 간 목표 하나를 본다 (목표가 여러 개여도 한 바퀴는 한 회사로)
  const score = (g: Goal) => (hasCompanyDocs(g, profile) ? 1 : 0) + (mocksOf(sessions, g.id).length ? 2 : 0);
  const goal = [...active].sort((a, b) => score(b) - score(a) || b.createdAt.localeCompare(a.createdAt))[0];
  const mocks = goal ? mocksOf(sessions, goal.id) : [];
  // 다시 답할 약한 질문이 남아 있는 가장 최근 결과
  const weakLeft = mocks
    .filter((s) => s.status === 'completed')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .find((s) => {
      const t = retryTarget(s);
      return !!t && t.weak && !t.latest;
    });
  const done: CoreLoop['done'] = {
    goal: !!goal,
    docs: !!goal && hasCompanyDocs(goal, profile),
    mock: mocks.length > 0,
    // 다시 답했거나, 결과를 다 봤는데 다시 답할 만큼 약한 질문이 없었으면 끝난 것으로 본다
    retry: sessions.some((s) => s.answers.length && reanswered(s)) || (mocks.some((s) => s.status === 'completed') && !weakLeft),
  };
  const next = LOOP_ORDER.find((k) => !done[k]) ?? null;
  let task: TodayTask | null = null;
  if (next === 'goal') task = { kind: 'goal', title: '공고 골라 목표 만들기', detail: '공고 하나를 고르면 그 회사에 맞춰 서류와 면접 질문을 준비해요.', href: '#/jobs' };
  else if (goal && next === 'docs') task = { kind: 'roadmap', title: `${goal.company} 자소서 쓰기`, detail: `${goal.company} 공고 문항에 맞춰 내 경험으로 써요. 이 글에서 면접 질문이 나와요.`, href: `#/goal/${goal.id}/form` };
  else if (goal && next === 'mock') task = { kind: 'interview', title: `${goal.company} 모의면접 보기`, detail: '내 서류로 만든 질문 3개에 답해요. 지금 실력을 재 두면 나아진 게 보여요.', href: `#/goal/${goal.id}/practice` };
  else if (goal && next === 'retry' && weakLeft) {
    const t = retryTarget(weakLeft)!;
    task = { kind: 'retry', title: `${t.n}번 질문 다시 답하기`, detail: `${goal.company} 모의면접에서 가장 아쉬웠던 질문이에요. 다시 답하면 첫 시도와 나란히 비교해 드려요.`, href: retryHref(weakLeft.id) };
  }
  return { done, next, task };
}

/** 첫 일주일 안인지 (첫 실행 날짜가 없으면 아직 모르는 것이라 일주일 안으로 본다) */
export function inFirstWeek(firstRunAt: string | undefined, now = new Date()): boolean {
  if (!firstRunAt) return true;
  return now.getTime() - Date.parse(firstRunAt) < FIRST_WEEK_DAYS * 86400000;
}

/**
 * "쓸 때"가 된 연습. 이미 있는 판단을 그대로 쓴다:
 * - 토론, PT: 모의면접 방식 추천(recommendMock)이 공고와 전형 일정에서 읽은 형식
 * - 인적성(인성검사, 적성검사, 역량검사 게임): 전형 일정에 인적성이나 AI 역량검사가 있거나, 이 회사 인적성 형식(examForCompany)을 알 때
 * - 연봉 이야기: 경력 단계가 경력직일 때 (isExperiencedStage, 연봉 이야기 입구가 원래 쓰던 판단)
 * - 내 코드로 기술면접, 포트폴리오, 영업 롤플레이, 1분 답과 조별 면접: 연습 탭이 원래 쓰던 직무 판단(isDevRole 등)
 */
export interface PracticeNeeds {
  debate: Goal | null;
  pt: Goal | null;
  aptitude: Goal | null;
  salary: boolean;
  dev: boolean;
  design: boolean;
  sales: boolean;
  production: boolean;
}

export function practiceNeeds(goals: Goal[], sessions: InterviewSession[], profile: Profile): PracticeNeeds {
  const active = goals.filter((g) => !g.archivedAt);
  const roles = [...active.map((g) => g.role), ...profile.desiredRoles];
  const formatOf = (g: Goal) => recommendMock(g, sessions).format;
  return {
    debate: active.find((g) => formatOf(g) === 'debate') ?? null,
    pt: active.find((g) => formatOf(g) === 'pt') ?? null,
    aptitude:
      active.find((g) => (g.schedule ?? []).some((e) => e.kind === '인적성 검사' || e.kind === 'AI 역량검사')) ??
      active.find((g) => !!examForCompany(g.company, `${g.postingText ?? ''}\n${g.extraNotes ?? ''}`)) ??
      null,
    salary: isExperiencedStage(profile.careerStage),
    dev: roles.some(isDevRole),
    design: roles.some(isDesignRole),
    sales: roles.some(isSalesRole),
    production: roles.some(isProductionRole),
  };
}

export interface FirstWeek {
  /** 지금 핵심 고리만 보여 줄 때인지 */
  focus: boolean;
  loop: CoreLoop;
  needs: PracticeNeeds;
}

/** 첫 실행 날짜를 남기고(없으면), 지금 핵심 고리만 보여 줄지 정한다 */
export function useFirstWeek(): FirstWeek {
  const j = useJourney();
  const [settings, setSettings] = useSettings();
  useEffect(() => {
    if (settings.firstRunAt) return;
    // 예전부터 쓰던 사람은 가장 오래된 기록 날짜를 첫 실행으로 본다. 일주일이 지났으면 처음부터 다 보인다
    const dates = [...j.goals.map((g) => g.createdAt), ...j.sessions.map((s) => s.createdAt)].filter(Boolean).sort();
    const at = dates[0] ?? new Date().toISOString();
    setSettings((s) => (s.firstRunAt ? s : { ...s, firstRunAt: at }));
  }, [settings.firstRunAt]);
  const loop = coreLoop(j.goals, j.sessions, j.profile);
  const needs = practiceNeeds(j.goals, j.sessions, j.profile);
  return { focus: inFirstWeek(settings.firstRunAt) && loop.next !== null, loop, needs };
}
