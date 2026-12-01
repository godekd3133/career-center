import type { NextFunction, Request, Response } from 'express';

/**
 * 서버를 루프백(이 컴퓨터) 밖으로 열 때를 대비한 보호 장치.
 * - 공개 모드: CC_API_HOST가 루프백이 아니거나 CC_PUBLIC=1이면 켜진다.
 *   공개 모드에서는 제공자를 서버가 정하고, 구독 CLI 제공자를 끄고, 경로별 속도 제한을 건다.
 * - Host 머리말 확인: 127.0.0.1, localhost, ::1과 CC_ALLOWED_HOSTS에 적은 이름만 받는다 (DNS 리바인딩 대비).
 * 설정은 요청마다 환경 변수에서 다시 읽는다 (테스트에서 바꿔 볼 수 있게).
 */

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  return LOOPBACK_NAMES.has(h) || /^127(\.\d{1,3}){3}$/.test(h) || h.endsWith('.localhost');
}

/** 이 서버가 외부에 열려 있다고 보고 공개 모드로 동작하는지 */
export function isPublic(): boolean {
  const flag = (process.env.CC_PUBLIC || '').toLowerCase();
  if (['1', 'true', 'on', 'yes'].includes(flag)) return true;
  if (['0', 'false', 'off', 'no'].includes(flag)) return false;
  return !isLoopbackHost(process.env.CC_API_HOST || '127.0.0.1');
}

function list(value: string | undefined): string[] {
  return (value || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Host 머리말에서 포트를 뗀 이름 */
export function hostName(header: string): string {
  const h = header.trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  const i = h.lastIndexOf(':');
  return i >= 0 && h.indexOf(':') === i ? h.slice(0, i) : h;
}

export function allowedHost(header: string | undefined): boolean {
  if (!header) return false;
  const name = hostName(header);
  if (isLoopbackHost(name)) return true;
  const bound = (process.env.CC_API_HOST || '').trim().toLowerCase();
  if (bound && bound !== '0.0.0.0' && bound !== '::' && name === bound) return true;
  return list(process.env.CC_ALLOWED_HOSTS).includes(name);
}

export function hostGuard(req: Request, res: Response, next: NextFunction) {
  if (allowedHost(req.headers.host)) return next();
  res.status(403).json({ error: '이 주소로는 열 수 없어요.' });
}

/**
 * 응답마다 붙이는 보안 머리말. 패키지를 더 들이지 않고 꼭 필요한 것만 붙인다.
 * - X-Content-Type-Options: 브라우저가 응답 형식을 추측해 글을 스크립트로 실행하지 않게
 * - X-Frame-Options, frame-ancestors: 다른 사이트가 이 앱을 iframe에 넣고 누르게 만들지 못하게 (클릭재킹)
 * - Referrer-Policy: 공고 원문 같은 바깥 링크를 열 때 앱 주소를 통째로 넘기지 않게
 * - Strict-Transport-Security: 공개 서버는 다음부터 https로만 열게. 로컬(http)에서는 붙이지 않는다
 * 화면 전체에 거는 Content-Security-Policy는 아직 없다 (index.html의 테마 스크립트, wasm, blob 워커를 모두 적어야 한다)
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (isPublic()) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  next();
}

// ───────── 속도 제한 (메모리, 고정 창) ─────────

interface Bucket {
  count: number;
  resetAt: number;
}
const buckets = new Map<string, Bucket>();
const MAX_KEYS = 20_000;

/** 속도 제한을 쓸지. 기본은 공개 모드에서만. CC_RATE_LIMIT=on/off로 바꿀 수 있다 */
export function rateLimitEnabled(): boolean {
  const flag = (process.env.CC_RATE_LIMIT || '').toLowerCase();
  if (['1', 'true', 'on', 'yes'].includes(flag)) return true;
  if (['0', 'false', 'off', 'no'].includes(flag)) return false;
  return isPublic();
}

export function clientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

/**
 * 속도 제한에서 같은 곳으로 묶을 주소.
 * - IPv4를 담은 IPv6(::ffff:1.2.3.4)는 IPv4로 본다. 같은 기기가 두 가지 모양으로 와서 한도를 두 번 쓰지 못하게 한다
 * - IPv6는 앞 64비트(/64)까지만 본다. 집이나 휴대폰 하나에 /64 대역이 통째로 주어져서, 주소 끝만 바꿔 가며 한도를 피할 수 있다
 */
export function limitKeyOf(ip: string): string {
  const raw = ip.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (!raw.includes(':')) return raw;
  const dotted = raw.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  const [head, tail = ''] = (dotted ? `${dotted[1]}0:0` : raw).split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = (raw.includes('::') ? [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h).map((g) => g.replace(/^0+(?=[0-9a-f])/, ''));
  // ::ffff:a.b.c.d (16진수로 적은 ::ffff:102:304 포함)는 IPv4 주소다
  if (groups.length === 8 && groups.slice(0, 5).every((g) => g === '0') && groups[5] === 'ffff') {
    if (dotted) return dotted[2];
    const hi = parseInt(groups[6], 16);
    const lo = parseInt(groups[7], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
}

function prune(now: number) {
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  // 그래도 많으면 오래된 것부터 버린다 (Map은 넣은 순서를 지킨다)
  for (const k of buckets.keys()) {
    if (buckets.size <= MAX_KEYS) break;
    buckets.delete(k);
  }
}

/** 키 하나를 한 번 쓴다. 한도를 넘으면 false */
export function hit(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  return take(key, max, windowMs, now).ok;
}

function take(key: string, max: number, windowMs: number, now = Date.now()): { ok: boolean; resetAt: number } {
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    if (buckets.size >= MAX_KEYS) prune(now);
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  if (b.count >= max) return { ok: false, resetAt: b.resetAt };
  b.count++;
  return { ok: true, resetAt: b.resetAt };
}

export function resetRateLimits() {
  buckets.clear();
}

export interface Limit {
  max: number;
  windowMs: number;
}

/** 다른 주소(모바일 앱)에서 부를 때 허용하는 요청 머리. 화면이 보내는 머리를 새로 만들면 여기에도 넣는다 (빠지면 앱에서만 사전 확인에 막혀 조용히 실패한다) */
export const CORS_HEADERS = 'content-type, x-cc-device, x-cc-pass, x-cc-keyterms';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** 경로 묶음별 한도 (IP마다) */
export const LIMITS = {
  ai: [{ max: 20, windowMs: MIN }, { max: 300, windowMs: DAY }],
  research: [{ max: 5, windowMs: MIN }, { max: 40, windowMs: DAY }],
  tts: [{ max: 30, windowMs: MIN }, { max: 500, windowMs: DAY }],
  stt: [{ max: 10, windowMs: MIN }, { max: 200, windowMs: DAY }],
  // 기기 안 분석 모델(파일 6개, 모두 84MB)을 받는 경로. 한 번 받으면 기기에 남는다
  models: [{ max: 12, windowMs: MIN }, { max: 60, windowMs: DAY }],
  syncRead: [{ max: 30, windowMs: MIN }, { max: 1000, windowMs: DAY }],
  syncWrite: [{ max: 10, windowMs: MIN }, { max: 300, windowMs: DAY }],
  push: [{ max: 10, windowMs: MIN }, { max: 200, windowMs: DAY }],
  company: [{ max: 30, windowMs: MIN }, { max: 600, windowMs: DAY }],
  // 공고 목록은 검색, 회사 채용 사이트, 상세 미리 받기(앱을 열면 12개)를 한꺼번에 부른다
  jobs: [{ max: 120, windowMs: MIN }, { max: 3000, windowMs: DAY }],
  // 목록의 회사마다 로고를 하나씩 부른다 (브라우저가 일주일 기억한다)
  logo: [{ max: 120, windowMs: MIN }, { max: 3000, windowMs: DAY }],
  // 큰 본문(9MB까지)을 받는 경로에 본문을 읽기 전에 거는 한도. 경로별 한도보다 넉넉하고, 본문을 실어 보내는 요청만 센다
  bigBody: [{ max: 40, windowMs: MIN }, { max: 1500, windowMs: DAY }],
} satisfies Record<string, Limit[]>;

export function rateLimit(name: keyof typeof LIMITS | string, limits: Limit[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!rateLimitEnabled()) return next();
    const ip = limitKeyOf(clientIp(req));
    for (const l of limits) {
      const r = take(`${name}:${l.windowMs}:${ip}`, l.max, l.windowMs);
      if (!r.ok) {
        res.setHeader('retry-after', String(Math.max(1, Math.ceil((r.resetAt - Date.now()) / 1000))));
        return res.status(429).json({ error: '요청이 많이 몰렸어요. 잠시 후 다시 해 주세요.' });
      }
    }
    next();
  };
}
