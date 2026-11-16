import webpush, { type PushSubscription } from 'web-push';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { isNewSince, isQuietAt, newJobsCopy, notifyCopyFor, type JobInterest, type NotifyPrefs } from '@cc/core';
import { recommendJobs } from './yio.ts';
import { ProviderError } from './providers/types.ts';

/**
 * 앱 밖 알림(웹 푸시).
 * 앱을 닫아도 브라우저가 알림을 받을 수 있도록, 예약한 시간에 서버가 푸시를 보낸다.
 * 서버는 구독 정보와 예약 알림(시간, 제목, 문구, 열 주소)만 저장한다. 사용자가 끄면 바로 지운다.
 * 새 공고 알림을 켜면 관심 직무, 기술, 경력 단계와 이미 알린 공고 id도 저장한다.
 */

const DIR = join(process.env.CC_DATA_HOME || join(process.cwd(), '.cache'), 'push');
const FILE = join(DIR, 'store.json');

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

export const Reminder = z.object({
  id: z.string().max(80),
  at: z.string().datetime(),
  title: z.string().max(80),
  body: z.string().max(200),
  url: z.string().max(200).default('/'),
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
      subscription: PushSubscription;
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

let store: Store | null = null;

async function load(): Promise<Store> {
  if (store) return store;
  try {
    store = JSON.parse(await readFile(FILE, 'utf8')) as Store;
  } catch {
    store = { devices: {} };
  }
  if (!store.vapid) {
    store.vapid = webpush.generateVAPIDKeys();
    await save();
  }
  webpush.setVapidDetails(process.env.PUSH_CONTACT || 'mailto:push@career-center.local', store.vapid.publicKey, store.vapid.privateKey);
  return store;
}

async function save() {
  await mkdir(DIR, { recursive: true });
  await writeFile(FILE, JSON.stringify(store, null, 2));
}

export async function publicKey(): Promise<string> {
  return (await load()).vapid!.publicKey;
}

export async function subscribe(deviceId: string, subscription: PushSubscription) {
  if (!isPushEndpoint(subscription.endpoint)) throw new ProviderError('알려진 푸시 서비스 주소가 아니에요.', 400);
  const s = await load();
  if (!s.devices[deviceId] && Object.keys(s.devices).length >= MAX_DEVICES) throw new ProviderError('지금은 알림을 더 켤 수 없어요. 잠시 뒤에 다시 해 주세요.', 503);
  s.devices[deviceId] = { ...s.devices[deviceId], subscription, reminders: s.devices[deviceId]?.reminders ?? [] };
  await save();
}

export async function unsubscribe(deviceId: string) {
  const s = await load();
  delete s.devices[deviceId];
  await save();
}

/** 이 기기의 예약 알림 전체를 바꾼다 (앱이 계산한 목록을 그대로 맞춘다) */
export async function setReminders(deviceId: string, reminders: Reminder[], prefs?: NotifyPrefs) {
  const s = await load();
  const d = s.devices[deviceId];
  if (!d) return false;
  if (prefs) d.prefs = prefs;
  const sent = new Set(d.reminders.filter((r) => r.sent).map((r) => r.id));
  d.reminders = reminders.map((r) => ({ ...r, sent: sent.has(r.id) }));
  await save();
  return true;
}

/** 새 공고 알림에 쓸 관심사. 바꾸면 이미 알린 공고는 그대로 두고 다음 확인부터 새 기준으로 찾는다 */
export async function setInterest(deviceId: string, interest: JobInterest | null) {
  const s = await load();
  const d = s.devices[deviceId];
  if (!d) return false;
  d.interest = interest;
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
    .filter(([, d]) => d.interest && isPushEndpoint(d.subscription.endpoint) && !isQuietAt(now, d.prefs?.quiet, d.prefs?.tzOffset))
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
    try {
      await webpush.sendNotification(d.subscription, JSON.stringify({ id: 'new-jobs', title, body, url: '/#/inbox' }));
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) delete s.devices[id];
    }
  }
  if (changed) await save();
}

export async function sendTest(deviceId: string) {
  const s = await load();
  const d = s.devices[deviceId];
  if (!d) return false;
  if (!isPushEndpoint(d.subscription.endpoint)) return false;
  const now = Date.now();
  const recent = (d.tests ?? []).filter((t) => now - t < 86400_000);
  if (recent.length >= TEST_PER_DAY || (recent.length && now - Math.max(...recent) < TEST_GAP_MS)) {
    throw new ProviderError('시험 알림은 잠시 뒤에 다시 보내 주세요.', 429);
  }
  d.tests = [...recent, now];
  await save();
  await webpush.sendNotification(d.subscription, JSON.stringify({ id: 'test', title: '알림이 잘 와요', body: '햄스터가 중요한 순간에 알려 드릴게요.', url: '/#/today' }));
  return true;
}

/** 30초마다 때가 된 알림을 보낸다 */
export function startScheduler() {
  const tick = async () => {
    const s = await load();
    const now = Date.now();
    let changed = false;
    for (const [id, d] of Object.entries(s.devices)) {
      // 예전에 받아 둔 알 수 없는 주소에는 보내지 않고 지운다
      if (!isPushEndpoint(d.subscription.endpoint)) {
        delete s.devices[id];
        changed = true;
        continue;
      }
      for (const r of d.reminders) {
        if (r.sent || Date.parse(r.at) > now) continue;
        r.sent = true;
        changed = true;
        // 너무 오래 지난 알림(하루 이상)은 보내지 않는다
        if (now - Date.parse(r.at) > 86400000) continue;
        try {
          await webpush.sendNotification(d.subscription, JSON.stringify({ id: r.id, title: r.title, body: r.body, url: r.url }));
        } catch (err) {
          const code = (err as { statusCode?: number }).statusCode;
          // 구독이 만료됐으면 지운다
          if (code === 404 || code === 410) delete s.devices[id];
        }
      }
    }
    if (changed) await save();
  };
  setInterval(() => void tick().catch((e) => console.warn('push', e)), 30_000);
  // 새 공고는 한 시간마다 확인한다
  setInterval(() => void checkNewJobs().catch((e) => console.warn('jobs push', e)), 60 * 60_000);
}
