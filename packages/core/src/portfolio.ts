import type { Goal } from './journey.ts';
import type { PortfolioDraft } from './portfolio.schema.ts';
import { fitResearchText } from './companyFit.ts';
import type { Experience, Profile } from './types.ts';

/**
 * 마스터 포트폴리오와 공고 맞춤 포트폴리오.
 * - 마스터: 내 경험 전부를 회사(어디서)별로 묶어 기준, 문제, 행동, 협업, 결과 칸과 숫자 상자로 보여 준다. AI 없이 내가 쓴 그대로
 * - 맞춤: 공고마다 AI가 마스터에서 경험을 골라 사례로 나누고 공고 순서로 놓는다 (portfolio.schema.ts). 목표(Goal.portfolio)에 남긴다
 */

export interface PortfolioDoc {
  draft: PortfolioDraft;
  updatedAt: string;
}

/** AI에게 넘길 경험 한 장. 마스터 포트폴리오 칸 이름 그대로 */
export function portfolioCardDetail(c: Experience): string {
  const metric = c.metric?.after ? `숫자 ${c.metric.label} ${c.metric.before ? `${c.metric.before} → ` : ''}${c.metric.after}` : '';
  return [
    [c.org, c.period, c.role].filter(Boolean).join(', '),
    c.scope && `맡은 범위 ${c.scope}`,
    c.situation && `상황 ${c.situation}`,
    c.criteria && `기준 ${c.criteria}`,
    c.action && `한 일 ${c.action}`,
    c.collab && `협업 ${c.collab}`,
    c.result && `결과 ${c.result}`,
    metric,
    c.skills.length ? `쓴 기술 ${c.skills.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' / ')
    .slice(0, 2000);
}

export interface PortfolioArgs {
  company: string;
  role: string;
  postingText: string;
  research: string;
  cards: { id: string; title: string; detail: string }[];
}

/** 회사 자료: 회사 알아보기 요약에 출처가 붙은 사업 숫자를 더한다 (지원동기 숫자 카드는 출처가 있는 것만 쓴다) */
export function portfolioResearchText(goal: Pick<Goal, 'research'>): string {
  const facts = (goal.research?.businessFacts ?? []).map((f) => `- ${f.text}${f.when ? ` (${f.when})` : ''} [출처: ${f.source}]`);
  return [fitResearchText(goal), facts.length ? `사업 숫자:\n${facts.join('\n')}` : ''].filter(Boolean).join('\n').slice(0, 7000);
}

export function portfolioArgs(goal: Pick<Goal, 'company' | 'role' | 'postingText' | 'research'>, cards: Experience[]): PortfolioArgs {
  return {
    company: goal.company,
    role: goal.role,
    postingText: goal.postingText.slice(0, 12000),
    research: portfolioResearchText(goal),
    cards: cards.slice(0, 40).map((c) => ({ id: c.id, title: c.title, detail: portfolioCardDetail(c) })),
  };
}

/** 마스터 포트폴리오를 AI로 다듬을 때 넘길 값. 경험은 어디서별로 묶은 순서 그대로 */
export function masterPortfolioArgs(profile: Pick<Profile, 'experiences' | 'desiredRoles'>): PortfolioArgs {
  const cards = masterGroups(profile).flatMap((g) => g.items.map((i) => i.card));
  return {
    company: '',
    role: profile.desiredRoles.join(', '),
    postingText: '',
    research: '',
    cards: cards.slice(0, 40).map((c) => ({ id: c.id, title: c.title, detail: portfolioCardDetail(c) })),
  };
}

/** 마스터 포트폴리오의 칸. 비어 있는 칸은 넣지 않는다 */
export type MasterField = 'situation' | 'criteria' | 'action' | 'collab' | 'result';
export const MASTER_FIELD_LABEL: Record<MasterField, string> = { situation: '문제', criteria: '기준', action: '행동', collab: '협업', result: '결과' };
const MASTER_ORDER: MasterField[] = ['situation', 'criteria', 'action', 'collab', 'result'];

export interface MasterGroup {
  org: string;
  roles: string[];
  periods: string[];
  items: { card: Experience; fields: { key: MasterField; label: string; text: string }[] }[];
}

/** 경험을 어디서(org)별로 묶는다. 처음 나온 순서를 지키고, 어디서가 비면 "그 밖의 경험"으로 */
export function masterGroups(profile: Pick<Profile, 'experiences'>): MasterGroup[] {
  const groups = new Map<string, MasterGroup>();
  for (const card of profile.experiences) {
    const org = card.org.trim() || '그 밖의 경험';
    const g = groups.get(org) ?? { org, roles: [], periods: [], items: [] };
    if (card.role?.trim() && !g.roles.includes(card.role.trim())) g.roles.push(card.role.trim());
    if (card.period.trim() && !g.periods.includes(card.period.trim())) g.periods.push(card.period.trim());
    g.items.push({
      card,
      fields: MASTER_ORDER.filter((k) => (card[k] ?? '').trim()).map((k) => ({ key: k, label: MASTER_FIELD_LABEL[k], text: (card[k] ?? '').trim() })),
    });
    groups.set(org, g);
  }
  return [...groups.values()];
}

/** 마스터 표지 한 줄: 숫자가 가장 큰 맡은 범위 하나로 "가맹점 약 100곳을 맡아 본 지원자" 모양. 없으면 빈 문자열 */
export function masterHeadline(profile: Pick<Profile, 'experiences'>): string {
  const scopes = profile.experiences.map((c) => c.scope?.trim() ?? '').filter((s) => /\d/.test(s));
  return scopes[0] ?? '';
}

/** 사례가 가리키는 경험. 지운 경험이면 undefined */
export function caseCard(cards: Experience[], cardId: string): Experience | undefined {
  return cards.find((c) => c.id === cardId);
}
