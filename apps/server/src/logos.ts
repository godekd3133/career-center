import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { sizeHint, type CompanySize } from '@cc/core';

/**
 * 회사 로고: 회사 공식 홈페이지의 아이콘을 가져와 보여 준다.
 * - 회사 홈페이지는 공고 원문을 읽을 때(원문 읽기 서버), 회사를 알아볼 때(AI 조사 출처) 알게 된다.
 * - 홈페이지를 모르거나 쓸 만한 아이콘이 없으면 404를 돌려주고, 화면은 첫 글자 동그라미로 보여 준다.
 * - 가져온 그림은 서버에 저장해 두고 다시 쓴다.
 */

const DIR = join(process.env.CC_DATA_HOME || join(process.cwd(), '.cache'), 'logos');
const MAP = join(DIR, 'homepages.json');
const UA = 'CareerCenterBot/0.1 (+company logo for job listings)';

/** 회사 이름 → 홈페이지 */
type HomeMap = Record<string, { homepage?: string | null; size?: CompanySize | null; employees?: number | null; at: string }>;
let map: HomeMap | null = null;

export const companyKey = (company: string) => company.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사|\(재\)|\(사\)|\s/g, '').toLowerCase();

async function loadMap(): Promise<HomeMap> {
  if (map) return map;
  try {
    map = JSON.parse(await readFile(MAP, 'utf8')) as HomeMap;
  } catch {
    map = {};
  }
  return map;
}

export async function homepageFor(company: string): Promise<string | null> {
  return (await loadMap())[companyKey(company)]?.homepage ?? null;
}

/** 이미 회사 정보를 알아본 적이 있는지 (못 찾았어도 한 번 알아봤으면 true) */
export async function companyChecked(company: string): Promise<boolean> {
  return !!(await loadMap())[companyKey(company)];
}

/** 기업 규모: 회사 소개 페이지에서 알아낸 값, 없으면 이름으로 짐작 */
export async function companySizeOf(company: string): Promise<CompanySize | null> {
  return (await loadMap())[companyKey(company)]?.size ?? sizeHint(company);
}

/** 회사 정보(홈페이지, 규모)를 알게 되면 기억한다. 못 찾은 것도 알아봤다고 남긴다 */
export async function learnCompany(company: string, info: { homepage?: string | null; size?: CompanySize | null; employees?: number | null }) {
  if (!company) return;
  const m = await loadMap();
  const key = companyKey(company);
  let homepage = m[key]?.homepage ?? null;
  if (info.homepage) {
    try {
      const u = new URL(info.homepage);
      if (/^https?:$/.test(u.protocol)) homepage = `${u.protocol}//${u.hostname}`;
    } catch {
      /* 그대로 */
    }
  }
  m[key] = { homepage, size: info.size ?? m[key]?.size ?? null, employees: info.employees ?? m[key]?.employees ?? null, at: new Date().toISOString() };
  await mkdir(DIR, { recursive: true });
  await writeFile(MAP, JSON.stringify(m));
}

/** 회사 홈페이지를 알게 되면 기억한다 (AI 조사 출처 등) */
export async function learnHomepage(company: string, homepage: string | null | undefined) {
  if (!company || !homepage) return;
  if ((await homepageFor(company)) === homepage) return;
  await learnCompany(company, { homepage });
}

// 회사 홈페이지가 아닌 주소 (AI 조사 출처에서 고를 때 거른다)
const NOT_HOME = /(saramin|jobkorea|wanted|jumpit|incruit|jobplanet|rocketpunch|catch\.co|linkareer|google|naver|daum|kakao|facebook|instagram|youtube|twitter|linkedin|blog|tistory|wikipedia|namu\.wiki|news|press|chosun|joongang|donga|hankyung|mk\.co|etnews|zdnet|bloter|thevc|innoforest|dart\.fss|nicebizinfo)/i;

/** AI 회사 조사의 출처 중 공식 홈페이지로 보이는 것을 고른다 */
export function homepageFromSources(sources: { title?: string; url: string | null }[] | undefined): string | null {
  for (const s of sources ?? []) {
    if (!s.url) continue;
    try {
      const u = new URL(s.url);
      if (NOT_HOME.test(u.hostname)) continue;
      if (/공식|홈페이지|회사 소개|official/i.test(s.title ?? '') || u.pathname === '/' || u.pathname === '') return `${u.protocol}//${u.hostname}`;
    } catch {
      /* 다음 출처 */
    }
  }
  return null;
}

// ───────── 로고 그림 ─────────

interface Logo {
  type: string;
  data: Buffer;
}
const memo = new Map<string, { at: number; logo: Logo | null }>();
const fileOf = (homepage: string) => join(DIR, createHash('sha1').update(homepage).digest('hex').slice(0, 16));

async function get(url: string, accept: string, max: number): Promise<{ type: string; body: Buffer; finalUrl: string } | null> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept }, redirect: 'follow', signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > max) return null;
    return { type: res.headers.get('content-type') ?? '', body, finalUrl: res.url };
  } catch {
    return null;
  }
}

/** PNG와 ICO의 가로 크기. 너무 작은 아이콘(16px)은 흐릿해서 쓰지 않는다 */
function iconWidth(type: string, b: Buffer): number | null {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return b.readUInt32BE(16);
  if (/icon/.test(type) || (b.length > 6 && b.readUInt16LE(0) === 0 && b.readUInt16LE(2) === 1)) {
    const count = b.readUInt16LE(4);
    let best = 0;
    for (let i = 0; i < count && 6 + i * 16 < b.length; i++) best = Math.max(best, b[6 + i * 16] || 256);
    return best;
  }
  return null;
}

/** 홈페이지 HTML의 아이콘 후보: 큰 것부터 */
function iconCandidates(html: string, base: string): string[] {
  const links: { href: string; score: number }[] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = tag.match(/rel=["']([^"']+)["']/i)?.[1]?.toLowerCase() ?? '';
    const href = tag.match(/href=["']([^"']+)["']/i)?.[1];
    if (!href || !/icon/.test(rel)) continue;
    const size = Number(tag.match(/sizes=["'](\d+)x\d+["']/i)?.[1] ?? 0);
    const score = (rel.includes('apple-touch') ? 1000 : 0) + (href.endsWith('.svg') ? 500 : 0) + size;
    try {
      links.push({ href: new URL(href, base).toString(), score });
    } catch {
      /* 건너뜀 */
    }
  }
  return [...links.sort((a, b) => b.score - a.score).map((l) => l.href), new URL('/apple-touch-icon.png', base).toString(), new URL('/favicon.ico', base).toString()];
}

async function fetchLogo(homepage: string): Promise<Logo | null> {
  const page = await get(homepage, 'text/html', 3_000_000);
  const base = page?.finalUrl || homepage;
  const candidates = page ? iconCandidates(page.body.toString('utf8'), base) : [new URL('/apple-touch-icon.png', homepage).toString(), new URL('/favicon.ico', homepage).toString()];
  for (const url of [...new Set(candidates)].slice(0, 6)) {
    const img = await get(url, 'image/*', 400_000);
    if (!img || !img.body.length) continue;
    const isSvg = /svg/.test(img.type) || url.endsWith('.svg');
    const type = isSvg ? 'image/svg+xml' : /^image\//.test(img.type) ? img.type.split(';')[0] : url.endsWith('.ico') ? 'image/x-icon' : '';
    if (!type) continue;
    const w = isSvg ? 999 : iconWidth(type, img.body);
    // 크기를 모르는 그림(JPEG 등)은 그대로 쓰고, 48px보다 작은 아이콘은 쓰지 않는다
    if (w !== null && w < 48) continue;
    return { type, data: img.body };
  }
  return null;
}

/** 회사 로고. 없으면 null (화면은 첫 글자로) */
export async function logoFor(company: string): Promise<Logo | null> {
  const homepage = await homepageFor(company);
  if (!homepage) return null;
  const hit = memo.get(homepage);
  if (hit && Date.now() - hit.at < (hit.logo ? 7 : 1) * 86400_000) return hit.logo;
  const file = fileOf(homepage);
  try {
    const meta = JSON.parse(await readFile(`${file}.json`, 'utf8')) as { type: string | null; at: number };
    if (Date.now() - meta.at < (meta.type ? 30 : 1) * 86400_000) {
      const logo = meta.type ? { type: meta.type, data: await readFile(file) } : null;
      memo.set(homepage, { at: Date.now(), logo });
      return logo;
    }
  } catch {
    /* 아직 없음 */
  }
  const logo = await fetchLogo(homepage);
  await mkdir(DIR, { recursive: true });
  if (logo) await writeFile(file, logo.data);
  await writeFile(`${file}.json`, JSON.stringify({ type: logo?.type ?? null, at: Date.now() }));
  memo.set(homepage, { at: Date.now(), logo });
  return logo;
}
