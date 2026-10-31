import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { careerFromTitle } from './kakao.ts';

/**
 * 외국계 회사: 회사들이 공고를 올리는 공개 채용 API(Greenhouse, Ashby, Lever, Workday)와
 * 자체 채용 사이트(Amazon)에서 한국 근무 공고만 읽는다.
 * 피플앤잡, Google, Meta, SmartRecruiters는 robots.txt나 이용 조건이 막아 넣지 않았다. Microsoft는 봇을 막아(403) 뺐다.
 */

const KOREA = /korea|seoul|서울|대한민국|한국|pangyo|판교|incheon|busan|suwon|icheon|pyeongtaek|hwaseong|gyeonggi/i;
const CITIES: [RegExp, string][] = [
  [/seoul|서울|yongsan|gangnam/i, '서울'],
  [/pangyo|판교|seongnam|bundang/i, '판교'],
  [/icheon|이천/i, '이천'],
  [/hwaseong|화성/i, '화성'],
  [/pyeongtaek|평택/i, '평택'],
  [/cheongju|청주/i, '청주'],
  [/suwon|수원/i, '수원'],
  [/incheon|인천/i, '인천'],
  [/busan|부산/i, '부산'],
  [/daegu|대구/i, '대구'],
  [/daejeon|대전/i, '대전'],
  [/ulsan|울산/i, '울산'],
  [/gwangju|광주/i, '광주'],
  [/cheonan|천안/i, '천안'],
  [/gumi|구미/i, '구미'],
  [/gumi|구미/i, '구미'],
  [/gyeonggi|gyunggi|경기/i, '경기'],
];
/** 영어 근무지를 한국 도시 이름으로. 여러 곳이면 "서울 외" */
export function koreanPlace(s: string): string {
  if (/\d+\s*(locations|개 근무지)/i.test(s)) return '서울 외';
  if (/virtual|remote/i.test(s)) return '재택';
  return CITIES.find(([re]) => re.test(s))?.[1] ?? '한국';
}
const strip = koreanPlace;

// ───────── Greenhouse ─────────

interface GhItem {
  id?: number;
  title?: string;
  location?: { name?: string };
  first_published?: string;
  updated_at?: string;
  application_deadline?: string | null;
  absolute_url?: string;
}

export function parseGreenhouse(json: string, company: string, prefix: string): CareerJob[] {
  return ((JSON.parse(json) as { jobs?: GhItem[] }).jobs ?? [])
    .filter((j) => j.id && j.title && KOREA.test(j.location?.name ?? '') && !/test|template/i.test(j.location?.name ?? ''))
    .map((j) => ({
      id: `${prefix}-${j.id}`,
      company,
      title: j.title!.trim(),
      career: careerFromTitle(j.title!),
      field: '',
      location: strip(j.location?.name ?? ''),
      startDate: ymd(j.first_published ?? j.updated_at),
      deadline: ymd(j.application_deadline) || null,
      url: j.absolute_url ?? '',
    }));
}

// ───────── Ashby ─────────

interface AshbyItem {
  id?: string;
  title?: string;
  department?: string;
  team?: string;
  employmentType?: string;
  location?: string;
  secondaryLocations?: { location?: string }[];
  address?: { postalAddress?: { addressCountry?: string } };
  publishedAt?: string;
  jobUrl?: string;
  isListed?: boolean;
}

export function parseAshby(json: string, company: string, prefix: string): CareerJob[] {
  return ((JSON.parse(json) as { jobs?: AshbyItem[] }).jobs ?? [])
    .filter((j) => j.id && j.title && j.isListed !== false)
    .filter((j) => KOREA.test([j.location, ...(j.secondaryLocations ?? []).map((l) => l.location), j.address?.postalAddress?.addressCountry].join(' ')))
    .map((j) => {
      const korean = [j.location, ...(j.secondaryLocations ?? []).map((l) => l.location)].find((l) => KOREA.test(l ?? ''));
      return {
        id: `${prefix}-${j.id}`,
        company,
        title: j.title!.trim(),
        career: careerFromTitle(j.title!),
        field: j.department?.trim() || j.team?.trim() || '',
        location: strip(korean ?? ''),
        employment: j.employmentType === 'FullTime' ? '정규직' : j.employmentType === 'Intern' ? '인턴' : j.employmentType === 'Contract' ? '계약직' : undefined,
        startDate: ymd(j.publishedAt),
        deadline: null,
        url: j.jobUrl ?? '',
      };
    });
}

// ───────── Lever ─────────

interface LeverItem {
  id?: string;
  text?: string;
  categories?: { location?: string; allLocations?: string[]; department?: string; team?: string; commitment?: string };
  country?: string;
  createdAt?: number;
  hostedUrl?: string;
}

export function parseLever(json: string, company: string, prefix: string): CareerJob[] {
  return (JSON.parse(json) as LeverItem[])
    .filter((j) => j.id && j.text && (j.country === 'KR' || KOREA.test([j.categories?.location, ...(j.categories?.allLocations ?? [])].join(' '))))
    .map((j) => ({
      id: `${prefix}-${j.id}`,
      company,
      title: j.text!.trim(),
      career: careerFromTitle(j.text!),
      field: j.categories?.department?.trim() || j.categories?.team?.trim() || '',
      location: strip([j.categories?.location, ...(j.categories?.allLocations ?? [])].find((l) => KOREA.test(l ?? '')) ?? ''),
      startDate: j.createdAt ? new Date(j.createdAt).toISOString().slice(0, 10) : '',
      deadline: null,
      url: j.hostedUrl ?? '',
    }));
}

// ───────── Workday ─────────

interface WdFacetValue {
  descriptor?: string;
  id?: string;
  count?: number;
  facetParameter?: string;
  values?: WdFacetValue[];
}
interface WdFacet {
  facetParameter?: string;
  values?: WdFacetValue[];
}

/** 나라나 도시 묶음에서 한국에 해당하는 값을 찾는다. 나라 값이 있으면 그것 하나, 없으면 한국 도시들 */
export function workdayKoreaFacet(facets: WdFacet[]): Record<string, string[]> | null {
  const found: { param: string; id: string; country: boolean }[] = [];
  const walk = (param: string, values: WdFacetValue[] = []) => {
    for (const v of values) {
      if (v.values?.length) walk(v.facetParameter ?? param, v.values);
      else if (v.id && KOREA.test(v.descriptor ?? '')) found.push({ param, id: v.id, country: /^\s*(south korea|korea|republic of korea|대한민국|한국)\b/i.test(v.descriptor ?? '') });
    }
  };
  for (const f of facets) walk(f.facetParameter ?? '', f.values);
  const country = found.find((f) => f.country);
  if (country) return { [country.param]: [country.id] };
  if (!found.length) return null;
  const param = found[0].param;
  return { [param]: found.filter((f) => f.param === param).map((f) => f.id) };
}

interface WdItem {
  title?: string;
  externalPath?: string;
  locationsText?: string;
  bulletFields?: string[];
}

export function parseWorkday(json: string, company: string, prefix: string, base: string): { jobs: CareerJob[]; total: number } {
  const d = JSON.parse(json) as { total?: number; jobPostings?: WdItem[] };
  const jobs = (d.jobPostings ?? [])
    .filter((j) => j.title && j.externalPath)
    .map((j) => ({
      id: `${prefix}-${j.bulletFields?.[0] ?? j.externalPath!.split('/').pop()}`,
      company,
      title: j.title!.trim(),
      career: careerFromTitle(j.title!),
      field: '',
      location: strip(j.locationsText ?? ''),
      startDate: '',
      deadline: null,
      url: `${base}${j.externalPath}`,
    }));
  return { jobs, total: d.total ?? jobs.length };
}

// ───────── Amazon ─────────

interface AmzItem {
  id_icims?: string;
  company_name?: string;
  title?: string;
  job_category?: string;
  normalized_location?: string;
  posted_date?: string;
  job_path?: string;
}

export function parseAmazon(json: string): { jobs: CareerJob[]; hits: number } {
  const d = JSON.parse(json) as { hits?: number; jobs?: AmzItem[] };
  const jobs = (d.jobs ?? [])
    .filter((j) => j.id_icims && j.title)
    .map((j) => ({
      id: `amazon-${j.id_icims}`,
      company: /web services/i.test(j.company_name ?? '') ? 'AWS' : 'Amazon',
      title: j.title!.trim(),
      career: careerFromTitle(j.title!),
      field: j.job_category?.trim() ?? '',
      location: strip(j.normalized_location ?? ''),
      startDate: j.posted_date ? new Date(`${j.posted_date} UTC`).toISOString().slice(0, 10) : '',
      deadline: null,
      url: `https://www.amazon.jobs${j.job_path ?? ''}`,
    }));
  return { jobs, hits: d.hits ?? jobs.length };
}

// ───────── 회사 목록 ─────────

const site = (id: string, company: string, names: RegExp, list: () => Promise<CareerJob[]>): CareerSite => ({ id, label: `${company} 채용`, companies: names, list });

const greenhouse = (token: string, company: string, names: RegExp) =>
  site(`gh-${token}`, company, names, async () => parseGreenhouse(await politeRequest(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs`), company, `gh-${token}`));

const ashby = (name: string, company: string, names: RegExp) =>
  site(`ashby-${name}`, company, names, async () => parseAshby(await politeRequest(`https://api.ashbyhq.com/posting-api/job-board/${name}?includeCompensation=false`, { maxBytes: 30_000_000 }), company, `ashby-${name}`));

const lever = (name: string, company: string, names: RegExp) =>
  site(`lever-${name}`, company, names, async () => {
    const out: CareerJob[] = [];
    for (let skip = 0; skip < 1000; skip += 100) {
      const raw = await politeRequest(`https://api.lever.co/v0/postings/${name}?mode=json&skip=${skip}&limit=100`);
      out.push(...parseLever(raw, company, `lever-${name}`));
      if ((JSON.parse(raw) as unknown[]).length < 100) break;
    }
    return out;
  });

const workday = (host: string, tenant: string, siteName: string, company: string, names: RegExp) =>
  site(`wd-${tenant}`, company, names, async () => {
    const api = `https://${host}/wday/cxs/${tenant}/${siteName}/jobs`;
    const post = (body: unknown) => politeRequest(api, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    const first = JSON.parse(await post({ appliedFacets: {}, limit: 1, offset: 0, searchText: '' })) as { facets?: WdFacet[] };
    const facet = workdayKoreaFacet(first.facets ?? []);
    if (!facet) return [];
    const out: CareerJob[] = [];
    // 전체 수는 첫 쪽에만 온다
    let total = 0;
    for (let offset = 0; offset < 200; offset += 20) {
      const r = parseWorkday(await post({ appliedFacets: facet, limit: 20, offset, searchText: '' }), company, `wd-${tenant}`, `https://${host}/${siteName}`);
      if (offset === 0) total = r.total;
      out.push(...r.jobs);
      if (offset + 20 >= total || r.jobs.length < 20) break;
    }
    return out;
  });

const amazon = site('amazon', 'Amazon', /^(amazon|아마존|aws)/, async () => {
  const out: CareerJob[] = [];
  for (let offset = 0; offset < 500; offset += 100) {
    const r = parseAmazon(await politeRequest(`https://www.amazon.jobs/en/search.json?normalized_country_code%5B%5D=KOR&result_limit=100&offset=${offset}&sort=recent`));
    out.push(...r.jobs);
    if (offset + 100 >= r.hits || !r.jobs.length) break;
  }
  return out;
});

export const FOREIGN_SITES: CareerSite[] = [
  amazon,
  greenhouse('anthropic', 'Anthropic', /^(anthropic|앤트로픽)/),
  greenhouse('airbnb', 'Airbnb', /^(airbnb|에어비앤비)/),
  greenhouse('riotgames', 'Riot Games', /^(riot|라이엇)/),
  greenhouse('databricks', 'Databricks', /^(databricks|데이터브릭스)/),
  greenhouse('datadog', 'Datadog', /^(datadog|데이터독)/),
  greenhouse('mongodb', 'MongoDB', /^(mongodb|몽고디비)/),
  greenhouse('moloco', 'Moloco', /^(moloco|몰로코)/),
  greenhouse('elastic', 'Elastic', /^(elastic|엘라스틱)/),
  greenhouse('okta', 'Okta', /^(okta|옥타)/),
  greenhouse('roblox', 'Roblox', /^(roblox|로블록스)/),
  ashby('openai', 'OpenAI', /^(openai|오픈ai|오픈에이아이)/),
  ashby('notion', 'Notion', /^(notion|노션)/),
  ashby('cohere', 'Cohere', /^(cohere|코히어)/),
  ashby('snowflake', 'Snowflake', /^(snowflake|스노우플레이크)/),
  lever('spotify', 'Spotify', /^(spotify|스포티파이)/),
  workday('nvidia.wd5.myworkdayjobs.com', 'nvidia', 'NVIDIAExternalCareerSite', 'NVIDIA', /^(nvidia|엔비디아)/),
  workday('intel.wd1.myworkdayjobs.com', 'intel', 'External', 'Intel', /^(intel|인텔)/),
  workday('salesforce.wd12.myworkdayjobs.com', 'salesforce', 'External_Career_Site', 'Salesforce', /^(salesforce|세일즈포스)/),
  workday('amat.wd1.myworkdayjobs.com', 'amat', 'External', 'Applied Materials', /^(appliedmaterials|어플라이드)/),
  workday('kla.wd1.myworkdayjobs.com', 'kla', 'Search', 'KLA', /^(kla|케이엘에이)/),
  workday('micron.wd1.myworkdayjobs.com', 'micron', 'External', 'Micron', /^(micron|마이크론)/),
  workday('adobe.wd5.myworkdayjobs.com', 'adobe', 'external_experienced', 'Adobe', /^(adobe|어도비)/),
  workday('pfizer.wd1.myworkdayjobs.com', 'pfizer', 'PfizerCareers', 'Pfizer', /^(pfizer|화이자|한국화이자)/),
  workday('astrazeneca.wd3.myworkdayjobs.com', 'astrazeneca', 'Careers', 'AstraZeneca', /^(astrazeneca|아스트라제네카|한국아스트라제네카)/),
  workday('gsk.wd5.myworkdayjobs.com', 'gsk', 'GSKCareers', 'GSK', /^(gsk|글락소|한국gsk)/),
  workday('novartis.wd3.myworkdayjobs.com', 'novartis', 'Novartis_Careers', 'Novartis', /^(novartis|노바티스|한국노바티스)/),
  workday('jj.wd5.myworkdayjobs.com', 'jj', 'JJ', 'Johnson & Johnson', /^(johnson|j&j|존슨앤드존슨|존슨앤존슨|한국존슨앤드존슨|얀센)/),
  workday('sanofi.wd3.myworkdayjobs.com', 'sanofi', 'SanofiCareers', 'Sanofi', /^(sanofi|사노피)/),
  workday('philips.wd3.myworkdayjobs.com', 'philips', 'jobs-and-careers', 'Philips', /^(philips|필립스)/),
  workday('3m.wd1.myworkdayjobs.com', '3m', 'Search', '3M', /^(3m|한국쓰리엠|쓰리엠)/),
  workday('citi.wd5.myworkdayjobs.com', 'citi', '2', 'Citi', /^(citi|씨티|한국씨티)/),
];
