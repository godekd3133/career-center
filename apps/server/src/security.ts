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

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** 경로 묶음별 한도 (IP마다) */
export const LIMITS = {
  ai: [{ max: 20, windowMs: MIN }, { max: 300, windowMs: DAY }],
  research: [{ max: 5, windowMs: MIN }, { max: 40, windowMs: DAY }],
  tts: [{ max: 30, windowMs: MIN }, { max: 500, windowMs: DAY }],
  stt: [{ max: 10, windowMs: MIN }, { max: 200, windowMs: DAY }],
  syncRead: [{ max: 30, windowMs: MIN }, { max: 1000, windowMs: DAY }],
  syncWrite: [{ max: 10, windowMs: MIN }, { max: 300, windowMs: DAY }],
  push: [{ max: 10, windowMs: MIN }, { max: 200, windowMs: DAY }],
  company: [{ max: 30, windowMs: MIN }, { max: 600, windowMs: DAY }],
  // 공고 목록은 검색, 회사 채용 사이트, 상세 미리 받기(앱을 열면 12개)를 한꺼번에 부른다
  jobs: [{ max: 120, windowMs: MIN }, { max: 3000, windowMs: DAY }],
  // 목록의 회사마다 로고를 하나씩 부른다 (브라우저가 일주일 기억한다)
  logo: [{ max: 120, windowMs: MIN }, { max: 3000, windowMs: DAY }],
} satisfies Record<string, Limit[]>;

export function rateLimit(name: keyof typeof LIMITS | string, limits: Limit[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!rateLimitEnabled()) return next();
    const ip = clientIp(req);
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
