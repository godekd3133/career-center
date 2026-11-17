import { careerFits, careerOf, cleanTitle, roleSynonyms, dday, deadlineTimeOf, filled, dedupeJobs, sameJob, interestQueries, rankJobs, type CompanySize, type JobInterest, type JobPosting, type ScoredJob } from '@cc/core';
import { ProviderError } from './providers/types.ts';
import { keepContentImages } from './postingImages.ts';
import { companyChecked, companyKey, companySizeOf, learnCompany } from './logos.ts';

/**
 * YIO 공고 읽기 (읽기 전용).
 * YIO가 여러 채용 사이트에서 모은 공고를 목표 설정, 추천, 새 공고 알림에 쓴다.
 * - 운영: YIO_API_ORIGIN에 Azure API 주소, YIO_API_AUTH에 Authorization 헤더 값을 넣는다.
 * - 로컬: YIO를 켜 두면 기본 주소(http://127.0.0.1:4311)로 인증 없이 읽는다.
 * YIO 쪽 데이터는 바꾸지 않는다.
 */

const ORIGIN = () => (process.env.YIO_API_ORIGIN || 'http://127.0.0.1:4311').replace(/\/$/, '');
const headers = (): Record<string, string> => (process.env.YIO_API_AUTH ? { Authorization: process.env.YIO_API_AUTH, Accept: 'application/json' } : { Accept: 'application/json' });

interface YioJob {
  id: string;
  company: string;
  title: string;
  location: string;
  employment: string;
  remote: boolean;
  sourceLabel: string;
  url: string;
  description: string;
  requirements: string[];
  skills: string[];
  values: string[];
  postedAt: string;
  collectedAt?: string;
  deadline?: string;
  isDemo: boolean;
  color?: string;
  recruitment?: { positions?: { title?: string; career?: string; department?: string; evidence?: string[]; requirements?: string[]; skills?: string[] }[] };
}

interface YioPage {
  jobs: YioJob[];
  page?: { nextCursor?: string; matchingTotal?: number };
}

/** 원문 요약 줄 "직무 · 회사 · 분류1, 분류2 · 지역 · ..."에서 직무 분류를 꺼낸다 */
function fieldsOf(j: YioJob): string[] {
  const line = j.recruitment?.positions?.[0]?.evidence?.[0] ?? '';
  const parts = line.split(' · ');
  const raw = parts.length >= 3 ? parts[2] : '';
  return [...new Set(raw.split(',').map((s) => s.trim()).filter((s) => s && s.length <= 20))].slice(0, 4);
}

function toPosting(j: YioJob): JobPosting {
  // "직무 · 회사 · ... 원문에서 확인해 주세요" 같은 요약 줄은 본문이 아니다
  const body = !j.description || j.description.includes('원문에서 확인해 주세요') ? '' : j.description.trim();
  const positions = j.recruitment?.positions ?? [];
  const reqs = j.requirements?.length ? j.requirements : [...new Set(positions.flatMap((p) => p.requirements ?? []))];
  const skills = [...new Set([...(j.skills ?? []), ...positions.flatMap((p) => p.skills ?? [])])];
  const parts = [
    body,
    reqs.length ? `[자격요건]\n${reqs.map((r) => `- ${r}`).join('\n')}` : '',
    skills.length ? `[기술]\n${skills.join(', ')}` : '',
    j.values?.length ? `[회사가 강조하는 것]\n${j.values.map((v) => `- ${v}`).join('\n')}` : '',
  ].filter(Boolean);
  const pos = positions[0];
  const postingText = parts.join('\n\n').slice(0, 30000);
  return {
    id: j.id,
    company: j.company.trim(),
    role: cleanTitle(j.title, j.company),
    location: filled(j.location),
    employment: filled(j.employment),
    career: careerOf(pos?.career ?? '', j.title),
    fields: fieldsOf(j),
    skills,
    source: j.sourceLabel,
    url: j.url,
    deadline: j.deadline ?? null,
    // 마감 시각: YIO 마감일에 시각이 붙어 있거나 원문에 "18:00 마감"처럼 적혀 있을 때만
    deadlineTime: deadlineTimeOf({ deadline: j.deadline ?? null, postingText }),
    postedAt: j.postedAt,
    collectedAt: j.collectedAt ?? j.postedAt,
    color: j.color || '#e8e4f8',
    postingText,
    // 사람인처럼 키워드를 늘어놓은 한 줄 요약은 본문으로 치지 않는다
    hasDetail: body.length > 200 || reqs.length > 0,
  };
}

export const CURSOR_EXPIRED = '공고 목록이 새로 바뀌었어요. 처음부터 다시 불러올게요.';

async function get<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${ORIGIN()}${path}`, { headers: headers(), signal: AbortSignal.timeout(10000) });
  } catch {
    throw new ProviderError('공고를 불러오지 못했어요. 잠시 후 다시 해 주세요.', 503);
  }
  if (res.status === 401 || res.status === 403) throw new ProviderError('지금은 공고를 불러올 수 없어요. 잠시 후 다시 해 주세요.', 502);
  // 이어 보기 위치(cursor)는 몇 분 지나면 만료된다. 화면이 처음부터 다시 불러오게 알린다
  if (res.status === 409) throw new ProviderError(CURSOR_EXPIRED, 409);
  if (!res.ok) throw new ProviderError('공고를 불러오지 못했어요. 잠시 후 다시 해 주세요.', 502);
  return (await res.json()) as T;
}

// 같은 검색을 몇 분 안에 다시 하면 저장해 둔 결과를 쓴다
const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, ms: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 300) cache.delete(cache.keys().next().value!);
  return value;
}
const forget = (key: string) => cache.delete(key);

export async function yioStatus(): Promise<{ available: boolean }> {
  try {
    await cached('status', 60_000, () => get('/api/jobs?limit=1'));
    return { available: true };
  } catch {
    return { available: false };
  }
}

export interface SearchOptions {
  career?: string;
  location?: string;
  cursor?: string;
  limit?: number;
  /** 특정 채용 사이트만 (예: jumpit) */
  source?: string;
  /** 여러 사이트에 올라온 같은 공고를 그대로 둔다 (다른 사이트 원문을 찾을 때) */
  keepTwins?: boolean;
}

/**
 * 공고 원문 읽기 서버(posting-reader). 본문이 비어 있는 국내 공고는 여기서 원문을 읽어 온다.
 * READER_ORIGIN, READER_TOKEN이 없으면 쓰지 않는다.
 */
const READER = () => (process.env.READER_ORIGIN || '').replace(/\/$/, '');
/**
 * 무료 요금제 원문 서버는 한동안 요청이 없으면 잠들어 첫 요청이 20초 넘게 걸린다.
 * 서버가 켜질 때와 10분마다 /health를 불러 깨워 둔다. 실패는 무시한다.
 */
function wakeReader() {
  if (!READER()) return;
  void fetch(`${READER()}/health`, { signal: AbortSignal.timeout(60000) }).catch(() => undefined);
}
setTimeout(wakeReader, 1000).unref();
setInterval(wakeReader, 10 * 60_000).unref();

/** 원문을 읽을 수 있는 채용 사이트 (잡플래닛은 자동 읽기를 막아서 빠진다) */
const READABLE = /(^|\.)(wanted\.co\.kr|saramin\.co\.kr|jobkorea\.co\.kr|job\.incruit\.com)$/;

interface Original {
  text: string;
  images: string[];
}

async function readOriginal(url: string): Promise<Original | null> {
  if (!READER()) return null;
  try {
    if (!READABLE.test(new URL(url).hostname)) return null;
  } catch {
    return null;
  }
  const key = `r:${url}`;
  const got = await cached(key, 6 * 3600_000, async (): Promise<Original | null> => {
    try {
      const res = await fetch(`${READER()}/v1/posting?url=${encodeURIComponent(url)}`, {
        headers: process.env.READER_TOKEN ? { Authorization: `Bearer ${process.env.READER_TOKEN}` } : {},
        signal: AbortSignal.timeout(40000),
      });
      if (!res.ok) return null;
      const d = (await res.json()) as { posting?: { postingText?: string; imageUrls?: string[] } };
      const text = d.posting?.postingText?.trim() ?? '';
      // 아이콘, 작은 캐릭터 같은 장식 그림은 빼고 공고 내용 그림만
      const images = await keepContentImages(d.posting?.imageUrls ?? []);
      return text || images.length ? { text, images } : null;
    } catch {
      return null;
    }
  });
  // 읽지 못한 결과(잠든 서버, 잠깐의 오류)는 기억하지 않고 다음에 다시 읽는다
  if (!got) cache.delete(key);
  return got;
}

/** 기업 규모를 붙인다 (회사 소개에서 알아낸 값, 없으면 이름으로 짐작) */
async function withSize<T extends JobPosting>(jobs: T[]): Promise<T[]> {
  return Promise.all(jobs.map(async (j) => ({ ...j, size: await companySizeOf(j.company) })));
}

type CompanyInfo = { homepage: string | null; logo?: string | null; size?: CompanySize | null; employees?: number | null };

/** 원문 읽기 서버에 회사 정보를 묻는다. 채용 사이트가 막았거나 바빠서 못 읽으면 'failed' (나중에 다시 알아본다) */
async function askReader(path: string): Promise<CompanyInfo | 'failed'> {
  const hit = cache.get(`h:${path}`);
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.value as CompanyInfo;
  try {
    const res = await fetch(`${READER()}${path}`, {
      headers: process.env.READER_TOKEN ? { Authorization: `Bearer ${process.env.READER_TOKEN}` } : {},
      signal: AbortSignal.timeout(60000),
    });
    // 읽을 수 없는 사이트(422)는 "못 찾음"으로 본다. 404는 마감된 공고일 수도, 예전 원문 읽기 서버일 수도 있어 다시 알아본다
    if (res.status === 422) return { homepage: null };
    if (!res.ok) return 'failed';
    const info = (await res.json()) as CompanyInfo;
    cache.set(`h:${path}`, { at: Date.now(), value: info });
    return info;
  } catch {
    return 'failed';
  }
}

/**
 * 원문 읽기 서버로 이 공고를 낸 회사의 공식 홈페이지, 로고, 규모를 찾아 기억한다.
 * 공고 주소로 먼저 알아보고, 읽을 수 없는 사이트(잡플래닛)거나 빠진 게 있으면 회사 이름으로 잡코리아 기업 검색을 한다.
 */
async function learnCompanyHomepage(job: Pick<JobPosting, 'company' | 'url'>) {
  if (!READER() || (await companyChecked(job.company))) return;
  let readable = false;
  try {
    // 잡코리아 공고는 원문 읽기 서버도 회사 이름으로 찾으므로 바로 이름으로 묻는다
    readable = !!job.url && READABLE.test(new URL(job.url).hostname) && !/jobkorea\.co\.kr$/.test(new URL(job.url).hostname);
  } catch {
    /* 공고 주소 없음 */
  }
  const posting = readable ? await askReader(`/v1/homepage?url=${encodeURIComponent(job.url)}`) : null;
  const fromPosting = posting === 'failed' ? null : posting;
  const named = fromPosting?.homepage && fromPosting.logo ? null : await askReader(`/v1/company?name=${encodeURIComponent(job.company.slice(0, 80))}`);
  const fromName = named === 'failed' ? null : named;
  // 이름으로 알아보기까지 못 했으면(원문 읽기 서버가 바쁘거나 예전 것) 기록하지 않고 다음에 다시 알아본다
  if (named === 'failed' && !fromPosting?.homepage && !fromPosting?.logo) return;
  // 찾지 못했어도 알아봤다고 남겨 같은 검색을 되풀이하지 않는다
  await learnCompany(job.company, {
    homepage: fromPosting?.homepage ?? fromName?.homepage ?? null,
    logo: fromPosting?.logo ?? fromName?.logo ?? null,
    size: fromPosting?.size ?? fromName?.size ?? null,
    employees: fromPosting?.employees ?? fromName?.employees ?? null,
  });
}

// 목록에 보인 회사의 홈페이지를 뒤에서 알아 둔다 (로고). 한 회사에 한 번, 동시에 너무 많이 쌓지 않는다
const learning = new Map<string, Promise<void>>();
const MAX_LEARNING = 40;

/** 공고 주소(없으면 회사 이름)로 그 회사 홈페이지와 로고를 알아낸다. 이미 알아보는 중이면 그 결과를 기다린다 */
export function learnLogo(company: string, url = ''): Promise<void> {
  const key = companyKey(company);
  if (!key || !READER()) return Promise.resolve();
  let p = learning.get(key);
  if (p) return p;
  if (learning.size >= MAX_LEARNING) return Promise.resolve();
  p = learnCompanyHomepage({ company, url })
    .catch(() => undefined)
    .finally(() => setTimeout(() => learning.delete(key), 60_000));
  learning.set(key, p);
  return p;
}

/**
 * 공고 원문 (글과 그림). 이 공고 주소를 먼저 읽고, 읽을 수 없는 사이트(잡플래닛 등)면 같은 공고가 올라온 다른 사이트에서 읽는다.
 * 원문 읽기 서버가 없거나 어디서도 못 읽으면 null
 */
export async function originalOf(job: Pick<JobPosting, 'company' | 'role' | 'url'> & { id?: string }): Promise<Original | null> {
  if (!READER()) return null;
  const original = await readOriginal(job.url);
  if (original) return original;
  // YIO 검색은 회사 이름만 넣어야 잘 찾는다
  const others = await searchJobs(job.company.replace(/\(주\)|㈜|주식회사/g, '').trim(), { limit: 30, keepTwins: true }).catch(() => null);
  const twin = others?.jobs.find((o) => o.id !== job.id && o.url !== job.url && sameJob(o, job) && READABLE.test(new URL(o.url).hostname));
  return twin ? readOriginal(twin.url) : null;
}

/** 공고 하나의 상세. 목록에 없는 자격요건이 붙어 오고, 그래도 본문이 없으면 원문을 읽어 온다 */
export async function jobDetail(id: string, readOriginals = true): Promise<JobPosting | null> {
  // 회사 채용 사이트에서 읽은 공고는 YIO에 없다. 본문은 원문 읽기 서버가 그 사이트에서 읽어 온다
  if (id.startsWith('career-')) return careerDetail(id, readOriginals);
  const data = await cached(`d:${id}`, 10 * 60_000, () => get<{ job?: YioJob }>(`/api/jobs/${encodeURIComponent(id.slice(0, 180))}`));
  if (!data.job || data.job.isDemo) return null;
  const job = toPosting(data.job);
  // 사용자가 연 공고면, 회사 로고를 보여 주려고 회사 홈페이지도 뒤에서 알아 둔다
  if (readOriginals) void learnCompanyHomepage(job).catch(() => undefined);
  const [sized] = await withSize([job]);
  if (job.hasDetail || !READER() || !readOriginals) return sized;

  const original = await originalOf(job);
  if (!original) return sized;
  // 본문을 그림으로만 올린 공고는 글 대신 그림을 붙인다
  const images = original.images.length ? original.images : undefined;
  if (original.text.length < 80) return { ...sized, images };
  const postingText = [original.text, job.postingText].filter(Boolean).join('\n\n').slice(0, 30000);
  return { ...sized, images, postingText, deadlineTime: sized.deadlineTime ?? deadlineTimeOf({ deadline: job.deadline, postingText }), hasDetail: true };
}

export async function searchJobs(keyword: string, o: SearchOptions = {}): Promise<{ jobs: JobPosting[]; next: string | null; total: number }> {
  const q = new URLSearchParams({ keyword: keyword.slice(0, 100), limit: String(Math.min(100, o.limit ?? 20)), sortOrder: 'newest' });
  // YIO의 신입 조건은 "경력무관" 공고까지 빼 버려서, 신입은 넘기지 않고 받아 온 뒤 여기서 거른다
  if (o.career && o.career !== '신입') q.set('career', o.career.slice(0, 20));
  if (o.location) q.set('location', o.location.slice(0, 20));
  if (o.cursor) q.set('cursor', o.cursor.slice(0, 600));
  if (o.source) q.set('source', o.source.slice(0, 30));
  // 이어 보기 위치가 만료되기 전에 쓰도록 1분만 저장한다
  const data = await cached(`s:${q}`, 60_000, () => get<YioPage>(`/api/jobs?${q}`));
  return {
    jobs: await withSize(
      ((list: JobPosting[]) => (o.keepTwins ? list : dedupeJobs(list)))(
        (data.jobs ?? [])
          .filter((j) => !j.isDemo)
          .map(toPosting)
          .filter((j) => careerFits(j, o.career ?? '')),
      ),
    ),
    next: data.page?.nextCursor ?? null,
    total: data.page?.matchingTotal ?? 0,
  };
}

// 이름이 같은 말로 시작해도 다른 회사인 경우 (기아자동차도마대리점, 넥슨상사, 메타전시기획 등)
const NOT_SAME = /(대리점|지점|영업소|가맹|상사|센터|매장|협력|대행|에이전시|전시|교육|학원|사무소|건축|부동산|정비|공업사|판매|렌탈|렌트|인테리어|컨설팅|의원|병원|치과|피부과|한의원|코스메틱|뷰티|카페|식당|어린이집|유치원|약국)/;

/** 공고의 회사가 찾는 회사(이름 key) 자신이거나 계열사인지 */
export function sameCompany(company: string, key: string, strict = false): boolean {
  const k = companyKey(company);
  if (k === key) return true;
  if (!k.startsWith(key)) return false;
  // 구글(google)처럼 괄호로 붙은 영어 이름
  const rest = k.slice(key.length).replace(/^\(.*\)$/, '');
  if (!rest) return true;
  // 외국계는 한국 법인 이름만 (테슬라마그네틱스, BMW 딜러사 같은 다른 회사가 많다)
  if (strict) return /^(코리아|korea|한국|헬시니어스|헬스케어)?(\(.*\)|유한회사|유한책임회사|\(유\))*$/.test(rest);
  // 기아, 메타처럼 짧은 이름은 흔한 말이라 정해 둔 꼴만
  if (key.length <= 2) return /^(자동차|코리아|korea|전자|그룹|\(.*\))$/.test(rest);
  return !NOT_SAME.test(rest);
}

/**
 * 검색어가 회사 이름이면, 그 회사가 직접 낸 공고를 따로 모은다.
 * YIO 검색은 본문에 회사 이름이 나오기만 해도 걸려서("삼성전자 협력사 모집"), 회사 공고가 뒤로 묻히기 때문이다.
 * 최신 공고를 몇 쪽 훑어 회사 이름이 같은 것만 고른다.
 */
export async function companyJobs(query: string, pages = 3): Promise<JobPosting[]> {
  const key = companyKey(query);
  if (key.length < 2) return [];
  const found: JobPosting[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < pages; i++) {
    const r = await searchJobs(query, { limit: 100, cursor, keepTwins: true }).catch(() => null);
    if (!r) break;
    found.push(...r.jobs.filter((j) => sameCompany(j.company, key)));
    if (!r.next) break;
    cursor = r.next;
  }
  // 대기업은 본 채용을 자기 채용 사이트에만 올리는 경우가 많아, 그 사이트 공고를 먼저 둔다
  const careers = await careerSiteJobs(query);
  return dedupeJobs([...careers, ...found]).filter((j) => dday(j.deadline) !== '마감');
}

interface CareerJob {
  employment?: string;
  id: string;
  company: string;
  title: string;
  career: string;
  field: string;
  location: string;
  startDate: string;
  deadline: string | null;
  url: string;
}

const readerHeaders = (): Record<string, string> => (process.env.READER_TOKEN ? { Authorization: `Bearer ${process.env.READER_TOKEN}` } : {});

/** 목록에서 받은 채용 사이트 공고 (상세를 열 때 회사, 직무 같은 정보를 다시 쓴다) */
const careerSeen = new Map<string, JobPosting>();

/** 채용 사이트에서 읽은 공고를 앱의 공고 꼴로 */
function fromCareer(c: CareerJob, site: string, size: CompanySize): JobPosting {
  const job = careerPosting(c, site, size);
  careerSeen.delete(job.id);
  careerSeen.set(job.id, job);
  if (careerSeen.size > 5000) careerSeen.delete(careerSeen.keys().next().value!);
  return job;
}

function careerPosting(c: CareerJob, site: string, size: CompanySize): JobPosting {
  // 올린 날을 모르면 비워 둔다 (오늘 올린 것처럼 보이지 않게)
  const at = c.startDate ? `${c.startDate}T00:00:00+09:00` : '';
  return {
    id: `career-${c.id}`,
    company: c.company,
    role: cleanTitle(c.title, c.company),
    location: c.location,
    employment: c.employment ?? '',
    career: careerOf(c.career, c.title),
    fields: c.field ? [c.field] : [],
    skills: [],
    source: site,
    url: c.url,
    deadline: c.deadline,
    postedAt: at,
    collectedAt: at,
    color: '#e8e4f8',
    postingText: '',
    hasDetail: false,
    size,
  };
}

/**
 * 채용 사이트 공고 한 건의 본문. 원문 읽기 서버가 그 사이트에서 주요 업무, 자격요건, 우대사항을 읽어 온다.
 * 목록 정보가 서버에 남아 있지 않으면(서버를 다시 켠 뒤) 본문만 채운 공고를 돌려준다. 화면은 본문만 합친다.
 */
async function careerDetail(id: string, readOriginals: boolean): Promise<JobPosting | null> {
  const seen = careerSeen.get(id);
  if (!READER() || !readOriginals) return seen ?? null;
  const key = `cd:${id}`;
  const got = await cached(key, 6 * 3600_000, async (): Promise<Original | null> => {
    try {
      const res = await fetch(`${READER()}/v1/company-job?id=${encodeURIComponent(id.slice('career-'.length, 80))}`, { headers: readerHeaders(), signal: AbortSignal.timeout(40000) });
      if (!res.ok) return null;
      const d = (await res.json()) as { detail?: { text?: string; images?: string[] } };
      const text = d.detail?.text?.trim() ?? '';
      const images = await keepContentImages((d.detail?.images ?? []).filter((u) => /^https?:\/\//.test(u)));
      return text || images.length ? { text, images } : null;
    } catch {
      return null;
    }
  });
  // 읽지 못한 결과(잠든 서버, 잠깐의 오류)는 기억하지 않고 다음에 다시 읽는다
  if (!got) forget(key);
  const base: JobPosting = seen ?? { ...careerPosting({ id: id.slice('career-'.length), company: '', title: '', career: '', field: '', location: '', startDate: '', deadline: null, url: '' }, '', '대기업'), id };
  if (!got) return seen ?? null;
  const images = got.images.length ? got.images : undefined;
  if (got.text.length < 80) return { ...base, images };
  return { ...base, images, postingText: got.text.slice(0, 30000), deadlineTime: deadlineTimeOf({ deadline: base.deadline, postingText: got.text }), hasDetail: true };
}

/** 원문 읽기 서버로 그 그룹 채용 사이트에 지금 열린 공고를 읽는다 */
async function careerSiteJobs(company: string): Promise<JobPosting[]> {
  if (!READER()) return [];
  const data = await cached(`cs:${companyKey(company)}`, 30 * 60_000, async () => {
    try {
      const res = await fetch(`${READER()}/v1/company-jobs?company=${encodeURIComponent(company.slice(0, 60))}`, { headers: readerHeaders(), signal: AbortSignal.timeout(45000) });
      return res.ok ? ((await res.json()) as { results: { site: string; jobs: CareerJob[] }[] }).results : [];
    } catch {
      return [];
    }
  });
  return data.flatMap((r) => r.jobs.map((c) => fromCareer(c, r.site, '대기업')));
}

export type CareerGroup = '대기업' | '공공기관' | '외국계' | '스타트업';

/**
 * 자기 채용 사이트를 읽을 수 없는 회사(막혀 있거나 아직 모듈이 없는 곳)는
 * 같은 회사가 잡코리아, 사람인, 원티드 등에 올린 공고(YIO)로 채운다.
 */
const BOARD_EXTRA: Record<CareerGroup, string[]> = {
  대기업: ['기아', '현대모비스', '포스코', '넥슨', '엔씨소프트', '넷마블', '우아한형제들', '신세계', '이마트', 'GS칼텍스', 'GS리테일', '대한항공', '아모레퍼시픽', 'LS', '코오롱', '효성', '셀트리온', 'KB국민은행', '신한은행', '하나은행', '우리은행', 'NH농협', '라인플러스', '야놀자', '컬리'],
  공공기관: [],
  스타트업: [],
  외국계: ['구글', '마이크로소프트', '메타', '애플', '오라클', 'SAP', 'IBM', '퀄컴', 'ASML', '테슬라', 'BMW', '메르세데스벤츠', '보쉬', '지멘스', '로레알', '유니레버', '네슬레', '한국P&G', '딜로이트', '삼일PwC', 'EY한영', '삼정KPMG', '맥킨지', '골드만삭스', 'JP모건', 'HSBC', 'SC제일은행'],
};
const extraCache = new Map<CareerGroup, { at: number; jobs: JobPosting[] }>();
const extraLoading = new Map<CareerGroup, Promise<JobPosting[]>>();

async function loadExtras(group: CareerGroup): Promise<JobPosting[]> {
  const size: CompanySize = group;
  const out: JobPosting[] = [];
  const names = [...BOARD_EXTRA[group]];
  // YIO에 한꺼번에 몰리지 않게 넷씩
  const worker = async () => {
    for (let name = names.shift(); name; name = names.shift()) {
      const key = companyKey(name);
      const r = await searchJobs(name, { limit: 100, keepTwins: true }).catch(() => null);
      for (const j of r?.jobs ?? []) if (sameCompany(j.company, key, group === '외국계') && dday(j.deadline) !== '마감' && !smallShopAd(j.role)) out.push({ ...j, size });
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return dedupeJobs(out);
}

/**
 * 이름만 같은 작은 가게, 회사의 공고 말투. 큰 회사 공고에는 거의 쓰지 않는다
 * ("물류팀 직원을 구인합니다"처럼, 다른 "라인플러스"가 섞이지 않게)
 */
export function smallShopAd(title: string): boolean {
  return /구인합니다|구합니다|모십니다|알바|아르바이트|급구|단기\s?근무/.test(title);
}

/** 채용 사이트를 읽을 수 없는 회사의 공고. 30분 동안 다시 쓰고, 처음엔 waitMs만 기다린다 */
async function boardExtras(group: CareerGroup, waitMs = 8000): Promise<{ jobs: JobPosting[]; ready: boolean }> {
  const hit = extraCache.get(group);
  if (hit && Date.now() - hit.at < 30 * 60_000) return { jobs: hit.jobs, ready: true };
  let p = extraLoading.get(group);
  if (!p) {
    p = loadExtras(group)
      .then((jobs) => {
        extraCache.set(group, { at: Date.now(), jobs });
        return jobs;
      })
      .finally(() => extraLoading.delete(group));
    extraLoading.set(group, p);
  }
  const done = await Promise.race([p.then((jobs) => ({ jobs, ready: true })), new Promise<null>((r) => setTimeout(() => r(null), waitMs))]);
  return done ?? { jobs: hit?.jobs ?? [], ready: false };
}

/** 여러 회사 채용 사이트의 공고를 한꺼번에 (묶음, 검색어로 거른다). 아직 읽는 중인 사이트가 있으면 pending이 참 */
export async function careerBoardJobs(group: CareerGroup | '', q = ''): Promise<{ jobs: JobPosting[]; pending: boolean }> {
  if (!READER()) return { jobs: [], pending: false };
  const key = `cb:${group}:${q.trim().toLowerCase()}`;
  const data = await cached(key, 10 * 60_000, async () => {
    try {
      const p = new URLSearchParams({ group, q: q.trim().slice(0, 60) });
      const res = await fetch(`${READER()}/v1/career-jobs?${p}`, { headers: readerHeaders(), signal: AbortSignal.timeout(30000) });
      if (!res.ok) return { jobs: [] as (CareerJob & { site: string; group: CareerGroup })[], sites: [] as { ready: boolean }[] };
      return (await res.json()) as { jobs: (CareerJob & { site: string; group: CareerGroup })[]; sites: { ready: boolean }[] };
    } catch {
      return { jobs: [], sites: [] };
    }
  });
  const pending = data.sites.some((s) => !s.ready);
  // 아직 다 못 읽었으면 다음에 다시 묻도록 캐시에 오래 두지 않는다
  if (pending) forget(key);
  const jobs = data.jobs.map((c) => fromCareer(c, c.site, c.group ?? '대기업')).filter((j) => dday(j.deadline) !== '마감');
  // 묶음을 고른 둘러보기면, 채용 사이트를 읽을 수 없는 회사의 공고도 더한다 (검색어가 있으면 그 말이 든 것만)
  if (group && BOARD_EXTRA[group].length) {
    const extra = await boardExtras(group);
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hits = extra.jobs.filter((j) => words.every((w) => `${j.role} ${j.company} ${j.fields.join(' ')}`.toLowerCase().includes(w)));
    return { jobs: dedupeJobs([...jobs, ...hits]), pending: pending || !extra.ready };
  }
  return { jobs, pending };
}

/** 내 직무와 기술로 여러 번 찾아 합친 뒤, 나와 맞는 순서로 돌려준다 */
/** 회사 채용 사이트에서 찾을 말: 직무 이름, 끝의 "개발자, 담당자" 등을 뗀 말, 긴 한글 직무는 앞 두 글자(영업관리 → 영업) */
export function careerTerms(queries: string[]): string[] {
  const out: string[] = [];
  for (const q of queries) {
    const t = q.trim();
    const bare = t.replace(/\s*(개발자|담당자|매니저|엔지니어|직무|직)$/, '').trim();
    out.push(t, bare);
    if (/^[가-힣]{4,}$/.test(bare)) out.push(bare.slice(0, 2));
    // 회사 채용 사이트는 영어 직무 이름을 많이 쓴다 (Backend, Data Analyst)
    out.push(...roleSynonyms(bare).filter((w) => /^[a-z][a-z\s-]{3,}$/i.test(w)).slice(0, 2));
  }
  return [...new Set(out.filter((x) => x.length >= 2))].slice(0, 8);
}

/** 같은 검색을 몇 쪽 이어서 받는다 (최신 몇십 개만 보면 며칠 전 공고가 다 빠진다) */
async function searchPages(keyword: string, o: SearchOptions, pages: number): Promise<{ jobs: JobPosting[]; next: string | null; total: number }> {
  const out: JobPosting[] = [];
  let cursor: string | undefined;
  let total = 0;
  for (let i = 0; i < pages; i++) {
    const r = await searchJobs(keyword, { ...o, cursor });
    out.push(...r.jobs);
    total = r.total;
    if (!r.next) break;
    cursor = r.next;
  }
  return { jobs: out, next: null, total };
}

export async function recommendJobs(interest: JobInterest, limit = 100): Promise<ScoredJob[]> {
  const queries = interestQueries(interest);
  if (!queries.length) return [];
  // 최신순은 본문 없는 공고가 대부분이라, 요건까지 주는 사이트(점핏, 회사 채용페이지)도 함께 찾는다
  const loc = interest.location || undefined;
  const calls = [
    // 직무마다 100개씩 두 쪽 (최근 며칠 치)
    ...queries.map((k) => searchPages(k, { limit: 100, location: loc }, 2)),
    ...queries.slice(0, 2).flatMap((k) => ['jumpit', 'greenhouse'].map((source) => searchJobs(k, { limit: 20, location: loc, source }))),
  ];
  // 대기업, 공공기관, 외국계가 자기 채용 사이트에 올린 공고도 같은 말로 찾는다
  const careerCalls = careerTerms(queries).map((k) => careerBoardJobs('', k));
  const [pages, careerPages] = await Promise.all([Promise.allSettled(calls), Promise.allSettled(careerCalls)]);
  const ok = pages.filter((p): p is PromiseFulfilledResult<Awaited<ReturnType<typeof searchJobs>>> => p.status === 'fulfilled');
  const careers = careerPages.flatMap((p) => (p.status === 'fulfilled' ? p.value.jobs : []));
  if (!ok.length && !careers.length) throw (pages[0] as PromiseRejectedResult).reason;
  const near = (j: JobPosting) => !loc || !j.location || j.location.includes(loc);
  const all = rankJobs([...ok.flatMap((p) => p.value.jobs), ...careers.filter(near)], interest);
  // 회사 채용 사이트 공고는 본문이 없어 점수가 낮게 나오기 쉬워, 맞는 것 몇 개는 꼭 넣는다
  const fromCareers = all.filter((j) => j.id.startsWith('career-')).slice(0, Math.min(15, Math.floor(limit / 3)));
  const keep = new Set(fromCareers.map((j) => j.id));
  const ranked = [...fromCareers, ...all.filter((j) => !keep.has(j.id)).slice(0, limit - fromCareers.length)].sort((a, b) => b.score - a.score);
  // 점핏은 상세에만 자격요건과 기술이 있어서, 추천 상위 공고는 상세를 붙여 다시 점수를 매긴다
  const enrich = ranked.filter((j) => !j.hasDetail && j.source === '점핏').slice(0, 12);
  if (!enrich.length) return ranked;
  const details = new Map((await Promise.allSettled(enrich.map((j) => jobDetail(j.id, false)))).flatMap((r) => (r.status === 'fulfilled' && r.value ? [[r.value.id, r.value] as const] : [])));
  return rankJobs(
    ranked.map((j) => details.get(j.id) ?? j),
    interest,
  ).slice(0, limit);
}
