import webpush, { type PushSubscription, type RequestOptions } from 'web-push';
import { createHash } from 'node:crypto';
import { chmod, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { isNewSince, isQuietAt, newJobsCopy, notifyCopyFor, type JobInterest, type NotifyPrefs } from '@cc/core';
import { recommendJobs } from './yio.ts';
import { ProviderError } from './providers/types.ts';
import { writeFileAtomic } from './atomicFile.ts';
import { APNS_TOKEN_RE, apnsEnabled, sendApns, type ApnsEnv } from './apns.ts';

/**
 * 앱 밖 알림(웹 푸시).
 * 앱을 닫아도 브라우저가 알림을 받을 수 있도록, 예약한 시간에 서버가 푸시를 보낸다.
 * 서버는 구독 정보와 예약 알림(시간, 제목, 문구, 열 주소)만 저장한다. 사용자가 끄면 바로 지운다.
 * 새 공고 알림을 켜면 관심 직무, 기술, 경력 단계와 이미 알린 공고 id도 저장한다.
 * iOS 앱은 웹 푸시를 못 받아서 APNs 기기 토큰으로 등록한다 (apns.ts). 예약 알림은 앱이 기기에 직접 잡고, 서버는 새 공고만 보낸다.
 */

// VAPID 비밀 키가 들어 있어서 주인만 읽을 수 있게 둔다
const FILE = () => join(process.env.CC_DATA_HOME || join(process.cwd(), '.cache'), 'push', 'store.json');
const FILE_MODE = 0o600;

// 알려진 푸시 서비스 (FCM/Chrome, Apple, Mozilla, Windows). 이 밖의 주소로는 서버가 요청을 보내지 않는다
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];

/** 웹 푸시 구독 주소로 받아도 되는가: https, 기본 포트, 알려진 푸시 서비스 */
export function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return false;
    return PUSH_HOSTS.some((re) => re.test(u.hostname.toLowerCase()));
  } catch {
    return false;
  }
}

export const PushSubscriptionSchema = z.object({
  endpoint: z.string().max(1000).url().refine(isPushEndpoint, '알려진 푸시 서비스 주소가 아니에요.'),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

/** 등록할 수 있는 기기 수, 한 시간에 새 공고를 확인하는 기기 수, 시험 알림 간격 */
const MAX_DEVICES = Number(process.env.PUSH_MAX_DEVICES || 2000);
const JOB_CHECKS_PER_HOUR = Number(process.env.PUSH_JOB_CHECKS_PER_HOUR || 100);
const TEST_GAP_MS = 60_000;
const TEST_PER_DAY = 10;

/**
 * 웹 푸시에서 기기를 구분하는 id. 앱은 무작위 UUID를 보낸다 (apps/web/src/lib/notify.ts).
 * 저장소의 열쇠로 쓰는 글자라 영문, 숫자, 붙임표만 받는다 ("__proto__" 같은 이름으로 다른 기기의 값을 건드리지 못하게)
 */
export const DeviceId = z.string().regex(/^[A-Za-z0-9-]{8,80}$/);

export const Reminder = z.object({
  id: z.string().max(80),
  at: z.string().datetime(),
  title: z.string().max(80),
  body: z.string().max(200),
  // 알림을 누르면 여는 주소. 이 앱 안의 경로만 받는다 (바깥 주소나 //로 시작하는 주소는 받지 않는다)
  url: z.string().max(200).regex(/^\/(?![/\\])/).default('/'),
  /** 이 시각 지나면 보내도 소용없는 알림 (면접 직전 알림은 면접 시작 무렵). 앱이 계산해 넘긴다 */
  latest: z.string().datetime().optional(),
});
export type Reminder = z.infer<typeof Reminder>;

const HM = z.string().regex(/^\d{1,2}:\d{2}$/);
/** 티 안 나게 알리기와 알림이 오지 않는 시간대. 서버가 보내는 새 공고 알림에 쓴다 (예약 알림은 앱이 이미 맞춰 보낸다) */
export const NotifyPrefsSchema = z.object({
  discreet: z.boolean().optional(),
  quiet: z.array(z.object({ start: HM, end: HM, weekends: z.boolean().optional() })).max(4).optional(),
  tzOffset: z.number().int().min(-900).max(900).optional(),
});

interface Store {
  vapid?: { publicKey: string; privateKey: string };
  devices: Record<
    string,
    {
      /** 웹 푸시 구독. iOS 앱이면 없고 apns가 있다 */
      subscription?: PushSubscription;
      apns?: { token: string; env: ApnsEnv };
      reminders: (Reminder & { sent?: boolean })[];
      interest?: JobInterest | null;
      prefs?: NotifyPrefs;
      /** 새 공고를 마지막으로 확인한 시각과 이미 알린 공고 */
      jobsCheckedAt?: string;
      seenJobs?: string[];
      /** 시험 알림을 보낸 시각 (최근 하루) */
      tests?: number[];
    }
  >;
}

type Device = Store['devices'][string];

let store: Store | null = null;
let loading: Promise<Store> | null = null;

/** 처음 부를 때 한 번만 읽는다. 동시에 여러 요청이 와도 같은 약속을 나눠 써서 VAPID 키를 두 번 만들지 않는다 */
/** 이 id로 등록한 기기. 저장소에 직접 넣은 것만 본다 */
const deviceOf = (s: Store, id: string): Device | undefined => (Object.hasOwn(s.devices, id) ? s.devices[id] : undefined);

function load(): Promise<Store> {
  loading ??= (async () => {
    let s: Store;
    try {
      s = JSON.parse(await readFile(FILE(), 'utf8')) as Store;
      // 예전에 누구나 읽을 수 있게 만든 파일이면 권한을 좁힌다
      await chmod(FILE(), FILE_MODE).catch(() => undefined);
    } catch {
      s = { devices: {} };
    }
    // 기기 id는 바깥에서 온 글자다. 물려받은 속성이 없는 객체에 담아 "constructor" 같은 이름이 기기로 읽히지 않게 한다
    s.devices = Object.assign(Object.create(null) as Store['devices'], s.devices ?? {});
    store = s;
    if (!s.vapid) {
      s.vapid = webpush.generateVAPIDKeys();
      await save();
    }
    webpush.setVapidDetails(process.env.PUSH_CONTACT || 'mailto:push@career-center.local', s.vapid.publicKey, s.vapid.privateKey);
    return s;
  })().catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

let saving: Promise<void> = Promise.resolve();
/** 저장은 차례로 한다. 차례가 오면 그때의 내용을 써서, 늦게 끝난 쓰기가 새 내용을 덮지 않게 한다 */
function save(): Promise<void> {
  const job = saving.then(
    () => writeFileAtomic(FILE(), JSON.stringify(store, null, 2), { mode: FILE_MODE }),
    () => writeFileAtomic(FILE(), JSON.stringify(store, null, 2), { mode: FILE_MODE }),
  );
  saving = job.catch(() => undefined);
  return job;
}

/** 테스트용: 메모리 상태를 비운다 */
export function resetPushState() {
  store = null;
  loading = null;
}

/** 테스트용: VAPID 공개 키와 비밀 키 */
export async function vapidKeys() {
  return (await load()).vapid!;
}

// ───────── 보내는 방법 (유효 시간, 급한 정도, 덮어쓰기 묶음) ─────────

const HOUR = 3600;
/** 매일 알림처럼 때가 조금 늦어도 되는 알림이 기다리는 최대 시간 */
const DEFAULT_TTL = 12 * HOUR;

/** 알림 id 앞부분으로 종류를 나눈다 (core의 planReminders, stageReminders 등이 붙이는 이름) */
export function reminderKind(id: string): string {
  const m = id.match(/^(ev-warm|ev-eve|debrief-ev|saved-dl|daily|warm|eve|debrief|docreview|doc0|doc1|doc3|stage-[a-zA-Z]+|new-jobs|test)(?=-|$)/);
  return m ? m[1] : 'other';
}

/** 시간이 지나면 의미가 없어지는 알림: 직전 알림, 마감 당일 */
const URGENT = new Set(['warm', 'ev-warm', 'doc0']);

/**
 * 푸시 서비스에 넘기는 보내기 설정.
 * - TTL: 기기가 꺼져 있어도 이 시간 안에 켜지면 받는다. latest가 있으면 그때까지만 (면접이 끝난 뒤에 "곧 면접"이 오지 않게)
 * - urgency: 직전 알림은 high (절전 중인 휴대폰도 바로 깨운다)
 * - topic: 같은 종류(같은 목표)의 알림은 아직 전하지 못한 앞 알림을 새 알림이 바꾼다
 */
export function pushOptions(r: { id: string; at?: string; latest?: string }, now = Date.now()): RequestOptions {
  const kind = reminderKind(r.id);
  let ttl = DEFAULT_TTL;
  if (r.latest) ttl = Math.floor((Date.parse(r.latest) - now) / 1000);
  else if (kind === 'warm' || kind === 'ev-warm') ttl = 90 * 60;
  else if (kind === 'test') ttl = 10 * 60;
  ttl = Math.max(60, Math.min(DEFAULT_TTL, Number.isFinite(ttl) ? ttl : DEFAULT_TTL));
  // topic은 32자 안의 URL-safe base64 글자만 쓸 수 있다. 목표마다 나누려고 id 뒷부분은 해시로 줄인다
  const rest = kind === 'other' ? r.id : r.id.slice(kind.length).replace(/^-/, '');
  const scoped = kind === 'daily' || kind === 'new-jobs' || kind === 'test' || kind === 'saved-dl' || !rest;
  const topic = scoped ? kind : `${kind}-${createHash('sha256').update(rest).digest('base64url').slice(0, 10)}`;
  return { TTL: ttl, urgency: URGENT.has(kind) ? 'high' : 'normal', topic: topic.slice(0, 32) };
}

export async function publicKey(): Promise<string> {
  return (await load()).vapid!.publicKey;
}

export async function subscribe(deviceId: string, subscription: PushSubscription) {
  if (!isPushEndpoint(subscription.endpoint)) throw new ProviderError('알려진 푸시 서비스 주소가 아니에요.', 400);
  const s = await load();
  const prev = deviceOf(s, deviceId);
  if (!prev && Object.keys(s.devices).length >= MAX_DEVICES) throw new ProviderError('지금은 알림을 더 켤 수 없어요. 잠시 뒤에 다시 해 주세요.', 503);
  s.devices[deviceId] = { ...prev, subscription, apns: undefined, reminders: prev?.reminders ?? [] };
  await save();
}

export const ApnsTokenSchema = z.string().regex(APNS_TOKEN_RE);

/** iOS 앱 등록. 서버에 APNs 키가 없으면 받지 않는다 (앱은 열 때 확인하는 알림함으로 넘어간다) */
export async function subscribeApns(deviceId: string, token: string) {
  if (!apnsEnabled()) throw new ProviderError('이 서버는 앱 푸시를 아직 보낼 수 없어요.', 503);
  const s = await load();
  const prev = deviceOf(s, deviceId);
  if (!prev && Object.keys(s.devices).length >= MAX_DEVICES) throw new ProviderError('지금은 알림을 더 켤 수 없어요. 잠시 뒤에 다시 해 주세요.', 503);
  const env = prev?.apns?.token === token ? prev.apns.env : 'production';
  s.devices[deviceId] = { ...prev, subscription: undefined, apns: { token: token.toLowerCase(), env }, reminders: [] };
  await save();
}

/** 이 기기로 보낼 수 있는가 */
const reachable = (d: Device) => (d.subscription ? isPushEndpoint(d.subscription.endpoint) : !!d.apns && apnsEnabled());

/**
 * 웹 푸시든 APNs든 한 번 보낸다. 'gone'이면 기기를 지워야 한다.
 * APNs는 TestFlight·출시 앱이면 출시용 서버, Xcode로 바로 깐 앱이면 개발용 서버라 토큰이 안 맞으면 반대쪽으로 한 번 더 보내고 기억한다
 */
async function deliver(d: Device, msg: { id: string; title: string; body: string; url: string; at?: string; latest?: string }, now = Date.now()): Promise<'sent' | 'gone' | 'error'> {
  const opts = pushOptions(msg, now);
  if (d.subscription) {
    try {
      await webpush.sendNotification(d.subscription, JSON.stringify({ id: msg.id, title: msg.title, body: msg.body, url: msg.url }), opts);
      return 'sent';
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      return code === 404 || code === 410 ? 'gone' : 'error';
    }
  }
  if (!d.apns) return 'gone';
  const m = { title: msg.title, body: msg.body, url: msg.url, collapseId: opts.topic, ttl: opts.TTL };
  let r = await sendApns(d.apns.token, d.apns.env, m, now);
  if (r === 'wrong-env') {
    const other: ApnsEnv = d.apns.env === 'production' ? 'sandbox' : 'production';
    r = await sendApns(d.apns.token, other, m, now);
    if (r === 'sent') d.apns.env = other;
  }
  return r === 'sent' ? 'sent' : r === 'error' ? 'error' : 'gone';
}

export async function unsubscribe(deviceId: string) {
  const s = await load();
  delete s.devices[deviceId];
  await save();
}

/** 이 기기의 예약 알림 전체를 바꾼다 (앱이 계산한 목록을 그대로 맞춘다) */
export async function setReminders(deviceId: string, reminders: Reminder[], prefs?: NotifyPrefs) {
  const s = await load();
  const d = deviceOf(s, deviceId);
  if (!d) return false;
  if (prefs) d.prefs = prefs;
  const sent = new Set(d.reminders.filter((r) => r.sent).map((r) => r.id));
  d.reminders = reminders.map((r) => ({ ...r, sent: sent.has(r.id) }));
  await save();
  return true;
}

/** 새 공고 알림에 쓸 관심사. 바꾸면 이미 알린 공고는 그대로 두고 다음 확인부터 새 기준으로 찾는다 */
export async function setInterest(deviceId: string, interest: JobInterest | null, prefs?: NotifyPrefs) {
  const s = await load();
  const d = deviceOf(s, deviceId);
  if (!d) return false;
  d.interest = interest;
  if (prefs) d.prefs = prefs;
  d.jobsCheckedAt ??= new Date().toISOString();
  await save();
  return true;
}

/** 관심사에 맞는 공고 중 지난 확인 뒤에 새로 모인 것을 한 번에 묶어 알린다 */
async function checkNewJobs() {
  const s = await load();
  let changed = false;
  // 한 번에 확인할 기기 수를 묶는다. 가장 오래 확인하지 않은 기기부터
  // 알림이 오지 않는 시간대인 기기는 이번엔 건너뛰고 다음 확인 때 묶어서 알린다
  const now = new Date();
  const due = Object.entries(s.devices)
    .filter(([, d]) => d.interest && reachable(d) && !isQuietAt(now, d.prefs?.quiet, d.prefs?.tzOffset))
    .sort(([, a], [, b]) => Date.parse(a.jobsCheckedAt ?? '1970-01-01T00:00:00Z') - Date.parse(b.jobsCheckedAt ?? '1970-01-01T00:00:00Z'))
    .slice(0, JOB_CHECKS_PER_HOUR);
  for (const [id, d] of due) {
    if (!d.interest) continue;
    const since = Date.parse(d.jobsCheckedAt ?? new Date(0).toISOString());
    let jobs;
    try {
      jobs = await recommendJobs(d.interest, 40);
    } catch {
      continue;
    }
    const seen = new Set(d.seenJobs ?? []);
    const fresh = jobs.filter((j) => j.score >= 30 && !seen.has(j.id) && isNewSince(j, since));
    d.jobsCheckedAt = new Date().toISOString();
    d.seenJobs = [...fresh.map((j) => j.id), ...(d.seenJobs ?? [])].slice(0, 500);
    changed = true;
    if (!fresh.length) continue;
    // 같은 말만 오면 금방 무시하게 되니 몇 가지 말 중 하나로
    const { title, body } = notifyCopyFor(newJobsCopy(fresh, `${id}-${d.jobsCheckedAt}`), `new-jobs-${d.jobsCheckedAt}`, d.prefs);
    if ((await deliver(d, { id: 'new-jobs', title, body, url: '/#/inbox' })) === 'gone') delete s.devices[id];
  }
  if (changed) await save();
}

export async function sendTest(deviceId: string) {
  const s = await load();
  const d = deviceOf(s, deviceId);
  if (!d) return false;
  if (!reachable(d)) return false;
  const now = Date.now();
  const recent = (d.tests ?? []).filter((t) => now - t < 86400_000);
  if (recent.length >= TEST_PER_DAY || (recent.length && now - Math.max(...recent) < TEST_GAP_MS)) {
    throw new ProviderError('시험 알림은 잠시 뒤에 다시 보내 주세요.', 429);
  }
  d.tests = [...recent, now];
  await save();
  const r = await deliver(d, { id: 'test', title: '알림이 잘 와요', body: '햄스터가 중요한 순간에 알려 드릴게요.', url: '/#/today' }, now);
  // 지운 기기와 APNs 서버를 바꾼 기기를 남긴다
  if (r === 'gone') delete s.devices[deviceId];
  await save();
  return r === 'sent';
}

/** 30초마다 때가 된 알림을 보낸다 */
export function startScheduler() {
  const tick = async () => {
    const s = await load();
    const now = Date.now();
    let changed = false;
    for (const [id, d] of Object.entries(s.devices)) {
      // 예전에 받아 둔 알 수 없는 주소에는 보내지 않고 지운다
      // iOS 앱은 예약 알림을 기기에 직접 잡는다
      if (!d.subscription) continue;
      if (!isPushEndpoint(d.subscription.endpoint)) {
        delete s.devices[id];
        changed = true;
        continue;
      }
      for (const r of d.reminders) {
        if (r.sent || Date.parse(r.at) > now) continue;
        r.sent = true;
        changed = true;
        // 너무 오래 지난 알림(하루 이상)이나 쓸모없어진 알림(면접이 이미 시작됨)은 보내지 않는다
        if (now - Date.parse(r.at) > 86400000 || (r.latest && Date.parse(r.latest) <= now)) continue;
        // 구독이 만료됐으면 지운다
        if ((await deliver(d, r, now)) === 'gone') {
          delete s.devices[id];
          break;
        }
      }
    }
    if (changed) await save();
  };
  setInterval(() => void tick().catch((e) => console.warn('push', e)), 30_000);
  // 새 공고는 한 시간마다 확인한다
  setInterval(() => void checkNewJobs().catch((e) => console.warn('jobs push', e)), 60 * 60_000);
}
