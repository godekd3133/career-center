import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import sharp from 'sharp';
import { BlockedUrlError, checkUrl, safeFetch } from './safeFetch.ts';
import { sizeHint, type CompanySize } from '@cc/core';
import { knownHomepage } from './knownCompanies.ts';
import { writeFileAtomic } from './atomicFile.ts';
import { lazySweeper, sweepDir } from './cacheSweep.ts';

/**
 * 회사 로고: 여러 곳에서 찾아 가장 나은 것을 보여 준다.
 *   1) 회사 공식 홈페이지의 큰 아이콘 (48px 이상)
 *   2) 채용 사이트(잡코리아, 사람인, 원티드) 회사 소개에 실린 로고. 가로로 긴 로고는 여백을 잘라 정사각형에 맞춘다
 *   3) 아이콘 모음 서비스의 큰 아이콘, 4) 홈페이지의 작은 아이콘 (32px 이상)
 * - 회사 홈페이지와 채용 사이트 로고는 원문 읽기 서버가 채용 사이트에서 읽어 알려 준다
 *   (공고 주소로, 그것이 안 되면 회사 이름으로 잡코리아와 사람인 기업 검색).
 *   AI 조사 출처는 누가 무엇을 넣었는지 알 수 없어서, 모두가 보는 이 목록에는 넣지 않는다.
 * - 바깥 주소는 safeFetch로만 가져온다 (https만, 내부 주소 막기, 리다이렉트마다 확인, 3MB에서 끊기).
 * - 홈페이지를 모르거나 쓸 만한 아이콘이 없으면 404를 돌려주고, 화면은 첫 글자 동그라미로 보여 준다.
 * - 가져온 그림은 서버에 저장해 두고 다시 쓴다.
 */

const DIR = join(process.env.CC_DATA_HOME || join(process.cwd(), '.cache'), 'logos');
const MAP = join(DIR, 'homepages.json');
const UA = 'CareerCenterBot/0.1 (+company logo for job listings)';

/** 회사 이름 → 홈페이지 */
type HomeMap = Record<string, { homepage?: string | null; logo?: string | null; size?: CompanySize | null; employees?: number | null; v?: number; at: string }>;
/** 알아보는 방법이 늘면 올린다. 이보다 낮은 기록은 한 번 더 알아본다 */
const LOOKUP_VERSION = 3;
let map: HomeMap | null = null;

export const companyKey = (company: string) => company.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사|\(재\)|\(사\)|\s/g, '').toLowerCase();
/** 회사 정보 목록의 이름: 쿡앱스와 쿡앱스(CookApps)를 같은 회사로 보게 괄호 속 영어 이름도 뺀다 */
const mapKey = (company: string) => companyKey(company).replace(/\([^)]*\)/g, '') || companyKey(company);

async function loadMap(): Promise<HomeMap> {
  if (map) return map;
  try {
    map = JSON.parse(await readFile(MAP, 'utf8')) as HomeMap;
  } catch {
    map = {};
  }
  return map;
}

/** 회사 홈페이지: 잘 알려진 회사면 정해 둔 공식 홈페이지, 아니면 공고에서 알아낸 것 */
export async function homepageFor(company: string): Promise<string | null> {
  const key = mapKey(company);
  return knownHomepage(key) ?? (await loadMap())[key]?.homepage ?? null;
}

/** 채용 사이트 회사 소개에 실린 로고 주소 */
async function siteLogoFor(company: string): Promise<string | null> {
  return (await loadMap())[mapKey(company)]?.logo ?? null;
}

/** 이미 회사 정보를 알아본 적이 있는지 (못 찾았어도 지금 방법으로 한 번 알아봤으면 true) */
export async function companyChecked(company: string): Promise<boolean> {
  const key = mapKey(company);
  return !!knownHomepage(key) || ((await loadMap())[key]?.v ?? 0) >= LOOKUP_VERSION;
}

// 채용 사이트의 회사 로고 그림이 있는 곳 (그 밖의 주소는 받지 않는다)
const LOGO_HOSTS = /^(imgs\.jobkorea\.co\.kr|static\.wanted\.co\.kr|pds\.saramin\.co\.kr|clogo\.saramin\.co\.kr)$/;
function siteLogoUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && LOGO_HOSTS.test(u.hostname) && !u.port && !u.username ? u.toString() : null;
  } catch {
    return null;
  }
}

/** 기업 규모: 회사 소개 페이지에서 알아낸 값, 없으면 이름으로 짐작 */
export async function companySizeOf(company: string): Promise<CompanySize | null> {
  return (await loadMap())[mapKey(company)]?.size ?? sizeHint(company);
}

/** 홈페이지 주소를 https origin으로 맞춘다. 막힌 주소(내부 IP, 다른 포트 등)면 null */
export function homepageOrigin(homepage: string): string | null {
  try {
    const u = new URL(homepage);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    // http로 적혀 있어도 https로만 가져온다
    return checkUrl(`https://${u.hostname}`).origin;
  } catch (e) {
    if (e instanceof BlockedUrlError || e instanceof TypeError) return null;
    throw e;
  }
}

const MAX_COMPANIES = 20_000;

/** 회사 정보(홈페이지, 규모)를 알게 되면 기억한다. 못 찾은 것도 알아봤다고 남긴다 */
export async function learnCompany(company: string, info: { homepage?: string | null; logo?: string | null; size?: CompanySize | null; employees?: number | null }) {
  if (!company) return;
  const m = await loadMap();
  const key = mapKey(company);
  if (!key) return;
  if (!m[key] && Object.keys(m).length >= MAX_COMPANIES) return;
  let homepage = m[key]?.homepage ?? null;
  if (info.homepage) homepage = homepageOrigin(info.homepage) ?? homepage;
  const logo = siteLogoUrl(info.logo) ?? m[key]?.logo ?? null;
  m[key] = { homepage, logo, size: info.size ?? m[key]?.size ?? null, employees: info.employees ?? m[key]?.employees ?? null, v: LOOKUP_VERSION, at: new Date().toISOString() };
  await writeFileAtomic(MAP, JSON.stringify(m));
}

/** 원문 읽기 서버가 채용 사이트에서 찾은 회사 홈페이지를 기억한다 (AI 조사 출처는 넣지 않는다) */
export async function learnHomepage(company: string, homepage: string | null | undefined) {
  if (!company || !homepage) return;
  if ((await homepageFor(company)) === homepageOrigin(homepage)) return;
  await learnCompany(company, { homepage });
}

// ───────── 로고 그림 ─────────

interface Logo {
  type: string;
  data: Buffer;
}
const memo = new Map<string, { at: number; logo: Logo | null }>();
const fileOf = (homepage: string) => join(DIR, createHash('sha1').update(homepage).digest('hex').slice(0, 16));

/** 저장해 둔 로고가 차지할 수 있는 크기 (LOGO_CACHE_MB, 기본 100MB) */
const logoCacheBytes = () => Math.max(1, Number(process.env.LOGO_CACHE_MB) || 100) * 1024 * 1024;
/**
 * 30일이 지난 로고는 다시 받으니 지운다. 그림과 설명 파일(.json)은 함께 지우고, 회사 목록(homepages.json)은 남긴다
 */
export const sweepLogoCache = (now = Date.now(), dir = DIR) =>
  sweepDir(dir, { maxAgeMs: 30 * 86400_000, maxBytes: logoCacheBytes(), keep: (n) => n === 'homepages.json', group: (n) => n.replace(/\.json$/, '') }, now);
const maybeSweep = lazySweeper(() => sweepLogoCache());

async function get(url: string, accept: string, maxBytes: number): Promise<{ type: string; body: Buffer; finalUrl: string } | null> {
  try {
    const res = await safeFetch(url, { accept, maxBytes, userAgent: UA, timeoutMs: 8000 });
    if (res.status < 200 || res.status >= 300) return null;
    return res;
  } catch {
    // 막힌 주소, 너무 큰 응답, 연결 실패 모두 "없음"으로 본다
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

/** 그림 하나를 받아 로고로 쓸 수 있으면 { 로고, 가로 크기 } */
async function tryIcon(url: string): Promise<{ logo: Logo; width: number } | null> {
  const img = await get(url, 'image/*', 400_000);
  if (!img || !img.body.length) return null;
  const isSvg = /svg/.test(img.type) || url.endsWith('.svg');
  const type = isSvg ? 'image/svg+xml' : /^image\//.test(img.type) ? img.type.split(';')[0] : url.endsWith('.ico') ? 'image/x-icon' : '';
  if (!type) return null;
  // 크기를 모르는 그림(JPEG 등)은 충분히 큰 것으로 본다
  const width = isSvg ? 999 : (iconWidth(type, img.body) ?? 999);
  return { logo: { type, data: img.body }, width };
}

/** 채용 사이트의 회사 로고: 둘레 여백을 잘라 내고 흰 바탕 정사각형에 가운데로 맞춘다 */
async function squareSiteLogo(url: string): Promise<Logo | null> {
  // 잡코리아는 줄인 그림(_whitebg/200X80) 대신 원본을 먼저 받는다. 옛 로고는 원본이 없어 줄인 그림을 쓴다
  const original = url.replace(/\/_whitebg\/\d+X\d+\//, '/');
  const img = (original !== url ? await get(original, 'image/*', 1_000_000) : null) ?? (await get(url, 'image/*', 1_000_000));
  if (!img?.body.length) return null;
  try {
    const trimmed = await sharp(img.body, { animated: false }).flatten({ background: '#ffffff' }).trim({ background: '#ffffff', threshold: 24 }).toBuffer({ resolveWithObject: true });
    const { width, height } = trimmed.info;
    // 잘라 내고 남은 게 너무 작으면 (빈 그림) 쓰지 않는다
    if (width < 24 || height < 12) return null;
    const side = Math.max(width, height);
    const data = await sharp(trimmed.data)
      .extend({ top: Math.floor((side - height) / 2), bottom: Math.ceil((side - height) / 2), left: Math.floor((side - width) / 2), right: Math.ceil((side - width) / 2), background: '#ffffff' })
      .resize(256, 256, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    return { type: 'image/png', data };
  } catch {
    // 그림이 아니거나 깨진 그림
    return null;
  }
}

/**
 * 홈페이지 아이콘 중 48px 이상을 먼저 찾고, 없으면 채용 사이트의 회사 로고, 아이콘 모음 서비스의 큰 그림,
 * 그래도 없으면 32px 이상 작은 아이콘을 쓴다 (16px은 흐릿해서 쓰지 않는다).
 */
/** kr.kpmg.com → https://www.kpmg.com (co.kr 같은 두 마디 끝은 세 마디까지 남긴다). 이미 그 꼴이면 null */
export function parentHomepage(homepage: string): string | null {
  const labels = new URL(homepage).hostname.replace(/^www\./, '').split('.');
  const keep = /^(co|or|go|ac|ne|re|pe)\.[a-z]{2}$/.test(labels.slice(-2).join('.')) ? 3 : 2;
  return labels.length > keep ? `https://www.${labels.slice(-keep).join('.')}` : null;
}

async function fetchLogo(homepage: string | null, siteLogo: string | null): Promise<Logo | null> {
  if (!homepage) return siteLogo ? squareSiteLogo(siteLogo) : null;
  let page = await get(homepage, 'text/html', 3_000_000);
  // 하위 주소(kr.kpmg.com)의 첫 화면이 없으면 본 회사 주소에서 아이콘을 찾는다
  const parent = page ? null : parentHomepage(homepage);
  if (parent) {
    page = await get(parent, 'text/html', 3_000_000);
    if (page) homepage = parent;
  }
  const base = page?.finalUrl || homepage;
  const candidates = page ? iconCandidates(page.body.toString('utf8'), base) : [new URL('/apple-touch-icon.png', homepage).toString(), new URL('/favicon.ico', homepage).toString()];
  let small: Logo | null = null;
  for (const url of [...new Set(candidates)].filter((u) => u !== base && u !== homepage).slice(0, 6)) {
    const got = await tryIcon(url);
    if (!got) continue;
    if (got.width >= 48) return got.logo;
    if (got.width >= 32 && !small) small = got.logo;
  }
  const fromSite = siteLogo ? await squareSiteLogo(siteLogo) : null;
  if (fromSite) return fromSite;
  // 회사 도메인만 보내 큰 아이콘을 받아 본다
  const domain = new URL(homepage).hostname.replace(/^www\./, '');
  const big = await tryIcon(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`);
  if (big && big.width >= 48) return big.logo;
  return small;
}

/** 회사 로고. 없으면 null (화면은 첫 글자로) */
export async function logoFor(company: string): Promise<Logo | null> {
  maybeSweep();
  const stored = await homepageFor(company);
  // 예전에 기억한 http 주소나 막힌 주소는 여기서 다시 거른다
  const homepage = stored ? homepageOrigin(stored) : null;
  const siteLogo = siteLogoUrl(await siteLogoFor(company));
  if (!homepage && !siteLogo) return null;
  const key = `${homepage ?? ''}|${siteLogo ?? ''}`;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < (hit.logo ? 7 : 1) * 86400_000) return hit.logo;
  const file = fileOf(key);
  try {
    const meta = JSON.parse(await readFile(`${file}.json`, 'utf8')) as { type: string | null; at: number };
    if (Date.now() - meta.at < (meta.type ? 30 : 1) * 86400_000) {
      const logo = meta.type ? { type: meta.type, data: await readFile(file) } : null;
      memo.set(key, { at: Date.now(), logo });
      return logo;
    }
  } catch {
    /* 아직 없음 */
  }
  const logo = await fetchLogo(homepage, siteLogo);
  if (logo) await writeFileAtomic(file, logo.data);
  await writeFileAtomic(`${file}.json`, JSON.stringify({ type: logo?.type ?? null, at: Date.now() }));
  memo.set(key, { at: Date.now(), logo });
  return logo;
}
