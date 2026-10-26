import webpush, { type PushSubscription } from 'web-push';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { companyName, type JobInterest } from '@cc/core';
import { recommendJobs } from './yio.ts';

/**
 * 앱 밖 알림(웹 푸시).
 * 앱을 닫아도 브라우저가 알림을 받을 수 있도록, 예약한 시간에 서버가 푸시를 보낸다.
 * 서버는 구독 정보와 예약 알림(시간, 제목, 문구, 열 주소)만 저장한다. 사용자가 끄면 바로 지운다.
 * 새 공고 알림을 켜면 관심 직무, 기술, 경력 단계와 이미 알린 공고 id도 저장한다.
 */

const DIR = join(process.env.CC_DATA_HOME || join(process.cwd(), '.cache'), 'push');
const FILE = join(DIR, 'store.json');

export const Reminder = z.object({
  id: z.string().max(80),
  at: z.string().datetime(),
  title: z.string().max(80),
  body: z.string().max(200),
  url: z.string().max(200).default('/'),
});
export type Reminder = z.infer<typeof Reminder>;

interface Store {
  vapid?: { publicKey: string; privateKey: string };
  devices: Record<
    string,
    {
      subscription: PushSubscription;
      reminders: (Reminder & { sent?: boolean })[];
      interest?: JobInterest | null;
      /** 새 공고를 마지막으로 확인한 시각과 이미 알린 공고 */
      jobsCheckedAt?: string;
      seenJobs?: string[];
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
  const s = await load();
  s.devices[deviceId] = { ...s.devices[deviceId], subscription, reminders: s.devices[deviceId]?.reminders ?? [] };
  await save();
}

export async function unsubscribe(deviceId: string) {
  const s = await load();
  delete s.devices[deviceId];
  await save();
}

/** 이 기기의 예약 알림 전체를 바꾼다 (앱이 계산한 목록을 그대로 맞춘다) */
export async function setReminders(deviceId: string, reminders: Reminder[]) {
  const s = await load();
  const d = s.devices[deviceId];
  if (!d) return false;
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
  for (const [id, d] of Object.entries(s.devices)) {
    if (!d.interest) continue;
    const since = Date.parse(d.jobsCheckedAt ?? new Date(0).toISOString());
    let jobs;
    try {
      jobs = await recommendJobs(d.interest, 40);
    } catch {
      continue;
    }
    const seen = new Set(d.seenJobs ?? []);
    const fresh = jobs.filter((j) => j.score >= 30 && !seen.has(j.id) && Date.parse(j.collectedAt) > since);
    d.jobsCheckedAt = new Date().toISOString();
    d.seenJobs = [...fresh.map((j) => j.id), ...(d.seenJobs ?? [])].slice(0, 500);
    changed = true;
    if (!fresh.length) continue;
    const top = fresh[0];
    const title = fresh.length === 1 ? '나와 맞는 새 공고가 올라왔어요' : `나와 맞는 새 공고 ${fresh.length}개가 올라왔어요`;
    try {
      await webpush.sendNotification(d.subscription, JSON.stringify({ title, body: `${companyName(top.company)}, ${top.role}`, url: '/#/inbox' }));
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
  await webpush.sendNotification(d.subscription, JSON.stringify({ title: '알림이 잘 와요', body: '햄스터가 중요한 순간에 알려 드릴게요.', url: '/#/today' }));
  return true;
}

/** 30초마다 때가 된 알림을 보낸다 */
export function startScheduler() {
  const tick = async () => {
    const s = await load();
    const now = Date.now();
    let changed = false;
    for (const [id, d] of Object.entries(s.devices)) {
      for (const r of d.reminders) {
        if (r.sent || Date.parse(r.at) > now) continue;
        r.sent = true;
        changed = true;
        // 너무 오래 지난 알림(하루 이상)은 보내지 않는다
        if (now - Date.parse(r.at) > 86400000) continue;
        try {
          await webpush.sendNotification(d.subscription, JSON.stringify({ title: r.title, body: r.body, url: r.url }));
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
