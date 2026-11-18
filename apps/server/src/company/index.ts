import { cleanName, hangulReading, headOffice, inPostingArea, renamedTo, matchDart, matchNps, sameBusiness, searchTerm, type DartCorp, type Match } from './match.ts';
import { cachedFresh, dartCorps, dartFinance, dartOverview, dartReady, mergeBusinessMonths, npsBusinessSites, npsDetail, npsId, npsMonth, npsReady, npsSearchKey, searchNps, siteFacts, siteFactsKey, siteReady, type DartOverview, type FinanceYear, type NpsSiteMonths } from './sources.ts';

/**
 * 공고 회사 이름으로 회사 정보를 모은다.
 * - 국민연금: 직원 수(가입자 수), 최근 12개월 입사와 퇴사, 업종, 주소
 * - DART: 대표자, 설립일, 홈페이지, 상장 여부, 매출과 이익 (있는 회사만)
 * - 둘 다 없으면 채용 사이트 회사 소개: 업종, 대표자, 설립일, 주소, 사업 내용, 매출액
 * 이름이 맞는 곳이 여러 곳이면 후보를 돌려주고, 사용자가 고른 것(pick)으로 다시 묻는다.
 * 매칭 규칙은 ./match.ts 에 있다.
 */

export interface CompanyInfo {
  name: string;
  employees: number | null;
  /** 자료가 만들어진 달 (YYYY-MM) */
  asOf: string | null;
  hires12: number | null;
  leaves12: number | null;
  /** 최근 달부터 거꾸로 */
  months: { ym: string; employees: number | null; hires: number; leaves: number }[];
  industry: string | null;
  address: string | null;
  ceo: string | null;
  founded: string | null;
  homepage: string | null;
  listed: string | null;
  finance: FinanceYear[];
  /** 사업 내용 (채용 사이트 회사 소개) */
  business: string | null;
  /** 채용 사이트에 적힌 매출액 그대로 ("165억 9천만원"). 전자공시 재무가 없을 때만 */
  revenueText: string | null;
  sources: ('nps' | 'dart' | 'site')[];
}
export interface CompanyCandidate {
  id: string;
  name: string;
  address: string | null;
  employees: number | null;
}
/** many: 후보는 직원이 많은 곳부터 최대 MAX_CANDIDATES곳, total은 이름이 맞은 전체 수 */
export type CompanyLookup = { status: 'found'; info: CompanyInfo } | { status: 'many'; candidates: CompanyCandidate[]; total: number } | { status: 'none' };

const MAX_CANDIDATES = 30;
const LISTED: Record<string, string> = { Y: '유가증권시장 상장', K: '코스닥 상장', N: '코넥스 상장' };
const ym = (s: string) => (/^\d{6}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4)}` : null);

/** 한쪽이 실패해도 다른 쪽은 보여 준다 */
const safely = async <T>(job: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await job();
  } catch (err) {
    console.warn('[company]', (err as Error).message);
    return fallback;
  }
};

async function npsFacts(site: NpsSiteMonths) {
  const recent = site.months.slice(0, 12);
  const [months, detail] = await Promise.all([
    Promise.all(recent.map(async (m) => ({ ym: ym(m.ym) ?? m.ym, flow: await safely(() => npsMonth(m.seq), null), detail: await safely(() => npsDetail(m.seq), null) }))),
    safely(() => npsDetail(site.seq), null),
  ]);
  const flows = months.filter((m) => m.flow);
  return {
    employees: detail?.employees ?? null,
    asOf: ym(site.dataCrtYm),
    industry: detail?.industry ?? null,
    hires12: flows.length ? flows.reduce((n, m) => n + m.flow!.hires, 0) : null,
    leaves12: flows.length ? flows.reduce((n, m) => n + m.flow!.leaves, 0) : null,
    months: months.map((m) => ({ ym: m.ym, employees: m.detail?.employees ?? null, hires: m.flow?.hires ?? 0, leaves: m.flow?.leaves ?? 0 })),
  };
}

async function dartFacts(corp: DartCorp, overview?: DartOverview | null) {
  const [o, finance] = await Promise.all([overview === undefined ? safely(() => dartOverview(corp.corpCode), null) : overview, safely(() => dartFinance(corp.corpCode), [])]);
  return { overview: o, finance };
}

/** 이름이 같은 DART 기업이 여러 곳이면, 국민연금 사업장의 사업자번호 앞자리로 하나를 고른다 */
async function linkDart(dart: Match<DartCorp>, site: NpsSiteMonths | null): Promise<{ corp: DartCorp; overview: DartOverview | null } | null> {
  if (dart.kind === 'none') return null;
  if (dart.kind === 'one') {
    const overview = await safely(() => dartOverview(dart.item.corpCode), null);
    // 국민연금 쪽과 사업자번호가 다르면 이름만 같은 다른 회사다
    if (site && sameBusiness(overview?.bizrNo, site.bzowrRgstNo) === false) return null;
    return { corp: dart.item, overview };
  }
  if (!site) return null;
  const looked = await Promise.all(dart.items.slice(0, MAX_CANDIDATES).map(async (corp) => ({ corp, overview: await safely(() => dartOverview(corp.corpCode), null) })));
  const same = looked.filter((l) => sameBusiness(l.overview?.bizrNo, site.bzowrRgstNo));
  return same.length === 1 ? same[0] : null;
}

/** 국민연금 사업장 하나에 맞는 것: DART에서 고른 회사의 사업자번호와 앞자리가 같은 곳 */
function linkNps(nps: Match<NpsSiteMonths>, overview: DartOverview | null): NpsSiteMonths | null {
  if (nps.kind === 'none') return null;
  const list = nps.kind === 'one' ? [nps.item] : nps.items;
  const same = list.filter((s) => sameBusiness(overview?.bizrNo, s.bzowrRgstNo));
  if (same.length === 1) return same[0];
  return nps.kind === 'one' && sameBusiness(overview?.bizrNo, nps.item.bzowrRgstNo) !== false ? nps.item : null;
}

const bzowrPrefix = (masked: string) => masked.replace(/\D.*$/, '').slice(0, 6);
/** 같은 사업자 줄을 물을 때 넣는 이름 앞 두 글자 (이름을 바꿔도 앞부분은 남는 일이 많다) */
const shortTerm = (name: string) => [...searchTerm(name).replace(/\s/g, '')].slice(0, 2).join('');

/** 고른 사업장의 달을 같은 사업자 줄로 다시 채운다 (이름 검색에서 빠진 달, 이름을 바꾼 뒤의 달) */
async function completeSite(site: NpsSiteMonths): Promise<NpsSiteMonths> {
  const prefix = bzowrPrefix(site.bzowrRgstNo);
  const term = shortTerm(site.wkplNm);
  if (prefix.length < 6 || term.length < 2) return site;
  const group = await safely(() => npsBusinessSites(term, prefix), []);
  return group.length ? mergeBusinessMonths(site, group) : site;
}

/** DART에는 있는데 국민연금 이름 검색으로 못 찾은 회사: DART 사업자번호로 사업장을 찾는다 (사업장이 하나로 가려질 때만) */
async function siteByBizrNo(overview: DartOverview | null): Promise<NpsSiteMonths | null> {
  const prefix = (overview?.bizrNo ?? '').replace(/\D/g, '').slice(0, 6);
  const term = shortTerm(overview?.name ?? '');
  if (!npsReady() || prefix.length < 6 || term.length < 2) return null;
  const group = (await safely(() => npsBusinessSites(term, prefix), [])).filter((s) => sameBusiness(overview?.bizrNo, s.bzowrRgstNo));
  const newest = group.reduce((m, s) => (s.dataCrtYm > m ? s.dataCrtYm : m), '');
  const current = group.filter((s) => s.dataCrtYm === newest);
  return current.length === 1 ? mergeBusinessMonths(current[0], group) : null;
}

/** 국민연금에서 찾기. 이름 그대로 없으면 영문 약자를 한글로 읽은 이름으로 한 번 더 찾는다 */
async function findNps(name: string, location: string): Promise<Match<NpsSiteMonths>> {
  if (!npsReady()) return { kind: 'none' };
  const sites = await safely(() => searchNps(searchTerm(name) || name), []);
  const found = matchNps(name, sites, location);
  const read = found.kind === 'none' ? hangulReading(name) : null;
  if (!read) return found;
  return matchNps(read, await safely(() => searchNps(searchTerm(read) || read), []), location);
}

export interface LookupOptions {
  /**
   * 미리 데우기용: 국민연금에 이름이 같은 사업장이 여러 곳이고 지역과 사업자번호로도 하나로 안 가려지면,
   * 사업장마다 직원 수를 묻지 않고 후보 목록(검색 결과)만 저장해 둔다
   */
  candidatesOnly?: boolean;
}

/** location은 공고의 근무 지역. 이름이 같은 회사가 여러 곳일 때 좁히는 데 쓴다 */
export async function lookupCompany(name: string, pick?: string, location = '', opts: LookupOptions = {}): Promise<CompanyLookup> {
  // 잘려 온 괄호를 떼고, 옛 이름이 남은 회사는 지금 이름으로 찾는다
  const clean = cleanName(name);
  const found = await lookupOnce(renamedTo(clean) ?? clean, pick, location, opts);
  // 지점 이름으로 못 찾으면 본사 이름으로
  const head = found.status === 'none' ? headOffice(clean) : null;
  return head ? lookupOnce(head, pick, location, opts) : found;
}

/** 최근(30일)에 누가 이 회사를 찾아본 적이 있는지: 첫 단계 검색 결과가 저장돼 있으면 (파일 하나만 본다) */
export async function companyLooked(name: string): Promise<boolean> {
  const clean = cleanName(name);
  const n = renamedTo(clean) ?? clean;
  if (npsReady()) return cachedFresh(npsSearchKey(searchTerm(n) || n));
  if (siteReady()) return cachedFresh(siteFactsKey(n));
  return false;
}

async function lookupOnce(name: string, pick: string | undefined, location: string, opts: LookupOptions = {}): Promise<CompanyLookup> {
  if (pick?.startsWith('site:')) return fromSite(name, location, pick);
  const [nps, corps] = await Promise.all([findNps(name, location), dartReady() ? safely(() => dartCorps(), []) : []]);
  const dart = matchDart(name, corps);

  let site: NpsSiteMonths | null = null;
  let linked: { corp: DartCorp; overview: DartOverview | null } | null = null;
  if (pick?.startsWith('nps:')) {
    const list = nps.kind === 'one' ? [nps.item] : nps.kind === 'many' ? nps.items : [];
    site = list.find((s) => npsId(s) === pick) ?? null;
    if (site) linked = await linkDart(dart, site);
  } else if (pick?.startsWith('dart:')) {
    const list = dart.kind === 'one' ? [dart.item] : dart.kind === 'many' ? dart.items : [];
    const corp = list.find((c) => `dart:${c.corpCode}` === pick);
    if (corp) {
      linked = { corp, overview: await safely(() => dartOverview(corp.corpCode), null) };
      site = linkNps(nps, linked.overview);
    }
  }

  if (!site && !linked) {
    if (nps.kind === 'one') {
      site = nps.item;
      linked = await linkDart(dart, site);
    } else if (nps.kind === 'many') {
      // 국민연금에 여러 곳이면, DART에서 하나로 맞는 회사가 있고 사업자번호로 한 곳이 가려지면 그곳
      const one = dart.kind === 'one' ? await linkDart(dart, null) : null;
      const byDart = one ? linkNps(nps, one.overview) : null;
      if (one && byDart && sameBusiness(one.overview?.bizrNo, byDart.bzowrRgstNo)) {
        site = byDart;
        linked = one;
      } else if (opts.candidatesOnly) {
        return { status: 'many', candidates: nps.items.slice(0, MAX_CANDIDATES).map((s) => ({ id: npsId(s), name: s.wkplNm, address: s.address || null, employees: null })), total: nps.items.length };
      } else {
        // 직원 수를 알아야 고르기 쉬워서 모두 묻고(사업장마다 0.4초쯤, 30일 저장) 많은 곳부터 보여 준다
        const details = await Promise.all(nps.items.slice(0, 60).map((s) => safely(() => npsDetail(s.seq), null)));
        const candidates = nps.items
          .slice(0, 60)
          .map((s, i) => ({ id: npsId(s), name: s.wkplNm, address: s.address || null, employees: details[i]?.employees ?? null }))
          .sort((a, b) => (b.employees ?? -1) - (a.employees ?? -1))
          .slice(0, MAX_CANDIDATES);
        return { status: 'many', candidates, total: nps.items.length };
      }
    } else if (dart.kind === 'one') {
      linked = await linkDart(dart, null);
    } else if (dart.kind === 'many') {
      const shown = dart.items.slice(0, MAX_CANDIDATES);
      const total = dart.items.length;
      const overviews = await Promise.all(shown.map((c) => safely(() => dartOverview(c.corpCode), null)));
      const alive = shown.map((c, i) => ({ c, o: overviews[i] })).filter((x) => x.o);
      if (alive.length === 1) linked = { corp: alive[0].c, overview: alive[0].o };
      else if (alive.length > 1) return { status: 'many', total: Math.max(total - (shown.length - alive.length), alive.length), candidates: alive.map(({ c, o }) => ({ id: `dart:${c.corpCode}`, name: o!.name || c.corpName, address: o!.address, employees: null })) };
    }
  }
  if (!site && !linked) return fromSite(name, location);
  if (site) site = await completeSite(site);
  else if (linked) site = await siteByBizrNo(linked.overview);

  const [n, d] = await Promise.all([site ? npsFacts(site) : null, linked ? dartFacts(linked.corp, linked.overview) : null]);
  const o = d?.overview ?? null;
  const info: CompanyInfo = {
    name: o?.name || site?.wkplNm || linked?.corp.corpName || name,
    employees: n?.employees ?? null,
    asOf: n?.asOf ?? null,
    hires12: n?.hires12 ?? null,
    leaves12: n?.leaves12 ?? null,
    months: n?.months ?? [],
    industry: n?.industry ?? null,
    address: o?.address ?? (site?.address || null),
    ceo: o?.ceo ?? null,
    founded: o?.founded ?? null,
    homepage: o?.homepage ?? null,
    listed: (o?.corpCls && LISTED[o.corpCls]) || null,
    finance: d?.finance ?? [],
    business: null,
    revenueText: null,
    sources: [...(site ? (['nps'] as const) : []), ...(linked ? (['dart'] as const) : [])],
  };
  // 보여 줄 것이 하나도 없으면 없는 것과 같다
  const empty = info.employees === null && !info.ceo && !info.founded && !info.finance.length && !info.industry;
  return empty ? { status: 'none' } : { status: 'found', info };
}

/**
 * 국민연금과 전자공시에 없는 회사: 채용 사이트 회사 소개에 적힌 것.
 * 사이트마다 이름만 같은 다른 회사일 수 있어서, 공고 지역에 있는 것(주소를 모르면 그것)을 먼저 쓴다.
 * 주소가 모두 다른 시도면 고르지 않고 후보로 보여 준다 (근무지와 본사 주소가 다른 회사도 있다).
 */
async function fromSite(name: string, location: string, pick?: string): Promise<CompanyLookup> {
  const got = siteReady() ? await safely(() => siteFacts(name), null) : null;
  const useful = (got?.sets ?? []).filter((f) => f.industry || f.ceo || f.founded || f.business || f.employees !== null);
  const picked = pick ? useful.find((f) => `site:${f.site}` === pick) : undefined;
  const near = useful.filter((f) => inPostingArea(f.address, location) === true);
  const f = picked ?? near[0] ?? useful.find((f) => inPostingArea(f.address, location) === null);
  if (!f) {
    if (!useful.length) return { status: 'none' };
    return { status: 'many', total: useful.length, candidates: useful.map((x) => ({ id: `site:${x.site}`, name, address: x.address, employees: x.employees })) };
  }
  return {
    status: 'found',
    info: {
      name,
      employees: f.employees,
      asOf: null,
      hires12: null,
      leaves12: null,
      months: [],
      industry: f.industry,
      address: f.address,
      ceo: f.ceo,
      founded: f.founded,
      homepage: got?.homepage ?? null,
      listed: null,
      finance: [],
      business: f.business,
      revenueText: f.revenue,
      sources: ['site'],
    },
  };
}
