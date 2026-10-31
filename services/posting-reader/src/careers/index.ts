import type { CareerDetail } from './detail.ts';
import type { CareerJob, CareerSite } from './types.ts';

/** 채용 사이트 묶음. 앱의 기업 규모(대기업, 공공기관, 외국계)와 맞춘다 */
export type SiteGroup = '대기업' | '공공기관' | '외국계' | '스타트업';

/** 읽을 수 있는 채용 사이트 (사이트마다 모듈 하나) */
export const CAREER_SITES: CareerSite[] = [];
const groupOf = new Map<string, SiteGroup>();

export function registerSite(site: CareerSite, group: SiteGroup = '대기업') {
  CAREER_SITES.push(site);
  groupOf.set(site.id, group);
}

const norm = (s: string) => s.replace(/\(주\)|㈜|주식회사|\s/g, '').toLowerCase();

/** 검색어(회사 이름)에 맞는 채용 사이트 */
export function sitesFor(company: string): CareerSite[] {
  const q = norm(company);
  return q ? CAREER_SITES.filter((s) => s.companies.test(q)) : [];
}

const cache = new Map<string, { at: number; jobs: CareerJob[] }>();
const inflight = new Map<string, Promise<CareerJob[]>>();
const TTL = 3 * 3600_000;

/** 사이트 하나의 열린 공고. 3시간 동안 다시 쓰고, 같은 사이트를 동시에 두 번 읽지 않는다. 실패하면 빈 목록을 잠깐(10분) 기억한다 */
function siteJobs(site: CareerSite): Promise<CareerJob[]> {
  const hit = cache.get(site.id);
  if (hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.jobs);
  let p = inflight.get(site.id);
  if (!p) {
    p = site
      .list()
      .then((jobs) => {
        cache.set(site.id, { at: Date.now(), jobs });
        return jobs;
      })
      .catch((e) => {
        console.warn(`careers: ${site.id} 읽기 실패 ${(e as Error).message}`);
        cache.set(site.id, { at: Date.now() - TTL + 10 * 60_000, jobs: hit?.jobs ?? [] });
        return hit?.jobs ?? [];
      })
      .finally(() => inflight.delete(site.id));
    inflight.set(site.id, p);
  }
  return p;
}

/** 정해 둔 시간 안에 끝난 것만 쓴다. 늦은 사이트도 뒤에서 계속 읽어 다음 요청 때 쓴다 */
const within = <T>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

/**
 * 회사 이름으로 그 그룹 채용 사이트의 지금 열린 공고를 읽는다.
 * 계열사 이름까지 적었으면(예: 카카오뱅크) 그 계열사 공고만 남긴다.
 */
export async function companyCareerJobs(company: string): Promise<{ site: string; jobs: CareerJob[] }[]> {
  const q = norm(company);
  const out: { site: string; jobs: CareerJob[] }[] = [];
  for (const site of sitesFor(company)) {
    const jobs = await siteJobs(site);
    const exact = jobs.filter((j) => norm(j.company).startsWith(q) || q.startsWith(norm(j.company)));
    // 그룹 사이트는 계열사가 안 맞으면 그룹 공고를 모두 보여 준다. 여러 기관, 회사가 모인 사이트(공공기관, 외국계)는 맞는 것만
    const many = groupOf.get(site.id) !== '대기업';
    if (many && !exact.length) continue;
    out.push({ site: site.label, jobs: exact.length ? exact : jobs });
  }
  return out;
}

export interface GroupJob extends CareerJob {
  site: string;
  group: SiteGroup;
}

/**
 * 여러 채용 사이트의 공고를 한꺼번에 (묶음을 고르면 그 묶음만). 검색어가 있으면 제목, 분야, 회사 이름에 들어간 것만.
 * 처음 부를 때 오래 걸리는 사이트는 waitMs 뒤에 빼고 돌려준다.
 */
export async function groupCareerJobs(group: SiteGroup | '', query = '', waitMs = 12_000): Promise<{ jobs: GroupJob[]; sites: { id: string; label: string; group: SiteGroup; count: number; ready: boolean }[] }> {
  const words = norm(query) ? query.toLowerCase().split(/\s+/).filter(Boolean) : [];
  const sites = CAREER_SITES.filter((s) => !group || groupOf.get(s.id) === group);
  const lists = await Promise.all(sites.map((s) => within(siteJobs(s).then((jobs) => ({ jobs, ready: true })), waitMs, { jobs: [] as CareerJob[], ready: false })));
  const jobs: GroupJob[] = [];
  const summary = sites.map((s, i) => {
    const g = groupOf.get(s.id) ?? '대기업';
    const hits = lists[i].jobs.filter((j) => !words.length || words.every((w) => `${j.title} ${j.field} ${j.company}`.toLowerCase().includes(w)));
    for (const j of hits) jobs.push({ ...j, site: s.label, group: g });
    return { id: s.id, label: s.label, group: g, count: hits.length, ready: lists[i].ready };
  });
  return { jobs, sites: summary };
}

/**
 * 대기업 채용 사이트 공고 한 건의 본문. id는 목록이 준 꼴 그대로 (예: samsung-23324).
 * 모르는 사이트나 본문을 읽지 않는 사이트면 null.
 */
export async function companyCareerDetail(id: string): Promise<CareerDetail | null> {
  const at = id.indexOf('-');
  const site = at > 0 ? CAREER_SITES.find((s) => s.id === id.slice(0, at)) : undefined;
  const raw = id.slice(at + 1);
  if (!site?.detail || !raw || !/^[\w-]{1,40}$/.test(raw)) return null;
  return site.detail(raw);
}
