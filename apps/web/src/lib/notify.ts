import { applyNotifyPrefs, DAILY_COPY, deferForQuiet, hasInterest, jobDigestCopy, localDay, mergeDeadlineReminders, notifyCopyFor, notifyPrefsFrom, planReminders, savedDeadlineDigest, weeklySlot, withDocNudges, type Goal, type JobInterest, type NotifyPrefs, type ReminderPlan } from '@cc/core';
import { readProfile, readSavedJobs, readSessions, readSettings } from './store.ts';

/**
 * 앱 밖 알림. 서비스 워커로 웹 푸시를 구독하고, 계산한 예약 알림을 서버에 맞춰 둔다.
 * - 지원: 데스크톱 Chrome·Edge·Firefox, Android Chrome, iPhone은 홈 화면에 추가한 앱(iOS 16.4 이상)
 * - 앱 래퍼(데스크톱·모바일 앱)가 생기면 같은 예약 목록을 기기 알림으로 넘긴다
 */

// 앱 래퍼 감지: 모바일(Capacitor)은 휴대폰 예약 알림, 데스크톱(Electron)은 앱이 켜진 동안 컴퓨터 알림
interface LocalNotificationsPlugin {
  requestPermissions(): Promise<{ display: string }>;
  getPending(): Promise<{ notifications: { id: number }[] }>;
  cancel(o: { notifications: { id: number }[] }): Promise<void>;
  schedule(o: { notifications: { id: number; title: string; body: string; schedule: { at?: Date; on?: { weekday?: number; hour: number; minute: number }; allowWhileIdle?: boolean }; extra?: unknown }[] }): Promise<void>;
}
/** 서버 푸시(APNs). iOS 앱에서만 쓴다. 안드로이드는 Firebase 설정이 없어 부르면 앱이 멈춘다 */
interface PushPlugin {
  requestPermissions(): Promise<{ receive: string }>;
  register(): Promise<void>;
  unregister(): Promise<void>;
  addListener(event: 'registration', fn: (t: { value: string }) => void): Promise<{ remove(): Promise<void> }>;
  addListener(event: 'registrationError', fn: (e: unknown) => void): Promise<{ remove(): Promise<void> }>;
  addListener(event: 'pushNotificationActionPerformed', fn: (a: { notification?: { data?: { url?: unknown } } }) => void): Promise<{ remove(): Promise<void> }>;
}
const cap = () => (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string; Plugins?: { LocalNotifications?: LocalNotificationsPlugin; PushNotifications?: PushPlugin } } }).Capacitor;
const isNative = () => !!cap()?.isNativePlatform?.();
const isElectron = () => /Electron/.test(navigator.userAgent);
const localPlugin = () => cap()?.Plugins?.LocalNotifications;
const apnsPlugin = () => (cap()?.getPlatform?.() === 'ios' ? cap()?.Plugins?.PushNotifications : undefined);

const DEVICE_KEY = 'cc.device.v1';
const ENABLED_KEY = 'cc.notify.v1';
/** iOS 앱이 서버에 APNs 토큰을 등록했는가. 등록했으면 새 공고를 서버가 앱이 닫혀 있어도 알린다 */
const APNS_KEY = 'cc.apns.v1';
const apnsOn = () => {
  try {
    return localStorage.getItem(APNS_KEY) === 'on';
  } catch {
    return false;
  }
};
/** 마지막으로 맞춘 예약 목록. 켜고 끌 때와 예약이 실패했을 때 비워서 다음에 다시 맞추게 한다 */
let lastSent = '';

export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return 'no-storage-device';
  }
}

/** iPadOS는 데스크톱 맥처럼 보이게 UA를 보낸다. 터치가 되는 "맥"이면 아이패드로 본다 */
function isIOS(): boolean {
  if (/iPhone|iPad|iPod/.test(navigator.userAgent)) return true;
  return /Macintosh/.test(navigator.userAgent) && (navigator.maxTouchPoints ?? 0) > 1;
}

export function notifySupported(): { ok: boolean; reason: string } {
  if (isNative()) return localPlugin() ? { ok: true, reason: '' } : { ok: false, reason: '알림 기능이 앱에 포함되지 않았어요.' };
  if (isElectron()) return 'Notification' in window ? { ok: true, reason: '' } : { ok: false, reason: '이 기기는 알림을 지원하지 않아요.' };
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    const ios = isIOS();
    return { ok: false, reason: ios ? '아이폰에서는 공유 버튼으로 "홈 화면에 추가"한 뒤 그 앱에서 알림을 켤 수 있어요.' : '이 브라우저는 알림을 지원하지 않아요.' };
  }
  return { ok: true, reason: '' };
}

export function notifyEnabled(): boolean {
  try {
    if (isNative()) return localStorage.getItem(ENABLED_KEY) === 'on';
    return localStorage.getItem(ENABLED_KEY) === 'on' && Notification.permission === 'granted';
  } catch {
    return false;
  }
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function post(path: string, body: unknown) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error('알림 서버에 연결하지 못했어요. 잠시 후 다시 해 주세요.');
  return res.json();
}

export async function enableNotifications(): Promise<void> {
  const sup = notifySupported();
  if (!sup.ok) throw new Error(sup.reason);
  if (isNative()) {
    const r = await localPlugin()!.requestPermissions();
    if (r.display !== 'granted') throw new Error('휴대폰 설정에서 커리어센터 알림을 허용해 주세요.');
    localStorage.setItem(ENABLED_KEY, 'on');
    lastSent = '';
    lastDigest = '';
    // 서버 푸시는 덤이다. 서버에 APNs 키가 없거나 등록이 안 돼도 기기 알림은 그대로 쓴다
    void registerApns();
    return;
  }
  if (isElectron()) {
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('컴퓨터 설정에서 커리어센터 알림을 허용해 주세요.');
    localStorage.setItem(ENABLED_KEY, 'on');
    lastSent = '';
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('알림이 꺼져 있어요. 브라우저 설정에서 이 사이트의 알림을 허용해 주세요.');
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  await subscribePush(reg);
  localStorage.setItem(ENABLED_KEY, 'on');
  lastSent = '';
  lastInterest = '';
}

/** 구독을 가져오거나 새로 만들고 서버에 알린다. 서비스 워커가 구독이 바뀔 때 다시 맞출 수 있게 기기 id도 넘겨 둔다 */
async function subscribePush(reg: ServiceWorkerRegistration): Promise<void> {
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const { publicKey } = (await fetch('/api/push/key').then((r) => r.json())) as { publicKey: string };
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource });
  }
  await post('/api/push/subscribe', { deviceId: deviceId(), subscription: sub.toJSON() });
  await rememberDeviceForWorker();
}

/** 서비스 워커는 localStorage를 못 읽어서, 구독이 바뀌었을 때(pushsubscriptionchange) 쓸 기기 id를 캐시에 둔다 (sw.js의 META) */
async function rememberDeviceForWorker(): Promise<void> {
  try {
    const c = await caches.open('cc-meta');
    await c.put('/__cc/device', new Response(deviceId(), { headers: { 'content-type': 'text/plain' } }));
  } catch {
    /* 캐시를 못 쓰는 브라우저 */
  }
}

let apnsWaiting: Promise<void> | null = null;
/**
 * iOS 앱: APNs에 등록하고 받은 기기 토큰을 서버에 넘긴다. 토큰은 앱을 다시 깔거나 기기를 옮기면 바뀌어서 앱을 열 때마다 한 번 맞춘다.
 * 서버가 받으면 관심 직무를 다시 보내게 lastInterest를 비운다
 */
function registerApns(): Promise<void> {
  const p = apnsPlugin();
  if (!p) return Promise.resolve();
  apnsWaiting ??= (async () => {
    try {
      if ((await p.requestPermissions()).receive !== 'granted') return;
      const handles: Promise<{ remove(): Promise<void> }>[] = [];
      const token = await new Promise<string>((resolve, reject) => {
        handles.push(p.addListener('registration', (t) => resolve(t.value)), p.addListener('registrationError', (e) => reject(e)));
        window.setTimeout(() => reject(new Error('timeout')), 20_000);
        void p.register().catch(reject);
      }).finally(() => handles.forEach((h) => void h.then((x) => x.remove()).catch(() => undefined)));
      await post('/api/push/apns', { deviceId: deviceId(), token });
      localStorage.setItem(APNS_KEY, 'on');
      // 처음 등록했으면 앱을 열 때 건너뛴 관심 직무를 지금 보낸다
      lastInterest = '';
      if (wantedInterest) await syncJobInterest(wantedInterest);
    } catch {
      // 서버에 APNs 키가 없으면(503) 앱을 열 때 확인하는 알림함만 쓴다
      localStorage.removeItem(APNS_KEY);
    }
  })().finally(() => {
    apnsWaiting = null;
  });
  return apnsWaiting;
}

let lastCheck = 0;
/**
 * 앱을 열 때: 알림을 켜 뒀는데 브라우저가 구독을 지웠으면(만료, 사이트 데이터 정리) 다시 구독하고, 서버에도 구독을 다시 알린다.
 * 다시 볼 때마다 부르지 않게 10분에 한 번만 확인한다
 */
export async function ensurePushSubscription(now = Date.now()): Promise<void> {
  if (isNative() && notifyEnabled() && apnsPlugin() && now - lastCheck >= 10 * 60_000) {
    lastCheck = now;
    // 기기 알림 예약을 기다리게 하지 않는다
    void registerApns();
    return;
  }
  if (isNative() || isElectron() || !notifyEnabled() || !('serviceWorker' in navigator)) return;
  if (now - lastCheck < 10 * 60_000) return;
  lastCheck = now;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    if (!reg) return;
    // 구독이 남아 있어도 서버가 잃었을 수 있어(서버 이전 같은 때) 다시 알린다. 같은 구독이면 서버는 덮어쓰기만 한다.
    // 서버가 잃었으면 예약 알림과 관심 직무도 없으니 다음 맞추기에서 다시 보낸다
    await subscribePush(reg);
    lastSent = '';
    lastInterest = '';
  } catch {
    lastCheck = 0;
  }
}

export async function disableNotifications(): Promise<void> {
  localStorage.removeItem(ENABLED_KEY);
  lastSent = '';
  lastDigest = '';
  if (isNative()) {
    const p = await localPlugin()!.getPending();
    if (p.notifications.length) await localPlugin()!.cancel({ notifications: p.notifications.map((n) => ({ id: n.id })) });
    if (apnsOn()) {
      localStorage.removeItem(APNS_KEY);
      await apnsPlugin()?.unregister().catch(() => undefined);
      await post('/api/push/unsubscribe', { deviceId: deviceId() }).catch(() => undefined);
    }
    return;
  }
  if (isElectron()) {
    timers.forEach((t) => window.clearTimeout(t));
    timers = [];
    return;
  }
  const reg = await navigator.serviceWorker?.getRegistration('/sw.js');
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
  await post('/api/push/unsubscribe', { deviceId: deviceId() }).catch(() => undefined);
}

export async function testNotification(): Promise<void> {
  // APNs를 등록한 iOS 앱은 서버에서 보내 본다 (앱을 닫아도 오는지 확인하는 길). 안 되면 기기 알림으로
  if (isNative() && apnsOn()) {
    const r = (await post('/api/push/test', { deviceId: deviceId() }).catch(() => null)) as { ok?: boolean } | null;
    if (r?.ok) return;
  }
  if (isNative()) {
    await localPlugin()!.schedule({ notifications: [{ id: 1, title: '알림이 잘 와요', body: '햄스터가 중요한 순간에 알려 드릴게요.', schedule: { at: new Date(Date.now() + 3000) } }] });
    return;
  }
  if (isElectron()) {
    new Notification('알림이 잘 와요', { body: '햄스터가 중요한 순간에 알려 드릴게요.', icon: '/icon.svg' });
    return;
  }
  await post('/api/push/test', { deviceId: deviceId() });
}

let timers: number[] = [];
/** 알림 id는 숫자여야 하는 기기가 있어 문자열 id를 숫자로 바꾼다 */
const numId = (s: string) => Array.from(s).reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7) & 0x7fffffff;

/**
 * 목표 알림에 저장한 공고 마감 알림을 더한다. 저장한 공고는 하루 한 번까지 묶고,
 * 같은 날 목표 서류 마감 알림이 있으면 그 알림에 한 줄로 붙인다. 설정에서 끄면 더하지 않는다.
 */
export function withSavedDeadlines(base: ReminderPlan[], goals: Goal[], days = 60, now = new Date()): ReminderPlan[] {
  if (readSettings().savedDeadlineAlerts === false) return base;
  const saved = savedDeadlineDigest(readSavedJobs(), goals, { cards: readProfile().experiences, days }, now);
  return saved.length ? mergeDeadlineReminders(base, saved) : base;
}

/**
 * 목표 알림을 서류에 맞춰 챙긴다: 자소서를 다 쓰고 연습을 안 했으면 다음 날 연습 권하기,
 * 마감 전날엔 빠진 서류, 면접 전날엔 자소서 예상 질문 (core의 withDocNudges)
 */
export function plannedReminders(goals: Goal[], opts: { dailyTime?: string | null; days?: number; dailyDays?: number }, now = new Date()): ReminderPlan[] {
  return withSavedDeadlines(withDocNudges(planReminders(goals, opts, now), goals, readSessions(), readProfile(), now), goals, opts.days ?? 60, now);
}

/** 티 안 나게 알리기와 알림이 오지 않는 시간대 (설정). 서버가 사용자 시각으로 셈하게 시차도 넣는다 */
export function notifyPrefs(): NotifyPrefs {
  return notifyPrefsFrom(readSettings(), new Date().getTimezoneOffset());
}

/** 목표나 알림 시간, 저장한 공고가 바뀌면 예약 알림을 다시 맞춘다 */
export async function syncReminders(goals: Goal[], dailyTime: string | null | undefined): Promise<void> {
  if (!notifyEnabled()) return;
  await ensurePushSubscription();
  // 휴대폰 앱: 한 번뿐인 알림은 60일 앞까지, 매일 알림은 기기가 되풀이하는 알림 하나로 (앱을 열지 않아도 계속 온다)
  // 웹 푸시: 서버가 보내므로 매일 알림도 30일 치를 미리 넘긴다. 컴퓨터 앱: 켜져 있는 동안만이라 20일 치
  // 보내기 직전에 막힌 시간은 미루고, 티 안 나게 알리기면 문구를 바꾼다 (core의 applyNotifyPrefs 한 곳에서)
  const prefs = notifyPrefs();
  const reminders = isNative()
    ? applyNotifyPrefs(plannedReminders(goals, { dailyTime, dailyDays: 0 }), prefs).slice(0, 50)
    : isElectron()
      ? applyNotifyPrefs(plannedReminders(goals, { dailyTime, days: 20, dailyDays: 20 }), prefs)
      : applyNotifyPrefs(plannedReminders(goals, { dailyTime, dailyDays: 30 }), prefs).slice(0, 120);
  const key = JSON.stringify([reminders, dailyTime, prefs]);
  if (key === lastSent) return;
  lastSent = key;
  if (isNative()) {
    try {
      // 아침 추천 공고 알림은 따로 맞추니 남겨 둔다
      const p = await localPlugin()!.getPending();
      const mine = p.notifications.filter((n) => n.id !== DIGEST_ID);
      if (mine.length) await localPlugin()!.cancel({ notifications: mine.map((n) => ({ id: n.id })) });
      const daily = dailyTime?.match(/^(\d{1,2}):(\d{2})$/);
      // 매일 알림은 요일마다 하나씩 되풀이해서, 같은 말이 매일 오지 않게 한다 (weekday 1 = 일요일)
      // 막힌 시간이면 요일마다 미룬 시각으로 (평일만 막으면 주말은 그대로)
      const repeat = daily
        ? DAILY_COPY.flatMap((c, k) => {
            const slot = weeklySlot(k, dailyTime!, prefs);
            if (!slot) return [];
            const copy = notifyCopyFor(c, `daily-repeat-${k}`, prefs);
            return [{ id: numId(`daily-repeat-${k}`), title: copy.title, body: copy.body, schedule: { on: { weekday: slot.weekday + 1, hour: slot.hour, minute: slot.minute }, allowWhileIdle: true }, extra: { url: '/#/practice' } }];
          })
        : [];
      const once = reminders.map((r) => ({ id: numId(r.id), title: r.title, body: r.body, schedule: { at: new Date(r.at), allowWhileIdle: true }, extra: { url: r.url } }));
      if (once.length || repeat.length) await localPlugin()!.schedule({ notifications: [...repeat, ...once] });
    } catch {
      lastSent = '';
    }
    return;
  }
  if (isElectron()) {
    // 앱이 켜져 있는 동안만 알릴 수 있다 (트레이 상주는 다음 단계)
    timers.forEach((t) => window.clearTimeout(t));
    timers = reminders.map((r) =>
      window.setTimeout(() => {
        const n = new Notification(r.title, { body: r.body, icon: '/icon.svg' });
        n.onclick = () => {
          window.focus();
          window.location.hash = r.url.replace(/^\/?#?/, '#');
        };
      }, Math.max(0, Date.parse(r.at) - Date.now())),
    );
    return;
  }
  // 새 공고 알림은 서버가 보내니, 티 안 나게 알리기와 막힌 시간대도 함께 맞춰 둔다
  await post('/api/push/reminders', { deviceId: deviceId(), reminders, prefs }).catch(() => {
    lastSent = '';
  });
}

const DIGEST_ID = numId('job-digest');
const DIGEST_HOUR = 8;
const DIGEST_MINUTE = 30;
let lastDigest = '';
/**
 * 휴대폰 앱: 아침 8시 30분에 오늘의 추천 공고를 알린다. 새로 올라온 공고가 있을 때만.
 * 앱은 꺼져 있으면 공고를 확인할 수 없어서, 열 때마다 지금 고른 공고로 다음 아침 알림을 다시 맞춘다.
 * (웹 푸시는 서버가 새 공고를 확인해 보낸다)
 */
export async function syncJobDigest(jobs: { id: string; company: string; role: string; isNew: boolean }[], on: boolean, now = new Date()): Promise<void> {
  if (!isNative() || !localPlugin()) return;
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), DIGEST_HOUR, DIGEST_MINUTE);
  if (base.getTime() <= now.getTime()) base.setDate(base.getDate() + 1);
  const prefs = notifyPrefs();
  // 막힌 시간이면 미루고, 미룰 곳이 없으면 보내지 않는다
  const at = deferForQuiet(base, prefs.quiet, { now });
  const raw = at && on && notifyEnabled() ? jobDigestCopy(jobs, `${localDay(base)}-${jobs[0]?.id ?? ''}`) : null;
  const copy = raw && notifyCopyFor(raw, 'job-digest', prefs);
  const key = JSON.stringify([copy, at?.toISOString()]);
  if (key === lastDigest) return;
  lastDigest = key;
  try {
    await localPlugin()!.cancel({ notifications: [{ id: DIGEST_ID }] });
    if (copy && at) await localPlugin()!.schedule({ notifications: [{ id: DIGEST_ID, title: copy.title, body: copy.body, schedule: { at, allowWhileIdle: true }, extra: { url: '/#/jobs' } }] });
  } catch {
    lastDigest = '';
  }
}

let lastInterest = '';
/** 마지막으로 맞추려던 관심사. iOS 앱이 APNs 등록을 마치면 이걸로 다시 맞춘다 */
let wantedInterest: JobInterest | null = null;
/** 새 공고 알림: 웹 푸시를 켠 기기와 APNs를 등록한 iOS 앱은 관심 직무와 기술을 서버에 맞춰 둔다. 나머지 앱 래퍼는 앱을 열 때 확인한다 */
export async function syncJobInterest(interest: JobInterest): Promise<void> {
  wantedInterest = interest;
  if (!notifyEnabled() || isElectron() || (isNative() && !apnsOn())) return;
  const body = hasInterest(interest) ? interest : null;
  // iOS 앱은 예약 알림을 서버에 넘기지 않아서, 알림이 오지 않는 시간대를 여기서 함께 넘긴다
  const prefs = notifyPrefs();
  const key = JSON.stringify([body, prefs]);
  if (key === lastInterest) return;
  lastInterest = key;
  await post('/api/push/interest', { deviceId: deviceId(), interest: body, prefs }).catch(() => {
    lastInterest = '';
  });
}

/**
 * 휴대폰 앱: 예약 알림을 누르면 알림에 담아 둔 화면으로 바로 간다 (면접 날 저녁 복기 알림이면 받은 질문 적기로).
 * 웹 푸시는 서비스 워커가 같은 일을 한다(offline.ts)
 */
export function listenNotificationTaps(): void {
  const c = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; addListener?: (plugin: string, event: string, fn: (data: unknown) => void) => unknown } }).Capacitor;
  if (!c?.isNativePlatform?.() || !c.addListener) return;
  const open = (url: unknown) => {
    if (typeof url !== 'string') return;
    const hash = url.replace(/^\/?(?=#)/, '');
    if (hash.startsWith('#/')) window.location.hash = hash;
  };
  c.addListener('LocalNotifications', 'localNotificationActionPerformed', (data) => open((data as { notification?: { extra?: { url?: unknown } } } | null)?.notification?.extra?.url));
  // 서버 푸시(새 공고)를 누르면 알림함으로
  void apnsPlugin()?.addListener('pushNotificationActionPerformed', (a) => open(a.notification?.data?.url));
}
