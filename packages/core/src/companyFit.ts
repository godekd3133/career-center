import { z } from 'zod';
import type { Goal } from './journey.ts';
import type { Experience } from './types.ts';

/**
 * 이 회사에 맞추기 (20분짜리 짧은 흐름).
 * 한 곳에 2~3시간은 엄두가 안 나지만 20~30분이면 한다. 대신 써 주지는 않는다.
 * 1. 회사 알아보기 결과로 세 줄: 회사가 무엇을 만드는지, 이 직무에게 무엇을 원하는지, 하나 더
 * 2. 내 경험 카드와 포트폴리오 중 이 회사에 가장 맞는 것 하나와 이유 한 줄
 * 3. 첫 문단에 어떤 이야기를 꺼낼지 한 줄. 문단은 사용자가 직접 쓴다
 * 다 쓴 글은 "공고에 맞춰 고치기"(tailor.ts)로 이어진다. 판단은 AI가, 서버(apps/server/src/companyFit.ts)는 지어낸 카드와 숫자만 거른다.
 */

export const CompanyFit = z.object({
  lines: z
    .array(
      z.object({
        kind: z.enum(['makes', 'wants', 'note']).describe('makes: 회사가 무엇을 만드는지, wants: 이 직무에게 무엇을 원하는지, note: 지원자가 알아 두면 좋은 것 하나(최근 소식, 일하는 방식)'),
        text: z.string().describe('해요체 한 문장, 50자 안팎. 제공된 자료에 있는 것만'),
      }),
    )
    .describe('정확히 3줄. makes, wants, note 순서'),
  pick: z.object({
    source: z.enum(['card', 'portfolio', 'none']).describe('card: 경험 카드, portfolio: 포트폴리오 원문의 프로젝트, none: 맞는 것이 없음'),
    title: z.string().describe('card면 경험 카드 제목 그대로, portfolio면 포트폴리오 원문에 적힌 프로젝트 이름 그대로, none이면 빈 문자열'),
    why: z.string().describe('이 회사에 이게 가장 맞는 이유 한 문장, 해요체. 카드나 포트폴리오에 적힌 일만'),
  }),
  opening: z.string().describe('첫 문단에 꺼낼 이야기 한 줄. "~ 장면으로 시작해 보세요"처럼 무엇을 쓸지만 짚고, 문단을 대신 쓰지 않음. none이면 어떤 경험이 있으면 좋을지'),
  others: z
    .array(z.object({ source: z.enum(['card', 'portfolio']), title: z.string(), why: z.string().describe('한 문장') }))
    .describe('그다음으로 맞는 후보 0~2개'),
});
export type CompanyFit = z.infer<typeof CompanyFit>;
export type FitPick = Omit<CompanyFit['pick'], 'source'> & { source: 'card' | 'portfolio' };

/** 이 목표에 저장한 맞추기 */
export interface CompanyFitDoc {
  result: CompanyFit;
  /** 사용자가 고른 이야기 제목 (AI가 고른 것에서 바꿀 수 있다) */
  chosen: string;
  /** 사용자가 직접 쓴 첫 문단 */
  opening: string;
  /** 끝낸 단계 */
  done: FitStepKey[];
  updatedAt: string;
}

export type FitStepKey = 'read' | 'pick' | 'write';

/** 단계마다 걸리는 시간(분). 모두 더한 것이 화면 위에 보이는 "약 20분" */
export const FIT_STEPS: { key: FitStepKey; title: string; minutes: number }[] = [
  { key: 'read', title: '회사 세 줄 읽기', minutes: 3 },
  { key: 'pick', title: '내 이야기 하나 고르기', minutes: 5 },
  { key: 'write', title: '첫 문단 직접 쓰기', minutes: 12 },
];

/** 남은 시간(분). 끝낸 단계는 뺀다 */
export function fitMinutesLeft(done: readonly FitStepKey[] = []): number {
  return FIT_STEPS.filter((s) => !done.includes(s.key)).reduce((n, s) => n + s.minutes, 0);
}

export const FIT_TOTAL_MINUTES = fitMinutesLeft();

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

/** 화면에서 서버로 보낼 값 */
export function companyFitArgs(goal: Pick<Goal, 'company' | 'role' | 'postingText' | 'research'>, cards: Experience[], portfolioText: string): CompanyFitArgs {
  return {
    company: goal.company,
    role: goal.role,
    postingText: goal.postingText.slice(0, 12000),
    research: fitResearchText(goal),
    cards: cards.slice(0, 40).map(fitCardLine),
    portfolio: portfolioText.trim().slice(0, 8000),
  };
}

/** 고를 수 있는 이야기: AI가 고른 것 먼저, 그다음 다른 후보 */
export function fitChoices(r: CompanyFit): FitPick[] {
  const out: FitPick[] = [];
  if (r.pick.source !== 'none' && r.pick.title) out.push({ source: r.pick.source, title: r.pick.title, why: r.pick.why });
  for (const o of r.others) if (o.title && !out.some((x) => x.title === o.title)) out.push(o);
  return out;
}
