import { daysUntil, localDay } from './date.ts';
import { companyName, dday, experienceReason, isGoalJob, withJosa, type JobPosting } from './jobs.ts';
import { pickBy, type NotifyCopy } from './notifyCopy.ts';
import type { Goal, ReminderPlan } from './journey.ts';
import type { Profile } from './types.ts';

/**
 * 저장한 공고의 마감 시각과 마감 알림, 공고 우대 자격증, 기다리는 동안 다듬을 곤란한 질문.
 * 마감이 밤 12시가 아닌 공고(금요일 오후 6시 같은)를 놓치지 않게 하는 게 목적이다.
 * 모두 결정적인 계산이라 AI 없이 동작한다.
 */

// ───────── 마감 시각 읽기 ─────────

// 마감을 말하는 줄. "까지"는 날짜나 시각 바로 뒤에 붙은 것만 본다
const DUE_KEY = /마감|접수\s*(기간|기한|일시|일정)|원서\s*접수|지원\s*(기간|기한|마감)|모집\s*(기간|마감)|제출\s*(기간|기한|마감)|채용\s*기간|(\d|시|분)\s*까지/;
// 일하는 시간이나 다른 전형 일정을 말하는 줄은 마감 시각이 아니다
const NOT_DUE = /근무|업무\s*시간|출근|퇴근|휴게|교대|주간|야간|면접|발표|교육|설명회|운영\s*시간|상담\s*시간|점심/;
const TIME = /(오전|오후|낮|저녁|밤|새벽|AM|PM)?\s*(\d{1,2})\s*(?::\s*(\d{2})|시(?!간)\s*(?:(\d{1,2})\s*분|(반))?)\s*(AM|PM)?/gi;

/** 한 줄에서 마지막 시각을 'HH:MM'으로 ("10.13 09:00 ~ 10.24 18:00"이면 끝 시각). 없으면 null */
function lastTime(line: string): string | null {
  let out: string | null = null;
  for (const m of line.matchAll(TIME)) {
    const ampm = (m[1] ?? m[6] ?? '').toUpperCase();
    let h = Number(m[2]);
    const min = m[3] ? Number(m[3]) : m[4] ? Number(m[4]) : m[5] ? 30 : 0;
    // 날짜 "2026.10.24" 같은 숫자가 시로 읽히지 않게, 콜론이나 "시"가 붙은 것만 TIME이 잡는다
    if (h > 24 || min > 59) continue;
    if (/오후|저녁|밤|PM/.test(ampm) && h < 12) h += 12;
    if (/오전|AM|새벽/.test(ampm) && h === 12) h = 0;
    out = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  if (!out) return null;
  // 밤 12시(24:00, 00:00, 23:59)는 하루 끝으로 본다
  return out === '24:00' || out === '00:00' ? '23:59' : out;
}

/**
 * 공고 원문에서 마감 시각을 읽는다: "접수기간 : 10.13 ~ 10.24(금) 18:00", "마감 오후 6시", "10월 24일 15시까지".
 * 근무 시간("09:00 ~ 18:00")처럼 마감이 아닌 시각은 버린다. 찾지 못하면 null.
 */
export function deadlineTime(text: string | null | undefined): string | null {
  const lines = (text ?? '').replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!DUE_KEY.test(line) || (NOT_DUE.test(line) && !/마감/.test(line))) continue;
    const t = lastTime(line);
    if (t) return t;
    // "[접수기간]"처럼 머리말만 있는 줄이면 바로 다음 줄을 본다
    const next = lines[i + 1] ?? '';
    if (line.trim().length <= 16 && !NOT_DUE.test(next)) {
      const n = lastTime(next);
      if (n) return n;
    }
  }
  return null;
}

/** 공고의 마감 시각: 공고 서버가 읽어 둔 값, 마감일에 붙은 시각, 원문 순서로. 모르면 null */
export function deadlineTimeOf(job: { deadline: string | null; postingText?: string; deadlineTime?: string | null }): string | null {
  if (job.deadlineTime) return job.deadlineTime;
  const iso = job.deadline?.match(/^\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})/);
  if (iso && job.deadline) {
    const d = new Date(job.deadline);
    const t = Number.isNaN(d.getTime()) ? `${iso[1]}:${iso[2]}` : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (t !== '00:00' && t !== '23:59') return t;
  }
  return deadlineTime(job.postingText);
}

/** 밤 12시가 아닌 마감 시각인지 (밤 11시 넘어 마감은 밤 12시와 같게 본다) */
export function earlyDeadline(time: string | null): time is string {
  return !!time && time < '23:00';
}

/** '18:00' → '오후 6시', '12:00' → '낮 12시', '09:30' → '오전 9시 30분' */
export function koreanTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const head = h === 0 ? '밤 12시' : h < 12 ? `오전 ${h}시` : h === 12 ? '낮 12시' : `오후 ${h - 12}시`;
  return m ? `${head} ${m}분` : head;
}

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

/**
 * 마감 시각이 낮이면 눈에 띄게 보여 줄 말: "오늘 오후 6시 마감", "내일 오후 6시 마감", "금요일 오후 6시 마감", "10월 24일 오후 6시 마감".
 * 시각을 모르거나 밤 12시 마감, 상시, 이미 지난 날짜면 null (그때는 D-day만 보여 준다).
 */
export function deadlineLabel(job: { deadline: string | null; postingText?: string; deadlineTime?: string | null }, now = new Date()): string | null {
  const d = dday(job.deadline, now);
  if (!job.deadline || d === '마감' || d === '상시') return null;
  const time = deadlineTimeOf(job);
  if (!earlyDeadline(time)) return null;
  const day = job.deadline.slice(0, 10);
  const left = daysUntil(day, now);
  const t = koreanTime(time);
  if (left === 0) return localDay(now) === day && `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` >= time ? `오늘 ${t}에 마감됐어요` : `오늘 ${t} 마감`;
  if (left === 1) return `내일 ${t} 마감`;
  const [y, m, dd] = day.split('-').map(Number);
  if (left <= 6) return `${WEEKDAY[new Date(y, m - 1, dd).getDay()]}요일 ${t} 마감`;
  return `${m}월 ${dd}일 ${t} 마감`;
}

// ───────── 저장한 공고 마감 알림 ─────────

type SavedJob = Pick<JobPosting, 'id' | 'company' | 'role' | 'url' | 'deadline' | 'skills' | 'postingText'> & { career?: string; deadlineTime?: string | null };

export interface DeadlineDigestOptions {
  /** 경험 카드. 이어지는 공고는 "○○ 경험을 살릴 수 있어요"를 붙인다 */
  cards?: { title: string; skills?: string[] }[];
  /** 며칠 앞까지 예약할지 (기본 60일) */
  days?: number;
}

/** 묶음 알림 하나. note는 같은 날 목표 마감 알림이 있으면 그 알림 끝에 붙일 짧은 말 */
export interface DeadlineDigest extends ReminderPlan {
  note: string;
}

const EVENING = '20:00';
const MORNING = '08:30';

/**
 * 저장한 공고 마감 알림. 하루에 많아야 하나로 묶는다.
 * - 모든 공고: 마감 전날 저녁 8시에 "내일 마감"
 * - 낮에 마감하는 공고(오전 11시 ~ 밤 11시 전): 그날 아침 8시 30분에 "오늘 오후 6시 마감"도 한 번
 * - 같은 날 알릴 공고가 여럿이면 하나로 묶고, 아침에 알릴 것이 있으면 아침에 함께 보낸다
 * - 이미 목표로 만든 공고는 목표의 서류 마감 알림이 맡으니 뺀다
 */
export function savedDeadlineDigest(saved: SavedJob[], goals: Pick<Goal, 'company' | 'role' | 'posting'>[], opts: DeadlineDigestOptions = {}, now = new Date()): DeadlineDigest[] {
  const until = now.getTime() + (opts.days ?? 60) * 86400000;
  const byDay = new Map<string, { today: SavedDeadlineItem[]; tomorrow: SavedDeadlineItem[] }>();
  const add = (day: string, kind: 'today' | 'tomorrow', item: SavedDeadlineItem) => {
    const slot = byDay.get(day) ?? { today: [], tomorrow: [] };
    slot[kind].push(item);
    byDay.set(day, slot);
  };
  const seen = new Set<string>();
  for (const j of saved) {
    if (!j.deadline || seen.has(j.id)) continue;
    seen.add(j.id);
    const d = dday(j.deadline, now);
    if (d === '마감' || d === '상시' || isGoalJob(j, goals)) continue;
    const day = j.deadline.slice(0, 10);
    const time = deadlineTimeOf(j);
    const early = earlyDeadline(time) ? time : null;
    const item: SavedDeadlineItem = { company: companyName(j.company), role: j.role, time: early, experience: opts.cards ? experienceReason(j, opts.cards) : null };
    const [y, m, dd] = day.split('-').map(Number);
    add(localDay(new Date(y, m - 1, dd - 1)), 'tomorrow', item);
    if (early && early >= '11:00') add(day, 'today', item);
  }
  const out: DeadlineDigest[] = [];
  for (const [day, { today, tomorrow }] of byDay) {
    const at = new Date(`${day}T${today.length ? MORNING : EVENING}:00`);
    // 아침 알림 시각이 지났어도 그날 낮 마감이 남아 있으면 지금 알릴 수는 없으니 건너뛴다 (앱 안 카드가 보여 준다)
    if (at.getTime() <= now.getTime() || at.getTime() > until) continue;
    const sortT = (a: SavedDeadlineItem, b: SavedDeadlineItem) => (a.time ?? '99').localeCompare(b.time ?? '99');
    const copy = savedDeadlineCopy([...today].sort(sortT), [...tomorrow].sort(sortT), `saved-dl-${day}`);
    out.push({ id: `saved-dl-${day}`, at: at.toISOString(), title: copy.title, body: copy.body, url: '/#/jobs/saved', note: copy.note });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** 알림에 넣을 저장한 공고 하나. time은 밤 12시가 아닌 마감 시각일 때만 */
export interface SavedDeadlineItem {
  company: string;
  role: string;
  time: string | null;
  experience: string | null;
}

const clipTo = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const names = (items: SavedDeadlineItem[]) => (items.length > 2 ? `${items[0].company}, ${items[1].company} 외 ${items.length - 2}개` : items.map((i) => i.company).join(', '));

/**
 * 저장한 공고 마감 묶음 알림 문구. today는 오늘 낮에 마감하는 공고, tomorrow는 내일 마감하는 공고 (둘 다 빠른 시각 순).
 * 무엇을 하라고 시키지 않고, 언제 닫히는지와 살릴 수 있는 경험만 알려 준다.
 * note는 같은 날 목표 마감 알림 끝에 붙일 한 문장
 */
export function savedDeadlineCopy(today: SavedDeadlineItem[], tomorrow: SavedDeadlineItem[], seed: string): NotifyCopy & { note: string } {
  const main = today.length ? today : tomorrow;
  const when = today.length ? '오늘' : '내일';
  const first = main[0];
  const early = main.filter((i) => i.time);
  const t = early[0]?.time ? koreanTime(early[0].time) : '';
  let title: string;
  if (main.length === 1) title = `${first.company} 공고, ${when} ${t ? `${t} ` : ''}마감이에요`;
  else if (!early.length) title = `${when} 마감 공고 ${main.length}개`;
  else if (early.length === 1 && when === '내일') title = `내일 마감 공고 ${main.length}개, 하나는 ${withJosa(t, '이에요', '예요')}`;
  else title = `${when} 마감 공고 ${main.length}개, 가장 빠른 건 ${withJosa(t, '이에요', '예요')}`;

  const parts: string[] = [];
  if (main.length > 1) parts.push(`${names(main)}.`);
  const withExp = main.find((i) => i.experience);
  if (withExp) parts.push(`${withExp.company} 공고는 ${withExp.experience}.`);
  else if (main.length === 1 && first.time) parts.push(`밤 12시가 아니라 ${koreanTime(first.time)}에 닫혀요.`);
  else if (main.length === 1) parts.push(pickBy([`저장해 둔 ${first.role} 공고예요.`, `${first.role}, 저장해 둔 공고예요.`], seed));
  if (today.length && tomorrow.length) parts.push(`내일 마감도 ${tomorrow.length}개 있어요.`);

  const note =
    main.length === 1
      ? `저장한 ${first.company} 공고도 ${when} ${first.time ? `${koreanTime(first.time)} ` : ''}마감이에요.`
      : `저장한 공고 ${main.length}개도 ${when} 마감이에요${t ? `. 가장 빠른 건 ${withJosa(t, '이에요', '예요')}` : ''}.`.replace('요..', '요.');
  return { title: clipTo(title, 80), body: clipTo(parts.join(' '), 200), note: clipTo(note, 90) };
}

/**
 * 목표 알림과 저장한 공고 마감 알림을 합친다. 같은 날 목표의 서류 마감 알림(doc3, doc1, doc0)이 있으면
 * 저장한 공고 알림은 따로 보내지 않고 그 알림 끝에 한 줄로 붙인다 (하루에 마감 알림이 두 번 오지 않게).
 */
export function mergeDeadlineReminders(base: ReminderPlan[], saved: DeadlineDigest[]): ReminderPlan[] {
  const out = base.map((r) => ({ ...r }));
  for (const s of saved) {
    const day = localDay(s.at);
    const host = out.find((r) => /^doc[013]-/.test(r.id) && localDay(r.at) === day);
    if (host) {
      const body = `${host.body} ${s.note}`;
      host.body = body.length > 200 ? host.body : body;
      continue;
    }
    out.push({ id: s.id, at: s.at, title: s.title, body: s.body, url: s.url });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * 오늘 화면에 보여 줄, 마감이 가장 가까운 저장한 공고 하나 (within일 안). 목표로 만든 공고와 이미 지난 공고는 뺀다.
 * label은 낮 마감이면 "금요일 오후 6시 마감", 아니면 "D-3 마감"이나 "오늘 마감"
 */
export function nearestSavedDeadline<T extends SavedJob>(saved: T[], goals: Pick<Goal, 'company' | 'role' | 'posting'>[], now = new Date(), within = 7): { job: T; label: string; dday: string } | null {
  const live = saved
    .filter((j) => !isGoalJob(j, goals))
    .map((j) => ({ job: j, dday: dday(j.deadline, now), label: deadlineLabel(j, now) }))
    .filter((x) => x.dday !== '마감' && x.dday !== '상시' && !x.label?.includes('마감됐어요'))
    .map((x) => ({ ...x, left: daysUntil(x.job.deadline!.slice(0, 10), now), time: deadlineTimeOf(x.job) ?? '23:59' }))
    .filter((x) => x.left <= within)
    .sort((a, b) => a.left - b.left || a.time.localeCompare(b.time));
  const top = live[0];
  if (!top) return null;
  return { job: top.job, dday: top.dday, label: top.label ?? (top.dday === '오늘 마감' ? '오늘 마감' : `${top.dday} 마감`) };
}

// ───────── 공고 우대 자격증 ─────────

export interface CertSite {
  name: string;
  url: string;
}

/** 시험 일정을 볼 수 있는 공식 사이트 (주소가 확실한 곳만) */
const Q_NET: CertSite = { name: '큐넷', url: 'https://www.q-net.or.kr' };
const KORCHAM: CertSite = { name: '대한상공회의소 자격평가사업단', url: 'https://license.korcham.net' };
const DATAQ: CertSite = { name: '데이터자격검정', url: 'https://www.dataq.or.kr' };
const HISTORY: CertSite = { name: '한국사능력검정시험', url: 'https://www.historyexam.go.kr' };

// 이름 끝으로 알아보는 국가기술자격 (큐넷에서 일정을 본다)
const NATIONAL = /([가-힣A-Za-z0-9]{2,16}?)(기술사|기능장|산업기사|기사|기능사)(?=$|[^가-힣]|자격|소지|보유|취득|우대|이상|또는|및|등|이나|과|와|을|를|은|는|이|가)/g;
const NOT_CERT = /운전|배송|택배|기자|신문|기사님|관련|해당|전문|이상|소지|자격/;
// 이름으로 알아보는 다른 자격증
const NAMED: { re: RegExp; name: string; site: CertSite | null }[] = [
  { re: /컴퓨터\s*활용\s*능력\s*([12])\s*급|컴활\s*([12])\s*급/g, name: '컴퓨터활용능력 $급', site: KORCHAM },
  { re: /컴퓨터\s*활용\s*능력(?!\s*[12]\s*급)|컴활(?!\s*[12]\s*급)/g, name: '컴퓨터활용능력', site: KORCHAM },
  { re: /전산\s*회계\s*운용사/g, name: '전산회계운용사', site: KORCHAM },
  { re: /유통\s*관리사/g, name: '유통관리사', site: KORCHAM },
  { re: /\bADsP\b/gi, name: 'ADsP', site: DATAQ },
  { re: /\bSQLD\b/gi, name: 'SQLD', site: DATAQ },
  { re: /\bSQLP\b/gi, name: 'SQLP', site: DATAQ },
  { re: /한국사\s*능력\s*검정/g, name: '한국사능력검정', site: HISTORY },
  { re: /사회\s*조사\s*분석사/g, name: '사회조사분석사', site: Q_NET },
  { re: /물류\s*관리사/g, name: '물류관리사', site: Q_NET },
  { re: /직업\s*상담사/g, name: '직업상담사', site: Q_NET },
  { re: /(6|식스)\s*시그마/g, name: '6시그마', site: null },
];

// 우대사항 머리말과, 그 구역이 끝나는 다음 머리말
const PREFER_HEAD = /우대|가점|가산점/;
const HEAD = /^\s*([[【<〈■▣#]|(우대\s*(사항|조건)?|가점\s*(사항)?|자격\s*요건|지원\s*자격|필수|담당\s*업무|주요\s*업무|근무\s*(조건|환경|지)|복리\s*후생|복지|혜택|전형|채용\s*절차|접수|제출\s*서류|기타|회사\s*소개)\s*[:：]?\s*$)/;

/** 공고에서 우대사항(가점)에 해당하는 줄만 */
function preferLines(text: string): string[] {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  let inPrefer = false;
  for (const line of lines) {
    const head = HEAD.test(line) && line.trim().length <= 24;
    if (head) inPrefer = PREFER_HEAD.test(line);
    if (inPrefer || PREFER_HEAD.test(line)) out.push(line);
  }
  return out;
}

const squash = (s: string) => s.replace(/\s+/g, '').toLowerCase();
/** 기사와 산업기사는 같은 갈래로 본다 (품질경영기사가 있으면 품질경영산업기사 우대도 채운 것으로) */
const family = (s: string) => squash(s).replace(/(산업기사|기사)$/, '기사');

export interface PreferredCert {
  name: string;
  site: CertSite | null;
}

/**
 * 공고 우대사항(가점)에 적힌 자격증 중 내 프로필에 없는 것. 시험 날짜는 알려 주지 않고, 일정을 볼 공식 사이트만 붙인다.
 * 많아야 셋. 필수 자격요건에만 있는 자격증은 보지 않는다.
 */
export function preferredCerts(postingText: string | null | undefined, mine: Profile['certifications'] = []): PreferredCert[] {
  const text = (postingText ?? '').replace(/([가-힣]{2,16})\(산업\)기사/g, '$1기사, $1산업기사');
  const found = new Map<string, PreferredCert>();
  for (const line of preferLines(text)) {
    for (const m of line.matchAll(NATIONAL)) {
      const name = `${m[1]}${m[2]}`;
      if (NOT_CERT.test(m[1]) || m[1].length < 2) continue;
      if (!found.has(squash(name))) found.set(squash(name), { name, site: Q_NET });
    }
    for (const n of NAMED) {
      for (const m of line.matchAll(n.re)) {
        const name = n.name.replace('$', m[1] ?? m[2] ?? '');
        if (!found.has(squash(name))) found.set(squash(name), { name, site: n.site });
      }
    }
  }
  // "컴퓨터활용능력 2급"이 있으면 그냥 "컴퓨터활용능력"은 뺀다
  const list = [...found.values()].filter((c, _, all) => !all.some((o) => o !== c && squash(o.name).startsWith(squash(c.name)) && o.name.length > c.name.length));
  const have = (mine ?? []).map((c) => c.name).filter(Boolean);
  return list
    .filter((c) => !have.some((h) => squash(h).includes(squash(c.name)) || squash(c.name).includes(squash(h)) || (/기사$/.test(c.name) && family(h) === family(c.name))))
    .slice(0, 3);
}

// ───────── 기다리는 동안 다듬을 곤란한 질문 ─────────

export type WaitingPrepTopic = 'gap' | 'contract-end' | 'both';

// "2025.11 ~ 2026.06", "2025년 11월 - 2026년 6월", "2024.03 ~ 현재"에서 끝난 달
function periodEnd(period: string): { y: number; m: number } | 'now' | null {
  if (/현재|재직|진행\s*중|now|present/i.test(period)) return 'now';
  const all = [...period.matchAll(/(20\d{2}|19\d{2})\s*[.\-/년]\s*(\d{1,2})?/g)];
  const last = all[all.length - 1];
  if (!last) return null;
  return { y: Number(last[1]), m: last[2] ? Number(last[2]) : 12 };
}

/**
 * 내 이력에서 기다리는 동안 다듬어 둘 만한 곤란한 질문이 있는지.
 * - 계약 만료: 경험이나 이력서에 계약직, 계약 만료, 기간제, 파견이 적혀 있다
 * - 공백기: 마지막으로 끝난 일(경험, 학력)이 지금보다 석 달 넘게 앞이고, 지금 하는 일이 없다
 * 해당하는 게 없으면 null
 */
export function waitingPrepTopic(p: Pick<Profile, 'experiences' | 'resumeText' | 'resumeInfo'>, now = new Date()): WaitingPrepTopic | null {
  const texts = [...p.experiences.map((e) => [e.title, e.org, e.period, e.situation].join(' ')), p.resumeText ?? ''];
  const contract = texts.some((t) => /계약직|계약\s*(만료|종료|기간\s*만료)|기간제|파견직?/.test(t));
  const ends = [...p.experiences.map((e) => e.period ?? ''), ...(p.resumeInfo?.education ?? []).map((e) => e.period ?? '')].map(periodEnd).filter((x) => x !== null);
  let gap = /공백\s*기/.test(p.resumeText ?? '');
  if (!gap && ends.length && !ends.includes('now')) {
    const last = (ends as { y: number; m: number }[]).reduce((a, b) => (b.y * 12 + b.m > a.y * 12 + a.m ? b : a));
    const months = now.getFullYear() * 12 + now.getMonth() + 1 - (last.y * 12 + last.m);
    gap = months > 3;
  }
  return contract && gap ? 'both' : contract ? 'contract-end' : gap ? 'gap' : null;
}

export const WAITING_PREP_LABEL: Record<WaitingPrepTopic, string> = {
  gap: '공백기',
  'contract-end': '계약 만료',
  both: '공백기나 계약 만료',
};
