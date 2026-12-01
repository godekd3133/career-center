import type { Experience } from './types.ts';
import type { GapItem, Goal, Quest, QuestTier, WeaknessMap } from './journey.ts';
import { withJosa } from './jobs.ts';
import { daysUntil, localDay } from './date.ts';

/**
 * 남은 일정에 맞춘 과제 계획 (③ 준비하기).
 * 면접일(없으면 서류 마감)까지 하루에 쓸 시간으로 과제를 날짜에 놓는다. 필수부터 넣고,
 * 안 들어가는 과제는 제목의 개수를 줄이거나 "시간 나면"으로 내린다. 모두 규칙으로 계산하고
 * 문구에는 공고 인용, 경험 카드 이름, 약점 지도 횟수처럼 이미 있는 것만 쓴다.
 * 담는 건 사용자가 "모두 담기"를 누를 때만 (planToQuests). 날짜는 저장하지만 화면에서는 늘 오늘부터 다시 놓아서
 * 하루를 건너뛰거나 일찍 끝내면 남은 날로 저절로 다시 짜인다 (livePlan).
 */

export const DAILY_MINUTE_CHOICES = [30, 60, 120, 180] as const;
export const DEFAULT_DAILY_MINUTES = 60;

/** "1시간", "30분" 같은 짧은 말 */
export function minutesLabel(min: number): string {
  if (min < 60) return `${Math.max(5, Math.round(min / 5) * 5)}분`;
  const h = Math.floor(min / 60);
  const m = Math.round((min % 60) / 10) * 10;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

/**
 * AI가 적은 예상 기간을 작업 시간(분)으로. 분과 시간은 적힌 그대로,
 * 하루는 2시간, 1주는 7시간, 1달은 30시간으로 본다 ("1~2주"는 앞 숫자)
 */
export function effortMinutes(effort: string | undefined): number {
  const t = (effort ?? '').replace(/\s+/g, '');
  const n = Number(t.match(/\d+(?:\.\d+)?/)?.[0] ?? 1) || 1;
  // "2시간 20분"처럼 시간과 분이 같이 있으면 더한다
  const h = t.match(/(\d+(?:\.\d+)?)시간/);
  const m = t.match(/(\d+)분/);
  if (h || m) return Math.round(Number(h?.[1] ?? 0) * 60 + Number(m?.[1] ?? 0));
  if (/반나절/.test(t)) return 120;
  if (/일주일|주/.test(t)) return n * 420;
  if (/달|개월/.test(t)) return n * 1800;
  if (/하루|일/.test(t)) return (/하루/.test(t) ? 1 : n) * 120;
  return 60;
}

export type PlanEndLabel = '면접' | '서류 마감' | '지원 목표일';

/** 마감일이 없을 때 잡는 지원 목표일의 범위 (전날 마무리 하루 포함) */
export const IDEAL_MIN_DAYS = 7;
export const IDEAL_MAX_DAYS = 28;

/**
 * 계획이 끝나는 날: 면접일, 없으면 아직 지원하지 않은 서류 마감일.
 * 마감일이 없는 공고(상시)면 work로 알맞은 지원 목표일을 잡는다 (idealEnd). work가 없으면 null
 */
export function planEnd(
  goal: Pick<Goal, 'interviewDate' | 'interviewTbd' | 'posting' | 'application'>,
  today = new Date(),
  work?: { items: PlanItem[]; dailyMinutes: number; skip?: string[] },
): { date: string; label: PlanEndLabel; ideal?: boolean } | null {
  if (goal.interviewDate && !goal.interviewTbd && daysUntil(goal.interviewDate, today) >= 0) return { date: goal.interviewDate, label: '면접' };
  const deadline = goal.posting?.deadline;
  if (deadline && !goal.application && daysUntil(deadline, today) >= 0) return { date: deadline, label: '서류 마감' };
  if (!deadline && !goal.application && work) return { date: idealEnd(work.items, work.dailyMinutes, today, work.skip), label: '지원 목표일', ideal: true };
  return null;
}

/**
 * 마감일이 없을 때 알맞은 지원 목표일. 저장한 계획이 있으면 그 마지막 과제 날에 마무리 하루를 더한 날을 그대로 쓴다 (날마다 밀리지 않게).
 * 없으면 뺀 것을 뺀 과제 시간을 하루 쓸 시간으로 나눈 날 수에 전날 마무리 하루를 더하고 7~28일로 맞춘다
 */
export function idealEnd(items: PlanItem[], dailyMinutes: number, today = new Date(), skip: string[] = []): string {
  const day = localDay(today);
  const saved = items.map((x) => x.plannedUntil ?? x.plannedFor ?? '').filter(Boolean).sort().pop();
  if (saved) {
    const end = addDays(saved, 2);
    if (end > day) return end;
  }
  const daily = Math.max(10, dailyMinutes);
  const out = new Set(skip);
  const need = items.filter((x) => !out.has(x.id)).reduce((sum, x) => sum + effortMinutes(x.effort), 0);
  const days = Math.min(IDEAL_MAX_DAYS, Math.max(IDEAL_MIN_DAYS, Math.ceil(need / daily) + 1));
  return addDays(day, days);
}

/** 계획에 넣을 수 있는 것: 제안된 과제, 담은 과제, 아직 과제가 아닌 이력서 빈칸이나 약점 연습 */
export interface PlanItem {
  id: string;
  title: string;
  effort: string;
  tier: QuestTier;
  round?: Quest['round'];
  target?: string;
  sourceQuote?: string | null;
  weaknessKey?: string;
  /** 이미 담은 과제 */
  accepted?: boolean;
  /** 저장해 둔 계획의 시작일과 끝날 (담은 과제만) */
  plannedFor?: string;
  plannedUntil?: string;
}

export interface PlanSlot {
  id: string;
  title: string;
  /** 줄인 과제: 원래 개수와 줄인 개수 */
  trimmed?: { from: number; to: number; original: string };
  minutes: number;
  start: string;
  end: string;
  /** 날마다 쓰는 시간 */
  days: { date: string; minutes: number }[];
}

export interface QuestPlan {
  end: { date: string; label: PlanEndLabel; ideal?: boolean };
  /** 과제에 쓸 수 있는 날 수 (끝나는 날 전날은 리허설과 제출 마무리로 비운다) */
  days: number;
  dailyMinutes: number;
  slots: PlanSlot[];
  later: { id: string; title: string; effort: string; reason: 'skipped' | 'long' }[];
}

const COUNTED = /(\d+)\s*(개|건|편|문제|문항|회|번|장|곳|권|가지|케이스|사례)/;

/** 제목의 개수를 남은 시간 비율만큼 줄인다 ("사례 30개" → "사례 10개"). 줄일 개수가 없으면 null */
export function trimTitle(title: string, ratio: number): { title: string; from: number; to: number } | null {
  const m = title.match(COUNTED);
  if (!m) return null;
  const from = Number(m[1]);
  let to = Math.floor(from * ratio);
  if (to >= 10) to = Math.floor(to / 5) * 5;
  if (from < 2 || to < 1 || to >= from) return null;
  return { title: title.replace(m[0], m[0].replace(m[1], String(to))), from, to };
}

const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return localDay(new Date(y, m - 1, d + n));
};

/** 필수 먼저, 담은 것 먼저, 끝나는 전형에 맞는 것 먼저. 그다음 저장한 계획의 날짜 순, 나머지는 원래 순서 */
function priority(items: PlanItem[], endLabel: QuestPlan['end']['label']): PlanItem[] {
  const round = endLabel === '면접' ? '면접' : '서류';
  const score = (x: PlanItem) => (x.tier === 'required' ? 0 : 4) + (x.accepted ? 0 : 2) + (x.round === round ? 0 : 1);
  return items.map((x, i) => ({ x, i })).sort((a, b) => score(a.x) - score(b.x) || (a.x.plannedFor ?? '').localeCompare(b.x.plannedFor ?? '') || (a.x.plannedUntil ?? '').localeCompare(b.x.plannedUntil ?? '') || a.i - b.i).map((v) => v.x);
}

/** 저장한 계획에서 오늘 전까지 지난 몫을 뺀 남은 시간. 하루짜리가 지났으면 통째로 오늘로 옮긴다 */
function remainingMinutes(item: PlanItem, need: number, daily: number, today: string): number {
  if (!item.plannedFor || item.plannedFor >= today) return need;
  const span = daysUntil(item.plannedUntil ?? item.plannedFor, new Date(`${item.plannedFor}T12:00:00`)) + 1;
  if (span <= 1) return need;
  const passed = Math.min(span, daysUntil(today, new Date(`${item.plannedFor}T12:00:00`)));
  return Math.max(Math.min(need, daily), Math.round(need * (1 - passed / span)));
}

/**
 * 과제를 오늘부터 날짜에 놓는다. skip에 든 것은 "시간 나면"으로.
 * 다 들어가면 그대로, 안 들어가면 필수는 바로 줄이고 권장은 짧은 것을 먼저 넣은 뒤 남은 시간에 줄여 넣는다
 */
export function planQuests(args: { goal: Pick<Goal, 'interviewDate' | 'interviewTbd' | 'posting' | 'application'>; items: PlanItem[]; dailyMinutes: number; skip?: string[]; today?: Date }): QuestPlan | null {
  const now = args.today ?? new Date();
  const end = planEnd(args.goal, now, { items: args.items, dailyMinutes: args.dailyMinutes, skip: args.skip });
  if (!end) return null;
  const today = localDay(now);
  const daily = Math.max(10, args.dailyMinutes);
  const days = Math.max(0, daysUntil(end.date, now) - 1);
  const skip = new Set(args.skip ?? []);
  const later: QuestPlan['later'] = [];
  const placed: { item: PlanItem; minutes: number; trimmed?: PlanSlot['trimmed']; title: string }[] = [];
  let left = days * daily;
  const aside: { item: PlanItem; need: number }[] = [];
  for (const item of priority(args.items, end.label)) {
    if (skip.has(item.id)) {
      later.push({ id: item.id, title: item.title, effort: item.effort, reason: 'skipped' });
      continue;
    }
    const need = remainingMinutes(item, effortMinutes(item.effort), daily, today);
    if (need <= left) {
      placed.push({ item, minutes: need, title: item.title });
      left -= need;
    } else if (item.tier === 'required') {
      const t = left > 0 ? trimTitle(item.title, left / need) : null;
      if (t && t.to / t.from >= 0.25) {
        const minutes = Math.round((need * t.to) / t.from);
        placed.push({ item, minutes, title: t.title, trimmed: { from: t.from, to: t.to, original: item.title } });
        left -= minutes;
      } else later.push({ id: item.id, title: item.title, effort: item.effort, reason: 'long' });
    } else aside.push({ item, need });
  }
  // 권장 과제 중 통째로는 안 들어간 것: 남은 시간에 줄여서
  for (const { item, need } of aside) {
    const t = left > 0 ? trimTitle(item.title, left / need) : null;
    if (t && t.to / t.from >= 0.25) {
      const minutes = Math.round((need * t.to) / t.from);
      placed.push({ item, minutes, title: t.title, trimmed: { from: t.from, to: t.to, original: item.title } });
      left -= minutes;
    } else later.push({ id: item.id, title: item.title, effort: item.effort, reason: 'long' });
  }
  // 날짜에 앞에서부터 채운다. 큰 과제는 여러 날에 걸친다
  let day = 0;
  let used = 0;
  const slots: PlanSlot[] = placed.map((p) => {
    let rest = p.minutes;
    const parts: PlanSlot['days'] = [];
    do {
      if (used >= daily && day < days - 1) {
        day += 1;
        used = 0;
      }
      const take = Math.max(0, Math.min(rest, daily - used)) || rest;
      parts.push({ date: addDays(today, day), minutes: take });
      used += take;
      rest -= take;
    } while (rest > 0);
    return { id: p.item.id, title: p.title, trimmed: p.trimmed, minutes: p.minutes, start: parts[0].date, end: parts[parts.length - 1].date, days: parts };
  });
  return { end, days, dailyMinutes: daily, slots, later };
}

/** 오늘 할 몫 하나: 오늘 날짜가 든 첫 과제 */
export function todaySlot(plan: QuestPlan | null, today = new Date()): { slot: PlanSlot; minutes: number } | null {
  const day = localDay(today);
  for (const slot of plan?.slots ?? []) {
    const part = slot.days.find((d) => d.date === day);
    if (part) return { slot, minutes: part.minutes };
  }
  return null;
}

/** 담은 과제를 계획 재료로 */
export function questPlanItem(q: Quest): PlanItem {
  return { id: q.id, title: q.title, effort: q.effort, tier: q.tier, round: q.round, target: q.target, sourceQuote: q.sourceQuote, weaknessKey: q.weaknessKey, accepted: q.status === 'accepted', plannedFor: q.plannedFor, plannedUntil: q.plannedUntil };
}

/**
 * 저장한 계획을 오늘 기준으로 다시 놓는다. 담아서 날짜를 받은 과제만 재료로 쓴다.
 * 계획을 저장한 적이 없으면 null
 */
export function livePlan(goal: Goal, quests: Quest[], dailyMinutes: number, today = new Date()): QuestPlan | null {
  const planned = quests.filter((q) => q.goalId === goal.id && q.status === 'accepted' && q.plannedFor);
  if (!planned.length) return null;
  return planQuests({ goal, items: planned.map(questPlanItem), dailyMinutes, today });
}

/**
 * 다시 놓은 계획이 저장한 것과 어떻게 달라졌는지 한 줄로. 벌점처럼 들리지 않게 옮긴 사실만 말한다.
 * 줄이거나 빼야 하면 needsOk (사용자가 확인해야 바꾼다)
 */
export function replanNote(plan: QuestPlan, quests: Quest[], today = new Date()): { text: string; needsOk: boolean } | null {
  const day = localDay(today);
  const byId = new Map(quests.map((q) => [q.id, q]));
  const changed = plan.slots.filter((s) => s.trimmed).length + plan.later.length;
  if (changed) return { text: `남은 ${plan.days}일에 다 넣기엔 빠듯해요. 이렇게 바꿔 보면 어때요?`, needsOk: true };
  const carried = plan.slots.some((s) => {
    const q = byId.get(s.id);
    return q?.plannedFor && q.plannedFor < day && (q.plannedUntil ?? q.plannedFor) < day;
  });
  if (carried) return { text: `지난 몫은 오늘로 옮겼어요. 남은 ${plan.days}일에 맞춰 다시 놓았어요.`, needsOk: false };
  const early = quests.some((q) => q.status === 'done' && q.plannedUntil && q.doneAt && localDay(q.doneAt) < q.plannedUntil && localDay(q.doneAt) >= addDays(day, -2));
  const pulled = plan.slots.some((s) => {
    const q = byId.get(s.id);
    return q?.plannedFor && s.start < q.plannedFor;
  });
  if (early && pulled) return { text: '일찍 끝내서 다음 과제를 당겼어요.', needsOk: false };
  return null;
}

/** 긴 공고 문장은 띄어쓰기 자리에서 잘라 끝에 말줄임표 */
const shortQuote = (q: string) => {
  if (q.length <= 36) return q;
  const cut = q.slice(0, 35);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : 35).trim()}…`;
};
/** 따옴표 안 말 뒤에 붙일 조사만 (말줄임표는 빼고 받침을 본다) */
const josa = (word: string, batchim: string, none: string) => {
  const w = word.replace(/…$/, '').trim();
  return withJosa(w, batchim, none).slice(w.length);
};
const norm = (s: string) => s.replace(/[\s·•\-–—*()[\]"'“”‘’.,:;!?/]+/g, '').toLowerCase();

/**
 * 전략 한 줄: 앞쪽에 놓인 과제가 겨냥한 필수 요건, 아니면 약점 지도의 약점 하나에 집중하자고.
 * 공고 인용, 이어진 경험 카드 이름, 약점 지도 횟수 중 실제로 있는 것만 쓴다
 */
export function planStrategy(plan: QuestPlan, items: PlanItem[], gaps: GapItem[], cards: Pick<Experience, 'id' | 'title'>[], weakness: WeaknessMap): string | null {
  const when = plan.days <= 7 ? '이번 주는' : `앞으로 ${plan.days}일은`;
  const byId = new Map(items.map((x) => [x.id, x]));
  const order = plan.slots.map((s) => byId.get(s.id)).filter((x): x is PlanItem => !!x);
  for (const item of order) {
    const gap = gaps.find((g) => g.tier === 'required' && g.coverage !== 'covered' && ((item.target && norm(g.target) === norm(item.target)) || (!!g.sourceQuote && !!item.sourceQuote && norm(g.sourceQuote) === norm(item.sourceQuote))));
    if (!gap) continue;
    const quote = gap.sourceQuote ? shortQuote(gap.sourceQuote) : null;
    const req = quote ? `이 공고의 '${quote}'${josa(quote, '이', '가')} 필수 요건인데` : `${withJosa(gap.target, '이', '가')} 필수 요건인데`;
    const card = cards.find((c) => gap.cardIds.includes(c.id));
    const why = card ? `지금은 '${card.title}' 카드 하나로만 보여 줘서 약해요.` : '아직 이어진 경험 카드가 없어서요.';
    return `${when} ${gap.target}에 집중해요. ${req}, ${why}`;
  }
  for (const item of order) {
    const w = item.weaknessKey ? weakness[item.weaknessKey] : undefined;
    if (!w) continue;
    return `${when} ${w.label}에 집중해요. 최근 연습 ${w.seen}번 중 ${w.hits}번 이 부분이 걸렸어요.`;
  }
  return null;
}

/**
 * "모두 담기": 계획에 든 과제는 담고 날짜를 적는다. 줄인 과제는 줄인 제목으로 바꾸고 원래 제목을 남긴다.
 * 줄인 과제는 예상 시간도 줄인 만큼으로 바꾼다.
 * "시간 나면"으로 내린 담은 과제는 날짜만 지운다(담은 건 그대로). 제안 과제는 제안으로 남긴다
 */
export function applyPlan(quests: Quest[], plan: QuestPlan): Quest[] {
  const slot = new Map(plan.slots.map((s) => [s.id, s]));
  const later = new Set(plan.later.map((x) => x.id));
  return quests.map((q) => {
    const s = slot.get(q.id);
    if (s) {
      const trimmedFrom = s.trimmed ? q.trimmedFrom ?? s.trimmed.original : q.trimmedFrom;
      // 줄인 과제는 예상 시간도 줄인 만큼으로 (다음에 다시 놓을 때 또 줄이지 않게)
      const effort = s.trimmed ? minutesLabel(s.minutes) : q.effort;
      return { ...q, status: 'accepted', title: s.title, effort, trimmedFrom, plannedFor: s.start, plannedUntil: s.end };
    }
    if (later.has(q.id) && q.status === 'accepted' && q.plannedFor) return { ...q, plannedFor: undefined, plannedUntil: undefined };
    return q;
  });
}

/** 날짜 칩: "오늘", "내일", "10월 28일 (화)" */
export function planDayLabel(day: string, today = new Date()): string {
  const n = daysUntil(day, today);
  if (n === 0) return '오늘';
  if (n === 1) return '내일';
  const [y, m, d] = day.split('-').map(Number);
  const w = '일월화수목금토'[new Date(y, m - 1, d).getDay()];
  return `${m}월 ${d}일 (${w})`;
}
