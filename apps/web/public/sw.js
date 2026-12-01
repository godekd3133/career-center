// 커리어센터 서비스 워커: 앱을 오프라인에서도 열리게 하고, 앱 밖 알림(웹 푸시)을 보여 준다.

// 운영 빌드가 버전과 미리 받을 파일 목록을 채운다(vite.config.ts). 개발 서버에서는 null이라 캐시하지 않는다.
const BUILD = /*__CC_BUILD__*/ null;
const SHELL = BUILD ? `cc-shell-${BUILD.version}` : null;
// 그림, 글꼴처럼 쓰면서 모으는 파일. 버전이 바뀌어도 남겨 두고 받을 때마다 새로 맞춘다.
// v3: 예전에 .js나 그림 자리에 HTML이 저장됐을 수 있어 한 번 비운다
const RUNTIME = 'cc-runtime-v3';
// 쓰면서 모으는 파일은 이만큼만 두고, 넘으면 오래된 것부터 지운다
const RUNTIME_MAX = 150;
// 앱이 적어 두는 기기 id (서비스 워커는 localStorage를 못 읽는다). 버전이 바뀌어도 지우지 않는다
const META = 'cc-meta';

// 새 버전은 기다렸다가 앱을 모두 닫고 다음에 열 때 반영된다(skipWaiting 하지 않음).
self.addEventListener('install', (event) => {
  if (!BUILD) return self.skipWaiting();
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(BUILD.precache)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('cc-') && k !== SHELL && k !== RUNTIME && k !== META).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const sameOrigin = (url) => url.origin === self.location.origin;

self.addEventListener('fetch', (event) => {
  if (!BUILD) return;
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!sameOrigin(url) || url.pathname.startsWith('/api/')) return;

  // 앱 첫 화면: 새 버전을 먼저 받아 보고, 연결이 없으면 저장해 둔 화면을 연다
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // 앱 셸만 저장한다 (privacy.html 같은 다른 페이지가 셸 자리를 덮지 않게)
          if (res.ok && (url.pathname === '/' || url.pathname === '/index.html')) {
            const copy = res.clone();
            caches.open(SHELL).then((c) => c.put('/index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('/index.html', { ignoreVary: true }).then((r) => r || Response.error())),
    );
    return;
  }

  // 화상면접 연습의 얼굴 모델과 wasm: 카메라를 켤 때 받아 저장해 두고 그 뒤로는 저장본만 쓴다. 주소에 버전이 있어 다시 받아 볼 필요가 없다 (합쳐 약 15MB)
  if (url.pathname.startsWith('/mediapipe/')) {
    event.respondWith(cacheFirst(req, false));
    return;
  }

  // 빌드 산출물(이름에 해시가 붙어 바뀌지 않음), 그림, 글꼴, 아이콘, 목소리 감지 모델: 저장본을 먼저 쓴다
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') || url.pathname.startsWith('/vad/') || url.pathname.startsWith('/pdfjs/') || url.pathname === '/icon.svg' || url.pathname === '/manifest.webmanifest') {
    event.respondWith(cacheFirst(req, !/\/assets\/[^/]+-[\w-]{8}\.\w+$/.test(url.pathname)));
  }
});

/** 저장본이 있으면 바로 쓰고, 이름이 같은 채로 바뀔 수 있는 파일(revalidate)은 뒤에서 새로 받아 둔다 */
async function cacheFirst(req, revalidate) {
  // 모듈 스크립트는 Origin 헤더가 붙어 Vary로 어긋날 수 있어 무시한다
  let hit = await caches.match(req, { ignoreSearch: true, ignoreVary: true });
  // 예전에 그림이나 스크립트 자리에 HTML(없는 파일 대신 돌려준 첫 화면)이 저장됐으면 버리고 새로 받는다
  if (hit && !cacheable(req.url, hit)) {
    hit = undefined;
    void caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('cc-')).map((k) => caches.open(k).then((c) => c.delete(req, { ignoreSearch: true, ignoreVary: true })))));
  }
  if (hit && !revalidate) return hit;
  const update = fetch(req).then(async (res) => {
    if (res.ok && res.type === 'basic' && cacheable(req.url, res)) {
      await (await caches.open(RUNTIME)).put(req, res.clone());
      void trimRuntime();
    }
    return res;
  });
  if (hit) {
    update.catch(() => undefined);
    return hit;
  }
  return update;
}

/** 스크립트, 스타일 주소에 HTML(없는 파일 대신 돌려준 첫 화면)이 오면 저장하지 않는다 */
function cacheable(url, res) {
  const type = (res.headers.get('content-type') || '').toLowerCase();
  const path = new URL(url).pathname;
  if (/\.m?js$/.test(path)) return /javascript|ecmascript/.test(type);
  if (/\.css$/.test(path)) return type.includes('text/css');
  if (/\.(webp|png|jpe?g|gif|svg|avif)$/.test(path)) return type.startsWith('image/');
  return !type.includes('text/html');
}

/** 쓰면서 모은 파일이 너무 많아지면 먼저 넣은 것부터 지운다 (cache.keys()는 넣은 순서) */
let trimming = null;
function trimRuntime() {
  if (trimming) return trimming;
  trimming = caches
    .open(RUNTIME)
    .then(async (c) => {
      const keys = await c.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - RUNTIME_MAX))) await c.delete(k);
    })
    .catch(() => undefined)
    .finally(() => {
      trimming = null;
    });
  return trimming;
}

// 앱이 서비스 워커가 붙기 전에 받은 그림과 글꼴을 알려 주면 저장해 둔다
self.addEventListener('message', (event) => {
  if (!BUILD || event.data?.type !== 'cache-urls' || !Array.isArray(event.data.urls)) return;
  const urls = event.data.urls
    .map((u) => {
      try {
        return new URL(u, self.location.origin);
      } catch {
        return null;
      }
    })
    .filter((u) => u && sameOrigin(u) && u.pathname.startsWith('/assets/'))
    .slice(0, RUNTIME_MAX);
  event.waitUntil(
    caches.open(RUNTIME).then(async (c) => {
      for (const u of urls) {
        if (await caches.match(u.href, { ignoreVary: true })) continue;
        const res = await fetch(u.href).catch(() => null);
        if (res && res.ok && res.type === 'basic' && cacheable(u.href, res)) await c.put(u.href, res).catch(() => undefined);
      }
      await trimRuntime();
    }),
  );
});

/** 이동 주소는 이 앱 안의 경로만 받는다. 아니면 오늘 화면으로 */
function appPath(raw) {
  try {
    const u = new URL(raw || '/#/today', self.location.origin);
    if (sameOrigin(u)) return u.pathname + u.search + u.hash;
  } catch {
    /* 잘못된 주소 */
  }
  return '/#/today';
}

self.addEventListener('push', (event) => {
  let data = { title: '커리어센터', body: '', url: '/#/today' };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    /* 텍스트 알림 */
  }
  const url = appPath(data.url);
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icons/any-192.png',
      badge: '/icons/maskable-192.png',
      data: { url },
      // 같은 알림만 서로 바꿔 끼운다. id가 없으면 겹치지 않게 시각으로
      tag: String(data.id || `cc-${Date.now()}`),
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = appPath(event.notification.data?.url);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      const win = list.find((c) => sameOrigin(new URL(c.url)) && 'focus' in c);
      if (!win) return self.clients.openWindow(url);
      // 창을 먼저 앞으로 가져온 뒤, 화면 이동은 앱에 맡긴다(제어하지 않는 창은 navigate가 실패한다)
      const focused = await win.focus().catch(() => win);
      (focused || win).postMessage({ type: 'navigate', url });
    }),
  );
});

/** 앱이 notify.ts에서 적어 둔 기기 id */
async function storedDeviceId() {
  try {
    const res = await (await caches.open(META)).match('/__cc/device');
    return res ? (await res.text()).trim() : '';
  } catch {
    return '';
  }
}

function base64ToBytes(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// 브라우저가 구독을 바꾸거나 없앴을 때: 같은 서버 키로 다시 구독하고 서버에 새 구독을 알린다 (notify.ts의 /api/push/subscribe와 같은 모양)
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      let key = event.oldSubscription?.options?.applicationServerKey || null;
      if (!key) {
        const res = await fetch('/api/push/key');
        if (!res.ok) return;
        key = base64ToBytes((await res.json()).publicKey);
      }
      const sub = event.newSubscription || (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      const deviceId = await storedDeviceId();
      // 기기 id가 없으면 다음에 앱을 열 때 앱이 다시 맞춘다 (ensurePushSubscription)
      if (!deviceId) return;
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ deviceId, subscription: sub.toJSON() }),
      });
    })().catch(() => undefined),
  );
});
