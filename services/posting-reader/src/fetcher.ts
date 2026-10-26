/**
 * 예의 바르게 읽어 오기.
 * - 누가 읽는지 밝히는 User-Agent를 쓰고, 사이트의 robots.txt가 막은 곳은 읽지 않는다
 * - 사이트마다 요청 사이에 간격을 둔다 (기본 2초)
 * - 사이트가 막으면(403, 429) 우회하지 않고 그대로 실패로 돌려준다
 */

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
    const res = await fetch(`${origin}/robots.txt`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(8000) });
    if (res.ok) rules = parseRobots(await res.text());
    // robots.txt가 없으면(4xx) 막은 곳이 없는 것으로 본다. 5xx면 잠깐 읽지 않는다
    else if (res.status >= 500) rules = { allow: [], disallow: ['/'] };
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

function decode(buf: ArrayBuffer, contentType: string | null): string {
  const bytes = new Uint8Array(buf);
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
  const u = new URL(url);
  const rules = await robotsFor(u.origin);
  if (!allowedBy(rules, u.pathname + u.search)) throw new ReadError('이 사이트는 자동으로 읽는 것을 허용하지 않아요.', 451);
  await waitTurn(u.host);
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'ko-KR,ko;q=0.9' },
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ReadError('공고 사이트에 연결하지 못했어요.', 504);
  }
  if (res.status === 403 || res.status === 429) throw new ReadError('공고 사이트가 자동 읽기를 막고 있어요.', 451);
  if (res.status === 404 || res.status === 410) throw new ReadError('공고를 찾지 못했어요. 마감됐을 수 있어요.', 404);
  if (!res.ok) throw new ReadError('공고 사이트에서 읽지 못했어요.', 502);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > 5_000_000) throw new ReadError('공고 페이지가 너무 커요.', 502);
  return decode(await res.arrayBuffer(), res.headers.get('content-type'));
}
