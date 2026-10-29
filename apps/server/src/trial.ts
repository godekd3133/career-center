import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * 체험 모드: 커리어센터 AI를 기기마다 한 달에 정해진 횟수만큼 써 볼 수 있다.
 * - 횟수는 "큰 일" 단위로 센다: 회사 알아보기, 나와 비교하기, 모의면접 시작, 대화로 경험 찾기 시작 같은 것.
 *   이미 시작한 일에 딸린 호출(답변 평가, 결과 정리, 대화 이어 가기)은 그 큰 일(체험 세션)에 묶어 세션마다 상한을 둔다.
 * - 다 쓰거나 서버에 커리어센터 AI가 없으면 정해 둔 예시(체험 예시)로 보여 준다.
 * - 기기는 서버가 서명한 기기 토큰으로 구분한다. 토큰을 버리고 새로 받아도 IP마다 한 달 상한이 있다.
 * 서버에는 기기 표시, 이번 달 쓴 횟수, IP별 횟수, 짧게 쓰는 체험 세션만 저장한다.
 */

export const TRIAL_LIMIT = Number(process.env.TRIAL_LIMIT || 10);
/** IP 하나가 한 달에 쓸 수 있는 큰 일 횟수 (기기 토큰을 계속 새로 받아도 넘지 못한다) */
const IP_LIMIT = () => Number(process.env.TRIAL_IP_LIMIT || TRIAL_LIMIT * 3);
/** 체험 세션 하나에 딸린 호출 상한 (모의면접 평가, 토론 턴, 대화 이어 가기) */
export const FOLLOWUP_LIMIT = Number(process.env.TRIAL_FOLLOWUP_LIMIT || 50);
/** 체험 세션이 살아 있는 시간 */
const SESSION_TTL_MS = 24 * 60 * 60_000;
/** 저장할 기기 수 상한 */
const MAX_DEVICES = () => Number(process.env.TRIAL_MAX_DEVICES || 5000);
const MAX_IPS = 20_000;
const MAX_SESSIONS = 20_000;

const dataHome = () => process.env.CC_DATA_HOME || join(process.cwd(), '.cache');
const dir = () => join(dataHome(), 'trial');

interface Store {
  devices: Record<string, { month: string; used: number }>;
  ips: Record<string, { month: string; used: number }>;
  sessions: Record<string, { device: string; at: number; followUps: number }>;
}
let store: Store | null = null;
let loading: Promise<Store> | null = null;

const month = () => new Date().toISOString().slice(0, 7);

function normalize(raw: unknown): Store {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Store> & Record<string, unknown>;
  // 예전 형식: { [device]: { month, used } }
  if (!('devices' in r)) {
    const devices: Store['devices'] = {};
    for (const [k, v] of Object.entries(r)) if (v && typeof v === 'object' && 'used' in v) devices[k] = v as { month: string; used: number };
    return { devices, ips: {}, sessions: {} };
  }
  return { devices: r.devices ?? {}, ips: r.ips ?? {}, sessions: r.sessions ?? {} };
}

async function load(): Promise<Store> {
  if (store) return store;
  loading ??= readFile(join(dir(), 'usage.json'), 'utf8')
    .then((t) => normalize(JSON.parse(t)))
    .catch(() => normalize({}))
    .then((s) => (store = s));
  return loading;
}

// 저장은 한 번에 하나씩, 임시 파일에 쓴 뒤 이름을 바꿔 깨진 파일이 남지 않게 한다
let saving: Promise<void> = Promise.resolve();
function save(): Promise<void> {
  saving = saving
    .catch(() => undefined)
    .then(async () => {
      await mkdir(dir(), { recursive: true });
      const tmp = join(dir(), `usage.${process.pid}.tmp`);
      await writeFile(tmp, JSON.stringify(store));
      await rename(tmp, join(dir(), 'usage.json'));
    });
  return saving;
}

// 읽고 바꾸는 일을 한 줄로 세워 동시에 온 요청이 같은 값을 읽고 덮어쓰지 않게 한다
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: (s: Store) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => fn(await load()));
  queue = run.catch(() => undefined);
  return run;
}

/** 테스트용: 메모리 상태를 비운다 */
export function resetTrialForTest() {
  store = null;
  loading = null;
  secret = null;
}

// ───────── 서명한 기기 토큰 ─────────

let secret: Promise<Buffer> | null = null;
function trialSecret(): Promise<Buffer> {
  secret ??= (async () => {
    if (process.env.CC_TRIAL_SECRET) return Buffer.from(process.env.CC_TRIAL_SECRET, 'utf8');
    const file = join(dir(), 'secret');
    const existing = await readFile(file, 'utf8').catch(() => '');
    if (/^[0-9a-f]{64}$/.test(existing.trim())) return Buffer.from(existing.trim(), 'hex');
    const fresh = randomBytes(32).toString('hex');
    await mkdir(dir(), { recursive: true });
    // 이미 다른 프로세스가 만들었으면 그 값을 쓴다
    await writeFile(file, fresh, { flag: 'wx', mode: 0o600 }).catch(() => undefined);
    const final = (await readFile(file, 'utf8')).trim();
    return Buffer.from(final, 'hex');
  })();
  return secret;
}

const sign = async (id: string) => createHmac('sha256', await trialSecret()).update(`trial:${id}`).digest('base64url');

/** 새 기기 토큰. "id.서명" */
export async function issueToken(): Promise<string> {
  const id = randomBytes(16).toString('base64url');
  return `${id}.${await sign(id)}`;
}

/** 토큰이 이 서버가 서명한 것이면 기기 id, 아니면 null */
export async function verifyToken(token: string | undefined): Promise<string | null> {
  if (!token || token.length > 200) return null;
  const [id, mac] = token.split('.');
  if (!id || !mac || !/^[A-Za-z0-9_-]{16,40}$/.test(id)) return null;
  const want = Buffer.from(await sign(id));
  const got = Buffer.from(mac);
  return want.length === got.length && timingSafeEqual(want, got) ? `t:${id}` : null;
}

// ───────── 횟수 ─────────

/** 이 요청이 체험 횟수를 쓰는 "큰 일"인지 */
export function countsAsUse(path: string, body: unknown): boolean {
  if (['/api/research', '/api/roadmap', '/api/questions', '/api/quest-card', '/api/reverse-questions', '/api/answer-version', '/api/doc-followups', '/api/debate/setup', '/api/posting-image'].includes(path)) return true;
  // 대화로 경험 찾기는 대화를 새로 시작할 때만 센다
  if (path === '/api/discovery') {
    const messages = (body as { messages?: { role: string }[] })?.messages ?? [];
    return !messages.some((m) => m.role === 'user');
  }
  return false;
}

export interface TrialState {
  limit: number;
  used: number;
  left: number;
}

function stateOf(s: Store, device: string | undefined): TrialState {
  if (!device) return { limit: TRIAL_LIMIT, used: TRIAL_LIMIT, left: 0 };
  const u = s.devices[device];
  const used = u && u.month === month() ? u.used : 0;
  return { limit: TRIAL_LIMIT, used, left: Math.max(0, TRIAL_LIMIT - used) };
}

export async function trialState(device: string | undefined): Promise<TrialState> {
  return stateOf(await load(), device);
}

/** 예전 기기 id로 쓴 횟수를 새 토큰으로 옮긴다 (토큰으로 바꿔도 남은 횟수가 늘지 않게) */
export async function inheritUsage(fromDevice: string | undefined, toDevice: string): Promise<void> {
  if (!fromDevice) return;
  await exclusive(async (s) => {
    const from = s.devices[fromDevice];
    if (!from || from.month !== month() || s.devices[toDevice]) return;
    s.devices[toDevice] = { ...from };
    await save();
  });
}

function prune(s: Store) {
  const m = month();
  const now = Date.now();
  for (const [k, v] of Object.entries(s.sessions)) if (now - v.at > SESSION_TTL_MS) delete s.sessions[k];
  for (const [k, v] of Object.entries(s.devices)) if (v.month !== m) delete s.devices[k];
  for (const [k, v] of Object.entries(s.ips)) if (v.month !== m) delete s.ips[k];
  const trim = (o: Record<string, unknown>, max: number) => {
    const keys = Object.keys(o);
    for (let i = 0; i < keys.length - max; i++) delete o[keys[i]];
  };
  trim(s.sessions, MAX_SESSIONS);
  trim(s.ips, MAX_IPS);
}

export interface TrialRequest {
  device: string | undefined;
  ip: string;
  counted: boolean;
  /** 딸린 호출이 속한 체험 세션 */
  session?: string;
  /** 세션 없이 온 딸린 호출을 예전처럼(이번 달 한 번이라도 썼으면) 허용할지. 루프백에서만 켠다 */
  legacyFollowUps?: boolean;
}

/**
 * 체험 요청 하나를 커리어센터 AI로 처리해도 되는지 정하고 센다.
 * - 큰 일: 기기와 IP 한도 안이면 한 번 쓴 것으로 세고 새 체험 세션을 연다.
 * - 딸린 호출: 같은 기기의 살아 있는 세션이고 세션 상한 안이면 AI로 처리한다.
 */
export function useTrial(r: TrialRequest): Promise<{ ai: boolean; state: TrialState; session?: string }> {
  return exclusive(async (s) => {
    const state = stateOf(s, r.device);
    const device = r.device;
    if (!device) return { ai: false, state };
    const m = month();
    if (r.counted) {
      if (state.left <= 0) return { ai: false, state };
      const ip = s.ips[r.ip];
      const ipUsed = ip && ip.month === m ? ip.used : 0;
      if (ipUsed >= IP_LIMIT()) return { ai: false, state };
      if (!s.devices[device] && Object.keys(s.devices).length >= MAX_DEVICES()) {
        prune(s);
        if (Object.keys(s.devices).length >= MAX_DEVICES()) return { ai: false, state };
      }
      s.devices[device] = { month: m, used: state.used + 1 };
      s.ips[r.ip] = { month: m, used: ipUsed + 1 };
      const session = randomBytes(12).toString('base64url');
      s.sessions[session] = { device, at: Date.now(), followUps: 0 };
      if (Object.keys(s.sessions).length > MAX_SESSIONS) prune(s);
      await save();
      return { ai: true, state: { ...state, used: state.used + 1, left: state.left - 1 }, session };
    }
    const sess = r.session ? s.sessions[r.session] : undefined;
    if (sess && sess.device === device && Date.now() - sess.at <= SESSION_TTL_MS) {
      if (sess.followUps >= FOLLOWUP_LIMIT) return { ai: false, state };
      sess.followUps++;
      await save();
      return { ai: true, state };
    }
    if (r.legacyFollowUps) return { ai: state.used > 0 && state.used <= state.limit, state };
    return { ai: false, state };
  });
}
