import type { Goal } from './journey.ts';
import { standardResumeParts, type StandardResumePart } from './resume.ts';
import type { Profile } from './types.ts';

/**
 * 서류 만들기 세 걸음: 대화로 경험 모으기 → 공통 이력서 채우기 → 공고에 맞춰 자소서와 이력서 쓰기.
 * 어느 화면에 있든 지금 어디까지 왔고 다음에 누를 곳이 어디인지 한 줄로 보여 준다.
 * 걸음마다 내 기록(카드 수, 이력서 채운 정도, 회사 이름)을 짚어 말한다
 */
export type DocStepId = 'experience' | 'common' | 'posting';

export interface DocStep {
  id: DocStepId;
  label: string;
  /** 지금 상태를 짧게 ("카드 3개", "80%", "토스 자소서 썼어요") */
  status: string;
  done: boolean;
  href: string;
  /** 이 걸음으로 가는 버튼 말 */
  action: string;
}

export interface DocJourney {
  steps: DocStep[];
  /** 지금 할 걸음. 다 했으면 마지막 걸음 */
  current: DocStepId;
}

/** 공통 이력서의 빈 칸을 채우러 가는 곳 */
const FILL: Record<StandardResumePart, { href: string; action: string }> = {
  experiences: { href: '#/me/discover', action: '대화로 경험 찾기' },
  education: { href: '#/me/resume', action: '학력 넣기' },
  basic: { href: '#/me/profile', action: '희망 직무 넣기' },
  strengths: { href: '#/me/profile', action: '강점과 기술 넣기' },
  motivation: { href: '#/me/profile', action: '이루고 싶은 것 넣기' },
};

/** 이 목표에 회사 맞춤 자소서를 썼는지 (양식 맞춤 쓰기나 공고 맞춤 고치기) */
export function goalLetterWritten(g: Pick<Goal, 'formRewrite' | 'tailored'>): boolean {
  return (g.formRewrite?.items ?? []).some((it) => it.text.trim()) || (g.tailored?.length ?? 0) > 0;
}

/** 맞춤 서류를 쓸 목표: 아직 안 쓴 것 중 마감이 가까운 것, 없으면 가장 최근 것 */
export function nextDocGoal(goals: Goal[], now = new Date()): Goal | null {
  const live = goals.filter((g) => !g.archivedAt);
  if (!live.length) return null;
  const today = now.toISOString().slice(0, 10);
  const todo = live
    .filter((g) => !goalLetterWritten(g))
    .sort((a, b) => {
      const da = a.posting?.deadline && a.posting.deadline >= today ? a.posting.deadline : '9999';
      const db = b.posting?.deadline && b.posting.deadline >= today ? b.posting.deadline : '9999';
      return da === db ? b.createdAt.localeCompare(a.createdAt) : da.localeCompare(db);
    });
  return todo[0] ?? [...live].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

export function docJourney(profile: Profile, goals: Goal[], now = new Date()): DocJourney {
  const cards = profile.experiences.length;
  const { percent, missing } = standardResumeParts(profile);
  const live = goals.filter((g) => !g.archivedAt);
  const written = live.filter(goalLetterWritten);
  const goal = nextDocGoal(goals, now);
  const fill = missing.find((m) => m !== 'experiences');

  const steps: DocStep[] = [
    {
      id: 'experience',
      label: '경험 모으기',
      status: cards ? `카드 ${cards}개` : '아직 없어요',
      done: cards > 0,
      href: '#/me/discover',
      action: cards ? '경험 더 꺼내기' : '대화로 경험 찾기',
    },
    {
      id: 'common',
      label: '공통 이력서',
      status: `${percent}%`,
      done: missing.length === 0,
      href: fill ? FILL[fill].href : '#/me/resume',
      action: fill ? FILL[fill].action : '이력서 보기',
    },
    {
      id: 'posting',
      label: '공고 맞춤',
      status: written.length ? `${written.length}곳 썼어요` : goal ? `${goal.company} 남았어요` : '공고 고르기',
      done: written.length > 0 && (!goal || goalLetterWritten(goal)),
      href: goal ? `#/goal/${goal.id}/${goalLetterWritten(goal) ? 'tailor' : 'form'}` : '#/jobs',
      action: goal ? (goalLetterWritten(goal) ? `${goal.company} 자소서 다듬기` : `${goal.company} 자소서 쓰기`) : '맞는 공고 고르기',
    },
  ];
  // 경험이 하나도 없으면 공통 이력서도 공고 맞춤도 쓸 재료가 없어서 경험부터
  const current = steps.find((s) => !s.done)?.id ?? 'posting';
  return { steps, current };
}
