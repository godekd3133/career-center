import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import type { DartCorp, NpsSite } from './match.ts';
import { noteLoadFailure, noteSourceCall, warmTurn } from '../warm/scope.ts';
import { lazySweeper, sweepDir } from '../cacheSweep.ts';

/**
 * 회사 정보를 주는 공공 API 두 곳. 키는 서버에만 둔다 (DATA_GO_KR_KEY, DART_API_KEY).
 * - 국민연금 가입 사업장 내역 (공공데이터포털): 사업장 검색, 가입자 수, 달마다 새로 가입하고 잃은 사람 수
 * - DART (금융감독원 전자공시): 기업 목록, 기업 개요, 주요 재무
 * 둘 다 없는 작은 회사는 원문 읽기 서버가 채용 사이트(잡코리아, 사람인) 회사 소개에서 읽은 기업 정보를 쓴다.
 * 국민연금 검색은 한 번에 7초쯤 걸려서, 받은 답은 모두 서버에 30일 저장해 두고 다시 쓴다.
 * 실패한 호출은 저장하지 않는다 (다음에 다시 묻는다).
 */

const DIR = () => join(process.env.CC_DATA_HOME || join(process.cwd(), '.cache'), 'company');
const TTL = 30 * 24 * 3600_000;
const NPS = 'https://apis.data.go.kr/B552015/NpsBplcInfoInqireServiceV2';
const DART = 'https://opendart.fss.or.kr/api';

const fileOf = (key: string) => join(DIR(), `${createHash('sha1').update(key).digest('hex').slice(0, 24)}.json`);
const pending = new Map<string, Promise<unknown>>();

/** 저장해 둔 회사 정보가 차지할 수 있는 크기 (COMPANY_CACHE_MB, 기본 256MB) */
const cacheBytes = () => Math.max(1, Number(process.env.COMPANY_CACHE_MB) || 256) * 1024 * 1024;
/** 30일이 지난 것은 어차피 다시 받으니 지우고, 그래도 크면 오래된 것부터 지운다 */
export const sweepCompanyCache = (now = Date.now()) => sweepDir(DIR(), { maxAgeMs: TTL, maxBytes: cacheBytes() }, now);
const maybeSweep = lazySweeper(sweepCompanyCache);

/** 파일에 30일 저장해 두고 다시 쓴다. 같은 것을 동시에 물으면 요청 하나를 나눠 쓴다 */
export async function cachedJson<T>(key: string, load: () => Promise<T>, ttl = TTL): Promise<T> {
  maybeSweep();
  const file = fileOf(key);
  const fresh = async (): Promise<{ value: T } | null> => {
    try {
      const hit = JSON.parse(await readFile(file, 'utf8')) as { at: number; value: T };
      if (Date.now() - hit.at < ttl) return { value: hit.value };
    } catch {
      // 없거나 깨졌으면 새로 받는다
    }
    return null;
  };
  let hit = await fresh();
  if (hit) return hit.value;
  // 캐시 데우기면 사용자 요청이 끝나길 기다렸다가 받는다 (그사이 누가 받아 뒀으면 그것을 쓴다)
  if (!pending.has(key)) {
    await warmTurn();
    hit = pending.has(key) ? null : await fresh();
    if (hit) return hit.value;
  }
  const running = pending.get(key);
  if (running) return running as Promise<T>;
  const job = (async () => {
    let value: T;
    try {
      value = await load();
    } catch (err) {
      noteLoadFailure();
      throw err;
    }
    await mkdir(DIR(), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({ at: Date.now(), value }));
    await rename(tmp, file);
    return value;
  })().finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

/** 저장해 둔 것이 아직 쓸 만한지 (파일 정보 한 번만 본다) */
export async function cachedFresh(key: string, ttl = TTL): Promise<boolean> {
  try {
    return Date.now() - (await stat(fileOf(key))).mtimeMs < ttl;
  } catch {
    return false;
  }
}

async function getJson(url: string, timeoutMs: number): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`company source ${res.status}`);
  return res.json();
}

export const npsReady = () => !!process.env.DATA_GO_KR_KEY;
export const dartReady = () => !!process.env.DART_API_KEY;

// ───────── 국민연금 ─────────

/** 사업장 하나와 그 사업장의 달별 자료 번호 (최근 달부터) */
export interface NpsSiteMonths extends NpsSite {
  months: { ym: string; seq: number }[];
}

async function npsPage(op: string, params: Record<string, string | number>): Promise<{ items: any[]; total: number }> {
  const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  noteSourceCall('nps');
  // 공공데이터포털 키는 인코딩해서 그대로 붙인다 (URLSearchParams로 한 번 더 바꾸지 않게)
  const j = await getJson(`${NPS}/${op}?serviceKey=${encodeURIComponent(process.env.DATA_GO_KR_KEY ?? '')}&${q}&dataType=json`, 25_000);
  const header = j?.response?.header;
  if (header?.resultCode !== '00') throw new Error(`nps ${header?.resultCode ?? 'no header'}`);
  const item = j.response.body?.items?.item;
  return { items: item ? [item].flat() : [], total: Number(j.response.body?.totalCount) || 0 };
}
const nps = async (op: string, params: Record<string, string | number>) => (await npsPage(op, params)).items;

/** 한 쪽에 100줄까지만 와서, 이름이 흔하면 나머지 쪽도 함께 받는다 (사업장이 달마다 한 줄씩이라 1000줄이면 80곳쯤) */
const PAGE = 100;
const MAX_PAGES = 10;
async function npsSearchRows(params: Record<string, string>): Promise<any[]> {
  const first = await npsPage('getBassInfoSearchV2', { ...params, numOfRows: PAGE, pageNo: 1 });
  const pages = Math.min(MAX_PAGES, Math.ceil(first.total / PAGE));
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => nps('getBassInfoSearchV2', { ...params, numOfRows: PAGE, pageNo: i + 2 })));
  // 쪽마다 순서가 섞여 오기도 해서 같은 줄은 한 번만
  const seen = new Set<number>();
  return [first.items, ...rest].flat().filter((r) => !seen.has(Number(r.seq)) && !!seen.add(Number(r.seq)));
}

/** 사업장 검색 결과를 저장해 두는 이름 */
export const npsSearchKey = (name: string) => `nps:search:${name}`;
/** 이름이 들어간 사업장 검색. 달마다 한 줄씩 나와서 사업장별로 묶는다 */
export async function searchNps(name: string): Promise<NpsSiteMonths[]> {
  return groupSites(await cachedJson(npsSearchKey(name), () => npsSearchRows({ wkplNm: name })));
}

/**
 * 같은 사업자의 사업장만: 이름 일부와 사업자번호 앞 6자리를 함께 물으면 0.1초 만에 그 사업자 줄만 온다.
 * 이름만으로 찾으면 공사 현장 줄까지 수백 줄이 섞여 와서 최근 달이 빠지기도 해서, 고른 사업장의 달을 이걸로 다시 채운다.
 */
export async function npsBusinessSites(term: string, bzowrPrefix: string): Promise<NpsSiteMonths[]> {
  const rows = await cachedJson(`nps:business:${term}:${bzowrPrefix}`, () => npsSearchRows({ wkplNm: term, bzowrRgstNo: bzowrPrefix }));
  return groupSites(rows).filter((s) => s.bzowrRgstNo.startsWith(bzowrPrefix));
}

const siteKey = (s: Pick<NpsSite, 'wkplNm' | 'address'>) => `${s.wkplNm}|${s.address}`;
const byNewest = (a: { ym: string }, b: { ym: string }) => b.ym.localeCompare(a.ym);
/**
 * 고른 사업장에 같은 사업자의 줄을 합친다.
 * - 이름과 주소가 같은 줄이면 빠진 달을 채운다.
 * - 이 사업장 자료가 끊긴 뒤에 시작한 사업장이 하나뿐이면, 이름이나 주소를 바꾼 같은 회사로 보고 이어 붙인다 (예: 엔씨소프트(주) → 주식회사 엔씨).
 */
export function mergeBusinessMonths(site: NpsSiteMonths, group: NpsSiteMonths[]): NpsSiteMonths {
  const byYm = new Map([...site.months, ...group.filter((g) => siteKey(g) === siteKey(site)).flatMap((g) => g.months)].map((m) => [m.ym, m]));
  const months = [...byYm.values()].sort(byNewest);
  const own: NpsSiteMonths = { ...site, months, seq: months[0].seq, dataCrtYm: months[0].ym };
  const after = group.filter((g) => siteKey(g) !== siteKey(site) && g.months.every((m) => m.ym > own.dataCrtYm));
  if (after.length !== 1) return own;
  return { ...after[0], months: [...after[0].months, ...own.months].sort(byNewest) };
}

function groupSites(rows: any[]): NpsSiteMonths[] {
  const sites = new Map<string, NpsSiteMonths>();
  for (const r of rows) {
    const key = [r.wkplNm, r.bzowrRgstNo, r.ldongAddrMgplDgCd, r.ldongAddrMgplSgguCd, r.wkplRoadNmDtlAddr].join('|');
    const ym = String(r.dataCrtYm ?? '');
    const seq = Number(r.seq);
    const site = sites.get(key);
    if (!site) {
      sites.set(key, { seq, wkplNm: String(r.wkplNm ?? ''), bzowrRgstNo: String(r.bzowrRgstNo ?? ''), dataCrtYm: ym, address: String(r.wkplRoadNmDtlAddr ?? ''), wkplStylDvcd: String(r.wkplStylDvcd ?? ''), months: [{ ym, seq }] });
      continue;
    }
    site.months.push({ ym, seq });
    if (ym > site.dataCrtYm) Object.assign(site, { seq, dataCrtYm: ym });
  }
  for (const s of sites.values()) s.months.sort((a, b) => b.ym.localeCompare(a.ym));
  return [...sites.values()];
}

/** 사업장 고르는 화면에서 쓰는 이름표: 사업장이 바뀌어도 같게 */
export const npsId = (s: NpsSite) => `nps:${createHash('sha1').update([s.wkplNm, s.bzowrRgstNo, s.address].join('|')).digest('hex').slice(0, 12)}`;

export interface NpsDetail {
  employees: number;
  industry: string | null;
  joinedAt: string | null;
}
export async function npsDetail(seq: number): Promise<NpsDetail | null> {
  const [d] = await cachedJson(`nps:detail:${seq}`, () => nps('getDetailInfoSearchV2', { seq }));
  if (!d) return null;
  return { employees: Number(d.jnngpCnt) || 0, industry: d.vldtVlKrnNm ? String(d.vldtVlKrnNm) : null, joinedAt: /^\d{8}$/.test(String(d.adptDt)) ? String(d.adptDt) : null };
}
/** 그 달에 새로 가입한 사람(입사)과 자격을 잃은 사람(퇴사) */
export async function npsMonth(seq: number): Promise<{ hires: number; leaves: number } | null> {
  const [m] = await cachedJson(`nps:period:${seq}`, () => nps('getPdAcctoSttusInfoSearchV2', { seq }));
  if (!m) return null;
  return { hires: Number(m.nwAcqzrCnt) || 0, leaves: Number(m.lssJnngpCnt) || 0 };
}

// ───────── DART ─────────

/** zip에서 첫 파일 하나를 꺼낸다 (DART 기업 목록은 CORPCODE.xml 하나만 들어 있다) */
export function unzipFirst(zip: Buffer): Buffer {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('zip: no end record');
  const cd = zip.readUInt32LE(eocd + 16);
  if (zip.readUInt32LE(cd) !== 0x02014b50) throw new Error('zip: bad central directory');
  const method = zip.readUInt16LE(cd + 10);
  const size = zip.readUInt32LE(cd + 20);
  const local = zip.readUInt32LE(cd + 42);
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const data = zip.subarray(start, start + size);
  if (method === 0) return Buffer.from(data);
  if (method === 8) return inflateRawSync(data);
  throw new Error(`zip: method ${method}`);
}

const tag = (block: string, name: string) => (block.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1] ?? '').trim();
const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");

export function parseCorpCodes(xml: string): DartCorp[] {
  const out: DartCorp[] = [];
  for (const m of xml.matchAll(/<list>([\s\S]*?)<\/list>/g)) {
    const corpCode = tag(m[1], 'corp_code');
    const corpName = unescape(tag(m[1], 'corp_name'));
    if (corpCode && corpName) out.push({ corpCode, corpName, stockCode: tag(m[1], 'stock_code') });
  }
  return out;
}

let corpList: { at: number; list: Promise<DartCorp[]> } | null = null;
/** DART 전체 기업 목록 (서버에 30일 저장, 띄워 둔 동안은 메모리에) */
export function dartCorps(): Promise<DartCorp[]> {
  if (corpList && Date.now() - corpList.at < TTL) return corpList.list;
  const list = cachedJson('dart:corpCode', async () => {
    noteSourceCall('dart');
    const res = await fetch(`${DART}/corpCode.xml?crtfc_key=${encodeURIComponent(process.env.DART_API_KEY ?? '')}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`dart corpCode ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    // 키가 틀리면 zip 대신 오류 내용이 온다
    if (buf.readUInt32LE(0) !== 0x04034b50) throw new Error('dart corpCode: not a zip');
    const list = parseCorpCodes(unzipFirst(buf).toString('utf8'));
    if (list.length < 1000) throw new Error('dart corpCode: too short');
    return list;
  });
  corpList = { at: Date.now(), list };
  list.catch(() => (corpList = null));
  return list;
}

async function dart(op: string, params: Record<string, string>): Promise<any | null> {
  const q = new URLSearchParams({ crtfc_key: process.env.DART_API_KEY ?? '', ...params });
  noteSourceCall('dart');
  const j = await getJson(`${DART}/${op}?${q}`, 20_000);
  // 013: 자료 없음. 그 밖의 코드는 키나 한도 문제라 저장하지 않게 던진다
  if (j?.status === '013') return null;
  if (j?.status !== '000') throw new Error(`dart ${op} ${j?.status}`);
  return j;
}

export interface DartOverview {
  name: string;
  ceo: string | null;
  founded: string | null;
  homepage: string | null;
  address: string | null;
  bizrNo: string | null;
  /** Y 유가증권, K 코스닥, N 코넥스, E 기타 */
  corpCls: string | null;
}
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
/** DART 홈페이지 칸은 www.example.com 처럼 적힌 것이 많다. http(s) 주소만 남긴다 */
export function homepageUrl(v: unknown): string | null {
  const raw = blankToNull(v);
  if (!raw) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.toString() : null;
  } catch {
    return null;
  }
}
export async function dartOverview(corpCode: string): Promise<DartOverview | null> {
  const j = await cachedJson(`dart:company:${corpCode}`, () => dart('company.json', { corp_code: corpCode }));
  if (!j) return null;
  return {
    name: String(j.corp_name ?? ''),
    ceo: blankToNull(j.ceo_nm),
    founded: /^\d{8}$/.test(String(j.est_dt)) ? String(j.est_dt) : null,
    homepage: homepageUrl(j.hm_url),
    address: blankToNull(j.adres),
    bizrNo: blankToNull(j.bizr_no),
    corpCls: blankToNull(j.corp_cls),
  };
}

export interface FinanceYear {
  year: number;
  revenue: number | null;
  operatingProfit: number | null;
  netIncome: number | null;
}
const amount = (v: unknown): number | null => {
  const s = String(v ?? '').replace(/,/g, '').trim();
  return /^-?\d+$/.test(s) ? Number(s) : null;
};
/** 사업보고서의 주요 재무 (연결이 있으면 연결, 없으면 개별). 한 번에 3년치가 온다 */
export function parseFinance(list: any[], year: number): FinanceYear[] {
  const div = list.some((r) => r.fs_div === 'CFS') ? 'CFS' : 'OFS';
  const rows = list.filter((r) => r.fs_div === div && r.sj_div === 'IS');
  const find = (test: (n: string) => boolean) => rows.find((r) => test(String(r.account_nm).replace(/\s/g, '')));
  const revenue = find((n) => /^(매출액|수익\(매출액\)|영업수익|매출)$/.test(n));
  const operating = find((n) => n.startsWith('영업이익'));
  const net = find((n) => n.startsWith('당기순이익'));
  const cols = ['thstrm_amount', 'frmtrm_amount', 'bfefrmtrm_amount'];
  return cols
    .map((c, i) => ({ year: year - i, revenue: amount(revenue?.[c]), operatingProfit: amount(operating?.[c]), netIncome: amount(net?.[c]) }))
    .filter((y) => y.revenue !== null || y.operatingProfit !== null || y.netIncome !== null);
}
export async function dartFinance(corpCode: string, now = new Date()): Promise<FinanceYear[]> {
  // 사업보고서는 이듬해 3월쯤 나와서, 지난해 것이 없으면 그 전해 것을 본다
  for (const year of [now.getFullYear() - 1, now.getFullYear() - 2]) {
    const j = await cachedJson(`dart:fin:${corpCode}:${year}`, () => dart('fnlttSinglAcnt.json', { corp_code: corpCode, bsns_year: String(year), reprt_code: '11011' }));
    const list = j?.list;
    if (Array.isArray(list) && list.length) return parseFinance(list, year);
  }
  return [];
}

// ───────── 채용 사이트 회사 소개 (원문 읽기 서버) ─────────

export interface SiteFacts {
  site: 'jobkorea' | 'saramin';
  industry: string | null;
  ceo: string | null;
  founded: string | null;
  address: string | null;
  business: string | null;
  revenue: string | null;
  employees: number | null;
}
export const siteReady = () => !!process.env.READER_ORIGIN;
/** 채용 사이트 회사 소개를 저장해 두는 이름 */
export const siteFactsKey = (name: string) => `site:company:v2:${name}`;

/**
 * 회사 이름으로 잡코리아, 사람인 회사 소개를 찾아 읽은 기업 정보 (사이트마다 따로, 이름만 같은 다른 회사일 수 있다).
 * homepage는 원문 읽기 서버가 찾은 홈페이지.
 */
export async function siteFacts(name: string): Promise<{ homepage: string | null; sets: SiteFacts[] }> {
  return cachedJson(siteFactsKey(name), async () => {
    noteSourceCall('reader');
    const res = await fetch(`${process.env.READER_ORIGIN}/v1/company?name=${encodeURIComponent(name.slice(0, 80))}`, {
      headers: process.env.READER_TOKEN ? { Authorization: `Bearer ${process.env.READER_TOKEN}` } : {},
      signal: AbortSignal.timeout(90_000),
    });
    // 이름이 이상하거나 읽을 수 없는 경우(4xx)는 없는 것으로 기억하고, 서버 문제(5xx)는 다음에 다시 묻는다
    if (res.status >= 400 && res.status < 500) return { homepage: null, sets: [] };
    if (!res.ok) throw new Error(`reader company ${res.status}`);
    const j = (await res.json()) as { homepage?: string | null; factSets?: { site?: string; facts?: Record<string, unknown>; employees?: unknown }[] };
    const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
    const sets = (Array.isArray(j.factSets) ? j.factSets : []).slice(0, 4).flatMap((x): SiteFacts[] => {
      const f = x.facts ?? {};
      if (x.site !== 'jobkorea' && x.site !== 'saramin') return [];
      return [{
        site: x.site,
        industry: text(f.industry, 80),
        ceo: text(f.ceo, 30),
        founded: typeof f.founded === 'string' && /^\d{8}$/.test(f.founded) ? f.founded : null,
        address: text(f.address, 120),
        business: text(f.business, 200),
        revenue: text(f.revenue, 30),
        employees: typeof x.employees === 'number' && x.employees >= 0 ? x.employees : null,
      }];
    });
    return { homepage: homepageUrl(j.homepage), sets };
  });
}
