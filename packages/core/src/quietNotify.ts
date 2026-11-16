import { pickBy, type NotifyCopy } from './notifyCopy.ts';
import type { ReminderPlan } from './journey.ts';

/**
 * 티 안 나는 알림과 알림이 오지 않는 시간대.
 * 회사에서 폰을 올려 두거나 저녁 자리에서 테이블 위에 둘 때, 잠금 화면에 면접 이야기가 뜨지 않게 한다.
 * 알림을 만드는 곳(면접, 서류, 저장한 공고, 매일 연습, 새 공고)은 그대로 두고, 보내기 직전에 여기서 한 번에 바꾼다.
 */

/** 알림이 오지 않는 구간. start > end면 자정을 넘는 구간(예: 22:00~07:00) */
export interface QuietWindow {
  start: string;
  end: string;
  /** 주말에도 막기. 기본은 평일만 */
  weekends?: boolean;
}

export interface NotifyPrefs {
  /** 제목과 본문을 회사, 면접 같은 말 없는 문구로 */
  discreet?: boolean;
  quiet?: QuietWindow[];
  /** 사용자 기기의 Date.getTimezoneOffset() (서버가 사용자 시각으로 셈할 때). 없으면 이 기기 시각 */
  tzOffset?: number;
}

/** 앱 설정에서 고르는 값 */
export interface NotifySettingsLike {
  notifyDiscreet?: boolean;
  quietWork?: { start: string; end: string } | null;
  quietEvening?: { start: string; end: string } | null;
  quietWeekends?: boolean;
}

export const QUIET_WORK_DEFAULT = { start: '09:00', end: '19:00' } as const;
export const QUIET_EVENING_DEFAULT = { start: '19:00', end: '22:00' } as const;

export function notifyPrefsFrom(s: NotifySettingsLike, tzOffset?: number): NotifyPrefs {
  const quiet = [s.quietWork, s.quietEvening].filter((w): w is { start: string; end: string } => !!w && toMin(w.start) !== null && toMin(w.end) !== null).map((w) => ({ start: w.start, end: w.end, ...(s.quietWeekends ? { weekends: true } : {}) }));
  return { ...(s.notifyDiscreet ? { discreet: true } : {}), ...(quiet.length ? { quiet } : {}), ...(tzOffset !== undefined ? { tzOffset } : {}) };
}

// 회사, 면접, 취업, 서류, 공고 같은 말이 없는 문구. 누가 잠금 화면을 봐도 그냥 메모 앱 알림처럼 보이게
const DISCREET: readonly NotifyCopy[] = [
  { title: '오늘 메모', body: '남겨 둘 메모가 있어요.' },
  { title: '메모 하나', body: '시간 날 때 한 번 열어 봐요.' },
  { title: '오늘 할 일', body: '확인할 게 하나 있어요.' },
];

/** 티 안 나는 문구. 같은 알림은 늘 같은 말로 (seed는 알림 id) */
export function discreetCopy(seed: string): NotifyCopy {
  return pickBy(DISCREET, seed);
}

const DAY = 86_400_000;
/** 미룬 알림이 이 시각을 넘으면 다음 날 아침으로 */
const LATE_MIN = 23 * 60;
const MORNING_MIN = 8 * 60;
/** 앞당길 때 구간 시작보다 이만큼 먼저 */
const EARLY_MIN = 15;

function toMin(hm: string | null | undefined): number | null {
  const m = hm?.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h < 24 && mi < 60 ? h * 60 + mi : null;
}

/** 사용자 시각으로 그날 0시(ms), 그날 몇 분째, 요일 */
function wall(t: number, tzOffset?: number) {
  const off = tzOffset ?? new Date(t).getTimezoneOffset();
  const shifted = t - off * 60_000;
  const day = Math.floor(shifted / DAY) * DAY;
  return { dayStart: day + off * 60_000, min: Math.floor((shifted - day) / 60_000), dow: new Date(day).getUTCDay() };
}

const weekday = (dow: number) => dow >= 1 && dow <= 5;

/** t가 막힌 구간 안이면 그 구간의 시작과 끝(ms) */
function quietSpan(t: number, windows: readonly QuietWindow[], tzOffset?: number): { start: number; end: number } | null {
  const w = wall(t, tzOffset);
  for (const q of windows) {
    const s = toMin(q.start);
    const e = toMin(q.end);
    if (s === null || e === null || s === e) continue;
    const on = (dow: number) => q.weekends || weekday(dow);
    if (s < e) {
      if (on(w.dow) && w.min >= s && w.min < e) return { start: w.dayStart + s * 60_000, end: w.dayStart + e * 60_000 };
    } else if (w.min >= s && on(w.dow)) {
      return { start: w.dayStart + s * 60_000, end: w.dayStart + DAY + e * 60_000 };
    } else if (w.min < e && on((w.dow + 6) % 7)) {
      return { start: w.dayStart - DAY + s * 60_000, end: w.dayStart + e * 60_000 };
    }
  }
  return null;
}

export function isQuietAt(at: Date, windows: readonly QuietWindow[] | undefined, tzOffset?: number): boolean {
  return !!windows?.length && quietSpan(at.getTime(), windows, tzOffset) !== null;
}

/**
 * 막힌 시간에 잡힌 알림을 구간이 끝난 직후로 미룬다. 미룬 시각이 밤 11시를 넘으면 다음 날 아침 8시로.
 * latest를 넘기면 소용없는 알림(마감 당일, 면접 직전)은 대신 구간이 시작하기 조금 전으로 앞당기고, 그것도 안 되면 null.
 */
export function deferForQuiet(at: Date, windows: readonly QuietWindow[] | undefined, opts: { latest?: Date | null; now?: Date; tzOffset?: number } = {}): Date | null {
  if (!windows?.length) return at;
  const off = opts.tzOffset;
  const first = quietSpan(at.getTime(), windows, off);
  if (!first) return at;
  let t = at.getTime();
  for (let i = 0; i < 10; i++) {
    const span = quietSpan(t, windows, off);
    if (!span) break;
    t = span.end;
    const w = wall(t, off);
    if (w.min >= LATE_MIN) t = w.dayStart + DAY + MORNING_MIN * 60_000;
    else if (w.min < MORNING_MIN) t = w.dayStart + MORNING_MIN * 60_000;
  }
  if (quietSpan(t, windows, off)) return null;
  const latest = opts.latest?.getTime();
  if (latest === undefined || t <= latest) return new Date(t);
  const early = first.start - EARLY_MIN * 60_000;
  const now = (opts.now ?? new Date()).getTime();
  if (early > now && early < latest && early < at.getTime() && !quietSpan(early, windows, off)) return new Date(early);
  return null;
}

/**
 * 보내기 직전 마지막 손질: 막힌 시간이면 미루고, 티 안 나게 알리기를 켰으면 문구를 바꾼다.
 * 누르면 가는 화면(url)은 그대로. 티 안 나게 알리기에선 같은 시각에 몰린 알림을 하나로 줄인다 (같은 말이 여러 번 뜨지 않게).
 */
export function applyNotifyPrefs(reminders: readonly ReminderPlan[], prefs: NotifyPrefs | null | undefined, now = new Date()): ReminderPlan[] {
  const out: ReminderPlan[] = [];
  const seen = new Set<string>();
  for (const { latest, ...r } of reminders) {
    const at = deferForQuiet(new Date(r.at), prefs?.quiet, { latest: latest ? new Date(latest) : null, now, tzOffset: prefs?.tzOffset });
    if (!at || at.getTime() <= now.getTime()) continue;
    const iso = at.toISOString();
    if (prefs?.discreet) {
      if (seen.has(iso)) continue;
      seen.add(iso);
    }
    out.push({ ...r, at: iso, ...(prefs?.discreet ? discreetCopy(r.id) : {}) });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** 앱 밖 알림 하나(새 공고, 아침 추천 공고처럼 따로 보내는 것)의 문구 */
export function notifyCopyFor(copy: NotifyCopy, seed: string, prefs: NotifyPrefs | null | undefined): NotifyCopy {
  return prefs?.discreet ? discreetCopy(seed) : copy;
}

/**
 * 휴대폰이 매주 되풀이하는 알림(매일 연습)의 요일과 시각. weekday는 0 = 일요일.
 * 막힌 시간이면 미룬 요일과 시각을, 미룰 곳이 없으면 null.
 */
export function weeklySlot(weekday: number, time: string, prefs: NotifyPrefs | null | undefined): { weekday: number; hour: number; minute: number } | null {
  const m = toMin(time);
  if (m === null) return null;
  // 2026-01-04는 일요일. 기기 시각으로 그 주의 같은 요일을 골라 계산한다
  const sample = new Date(2026, 0, 4 + weekday, Math.floor(m / 60), m % 60);
  const at = deferForQuiet(sample, prefs?.quiet, { now: new Date(2025, 0, 1) });
  return at ? { weekday: at.getDay(), hour: at.getHours(), minute: at.getMinutes() } : null;
}
