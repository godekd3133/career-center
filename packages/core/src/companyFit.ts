import type { Goal, Quest } from './journey.ts';
import type { Experience, Profile } from './types.ts';
import type { CompanyFitLegacy, CompanyFitPlan, FitNeed, FitTodo } from './companyFit.schema.ts';

/**
 * 이 회사에 맞추기.
 * 1. 회사가 바라는 것(공고, 인재상, 직무 기대)과 내 스펙(경험 카드, 기술, 자격증, 포트폴리오)을 견줘 맞는 점과 모자란 점을 본다
 * 2. 모자란 곳을 채울 할 일을 AI가 추천한다 (자격증, 경험 정리, 면접 연습, 포트폴리오 보강)
 * 3. 고른 할 일은 이 목표의 준비 과제(Quest)로 담겨, 목표 화면의 준비하기에서도 같이 보이고 끝낸 만큼 진행도가 오른다
 * 판단은 AI가, 서버(apps/server/src/companyFit.ts)는 지어낸 카드, 기술, 숫자와 공고에 없는 자격증만 거른다.
 */

/** 이 목표에 저장한 맞추기 */
export interface CompanyFitDoc {
  /** 견주기와 추천 할 일 */
  plan?: CompanyFitPlan;
  updatedAt: string;
  // 아래는 예전 흐름(첫 문단 직접 쓰기)에서 저장한 값. 지우지 않고 읽기만 한다
  result?: CompanyFitLegacy;
  /** 예전에 고른 이야기 제목 */
  chosen?: string;
  /** 예전에 직접 쓴 첫 문단 */
  opening?: string;
  done?: ('read' | 'pick' | 'write')[];
}

/** 경험 카드를 AI에 넘길 한 줄. 카드에 적힌 것만 */
export function fitCardLine(c: Experience): { title: string; detail: string } {
  return {
    title: c.title,
    detail: [c.org && `${c.org}${c.period ? `, ${c.period}` : ''}`, c.situation && `상황 ${c.situation}`, c.action && `한 일 ${c.action}`, c.result && `결과 ${c.result}`, c.skills.length ? `쓴 기술 ${c.skills.join(', ')}` : '']
      .filter(Boolean)
      .join(' / ')
      .slice(0, 1500),
  };
}

export interface CompanyFitArgs {
  company: string;
  role: string;
  postingText: string;
  research: string;
  cards: { title: string; detail: string }[];
  skills: string[];
  certs: string[];
  /** 경력 단계, 희망 직무, 스스로 꼽은 강점 (이름은 넣지 않는다) */
  profile: string;
  portfolio: string;
}

/** 회사 알아보기 결과를 AI에 넘길 글로. 확인한 것만 넣는다 */
export function fitResearchText(goal: Pick<Goal, 'research'>): string {
  const r = goal.research;
  if (!r) return '';
  const lines: string[] = [];
  if (r.companySummary) lines.push(`회사가 하는 일: ${r.companySummary}`);
  if (r.products?.length) lines.push(`제품: ${r.products.map((p) => (p.note ? `${p.name}(${p.note})` : p.name)).join(', ')}`);
  if (r.recentNews?.length) lines.push(`최근 소식: ${r.recentNews.map((n) => n.title).join(' / ')}`);
  if (r.talentTraits.length) lines.push(`인재상: ${r.talentTraits.map((t) => `${t.trait}(${t.description})`).join(', ')}`);
  if (r.roleExpectations.length) lines.push(`이 직무에 바라는 것: ${r.roleExpectations.join(', ')}`);
  return lines.join('\n').slice(0, 5000);
}

const STAGE_TEXT: Record<string, string> = { student: '학생', 'new-grad': '졸업 예정 또는 신입', junior: '주니어', mid: '경력', senior: '시니어' };

type FitProfile = Pick<Profile, 'skills' | 'portfolioText' | 'strengths' | 'desiredRoles' | 'careerStage' | 'certifications'>;

/** 화면에서 서버로 보낼 값 */
export function companyFitArgs(goal: Pick<Goal, 'company' | 'role' | 'postingText' | 'research'>, cards: Experience[], profile: FitProfile): CompanyFitArgs {
  const about = [
    profile.careerStage && `경력 단계: ${STAGE_TEXT[profile.careerStage] ?? profile.careerStage}`,
    profile.desiredRoles.length ? `희망 직무: ${profile.desiredRoles.join(', ')}` : '',
    profile.strengths.length ? `스스로 꼽은 강점: ${profile.strengths.join(', ')}` : '',
  ].filter(Boolean);
  // 경험 카드에 적힌 기술도 내 기술로 함께 본다
  const skills = [...new Set([...profile.skills, ...cards.flatMap((c) => c.skills)].map((s) => s.trim()).filter(Boolean))];
  return {
    company: goal.company,
    role: goal.role,
    postingText: goal.postingText.slice(0, 12000),
    research: fitResearchText(goal),
    cards: cards.slice(0, 40).map(fitCardLine),
    skills: skills.slice(0, 60).map((s) => s.slice(0, 80)),
    certs: (profile.certifications ?? []).map((c) => c.name.trim()).filter(Boolean).slice(0, 20),
    profile: about.join('\n').slice(0, 1000),
    portfolio: profile.portfolioText.trim().slice(0, 8000),
  };
}

/** 맞는 점과 모자란 점으로 나눈다. partial은 두 쪽 모두에 보인다 */
export function fitNeedGroups(plan: CompanyFitPlan): { matches: FitNeed[]; gaps: FitNeed[] } {
  return {
    matches: plan.needs.filter((n) => n.status !== 'gap' && n.mine),
    gaps: plan.needs.filter((n) => n.status !== 'match'),
  };
}

const squash = (s: string) => s.replace(/[\s.,!?~"'()[\]·]/g, '').toLowerCase();

/** 이 맞추기에서 담은 과제 (뺀 것은 제외) */
export function fitQuests(goalId: string, quests: Quest[]): Quest[] {
  return quests.filter((q) => q.goalId === goalId && q.from === 'fit' && q.status !== 'dropped');
}

/** 추천 할 일이 이미 이 목표의 과제로 있는지 (맞추기에서 담았든 다른 곳에서 담았든 같은 제목이면) */
export function fitTodoTaken(goalId: string, todo: Pick<FitTodo, 'title'>, quests: Quest[]): Quest | undefined {
  const t = squash(todo.title);
  return quests.find((q) => q.goalId === goalId && q.status !== 'dropped' && squash(q.title) === t);
}

/** 고른 할 일을 이 목표의 준비 과제로. 담는 순간 하는 중(accepted)이 된다 */
export function fitTodoQuest(todo: FitTodo, goalId: string, plan: CompanyFitPlan, id: string, now = new Date()): Quest {
  const need = plan.needs.find((n) => n.need === todo.need);
  return {
    id,
    goalId,
    title: todo.title,
    why: todo.why,
    doneWhen: todo.doneWhen,
    round: todo.round,
    tier: 'recommended',
    category: todo.category,
    target: todo.need || todo.title,
    sourceQuote: need?.quote || null,
    links: [],
    effort: todo.effort,
    status: 'accepted',
    createdAt: now.toISOString(),
    from: 'fit',
  };
}

/** 담은 할 일의 진행도 */
export function fitProgress(goalId: string, quests: Quest[]): { done: number; total: number } {
  const mine = fitQuests(goalId, quests);
  return { done: mine.filter((q) => q.status === 'done').length, total: mine.length };
}

export type FitStepKey = 'compare' | 'pick' | 'track';

export const FIT_STEPS: { key: FitStepKey; title: string }[] = [
  { key: 'compare', title: '나와 견줘 보기' },
  { key: 'pick', title: '할 일 고르기' },
  { key: 'track', title: '하나씩 끝내기' },
];

/** 끝낸 단계: 견주기를 받았으면 1, 할 일을 담았으면 2, 담은 것을 다 끝냈으면 3 */
export function fitStepsDone(doc: CompanyFitDoc | undefined, goalId: string, quests: Quest[]): FitStepKey[] {
  const out: FitStepKey[] = [];
  if (!doc?.plan) return out;
  out.push('compare');
  const p = fitProgress(goalId, quests);
  if (p.total) out.push('pick');
  if (p.total && p.done === p.total) out.push('track');
  return out;
}

/** 예전 흐름에서 직접 쓴 첫 문단. 새 흐름에서도 잃지 않게 보여 준다 */
export function fitLegacyOpening(doc: CompanyFitDoc | undefined): string {
  return doc?.opening?.trim() ?? '';
}
