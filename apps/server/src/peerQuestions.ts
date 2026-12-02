import { createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import express, { type Request } from 'express';
import { z } from 'zod';
import {
  clampPrep,
  clampStrength,
  cleanRequirement,
  PEER_MIN_PEOPLE,
  PEER_MIN_PER_QUESTION,
  PEER_REQ_MAX,
  PEER_ROUNDS,
  PREP_MIN_PEOPLE,
  rankDocFit,
  rankOverall,
  rankPrep,
  rankStrength,
  requirementKey,
  ROLE_FAMILIES,
  sharePct,
  STRENGTH_KEYS,
  STRENGTH_MIN_PEOPLE,
  summarizePassed,
  type OverallInput,
  type PeerOutcome,
  type PeerPrepResult,
  type PeerReqShare,
  type PeerReqState,
  type PeerRoundStat,
  type PrepCounts,
  type StrengthResult,
  type StrengthValues,
  dayGap,
  PACE_DAY_WINDOW,
  peerQuestionKey,
  rankPace,
  rankStanding,
  averageValues,
  nearestByStanding,
  paceBucket,
  pacePoint,
  passedBehindMe,
  PACE_CURVE_DAYS,
  RIVAL_SIZE,
  strengthEdge,
  totalPrep,
  type PaceCurve,
  type RivalGroup,
} from '@cc/core';
import { normalizeCompany } from './company/match.ts';
import { verifyPass } from './plan.ts';
import { ProviderError } from './providers/types.ts';
import { clientIp, rateLimit } from './security.ts';

/**
 * 다른 지원자의 데이터로 나를 더 정확히 코칭하기. 동의한 기기가 보낸 것만 모은다.
 * - 익명 기출: 회사와 전형마다 받은 질문 문장(개인정보를 걸러 낸 것)과 결과(선택)
 * - 준비한 양: 회사와 직무마다 모의면접, 다시 답하기, 필수 과제, 서류 완성 횟수
 * - 서류가 요건을 채운 정도: 기기가 채점표로 계산한 0~100 숫자 하나 (이력서 원문은 받지 않는다)
 * - 강점 숫자: 답변 채점표 평균, 말하기 지표, 경험 카드 수 같은 반올림한 숫자 몇 개 (packages/core/src/peerStrength.ts)
 * - 공고 요건 줄(공고에서 뽑은 요건 문장을 열쇠로 줄인 것과 채움 상태)과 이 공고의 마지막 결과 (packages/core/src/peerPosting.ts)
 * 원문(자소서, 이력서, 답변 글)은 받지 않는다. 기기는 서버가 서명한 이용권(x-cc-pass)으로 알아보고,
 * 이용권 id와 IP는 이 서버만 아는 값으로 해시해서 저장한다.
 *
 * 숫자 부풀리기 막기:
 * - 같은 기기는 한 묶음(회사+전형, 회사+직무)에 한 줄만 남긴다 (다시 보내면 바꿔 쓴다)
 * - 사람 수는 서로 다른 기기 수와 서로 다른 IP 수 중 작은 쪽으로 센다
 * - 기기 하나가 하루에 쓸 수 있는 횟수, IP 하나가 하루에 새로 쓰는 기기 수에 상한을 둔다
 * 디스크: 줄 수 상한, 오래된 줄(24달) 지우기, 본문 16KB 상한(index.ts)
 * 시연용 가짜 줄(scripts/seed-peers.ts가 넣는 demo: true)은 줄 수 상한에 세지 않는다.
 * 그래서 가짜 줄을 많이 넣어도 실제 사람의 나누기가 막히지 않는다. 가짜 줄은 seed-peers --remove로만 지운다.
 */

const dataHome = () => process.env.CC_DATA_HOME || join(process.cwd(), '.cache');
const dir = () => join(dataHome(), 'peer');
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
const limits = () => ({
  maxRows: num(process.env.PEER_MAX_ROWS, 30_000),
  keepMonths: num(process.env.PEER_KEEP_MONTHS, 24),
  writesPerDevicePerDay: num(process.env.PEER_WRITES_PER_DAY, 30),
  devicesPerIpPerDay: num(process.env.PEER_DEVICES_PER_IP_DAY, 3),
  minPeople: num(process.env.PEER_MIN_PEOPLE, PEER_MIN_PEOPLE),
  minPrepPeople: num(process.env.PREP_MIN_PEOPLE, PREP_MIN_PEOPLE),
  minStrengthPeople: num(process.env.STRENGTH_MIN_PEOPLE, STRENGTH_MIN_PEOPLE),
});

/** 한 사람이 한 전형에 보낼 수 있는 질문 수 */
export const MAX_QUESTIONS = 12;
/** 걸러 낸 뒤 질문 문장 길이 */
const MIN_Q = 6;
const MAX_Q = 160;

// ───────── 검증 ─────────

const Company = z.string().trim().min(1).max(80);
export const PeerContribution = z
  .object({
    company: Company,
    round: z.enum(PEER_ROUNDS),
    questions: z.array(z.string().max(400)).min(1).max(30),
    outcome: z.enum(['waiting', 'pass', 'fail']).optional(),
  })
  .strict();
export type PeerContribution = z.infer<typeof PeerContribution>;
export const PeerLookup = z.object({ company: Company }).strict();
const Count = z.number().int().min(0).max(10_000);
export const PrepSubmit = z
  .object({
    company: Company,
    role: z.string().trim().max(80),
    counts: z.object({ interviews: Count, retries: Count, quests: Count, doc: z.boolean() }).strict(),
    /** 서류가 요건을 채운 정도 0~100. 나와 비교하기 전이면 null */
    docFit: z.number().int().min(0).max(100).nullable().optional(),
    /** 공고 요건 줄 (공고 문장, 채움 상태). 서버는 열쇠로 줄여 15줄까지만 남긴다. 빠지면 지난번 것을 그대로 둔다 */
    reqs: z
      .array(z.object({ text: z.string().max(200), tier: z.enum(['required', 'recommended']), state: z.enum(['filled', 'weak', 'empty']) }).strict())
      .max(40)
      .optional(),
    /** 이 공고의 마지막 결과 (복기에서). 빠지면 지난번 것을 그대로 둔다 */
    outcome: z
      .object({ round: z.enum(['서류', ...PEER_ROUNDS]), result: z.enum(['waiting', 'pass', 'fail']) })
      .strict()
      .nullable()
      .optional(),
    /** 이 공고 면접 날 (YYYY-MM-DD). 비슷한 날 면접 보는 사람과 준비 속도를 견줄 때 쓴다. 빠지면 지난번 것을 그대로 둔다 */
    interviewDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
  })
  .strict();
export type PrepSubmit = z.infer<typeof PrepSubmit>;
const FAMILY_IDS = ROLE_FAMILIES.map((f) => f.id) as [string, ...string[]];
export const StrengthSubmit = z
  .object({
    /** 고른 직군 id. 없으면 null (지원자 전체와만 견준다) */
    family: z.enum(FAMILY_IDS).nullable(),
    values: z.object(Object.fromEntries(STRENGTH_KEYS.map((k) => [k, z.number().finite().optional()])) as Record<(typeof STRENGTH_KEYS)[number], z.ZodOptional<z.ZodNumber>>).strict(),
  })
  .strict();
export type StrengthSubmit = z.infer<typeof StrengthSubmit>;

// ───────── 개인정보 거르기 (규칙) ─────────

// 이런 것이 들어 있으면 질문을 통째로 버린다
const DROP: RegExp[] = [
  /[\w.+-]+@[\w-]+\.[\w.-]+/, // 이메일
  /(https?:\/\/|www\.)\S+/i, // 주소
  /\d{2,4}[-.\s)]+\d{3,4}[-.\s]+\d{4}/, // 전화번호
  /\d{6}\s*-\s*\d{7}/, // 주민등록번호 모양
  /\d{5,}/, // 학번, 사번, 계좌처럼 긴 숫자
  /대외비|기밀|내부\s*(자료|정보|문서|사정|사업|프로젝트)|사내\s*(코드|시스템|프로젝트)|코드\s*네임|코드명/,
  /카카오톡\s*아이디|카톡\s*아이디|인스타\s*아이디|연락처|주소지/,
];

// 사람을 부르는 말 앞의 낱말이 이 목록에 없으면 이름으로 보고 질문을 버린다 ("김민지 님", "지수씨")
const HONORIFIC = /([가-힣]{2,4})\s?(님|씨|선배님?|교수님|팀장님|과장님|대리님|부장님|매니저님|프로님)(?![가-힣]{2})/g;
const NOT_A_NAME = ['지원자', '면접관', '고객', '손님', '팀장', '상사', '선배', '후배', '동료', '팀원', '부모', '선생', '교수', '사장', '대표', '회장', '매니저', '리더', '학생', '여러분', '본인', '당신', '주임', '부장', '과장', '대리', '사원', '환자', '보호자', '아버', '어머', '부모님', '할머', '할아버'];

const SCHOOL = /[가-힣A-Za-z]{2,}(대학교|대학원|고등학교|중학교|초등학교)/g;
// 시간 제한과 개수는 남기고 나머지 숫자(점수, 학점, 기간, 금액 같은 개인 이력)는 "몇"으로 바꾼다
const NUMBER = /\d+(?:[.,]\d+)?(?!\s*(?:분|초|가지|개|번째|차))/g;

/**
 * 질문 문장에서 개인을 알아볼 수 있는 내용을 거른다. 쓸 수 없으면 null.
 * 지금은 규칙으로만 거른다. 나중에 AI로 고쳐 쓰기(이름과 내부 정보 지우기)를 이 자리에 끼운다.
 */
export function scrubQuestion(raw: string): string | null {
  let t = raw
    .normalize('NFKC')
    .replace(/^\s*(?:\d+\s*[.)]|[-*•·Q]\s*\d*[.):]?)\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t || DROP.some((r) => r.test(t))) return null;
  for (const m of t.matchAll(HONORIFIC)) if (!NOT_A_NAME.some((w) => m[1].endsWith(w))) return null;
  t = t.replace(SCHOOL, '학교').replace(NUMBER, '몇').replace(/["“”'‘’]/g, '').trim();
  if (t.length < MIN_Q || t.length > MAX_Q) return null;
  if (!/[가-힣A-Za-z]/.test(t)) return null;
  return t;
}

/**
 * 비슷한 질문을 한 묶음으로 보는 열쇠. 띄어쓰기, 문장부호, 흔한 말끝만 뗀다.
 * 나중에 AI로 뜻이 같은 질문 묶기(임베딩이나 분류)로 바꿀 자리다.
 */
export function questionKey(text: string): string {
  // 기기가 내가 받은 질문과 맞출 때도 같은 열쇠를 쓴다 (packages/core/src/peerStanding.ts)
  return peerQuestionKey(text);
}

export const companyKey = (name: string) => normalizeCompany(name);
/** 직무 묶음 열쇠: 괄호 안([신입], (경력))과 기호를 뗀다 */
export const roleKey = (role: string) => role.normalize('NFKC').replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

// ───────── 저장 ─────────

/** 시연용 가짜 줄 표시 (scripts/seed-peers.ts). 실제 줄에는 없다 */
interface Demo {
  demo?: true;
}
export interface QuestionRow extends Demo {
  t: 'q';
  who: string;
  ip: string;
  company: string;
  round: (typeof PEER_ROUNDS)[number];
  /** 기여한 달 (YYYY-MM). 날짜까지는 남기지 않는다 */
  month: string;
  outcome: 'waiting' | 'pass' | 'fail' | null;
  qs: { text: string; key: string }[];
}
/**
 * 요건 한 줄: 열쇠(requirementKey)와 채움 상태만 남긴다 (요건 문장은 남기지 않는다).
 * 줄이 많아도 메모리와 파일이 작도록 글자 하나로 줄여 "필수/우대 + 채움 상태 + 열쇠" 한 문자열로 둔다.
 * 첫 글자 r: 필수, o: 우대. 둘째 글자 f: 채움, w: 약함, e: 비었음. 예: "rfsql" = 필수 요건 sql을 채움
 */
export type PrepReq = string;
const TIER_CODE = { required: 'r', recommended: 'o' } as const;
const STATE_CODE = { filled: 'f', weak: 'w', empty: 'e' } as const;
export const encodeReq = (k: string, tier: 'required' | 'recommended', s: PeerReqState): PrepReq => `${TIER_CODE[tier]}${STATE_CODE[s]}${k}`;
export const reqKeyOf = (r: PrepReq) => r.slice(2);
export const reqFilled = (r: PrepReq) => r[1] === 'f';
export interface PrepRow extends Demo {
  t: 'p';
  who: string;
  ip: string;
  company: string;
  role: string;
  month: string;
  counts: PrepCounts;
  docFit: number | null;
  reqs?: PrepReq[];
  outcome?: PeerOutcome | null;
  /** 면접 날 (YYYY-MM-DD). 모르면 없음 */
  iv?: string | null;
}
export interface StrengthRow extends Demo {
  t: 's';
  who: string;
  ip: string;
  family: string | null;
  month: string;
  values: StrengthValues;
}
export type PeerRow = QuestionRow | PrepRow | StrengthRow;
type Row = PeerRow;
interface Store {
  rows: Row[];
}

let store: Store | null = null;
let loading: Promise<Store> | null = null;
let salt: Promise<Buffer> | null = null;

function load(): Promise<Store> {
  if (store) return Promise.resolve(store);
  loading ??= readFile(join(dir(), 'rows.json'), 'utf8')
    .then((t) => JSON.parse(t) as Store)
    .catch((): Store => ({ rows: [] }))
    .then(async (s) => {
      store = { rows: Array.isArray(s.rows) ? s.rows : [] };
      // 불러올 때 보관 기간이 지난 줄을 지우고 파일에도 남긴다
      if (prune(store, Date.now())) await save().catch((err) => console.warn('peer prune', (err as Error).message));
      return store;
    });
  return loading;
}

let saving: Promise<void> = Promise.resolve();
function save(): Promise<void> {
  saving = saving
    .catch(() => undefined)
    .then(async () => {
      await mkdir(dir(), { recursive: true });
      const tmp = join(dir(), `rows.${process.pid}.tmp`);
      await writeFile(tmp, JSON.stringify(store));
      await rename(tmp, join(dir(), 'rows.json'));
    });
  return saving;
}

let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: (s: Store) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => fn(await load()));
  queue = run.catch(() => undefined);
  return run;
}

/** 이용권 id와 IP를 해시할 이 서버만의 값 */
function peerSalt(): Promise<Buffer> {
  salt ??= (async () => {
    if (process.env.CC_PEER_SECRET) return Buffer.from(process.env.CC_PEER_SECRET, 'utf8');
    const file = join(dir(), 'salt');
    const existing = await readFile(file, 'utf8').catch(() => '');
    if (/^[0-9a-f]{64}$/.test(existing.trim())) return Buffer.from(existing.trim(), 'hex');
    await mkdir(dir(), { recursive: true });
    await writeFile(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }).catch(() => undefined);
    return Buffer.from((await readFile(file, 'utf8')).trim(), 'hex');
  })();
  return salt;
}
const hash = async (kind: string, v: string, len: number) => createHmac('sha256', await peerSalt()).update(`${kind}:${v}`).digest('hex').slice(0, len);
/** 기기 id와 IP를 저장할 때와 같은 방법으로 해시한다 (시드가 실제 줄과 같은 모양을 만들 때 쓴다) */
export const peerWho = (device: string) => hash('who', device, 32);
export const peerIp = (ip: string) => hash('ip', ipBase(ip), 16);

/** IPv6는 /64까지만 본다 (한 기기가 주소 끝만 바꿔 여러 사람인 척하지 않게) */
function ipBase(ip: string): string {
  const v = ip.replace(/^::ffff:/, '');
  if (!v.includes(':')) return v;
  return v.split(':').slice(0, 4).join(':');
}

export const monthOf = (now: number) => new Date(now).toISOString().slice(0, 7);
function monthsAgo(month: string, now: number): number {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(now);
  return (d.getUTCFullYear() - y) * 12 + (d.getUTCMonth() + 1 - m);
}

// ───────── 하루 상한 (메모리) ─────────

const daily = new Map<string, { day: string; n: number }>();
const ipDevices = new Map<string, { day: string; who: Set<string> }>();

/** 하루는 한국 시간 0시에 바뀐다 */
export const kstDay = (now: number) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10);

function allowWrite(who: string, ip: string, now: number): boolean {
  const lim = limits();
  const day = kstDay(now);
  const d = daily.get(who);
  const n = d?.day === day ? d.n : 0;
  if (n >= lim.writesPerDevicePerDay) return false;
  const seen = ipDevices.get(ip);
  const set = seen?.day === day ? seen.who : new Set<string>();
  if (!set.has(who) && set.size >= lim.devicesPerIpPerDay) return false;
  set.add(who);
  ipDevices.set(ip, { day, who: set });
  daily.set(who, { day, n: n + 1 });
  if (daily.size > 50_000) for (const [k, v] of daily) if (v.day !== day) daily.delete(k);
  if (ipDevices.size > 50_000) for (const [k, v] of ipDevices) if (v.day !== day) ipDevices.delete(k);
  return true;
}

/** 보관 기간(keepMonths)이 지난 줄을 지운다. 지운 줄 수를 돌려준다 */
function prune(s: Store, now: number): number {
  const keep = limits().keepMonths;
  const before = s.rows.length;
  s.rows = s.rows.filter((r) => monthsAgo(r.month, now) < keep);
  return before - s.rows.length;
}

/** 보관 기간이 지난 줄을 지우고 파일에 남긴다 */
export function prunePeerRows(now = Date.now()): Promise<number> {
  return exclusive(async (s) => {
    const removed = prune(s, now);
    if (removed) await save();
    return removed;
  });
}

let pruneTimer: ReturnType<typeof setInterval> | null = null;
/** 하루에 한 번 보관 기간이 지난 줄을 지운다. 서버가 끄려 할 때 막지 않는다 (unref) */
export function startPeerPruner(): void {
  if (pruneTimer) return;
  pruneTimer = setInterval(() => void prunePeerRows().catch((err) => console.warn('peer prune', (err as Error).message)), 86400_000);
  pruneTimer.unref();
  // 켤 때도 한 번 불러와서 지난 줄을 지운다 (load가 지운다)
  void load().catch(() => undefined);
}

const countReal = (s: Store) => s.rows.reduce((n, r) => n + (r.demo ? 0 : 1), 0);

function upsert(s: Store, row: Row, same: (r: Row) => boolean) {
  const at = s.rows.findIndex(same);
  if (at >= 0) {
    s.rows[at] = row;
    return;
  }
  prune(s, Date.now());
  // 시연용 가짜 줄은 세지 않는다
  if (countReal(s) >= limits().maxRows) throw new ProviderError('지금은 나누기를 받을 수 없어요. 잠시 뒤에 다시 해 주세요.', 503);
  s.rows.push(row);
}

/** 서로 다른 기기 수와 서로 다른 IP 수 중 작은 쪽 */
const peopleOf = (rows: Row[]) => Math.min(new Set(rows.map((r) => r.who)).size, new Set(rows.map((r) => r.ip)).size);

// ───────── 기여, 조회, 지우기 ─────────

export interface Who {
  /** 서버가 서명한 이용권 id */
  device: string;
  ip: string;
}

/** 받은 질문 나누기. 같은 기기의 같은 회사, 같은 전형은 한 줄로 바꿔 쓴다. 걸러 내고 남은 질문 수를 돌려준다 */
export async function contributeQuestions(id: Who, body: PeerContribution, now = Date.now()): Promise<{ kept: number }> {
  const company = companyKey(body.company);
  if (!company) throw new ProviderError('회사 이름을 다시 확인해 주세요.', 400);
  const seen = new Set<string>();
  const qs: QuestionRow['qs'] = [];
  for (const raw of body.questions) {
    const text = scrubQuestion(raw);
    if (!text) continue;
    const key = questionKey(text);
    if (key.length < 4 || seen.has(key)) continue;
    seen.add(key);
    qs.push({ text, key });
    if (qs.length >= MAX_QUESTIONS) break;
  }
  const who = await hash('who', id.device, 32);
  const ip = await hash('ip', ipBase(id.ip), 16);
  return exclusive(async (s) => {
    if (!allowWrite(who, ip, now)) throw new ProviderError('오늘은 더 나눌 수 없어요. 내일 다시 해 주세요.', 429);
    const same = (r: Row) => r.t === 'q' && r.who === who && r.company === company && r.round === body.round;
    if (!qs.length) {
      // 남은 질문이 없으면 예전 줄도 지운다
      s.rows = s.rows.filter((r) => !same(r));
    } else {
      upsert(s, { t: 'q', who, ip, company, round: body.round, month: monthOf(now), outcome: body.outcome ?? null, qs }, same);
    }
    await save();
    return { kept: qs.length };
  });
}

/** 이 회사의 익명 기출. 서로 다른 사람이 minPeople 넘게 본 전형만, 두 사람 넘게 받은 질문만 */
export async function lookupQuestions(companyName: string, now = Date.now()): Promise<{ rounds: PeerRoundStat[] }> {
  const company = companyKey(companyName);
  const { minPeople, keepMonths } = limits();
  const s = await load();
  const rows = s.rows.filter((r): r is QuestionRow => r.t === 'q' && r.company === company && monthsAgo(r.month, now) < keepMonths);
  const rounds: PeerRoundStat[] = [];
  for (const round of PEER_ROUNDS) {
    const group = rows.filter((r) => r.round === round);
    const people = peopleOf(group);
    if (people < minPeople) continue;
    type Bucket = { rows: QuestionRow[]; texts: Map<string, number> };
    const byKey = new Map<string, Bucket>();
    for (const r of group)
      for (const q of r.qs) {
        const g: Bucket = byKey.get(q.key) ?? { rows: [], texts: new Map() };
        g.rows.push(r);
        g.texts.set(q.text, (g.texts.get(q.text) ?? 0) + 1);
        byKey.set(q.key, g);
      }
    const questions = [...byKey.values()]
      .map((g) => ({ text: [...g.texts.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0], count: peopleOf(g.rows) }))
      .filter((q) => q.count >= PEER_MIN_PER_QUESTION)
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
    if (questions.length) rounds.push({ round, people, questions });
  }
  return { rounds };
}

/** POST /api/peer/prep 응답 (packages/core/src/peerPosting.ts의 PeerPrepResult) */
export type PrepResult = PeerPrepResult;

/** 보낸 요건 줄을 열쇠와 상태로 줄인다. 같은 열쇠는 한 번만, 15줄까지 */
function prepReqs(raw: NonNullable<PrepSubmit['reqs']>): PrepReq[] {
  const seen = new Set<string>();
  const out: PrepReq[] = [];
  for (const r of raw) {
    const text = cleanRequirement(r.text);
    if (!text) continue;
    const k = requirementKey(text);
    if (k.length < 2 || seen.has(k)) continue;
    seen.add(k);
    out.push(encodeReq(k, r.tier, r.state));
    if (out.length >= PEER_REQ_MAX) break;
  }
  return out;
}

/** 내 요건마다 다른 사람 몇 %가 채웠는지. 그 요건을 보낸 다른 사람이 min명 넘는 것만 */
function reqShares(mine: PrepReq[], others: PrepRow[], min: number): PeerReqShare[] {
  const out: PeerReqShare[] = [];
  for (const k of mine.map(reqKeyOf)) {
    const has: PrepRow[] = [];
    const filled: PrepRow[] = [];
    for (const r of others) {
      const x = r.reqs?.find((q) => reqKeyOf(q) === k);
      if (!x) continue;
      has.push(r);
      if (reqFilled(x)) filled.push(r);
    }
    const people = peopleOf(has);
    if (people < min) continue;
    out.push({ key: k, people, filled: sharePct(peopleOf(filled), people) });
  }
  return out;
}

/**
 * 준비한 양, 서류 점수, 요건 줄, 마지막 결과를 내고 순위를 받는다.
 * 같은 기기는 공고(회사+직무)마다 최신 값 하나. 하루 상한을 넘으면 저장하지 않고 순위만 돌려준다.
 */
export async function submitPrep(id: Who, body: PrepSubmit, now = Date.now()): Promise<PrepResult> {
  const company = companyKey(body.company);
  if (!company) throw new ProviderError('회사 이름을 다시 확인해 주세요.', 400);
  const role = roleKey(body.role);
  const counts = clampPrep(body.counts);
  const sentReqs = body.reqs ? prepReqs(body.reqs) : undefined;
  const who = await hash('who', id.device, 32);
  const ip = await hash('ip', ipBase(id.ip), 16);
  return exclusive(async (s) => {
    const same = (r: Row): r is PrepRow => r.t === 'p' && r.who === who && r.company === company && r.role === role;
    if (allowWrite(who, ip, now)) {
      const prev = s.rows.find(same);
      // 요건 줄과 결과를 안 보낸 옛 기기면 지난번 것을 그대로 둔다
      const reqs = sentReqs ?? prev?.reqs ?? [];
      const outcome = body.outcome !== undefined ? body.outcome : (prev?.outcome ?? null);
      const iv = body.interviewDate !== undefined ? body.interviewDate : (prev?.iv ?? null);
      upsert(s, { t: 'p', who, ip, company, role, month: monthOf(now), counts, docFit: body.docFit ?? null, reqs, outcome, ...(iv ? { iv } : {}) }, same);
      await save();
    }
    const { minPeople, minPrepPeople, keepMonths } = limits();
    const live = (r: Row) => monthsAgo(r.month, now) < keepMonths;
    const atCompany = s.rows.filter((r): r is PrepRow => r.t === 'p' && r.company === company && live(r));
    const group = atCompany.filter((r) => r.role === role);
    const others = group.filter((r) => r.who !== who);
    const own = group.find((r) => r.who === who);
    const people = peopleOf(group);
    const myCounts = own?.counts ?? counts;
    const prep = people >= minPrepPeople ? { people, ...rankPrep(myCounts, others.map((r) => r.counts)) } : null;
    // 서류 점수는 점수를 낸 사람끼리만 견준다
    const scored = group.filter((r) => typeof r.docFit === 'number');
    const docPeople = peopleOf(scored);
    const mineFit = own?.docFit ?? body.docFit ?? null;
    const docFit =
      mineFit !== null && docPeople >= minPrepPeople ? { people: docPeople, ...rankDocFit(mineFit, scored.filter((r) => r.who !== who).map((r) => r.docFit as number)) } : null;

    // 요건별 채움
    const myReqs = own?.reqs ?? sentReqs ?? [];
    const reqs = myReqs.length ? reqShares(myReqs, others, minPrepPeople) : [];

    // 종합 자리: 강점 줄은 기기마다 하나라 who로 잇는다
    let overall: PrepResult['overall'] = null;
    if (people >= minPrepPeople) {
      const whos = new Set(group.map((r) => r.who));
      const strength = new Map<string, StrengthValues>();
      for (const r of s.rows) if (r.t === 's' && whos.has(r.who) && live(r)) strength.set(r.who, r.values);
      const input = (r: Pick<PrepRow, 'who' | 'counts' | 'docFit'>): OverallInput => ({ docFit: r.docFit, counts: r.counts, strength: strength.get(r.who) ?? null });
      overall = { people, ...rankOverall(input({ who, counts: myCounts, docFit: mineFit }), others.map(input)) };
    }

    // 붙은 사람들: 같은 직무에서 모자라면 같은 회사 전체에서
    const passedOf = (rows: PrepRow[]) => rows.filter((r) => r.who !== who && r.outcome?.result === 'pass');
    let passed: PrepResult['passed'] = null;
    const inRole = passedOf(group);
    const inCompany = passedOf(atCompany);
    if (peopleOf(inRole) >= minPeople) passed = { ...summarizePassed(inRole, peopleOf(inRole), 'role'), behindMe: passedBehindMe(myCounts, inRole.map((r) => r.counts)) };
    else if (peopleOf(inCompany) >= minPeople)
      passed = { ...summarizePassed(inCompany, peopleOf(inCompany), 'company'), behindMe: passedBehindMe(myCounts, inCompany.map((r) => r.counts)) };

    // 비슷한 날 면접 보는 사람들 (회사와 직무를 가리지 않고). 한 사람이 공고를 여럿 준비하면 면접 날이 가장 가까운 줄 하나만
    let pace: PrepResult['pace'] = null;
    const myIv = own?.iv ?? body.interviewDate ?? null;
    if (myIv) {
      const near = new Map<string, PrepRow>();
      for (const r of s.rows) {
        if (r.t !== 'p' || r.who === who || !r.iv || !live(r)) continue;
        const gap = dayGap(r.iv, myIv);
        if (gap > PACE_DAY_WINDOW) continue;
        const had = near.get(r.who);
        if (!had || dayGap(had.iv as string, myIv) > gap) near.set(r.who, r);
      }
      const rows = [...near.values()];
      const nearPeople = peopleOf(rows);
      if (nearPeople >= minPrepPeople) pace = { people: nearPeople, ...rankPace(myCounts, rows.map((r) => r.counts)) };
    }

    // 면접까지 남은 날로 묶은 준비량 곡선: 면접이 아직 안 지난 사람만, 한 사람은 면접이 가장 가까운 줄 하나만
    let paceCurve: PaceCurve | null = null;
    const today = kstDay(now);
    if (myIv && myIv >= today) {
      const upcoming = new Map<string, { row: PrepRow; left: number }>();
      for (const r of s.rows) {
        if (r.t !== 'p' || r.who === who || !r.iv || r.iv < today || !live(r)) continue;
        const left = dayGap(today, r.iv);
        if (left > PACE_CURVE_DAYS[PACE_CURVE_DAYS.length - 1]) continue;
        const had = upcoming.get(r.who);
        if (!had || had.left > left) upcoming.set(r.who, { row: r, left });
      }
      const buckets = PACE_CURVE_DAYS.map(() => [] as PrepRow[]);
      for (const { row, left } of upcoming.values()) buckets[paceBucket(left)]?.push(row);
      const points = buckets.flatMap((rows, i) => (peopleOf(rows) >= minPrepPeople ? [pacePoint(PACE_CURVE_DAYS[i], peopleOf(rows), rows.map((r) => r.counts))] : [])).reverse();
      const c = clampPrep(myCounts);
      if (points.length >= 2) paceCurve = { points, mine: { days: dayGap(today, myIv), interviews: c.interviews, retries: c.retries } };
    }

    // 직무를 가리지 않고 이 회사를 준비한 사람들 사이: 한 사람은 같은 직무 줄이 있으면 그것, 아니면 처음 것 하나
    let atCompanyRank: PrepResult['company'] = null;
    const companyPeople = peopleOf(atCompany);
    if (companyPeople >= minPrepPeople && companyPeople > people) {
      const byWho = new Map<string, PrepRow>();
      for (const r of atCompany) if (r.who !== who && (!byWho.has(r.who) || r.role === role)) byWho.set(r.who, r);
      const whos = new Set(byWho.keys());
      const strength = new Map<string, StrengthValues>();
      for (const r of s.rows) if (r.t === 's' && (whos.has(r.who) || r.who === who) && live(r)) strength.set(r.who, r.values);
      const input = (r: Pick<PrepRow, 'who' | 'counts' | 'docFit'>): OverallInput => ({ docFit: r.docFit, counts: r.counts, strength: strength.get(r.who) ?? null });
      atCompanyRank = { people: companyPeople, top: rankOverall(input({ who, counts: myCounts, docFit: mineFit }), [...byWho.values()].map(input)).top };
    }

    return { prep, docFit, reqs, overall, passed, pace, paceCurve, company: atCompanyRank };
  });
}

/** 강점 숫자를 내고 항목마다 순위를 받는다. 같은 기기는 한 줄만 (직군을 바꾸면 그 줄을 바꿔 쓴다) */
export async function submitStrength(id: Who, body: StrengthSubmit, now = Date.now()): Promise<StrengthResult> {
  const values: StrengthValues = {};
  for (const k of STRENGTH_KEYS) {
    const v = clampStrength(k, body.values[k]);
    if (v !== undefined) values[k] = v;
  }
  const who = await hash('who', id.device, 32);
  const ip = await hash('ip', ipBase(id.ip), 16);
  return exclusive(async (s) => {
    if (Object.keys(values).length && allowWrite(who, ip, now)) {
      upsert(s, { t: 's', who, ip, family: body.family, month: monthOf(now), values }, (r) => r.t === 's' && r.who === who);
      await save();
    }
    return rankStrengthIn(s, who, body.family, values, now);
  });
}

/** 다른 사람들 강점 줄과 견준 항목별 순위와 종합 자리 (저장하지 않는다) */
function rankStrengthIn(s: Store, who: string, family: string | null, values: StrengthValues, now: number): StrengthResult {
  const { minStrengthPeople, keepMonths } = limits();
  const live = s.rows.filter((r): r is StrengthRow => r.t === 's' && monthsAgo(r.month, now) < keepMonths && r.who !== who);
  const inFamily = family ? live.filter((r) => r.family === family) : [];
  // 같은 직군 사람이 넉넉하면 직군 안에서, 아니면 전체와 견준다
  const scope: StrengthResult['scope'] = inFamily.length && peopleOf(inFamily) >= minStrengthPeople ? 'family' : 'all';
  const group = scope === 'family' ? inFamily : live;
  const ranks: StrengthResult['ranks'] = {};
  for (const k of STRENGTH_KEYS) {
    const mine = values[k];
    if (mine === undefined) continue;
    const has = group.filter((r) => typeof r.values[k] === 'number');
    const people = peopleOf(has);
    if (people < minStrengthPeople) continue;
    const xs = has.map((r) => r.values[k] as number);
    const base = rankStrength(k, mine, xs);
    ranks[k] = { people, ...base, ...strengthEdge(k, base.top, xs) };
  }
  // 항목을 묶은 종합 자리: 사람이 넉넉할 때만
  const standing = peopleOf(group) >= minStrengthPeople ? rankStanding(values, group.map((r) => r.values)) : null;
  const overall = standing && standing.people >= minStrengthPeople ? standing : null;
  return { scope, ranks, overall, rival: overall ? rivalOf(s, who, values, group, now) : null };
}

/** 나와 자리가 비슷한 지원자 몇 명의 평균과, 그 사람들과 내가 지금까지 한 준비 */
function rivalOf(s: Store, who: string, values: StrengthValues, group: StrengthRow[], now: number): RivalGroup | null {
  const { keepMonths } = limits();
  const near = nearestByStanding(values, group);
  if (near.length < RIVAL_SIZE || peopleOf(near) < RIVAL_SIZE) return null;
  const whos = new Set(near.map((r) => r.who));
  const prepOf = new Map<string, PrepCounts[]>();
  for (const r of s.rows) {
    if (r.t !== 'p' || monthsAgo(r.month, now) >= keepMonths || (r.who !== who && !whos.has(r.who))) continue;
    prepOf.set(r.who, [...(prepOf.get(r.who) ?? []), r.counts]);
  }
  const theirs = [...whos].flatMap((w) => (prepOf.has(w) ? [totalPrep(prepOf.get(w) as PrepCounts[])] : []));
  const avg = (k: 'interviews' | 'retries') => Math.round(theirs.reduce((n, t) => n + t[k], 0) / Math.max(1, theirs.length));
  const mine = prepOf.get(who);
  return {
    people: near.length,
    values: averageValues(near.map((r) => r.values)),
    prep: theirs.length >= 3 ? { interviews: avg('interviews'), retries: avg('retries') } : null,
    myPrep: mine ? totalPrep(mine) : null,
  };
}

/**
 * 저장하지 않고 순위만 본다 (면접 한 번의 답만으로 잰 숫자를 견줄 때). 나눈 강점 줄은 바꾸지 않는다.
 * 동의한 기기만 쓰게 이용권을 받지만, 기기를 알아보는 데만 쓴다 (내 줄을 견줄 사람에서 빼려고).
 */
export async function peekStrength(id: Who, body: StrengthSubmit, now = Date.now()): Promise<StrengthResult> {
  const values: StrengthValues = {};
  for (const k of STRENGTH_KEYS) {
    const v = clampStrength(k, body.values[k]);
    if (v !== undefined) values[k] = v;
  }
  const who = await hash('who', id.device, 32);
  const s = await load();
  const r = rankStrengthIn(s, who, body.family, values, now);
  // 면접 한 번은 종합 자리를 내지 않는다 (경험 카드 항목이 없다)
  return { scope: r.scope, ranks: r.ranks };
}

/** 이 기기가 나눈 것을 모두 지운다 */
export async function forgetDevice(device: string): Promise<{ removed: number }> {
  const who = await hash('who', device, 32);
  return exclusive(async (s) => {
    const before = s.rows.length;
    s.rows = s.rows.filter((r) => r.who !== who);
    const removed = before - s.rows.length;
    if (removed) await save();
    return { removed };
  });
}

// ───────── 시연용 가짜 줄 (scripts/seed-peers.ts) ─────────

/** 시연용 가짜 줄을 모두 바꿔 넣는다. 실제 줄은 건드리지 않고 파일은 한 번만 쓴다. 넣는 줄에는 모두 demo 표시를 붙인다 */
export function replaceDemoRows(rows: PeerRow[]): Promise<{ removed: number; added: number; total: number }> {
  return exclusive(async (s) => {
    const before = s.rows.length;
    s.rows = s.rows.filter((r) => !r.demo);
    const removed = before - s.rows.length;
    for (const r of rows) s.rows.push({ ...r, demo: true });
    await save();
    return { removed, added: rows.length, total: s.rows.length };
  });
}

/** 시연용 가짜 줄만 지운다 */
export function removeDemoRows(): Promise<{ removed: number; total: number }> {
  return exclusive(async (s) => {
    const before = s.rows.length;
    s.rows = s.rows.filter((r) => !r.demo);
    const removed = before - s.rows.length;
    if (removed) await save();
    return { removed, total: s.rows.length };
  });
}

/** 저장이 끝날 때까지 기다린다 (스크립트가 끝나기 전에) */
export const flushPeerRows = () => saving;

/** 테스트용: 메모리 상태를 비운다 */
export function resetPeerForTest() {
  store = null;
  loading = null;
  salt = null;
  if (pruneTimer) clearInterval(pruneTimer);
  pruneTimer = null;
  daily.clear();
  ipDevices.clear();
}

// ───────── 경로 (/api/peer) ─────────

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
export const PEER_LIMITS = {
  read: [{ max: 30, windowMs: MIN }, { max: 600, windowMs: DAY }],
  write: [{ max: 10, windowMs: MIN }, { max: 100, windowMs: DAY }],
};

async function deviceOf(req: Request): Promise<Who> {
  const device = await verifyPass(req.get('x-cc-pass'));
  if (!device) throw new ProviderError('이용권을 다시 받아 주세요.', 401);
  return { device, ip: clientIp(req) };
}

export const peerRouter = express.Router();
peerRouter.post('/lookup', rateLimit('peerRead', PEER_LIMITS.read), async (req, res, next) => {
  try {
    res.json(await lookupQuestions(PeerLookup.parse(req.body).company));
  } catch (err) {
    next(err);
  }
});
peerRouter.post('/contribute', rateLimit('peerWrite', PEER_LIMITS.write), async (req, res, next) => {
  try {
    const body = PeerContribution.parse(req.body);
    res.json(await contributeQuestions(await deviceOf(req), body));
  } catch (err) {
    next(err);
  }
});
peerRouter.post('/prep', rateLimit('peerWrite', PEER_LIMITS.write), async (req, res, next) => {
  try {
    const body = PrepSubmit.parse(req.body);
    res.json(await submitPrep(await deviceOf(req), body));
  } catch (err) {
    next(err);
  }
});
peerRouter.post('/strength', rateLimit('peerWrite', PEER_LIMITS.write), async (req, res, next) => {
  try {
    const body = StrengthSubmit.parse(req.body);
    res.json(await submitStrength(await deviceOf(req), body));
  } catch (err) {
    next(err);
  }
});
peerRouter.post('/strength/peek', rateLimit('peerRead', PEER_LIMITS.read), async (req, res, next) => {
  try {
    const body = StrengthSubmit.parse(req.body);
    res.json(await peekStrength(await deviceOf(req), body));
  } catch (err) {
    next(err);
  }
});
peerRouter.post('/forget', rateLimit('peerWrite', PEER_LIMITS.write), async (req, res, next) => {
  try {
    res.json(await forgetDevice((await deviceOf(req)).device));
  } catch (err) {
    next(err);
  }
});
