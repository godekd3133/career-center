import type { Goal } from './journey.ts';
import type { PortfolioCase, PortfolioDraft } from './portfolio.schema.ts';
import { fitResearchText } from './companyFit.ts';
import type { Experience, Profile } from './types.ts';

/**
 * 마스터 포트폴리오와 공고 맞춤 포트폴리오.
 * - 마스터: 내 경험 전부를 회사(어디서)별로 묶어 기준, 문제, 행동, 협업, 결과 칸과 숫자 상자로 보여 준다. AI 없이 내가 쓴 그대로
 * - 맞춤: 공고마다 AI가 마스터에서 경험을 골라 사례로 나누고 공고 순서로 놓는다 (portfolio.schema.ts). 목표(Goal.portfolio)에 남긴다
 */

/** 만들 때마다, 피드백으로 고칠 때마다 한 판씩 쌓인다 */
export interface PortfolioVersion {
  id: string;
  draft: PortfolioDraft;
  createdAt: string;
  /** 이 판을 만든 피드백. 처음 만든 판이나 다시 만든 판은 비어 있다 */
  feedback?: string;
}

/** draft는 지금 보는 판. 예전에 저장된 것은 versions 없이 draft만 있다 */
export interface PortfolioDoc {
  draft: PortfolioDraft;
  updatedAt: string;
  versions?: PortfolioVersion[];
  current?: string;
}

/** 쌓아 두는 판 수. 넘으면 오래된 것부터 지운다 */
export const MAX_PORTFOLIO_VERSIONS = 10;

/** 판 목록. 예전 모양이면 지금 draft를 첫 판으로 */
export function portfolioVersions(doc: PortfolioDoc | undefined): PortfolioVersion[] {
  if (!doc) return [];
  return doc.versions?.length ? doc.versions : [{ id: 'v1', draft: doc.draft, createdAt: doc.updatedAt }];
}

/** 새 판을 쌓고 그 판을 지금 판으로 */
export function addPortfolioVersion(doc: PortfolioDoc | undefined, draft: PortfolioDraft, feedback = '', at = new Date().toISOString()): PortfolioDoc {
  const list = portfolioVersions(doc);
  const id = `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const versions = [...list, { id, draft, createdAt: at, ...(feedback.trim() ? { feedback: feedback.trim() } : {}) }].slice(-MAX_PORTFOLIO_VERSIONS);
  return { draft, updatedAt: at, versions, current: id };
}

/** 고른 판을 지금 판으로 */
export function pickPortfolioVersion(doc: PortfolioDoc, id: string): PortfolioDoc {
  const versions = portfolioVersions(doc);
  const v = versions.find((x) => x.id === id);
  return v ? { ...doc, draft: v.draft, versions, current: v.id } : doc;
}

/** 판 하나 지우기. 지금 판을 지우면 바로 앞 판이 지금 판이 된다. 마지막 한 판은 지우지 않는다 */
export function removePortfolioVersion(doc: PortfolioDoc, id: string): PortfolioDoc {
  const versions = portfolioVersions(doc);
  if (versions.length < 2) return doc;
  const i = versions.findIndex((x) => x.id === id);
  if (i < 0) return doc;
  const rest = versions.filter((x) => x.id !== id);
  const cur = currentVersionId(doc) === id ? rest[Math.max(0, i - 1)] : rest.find((x) => x.id === currentVersionId(doc)) ?? rest[rest.length - 1];
  return { ...doc, draft: cur.draft, versions: rest, current: cur.id };
}

export function currentVersionId(doc: PortfolioDoc | undefined): string {
  const list = portfolioVersions(doc);
  return doc?.current && list.some((x) => x.id === doc.current) ? doc.current : (list[list.length - 1]?.id ?? '');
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

/** 마스터 포트폴리오에서 다듬어 둔 사례 칸. 맞춤본은 이것을 골라 그대로 옮긴다 */
export type MasterCase = Pick<PortfolioCase, 'cardId' | 'title' | 'visual' | 'before' | 'after' | 'steps' | 'numbers' | 'rows' | 'table' | 'examples'>;

export interface PortfolioArgs {
  company: string;
  role: string;
  postingText: string;
  research: string;
  cards: { id: string; title: string; detail: string }[];
  /** 다듬어 둔 마스터 사례. 있으면 맞춤본의 사례 칸은 여기서 골라 옮긴다 */
  master?: MasterCase[];
  /** 마스터에 써 둔 회사와 상관없는 지원동기 두 칸 (왜 이 직무, 왜 나). 맞춤본은 그대로 옮긴다 */
  masterWhy?: { role: string; me: string };
}

/** 마스터 초안에서 지금 있는 경험의 사례만 꺼낸다 */
export function masterCases(master: Pick<PortfolioDraft, 'cases'> | undefined, cards: Pick<Experience, 'id'>[]): MasterCase[] {
  const ids = new Set(cards.map((c) => c.id));
  return (master?.cases ?? [])
    .filter((c) => ids.has(c.cardId))
    .map((c) => ({ cardId: c.cardId, title: c.title, visual: c.visual, before: c.before, after: c.after, steps: c.steps, numbers: c.numbers, rows: c.rows ?? [], table: c.table ?? { head: [], rows: [] }, examples: c.examples ?? [] }))
    .slice(0, 60);
}

/** 회사 자료: 회사 알아보기 요약에 출처가 붙은 사업 숫자를 더한다 (지원동기 숫자 카드는 출처가 있는 것만 쓴다) */
export function portfolioResearchText(goal: Pick<Goal, 'research'>): string {
  const facts = (goal.research?.businessFacts ?? []).map((f) => `- ${f.text}${f.when ? ` (${f.when})` : ''} [출처: ${f.source}]`);
  return [fitResearchText(goal), facts.length ? `사업 숫자:\n${facts.join('\n')}` : ''].filter(Boolean).join('\n').slice(0, 7000);
}

export function portfolioArgs(goal: Pick<Goal, 'company' | 'role' | 'postingText' | 'research'>, cards: Experience[], master?: Pick<PortfolioDraft, 'cases'> & { motive?: PortfolioDraft['motive'] }): PortfolioArgs {
  const fromMaster = masterCases(master, cards);
  const why = master?.motive?.why;
  return {
    ...(fromMaster.length ? { master: fromMaster } : {}),
    ...(why?.role || why?.me ? { masterWhy: { role: why.role ?? '', me: why.me ?? '' } } : {}),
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
