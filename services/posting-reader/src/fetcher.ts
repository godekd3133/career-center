/**
 * 예의 바르게 읽어 오기.
 * - 누가 읽는지 밝히는 User-Agent를 쓰고, 사이트의 robots.txt가 막은 곳은 읽지 않는다
 * - 사이트마다 요청 사이에 간격을 둔다 (기본 2초)
 * - 사이트가 막으면(403, 429) 우회하지 않고 그대로 실패로 돌려준다
 * - 리다이렉트는 직접 받아서, 갈 곳도 https이고 허용한 채용 사이트인지 다시 확인한다
 * - 받는 도중에 크기 한도를 넘으면 끊는다 (content-length가 없는 chunked 응답도)
 */

import { siteOf } from './extract.ts';

export const BOT = 'CareerCenterBot';
export const USER_AGENT = `${BOT}/0.1 (+${process.env.READER_INFO_URL || 'personal interview prep; reads one posting when a user opens it'})`;

export class ReadError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

// ───────── robots.txt ─────────

interface Rules {
  allow: string[];
  disallow: string[];
}
const robotsCache = new Map<string, { at: number; rules: Rules }>();

/** robots.txt에서 우리에게 해당하는 묶음(우리 이름, 없으면 *)의 규칙을 고른다 */
export function parseRobots(txt: string, agent = BOT): Rules {
  const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const [, key, value] = m;
    const k = key.toLowerCase();
    if (k === 'user-agent') {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], allow: [], disallow: [] };
        groups.push(cur);
      }
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (k === 'allow' && value) cur.allow.push(value);
    if (k === 'disallow' && value) cur.disallow.push(value);
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.toLowerCase().includes(a)));
  const pick = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  return { allow: pick.flatMap((g) => g.allow), disallow: pick.flatMap((g) => g.disallow) };
}

const toRe = (rule: string) => new RegExp('^' + rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));

/** 가장 긴 규칙이 이긴다 (같으면 허용) */
export function allowedBy(rules: Rules, path: string): boolean {
  let best = { len: -1, allow: true };
  for (const r of rules.allow) if (toRe(r).test(path) && r.length >= best.len) best = { len: r.length, allow: true };
  for (const r of rules.disallow) if (toRe(r).test(path) && r.length > best.len) best = { len: r.length, allow: false };
  return best.allow;
}

async function robotsFor(origin: string): Promise<Rules> {
  const hit = robotsCache.get(origin);
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.rules;
  let rules: Rules = { allow: [], disallow: [] };
  try {
    // 리다이렉트는 허용한 채용 사이트 안에서만 따라간다. 밖으로 가면 robots.txt가 없는 것으로 본다
    let at = new URL('/robots.txt', origin);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetch(at, { headers: { 'User-Agent': USER_AGENT }, redirect: 'manual', signal: AbortSignal.timeout(8000) });
      const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (loc) {
        await res.body?.cancel().catch(() => undefined);
        const next = new URL(loc, at);
        if (!allowedTarget(next)) break;
        at = next;
        continue;
      }
      if (res.ok) rules = parseRobots(new TextDecoder().decode(await readCapped(res, 500_000)));
      else await res.body?.cancel().catch(() => undefined);
      // robots.txt가 없으면(4xx) 막은 곳이 없는 것으로 본다. 5xx면 잠깐 읽지 않는다
      if (res.status >= 500) rules = { allow: [], disallow: ['/'] };
      break;
    }
  } catch {
    rules = { allow: [], disallow: ['/'] };
  }
  robotsCache.set(origin, { at: Date.now(), rules });
  return rules;
}

// ───────── 사이트별 간격 ─────────

const GAP_MS = Number(process.env.READER_GAP_MS || 2000);
const nextSlot = new Map<string, number>();
async function waitTurn(host: string) {
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(host) ?? 0);
  nextSlot.set(host, at + GAP_MS);
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

// ───────── 읽기 ─────────

const MAX_BYTES = 5_000_000;
/** zstd는 받다가 끊기는 경우가 있어(Amazon) 확실히 풀 수 있는 것만 받는다 */
const ACCEPT_ENCODING = 'gzip, deflate, br';
const MAX_REDIRECTS = 3;

/** 대기업 채용 사이트 (careers/ 아래 사이트 모듈이 읽는 곳) */
export const CAREER_HOSTS = /(^|\.)(samsungcareers\.com|careers\.lg\.com|skcareers\.com|talent\.hyundai\.com|recruit\.lotte\.co\.kr|recruit\.cj\.net|hanwhain\.com|recruit\.navercorp\.com|careers\.kakao\.com|coupang\.jobs|job\.alio\.go\.kr|boards-api\.greenhouse\.io|api\.ashbyhq\.com|api\.lever\.co|myworkdayjobs\.com|amazon\.jobs|recruit\.kt\.com|recruit\.hd\.com|career\.doosan\.com|api-public\.toss\.im|careers\.smilegate\.com|career\.greetinghr\.com|careers\.hybecorp\.com|musinsacareers\.com|career\.oliveyoung\.com|careers\.kakaopay\.com|career\.spoonlabs\.com|career\.gangnamunni\.com|teamgoodoc\.co\.kr|careers\.upstage\.ai|recruit\.mathpresso\.com|scatterlab\.co\.kr|career\.bagelcode\.com|team\.backpac\.kr|career\.wrtn\.io|mediquitouscareer\.com|recruit\.modusign\.co\.kr)$/;

/** 읽어도 되는 주소: https, 기본 포트, 허용한 채용 사이트나 대기업 채용 사이트 */
export function allowedTarget(u: URL): boolean {
  return u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443') && (!!siteOf(u) || CAREER_HOSTS.test(u.hostname));
}

/** 본문을 읽되 max를 넘으면 바로 끊는다 */
export async function readCapped(res: Response, max = MAX_BYTES): Promise<Uint8Array> {
  if (Number(res.headers.get('content-length') || 0) > max) {
    await res.body?.cancel().catch(() => undefined);
    throw new ReadError('공고 페이지가 너무 커요.', 502);
  }
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw new ReadError('공고 페이지가 너무 커요.', 502);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

function decode(bytes: Uint8Array, contentType: string | null): string {
  let charset = contentType?.match(/charset=([\w-]+)/i)?.[1]?.toLowerCase();
  if (!charset) {
    const head = new TextDecoder('latin1').decode(bytes.slice(0, 4096));
    charset = head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1]?.toLowerCase();
  }
  if (charset === 'ks_c_5601-1987' || charset === 'cp949') charset = 'euc-kr';
  try {
    return new TextDecoder(charset || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export async function politeGet(url: string): Promise<string> {
  let u = new URL(url);
  for (let hop = 0; ; hop++) {
    if (!allowedTarget(u)) throw new ReadError('읽을 수 없는 주소로 이어져요.', 422);
    const rules = await robotsFor(u.origin);
    if (!allowedBy(rules, u.pathname + u.search)) throw new ReadError('이 사이트는 자동으로 읽는 것을 허용하지 않아요.', 451);
    await waitTurn(u.host);
    let res: Response;
    try {
      res = await fetch(u, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'ko-KR,ko;q=0.9', 'Accept-Encoding': ACCEPT_ENCODING },
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new ReadError('공고 사이트에 연결하지 못했어요.', 504);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      await res.body?.cancel().catch(() => undefined);
      if (hop >= MAX_REDIRECTS) throw new ReadError('공고 사이트가 너무 여러 번 다른 곳으로 보내요.', 502);
      try {
        u = new URL(res.headers.get('location')!, u);
      } catch {
        throw new ReadError('공고 사이트에서 읽지 못했어요.', 502);
      }
      continue;
    }
    if (res.status === 403 || res.status === 429) throw new ReadError('공고 사이트가 자동 읽기를 막고 있어요.', 451);
    if (res.status === 404 || res.status === 410) throw new ReadError('공고를 찾지 못했어요. 마감됐을 수 있어요.', 404);
    if (!res.ok) throw new ReadError('공고 사이트에서 읽지 못했어요.', 502);
    return decode(await readCapped(res), res.headers.get('content-type'));
  }
}

/**
 * 대기업 채용 사이트의 목록 API처럼 POST나 JSON이 필요한 요청.
 * politeGet과 같은 규칙(허용한 사이트만, robots.txt, 사이트마다 간격, 크기 제한, 우회 없음)을 지킨다.
 */
export async function politeRequest(url: string, init: { method?: 'GET' | 'POST'; body?: string; headers?: Record<string, string>; accept?: string; maxBytes?: number } = {}): Promise<string> {
  const u = new URL(url);
  if (!allowedTarget(u)) throw new ReadError('읽을 수 없는 주소예요.', 422);
  const rules = await robotsFor(u.origin);
  if (!allowedBy(rules, u.pathname + u.search)) throw new ReadError('이 사이트는 자동으로 읽는 것을 허용하지 않아요.', 451);
  await waitTurn(u.host);
  let res: Response;
  try {
    res = await fetch(u, {
      method: init.method ?? 'GET',
      body: init.body,
      headers: { 'User-Agent': USER_AGENT, Accept: init.accept ?? 'application/json, text/html;q=0.8', 'Accept-Language': 'ko-KR,ko;q=0.9', 'Accept-Encoding': ACCEPT_ENCODING, ...init.headers },
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new ReadError('채용 사이트에 연결하지 못했어요.', 504);
  }
  if (!allowedTarget(new URL(res.url || url))) throw new ReadError('읽을 수 없는 주소로 이어져요.', 422);
  if (res.status === 403 || res.status === 429) throw new ReadError('채용 사이트가 자동 읽기를 막고 있어요.', 451);
  if (!res.ok) throw new ReadError('채용 사이트에서 읽지 못했어요.', 502);
  return decode(await readCapped(res, init.maxBytes), res.headers.get('content-type'));
}
