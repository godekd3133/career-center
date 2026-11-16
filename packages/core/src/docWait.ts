import { daysUntil, localDay } from './date.ts';
import { pickBy, type NotifyCopy } from './notifyCopy.ts';
import type { Goal, ReminderPlan } from './journey.ts';
import type { CompanyInsight } from './schemas.ts';

/**
 * 서류 결과 기다리기: 지원했다고 표시한 목표는 따로 입력하지 않아도 "결과 기다리는 중"이 된다.
 * - 발표가 언제쯤인지는 공고에 적힌 일정이나 회사 조사에서 찾은 후기(출처가 있을 때만)로 알려 준다. 둘 다 없으면 말하지 않는다
 * - 기다림을 끝내 주는 날(이날까지 연락이 없으면 정리하기)은 마감일 3주 뒤가 기본이고, 사용자가 바꿀 수 있다
 * - 결과는 공고 발표일(없으면 마감 일주일 뒤)과 정리하는 날에 한 번씩만 묻는다
 * 모두 결정적인 계산이라 AI 없이 동작한다.
 */

/** 마감 뒤 이만큼 지나도 연락이 없으면 정리하기를 권한다 */
export const CLOSE_AFTER_DAYS = 21;
/** 공고에 발표일이 없으면 마감 뒤 이만큼 지나서 처음 묻는다 */
export const FIRST_ASK_DAYS = 7;

export function shiftDay(day: string, n: number): string {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  return localDay(new Date(y, m - 1, d + n));
}

const shortDay = (day: string) => {
  const [, m, d] = day.split('-').map(Number);
  return `${m}월 ${d}일`;
};

/** "로"와 "으로" 고르기 (ㄹ 받침은 "로") */
function ro(word: string): string {
  const c = word.charCodeAt(word.length - 1);
  if (c < 0xac00 || c > 0xd7a3) return `${word}로`;
  const jong = (c - 0xac00) % 28;
  return `${word}${jong === 0 || jong === 8 ? '로' : '으로'}`;
}

// ───────── 공고에서 서류 발표 일정 읽기 ─────────

export interface PostingResultDate {
  /** 결과를 물어볼 날 (YYYY-MM-DD). "11월 초"처럼 적혀 있으면 그 무렵의 끝 날 */
  date: string | null;
  /** 공고에 적힌 말 그대로에 가깝게 ("11월 3일", "11월 초", "마감 후 2주 이내") */
  when: string;
  /** 합격한 사람에게만 따로 연락한다고 적혀 있다 */
  onlyPass: boolean;
}

// "서류 합격자 발표", "서류전형 결과 안내", "서류 발표"처럼 서류 단계의 결과를 알리는 말
const RESULT_KEY = /서류[^\n→>▶|]{0,12}?(발표|결과\s*(안내|통보|공지)|합격자?\s*(안내|통보|공지))/g;
const ONLY_PASS = /합격자\s*(에\s*한하여|에\s*한해|에게만|만)\s*(개별\s*)?(통보|연락|안내)|불합격자?\s*(는|에게는)?\s*(별도\s*)?(통보|연락|안내)\s*(를|은)?\s*(하지|드리지)\s*않/;
const FULL = /(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/g;
const KO = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/g;
const SLASH = /(?<![\d.:])(\d{1,2})\s*[./]\s*(\d{1,2})(?![\d:])/g;
const PART = /(\d{1,2})\s*월\s*(초순|초|중순|중|하순|말|첫째\s*주|둘째\s*주|셋째\s*주|넷째\s*주)/;
const RELATIVE = /(마감|접수\s*마감|서류\s*마감)\s*(후|뒤|이후)\s*(\d{1,2})\s*(주|일)\s*(이내|안|내|후|뒤|이후)?/;

const PART_DAY: Record<string, number> = { 초: 10, 초순: 10, '첫째 주': 7, '둘째 주': 14, '셋째 주': 21, 중: 20, 중순: 20, '넷째 주': 28, 하순: 31, 말: 31 };

/** 연도 없는 날짜에 연도를 붙인다. 기준보다 반년 넘게 앞서면 다음 해로 본다 */
function withYear(m: number, d: number, base: string): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const [by, bm] = base.split('-').map(Number);
  const y = m < bm - 6 ? by + 1 : by;
  const last = new Date(y, m, 0).getDate();
  return localDay(new Date(y, m - 1, Math.min(d, last)));
}

/**
 * 공고 원문에서 서류 발표 일정을 찾는다. 날짜가 마감(또는 base) 전이거나 넉 달 넘게 뒤면 다른 날짜로 보고 버린다.
 * 찾지 못하면 null.
 */
export function postingResultDate(postingText: string, deadline: string | null | undefined, now = new Date()): PostingResultDate | null {
  const text = (postingText ?? '').replace(/\r/g, '');
  if (!text.trim()) return null;
  const base = deadline || localDay(now);
  const onlyPass = ONLY_PASS.test(text);
  const ok = (day: string | null) => !!day && day >= base && daysUntil(day, new Date(`${base}T12:00:00`)) <= 120;
  for (const m of text.matchAll(RESULT_KEY)) {
    // 발표라는 말 뒤로 같은 줄의 짧은 구간에서 날짜를 찾는다 (전형 일정이 화살표로 이어진 경우 다음 단계 앞에서 끊는다)
    const after = text.slice(m.index!, m.index! + m[0].length + 40).split(/\n|→|▶|>|\|/)[0];
    const tail = after.slice(m[0].length);
    const dates: { at: number; day: string | null; when: string }[] = [];
    for (const x of tail.matchAll(FULL)) dates.push({ at: x.index!, day: +x[2] >= 1 && +x[2] <= 12 && +x[3] >= 1 && +x[3] <= 31 ? localDay(new Date(+x[1], +x[2] - 1, +x[3])) : null, when: `${+x[2]}월 ${+x[3]}일` });
    if (!dates.length) for (const x of tail.matchAll(KO)) dates.push({ at: x.index!, day: withYear(+x[1], +x[2], base), when: `${+x[1]}월 ${+x[2]}일` });
    if (!dates.length) for (const x of tail.matchAll(SLASH)) dates.push({ at: x.index!, day: withYear(+x[1], +x[2], base), when: `${+x[1]}월 ${+x[2]}일` });
    if (dates.length) {
      // "11.3 ~ 11.5"처럼 기간이면 늦은 날까지 기다린다
      const pick = /~|부터|에서/.test(tail.slice(dates[0].at, dates.at(-1)!.at)) ? dates.at(-1)! : dates[0];
      if (ok(pick.day)) return { date: pick.day, when: pick === dates[0] ? pick.when : `${dates[0].when}에서 ${pick.when} 사이`, onlyPass };
      continue;
    }
    const part = PART.exec(tail);
    if (part) {
      const key = part[2].replace(/\s+/g, ' ');
      const day = withYear(+part[1], PART_DAY[key] ?? 20, base);
      if (ok(day)) return { date: day, when: `${+part[1]}월 ${key}`, onlyPass };
      continue;
    }
    const rel = RELATIVE.exec(tail) ?? RELATIVE.exec(text.slice(Math.max(0, m.index! - 30), m.index! + m[0].length));
    if (rel && deadline) {
      const n = +rel[3] * (rel[4] === '주' ? 7 : 1);
      return { date: shiftDay(deadline, n), when: `마감 후 ${rel[3]}${rel[4]}${rel[5] && /이내|안|내/.test(rel[5]) ? ' 안' : ''}`, onlyPass };
    }
  }
  return onlyPass ? { date: null, when: '', onlyPass } : null;
}

// ───────── 발표 시기 안내 문구 ─────────

export interface ResultHint {
  from: 'posting' | 'review';
  line: string;
}

/** 회사 조사에서 찾은 지난 발표 시기 (출처가 있을 때만 저장된다) */
export function reviewTimingLine(t: CompanyInsight['resultTiming'], now = new Date()): string | null {
  if (!t?.text?.trim() || !t.source?.trim()) return null;
  const text = t.text.trim().replace(/[.。]\s*$/, '');
  const thisYear = now.getFullYear();
  // 문장이 이미 "작년엔", "2024년엔"처럼 때를 말하면 덧붙이지 않는다
  const said = /^(작년|지난해|올해|재작년|지난\s*(공채|전형|채용)|\d{4}년)/.test(text);
  const lead = said ? '' : t.year === thisYear - 1 ? '작년엔 ' : t.year === thisYear ? '올해 앞선 전형에선 ' : t.year ? `${t.year}년엔 ` : '지난 전형에선 ';
  const src = `${t.year ? `${t.year}년 ` : ''}${t.source.trim()}`;
  return `${lead}${text} (${src})`;
}

/** 서류 발표가 언제쯤인지. 공고가 먼저, 그다음 후기. 둘 다 없으면 빈 배열 (지어내지 않는다) */
export function resultHints(goal: Pick<Goal, 'postingText' | 'posting' | 'research'>, now = new Date()): ResultHint[] {
  const out: ResultHint[] = [];
  const p = postingResultDate(goal.postingText, goal.posting?.deadline, now);
  if (p?.when) out.push({ from: 'posting', line: `공고에 서류 발표가 ${ro(p.when)} 적혀 있어요.${p.onlyPass ? ' 합격한 사람에게만 따로 연락한대요.' : ''}` });
  else if (p?.onlyPass) out.push({ from: 'posting', line: '공고에 합격한 사람에게만 따로 연락한다고 적혀 있어요.' });
  const r = reviewTimingLine(goal.research?.resultTiming, now);
  if (r) out.push({ from: 'review', line: r });
  return out;
}

// ───────── 결과 기다리는 중 ─────────

/** 서류를 낸 날 (지원 표시를 한 날과 마감일 중 늦은 날) */
function waitFrom(goal: Goal): string {
  const applied = goal.application?.at ? localDay(new Date(goal.application.at)) : '';
  return [goal.posting?.deadline ?? '', applied].filter(Boolean).sort().pop() ?? localDay();
}

/** 이날까지 연락이 없으면 정리하기. 사용자가 고른 날이 있으면 그날 */
export function closeByDate(goal: Goal, now = new Date()): string {
  if (goal.application?.closeBy) return goal.application.closeBy;
  const from = waitFrom(goal);
  const def = shiftDay(from, CLOSE_AFTER_DAYS);
  const posted = postingResultDate(goal.postingText, goal.posting?.deadline, now)?.date;
  // 공고 발표일이 늦으면 그 사흘 뒤까지는 기다린다
  return posted && shiftDay(posted, 3) > def ? shiftDay(posted, 3) : def;
}

/** 서류 결과를 처음 물어볼 날. 공고에 발표일이 있으면 그날, 없으면 마감 일주일 뒤 */
export function docResultAskOn(goal: Goal, now = new Date()): string {
  const from = waitFrom(goal);
  const posted = postingResultDate(goal.postingText, goal.posting?.deadline, now)?.date;
  const first = posted && posted >= from ? posted : shiftDay(from, FIRST_ASK_DAYS);
  const close = closeByDate(goal, now);
  return first < close ? first : close;
}

export interface DocWait {
  goalId: string;
  company: string;
  /** 낸 지 며칠째인지 (마감 전에 냈으면 마감 다음 날부터 센다) */
  daysWaited: number;
  hints: ResultHint[];
  closeBy: string;
  /** 사용자가 정리하는 날을 직접 골랐는지 */
  customClose: boolean;
  /** 정리하는 날까지 남은 날 (오늘이면 0, 지났으면 음수) */
  daysToClose: number;
  /** "11월 10일까지 연락이 없으면 정리해요" */
  closeLine: string;
}

/** 결과를 기다리는 서류인지 (냈고, 결과를 모르고, 면접 소식도 없다) */
export function isWaitingDoc(goal: Goal): boolean {
  return goal.application?.status === 'applied' && !goal.application.result && !goal.archivedAt && !goal.interviewDate && !goal.interviewTbd && !(goal.debriefs ?? []).length;
}

/** 결과 기다리는 중인 목표의 안내. 기다리는 중이 아니면 null */
export function docWait(goal: Goal, now = new Date()): DocWait | null {
  if (!isWaitingDoc(goal)) return null;
  const closeBy = closeByDate(goal, now);
  const daysToClose = daysUntil(closeBy, now);
  const closeLine =
    daysToClose > 0 ? `${shortDay(closeBy)}까지 연락이 없으면 정리해요` : daysToClose === 0 ? '오늘이 정리하기로 한 날이에요' : `${shortDay(closeBy)}이 지났어요. 결과를 알려 주면 정리해 드려요`;
  return {
    goalId: goal.id,
    company: goal.company,
    daysWaited: Math.max(0, -daysUntil(waitFrom(goal), now)),
    hints: resultHints(goal, now),
    closeBy,
    customClose: !!goal.application?.closeBy,
    daysToClose,
    closeLine,
  };
}

/** 기다리는 목표들. 정리하는 날이 가까운 순서 */
export function waitingDocs(goals: Goal[], now = new Date()): DocWait[] {
  return goals
    .map((g) => docWait(g, now))
    .filter((w): w is DocWait => !!w)
    .sort((a, b) => a.closeBy.localeCompare(b.closeBy));
}

// ───────── 떨어진 서류 돌아보기 권하기 ─────────

/** 서류에서 떨어졌거나 연락 없이 끝난 목표인지 */
export function docEndedWithoutPass(goal: Goal): boolean {
  return goal.application?.status === 'applied' && goal.application.result === 'fail' && !goal.interviewDate && !(goal.debriefs ?? []).length;
}

/** 돌아보기를 권할 때인지. 권하는 날(기본 다음 날 아침)부터 2주 동안, 만들었거나 괜찮다고 했으면 권하지 않는다 */
export function docReviewDue(goal: Goal, now = new Date()): boolean {
  if (!docEndedWithoutPass(goal)) return false;
  const s = goal.docReview;
  if (s?.review || s?.skipped) return false;
  const from = s?.remindOn ?? (goal.archivedAt ? localDay(new Date(goal.archivedAt)) : localDay(now));
  const today = localDay(now);
  return today >= from && daysUntil(from, now) >= -14;
}

// ───────── 알림 ─────────

const ASK: ((co: string) => NotifyCopy)[] = [
  (co) => ({ title: `${co} 서류 결과 나왔나요?`, body: '붙었다면 면접 날짜를 넣어 두세요. 날짜는 미정이어도 괜찮아요.' }),
  (co) => ({ title: `${co} 소식 있었나요?`, body: '서류 결과를 알려 주면 다음 할 일을 바로 챙겨 드릴게요.' }),
];
const ASK_POSTED: ((co: string) => NotifyCopy)[] = [
  (co) => ({ title: `오늘은 ${co} 서류 발표 날이에요`, body: '연락이 왔다면 알려 주세요. 아직이면 정해 둔 날까지 기다려요.' }),
  (co) => ({ title: `${co} 발표 예정일이에요`, body: '메일함과 문자를 한 번만 확인하고, 결과를 알려 주세요.' }),
];
const CLOSE: ((co: string) => NotifyCopy)[] = [
  (co) => ({ title: `${co}, 오늘 정리해요`, body: '연락이 없었다면 여기서 넘어가도 괜찮아요. 결과만 알려 주세요.' }),
  (co) => ({ title: `${co} 기다림은 오늘까지예요`, body: '연락 없이 끝나는 곳도 많아요. 정리하고 다음 공고로 가요.' }),
];
const REVIEW: ((co: string) => NotifyCopy)[] = [
  (co) => ({ title: `${co} 서류, 같이 돌아볼까요?`, body: '떨어진 이유는 회사만 알아요. 공고와 비교해서 다음에 바꿀 것 하나만 찾아봐요.' }),
  (co) => ({ title: `어제 ${co} 서류 수고했어요`, body: '5분이면 돼요. 다음 지원에서 바꿀 것 하나를 같이 골라요.' }),
];

const at = (day: string, h: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, h, 0);
};

/**
 * 서류 결과를 묻는 알림과 돌아보기를 권하는 알림. 같은 날 여러 곳이 겹치면 하루에 하나만 보낸다.
 * - 결과 묻기: 처음 묻는 날과 정리하는 날, 저녁 7시 ("아직 몰라요"로 미뤘으면 그 뒤로)
 * - 돌아보기: 권하는 날 아침 9시
 */
export function docReminders(goals: Goal[], now = new Date()): ReminderPlan[] {
  const out: ReminderPlan[] = [];
  const push = (id: string, when: Date, copy: NotifyCopy, url: string) => {
    if (when.getTime() > now.getTime()) out.push({ id, at: when.toISOString(), title: copy.title, body: copy.body, url });
  };
  for (const g of goals) {
    if (isWaitingDoc(g)) {
      const after = g.stageSnooze?.kind === 'docResult' ? g.stageSnooze.until : '';
      const ask = docResultAskOn(g, now);
      const close = closeByDate(g, now);
      const posted = postingResultDate(g.postingText, g.posting?.deadline, now)?.date === ask;
      if (ask < close && ask >= after) push(`stage-docResult-${g.id}-0`, at(ask, 19), pickBy(posted ? ASK_POSTED : ASK, `ask-${g.id}`)(g.company), '/#/today');
      // 미뤘더라도 정리하는 날은 지나치지 않게, 미룬 날 뒤로 한 번은 묻는다
      const closeDay = close >= after ? close : after;
      push(`stage-docResult-${g.id}-1`, at(closeDay, 19), pickBy(CLOSE, `close-${g.id}`)(g.company), '/#/today');
    }
    const s = g.docReview;
    if (docEndedWithoutPass(g) && s?.remindOn && !s.review && !s.skipped) push(`docreview-${g.id}`, at(s.remindOn, 9), pickBy(REVIEW, `review-${g.id}`)(g.company), `/#/goal/${g.id}/doc-review`);
  }
  // 하루에 하나만
  const seen = new Set<string>();
  return out
    .sort((a, b) => a.at.localeCompare(b.at))
    .filter((r) => {
      const day = localDay(new Date(r.at));
      if (seen.has(day)) return false;
      seen.add(day);
      return true;
    });
}
