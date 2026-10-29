import { careerFits, careerOf, cleanTitle, filled, dedupeJobs, sameJob, interestQueries, rankJobs, type CompanySize, type JobInterest, type JobPosting, type ScoredJob } from '@cc/core';
import { ProviderError } from './providers/types.ts';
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
    postedAt: j.postedAt,
    collectedAt: j.collectedAt ?? j.postedAt,
    color: j.color || '#e8e4f8',
    postingText: parts.join('\n\n').slice(0, 30000),
    // 사람인처럼 키워드를 늘어놓은 한 줄 요약은 본문으로 치지 않는다
    hasDetail: body.length > 200 || reqs.length > 0,
  };
}

async function get<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${ORIGIN()}${path}`, { headers: headers(), signal: AbortSignal.timeout(10000) });
  } catch {
    throw new ProviderError('공고를 불러오지 못했어요. 잠시 후 다시 해 주세요.', 503);
  }
  if (res.status === 401 || res.status === 403) throw new ProviderError('지금은 공고를 불러올 수 없어요. 잠시 후 다시 해 주세요.', 502);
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
      const images = d.posting?.imageUrls ?? [];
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

/** 원문 읽기 서버로 이 공고를 낸 회사의 공식 홈페이지와 규모를 찾아 기억한다 */
async function learnCompanyHomepage(job: JobPosting) {
  if (!READER() || (await companyChecked(job.company))) return;
  let url: string | null = READABLE.test(new URL(job.url).hostname) ? job.url : null;
  if (!url) {
    // 잡플래닛처럼 읽을 수 없는 사이트면 같은 회사가 다른 사이트에 낸 공고에서
    const others = await searchJobs(job.company.replace(/\(주\)|㈜|주식회사/g, '').trim(), { limit: 30, keepTwins: true }).catch(() => null);
    url = others?.jobs.find((o) => companyKey(o.company) === companyKey(job.company) && READABLE.test(new URL(o.url).hostname))?.url ?? null;
  }
  if (!url) return;
  const info = await cached(`h:${url}`, 24 * 3600_000, async () => {
    try {
      const res = await fetch(`${READER()}/v1/homepage?url=${encodeURIComponent(url!)}`, {
        headers: process.env.READER_TOKEN ? { Authorization: `Bearer ${process.env.READER_TOKEN}` } : {},
        signal: AbortSignal.timeout(60000),
      });
      return res.ok ? ((await res.json()) as { homepage: string | null; size?: CompanySize | null; employees?: number | null }) : null;
    } catch {
      return null;
    }
  });
  if (info) await learnCompany(job.company, info);
}

/** 공고 하나의 상세. 목록에 없는 자격요건이 붙어 오고, 그래도 본문이 없으면 원문을 읽어 온다 */
export async function jobDetail(id: string, readOriginals = true): Promise<JobPosting | null> {
  const data = await cached(`d:${id}`, 10 * 60_000, () => get<{ job?: YioJob }>(`/api/jobs/${encodeURIComponent(id.slice(0, 180))}`));
  if (!data.job || data.job.isDemo) return null;
  const job = toPosting(data.job);
  // 사용자가 연 공고면, 회사 로고를 보여 주려고 회사 홈페이지도 뒤에서 알아 둔다
  if (readOriginals) void learnCompanyHomepage(job).catch(() => undefined);
  const [sized] = await withSize([job]);
  if (job.hasDetail || !READER() || !readOriginals) return sized;

  // 1) 이 공고 원문
  let original = await readOriginal(job.url);
  // 2) 원문을 읽을 수 없는 사이트(잡플래닛 등)면, 같은 공고가 올라온 다른 사이트에서
  if (!original) {
    // YIO 검색은 회사 이름만 넣어야 잘 찾는다
    const others = await searchJobs(job.company.replace(/\(주\)|㈜|주식회사/g, '').trim(), { limit: 30, keepTwins: true }).catch(() => null);
    const twin = others?.jobs.find((o) => o.id !== job.id && sameJob(o, job) && READABLE.test(new URL(o.url).hostname));
    if (twin) original = await readOriginal(twin.url);
  }
  if (!original) return sized;
  // 본문을 그림으로만 올린 공고는 글 대신 그림을 붙인다
  const images = original.images.length ? original.images : undefined;
  if (original.text.length < 80) return { ...sized, images };
  return { ...sized, images, postingText: [original.text, job.postingText].filter(Boolean).join('\n\n').slice(0, 30000), hasDetail: true };
}

export async function searchJobs(keyword: string, o: SearchOptions = {}): Promise<{ jobs: JobPosting[]; next: string | null; total: number }> {
  const q = new URLSearchParams({ keyword: keyword.slice(0, 100), limit: String(Math.min(40, o.limit ?? 20)), sortOrder: 'newest' });
  if (o.career) q.set('career', o.career.slice(0, 20));
  if (o.location) q.set('location', o.location.slice(0, 20));
  if (o.cursor) q.set('cursor', o.cursor.slice(0, 600));
  if (o.source) q.set('source', o.source.slice(0, 30));
  const data = await cached(`s:${q}`, 3 * 60_000, () => get<YioPage>(`/api/jobs?${q}`));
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

/** 내 직무와 기술로 여러 번 찾아 합친 뒤, 나와 맞는 순서로 돌려준다 */
export async function recommendJobs(interest: JobInterest, limit = 30): Promise<ScoredJob[]> {
  const queries = interestQueries(interest);
  if (!queries.length) return [];
  // 최신순은 본문 없는 공고가 대부분이라, 요건까지 주는 사이트(점핏, 회사 채용페이지)도 함께 찾는다
  const loc = interest.location || undefined;
  const calls = [
    ...queries.map((k) => searchJobs(k, { limit: 40, location: loc })),
    ...queries.slice(0, 2).flatMap((k) => ['jumpit', 'greenhouse'].map((source) => searchJobs(k, { limit: 20, location: loc, source }))),
  ];
  const pages = await Promise.allSettled(calls);
  const ok = pages.filter((p): p is PromiseFulfilledResult<Awaited<ReturnType<typeof searchJobs>>> => p.status === 'fulfilled');
  if (!ok.length) throw (pages[0] as PromiseRejectedResult).reason;
  const ranked = rankJobs(
    ok.flatMap((p) => p.value.jobs),
    interest,
  ).slice(0, limit);
  // 점핏은 상세에만 자격요건과 기술이 있어서, 추천 상위 공고는 상세를 붙여 다시 점수를 매긴다
  const enrich = ranked.filter((j) => !j.hasDetail && j.source === '점핏').slice(0, 12);
  if (!enrich.length) return ranked;
  const details = new Map((await Promise.allSettled(enrich.map((j) => jobDetail(j.id, false)))).flatMap((r) => (r.status === 'fulfilled' && r.value ? [[r.value.id, r.value] as const] : [])));
  return rankJobs(
    ranked.map((j) => details.get(j.id) ?? j),
    interest,
  ).slice(0, limit);
}
