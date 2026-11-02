import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { isUsable, postingFromHtml, siteOf, toPostingText, type Posting } from './extract.ts';
import { politeGet, ReadError, USER_AGENT } from './fetcher.ts';
import { companyByName, companyOf } from './homepage.ts';
import { companyCareerDetail, companyCareerJobs, groupCareerJobs, type SiteGroup } from './careers/index.ts';
import './careers/sites.ts';

/**
 * 공고 원문 읽기 서버 (posting-reader).
 * 커리어센터 사용자가 공고를 열거나 목표로 고를 때, 그 공고 한 건의 원문을 읽어
 * 주요 업무, 자격요건, 우대사항으로 나눠 돌려준다. 미리 대량으로 모으지 않는다.
 *
 *   GET /health
 *   GET /v1/posting?url=<공고 주소>   (Authorization: Bearer <READER_TOKEN>)
 *   GET /v1/company-jobs?company=<회사 이름>  그 그룹 채용 사이트에 지금 열린 공고
 *   GET /v1/company-job?id=<사이트id-원래id>  그 공고 한 건의 본문 { detail: { text, images } }
 *   GET /v1/career-jobs?group=<대기업|공공기관|외국계|스타트업>&q=<검색어>  여러 채용 사이트의 열린 공고를 한꺼번에
 *   GET /v1/homepage?url=<공고 주소>  공고를 낸 회사의 공식 홈페이지, 로고, 규모 { homepage, logo, size, employees }
 *   GET /v1/company?name=<회사 이름>  회사 이름으로 찾은 홈페이지, 로고, 규모 (공고 주소가 없거나 읽을 수 없는 사이트일 때)
 */

const TOKEN = process.env.READER_TOKEN || '';
// 운영(Azure App Service 포함)에서는 토큰 없이 열지 않는다
const PRODUCTION = process.env.NODE_ENV === 'production' || !!process.env.WEBSITE_SITE_NAME;
if (PRODUCTION && !TOKEN) {
  console.error('posting-reader: 운영 환경에서는 READER_TOKEN이 필요해요. 시작하지 않아요.');
  process.exit(1);
}
const PORT = Number(process.env.PORT || 4420);
const CACHE_MS = 24 * 3600_000;
const cache = new Map<string, { at: number; value: unknown; status: number }>();

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function authorized(req: IncomingMessage): boolean {
  if (!TOKEN) return true; // 로컬 개발
  const got = Buffer.from((req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''));
  const want = Buffer.from(TOKEN);
  return got.length === want.length && timingSafeEqual(got, want);
}

async function read(url: string): Promise<Posting & { postingText: string }> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new ReadError('공고 주소를 다시 확인해 주세요.', 400);
  }
  if (u.protocol !== 'https:') throw new ReadError('https 주소만 읽어요.', 400);
  const site = siteOf(u);
  if (!site) throw new ReadError('아직 읽을 수 없는 채용 사이트예요.', 422);

  let pageTitle = '';
  // 첫 페이지에서 바로 꺼낼 수 있는 사이트(원티드)는 그것부터
  if (site.fromPage) {
    const html = await politeGet(u.toString());
    const quick = site.fromPage(html);
    if (quick?.sections) {
      const p: Posting = { url, source: site.label, title: quick.title ?? '', sections: quick.sections, text: quick.text ?? '', images: 0 };
      return { ...p, postingText: toPostingText(p) };
    }
  }
  for (const bodyUrl of site.bodyUrls(u)) {
    const html = await politeGet(bodyUrl);
    const p = postingFromHtml(url, site, html, pageTitle, bodyUrl);
    if (isUsable(p)) return { ...p, postingText: toPostingText(p) };
    pageTitle ||= p.title;
    // 본문을 그림으로만 올린 공고: 글은 없지만 그림을 돌려준다 (앱이 그림을 보여 주고, AI가 읽을 수 있게)
    if (p.images > 0) return { ...p, postingText: '' };
  }
  throw new ReadError('공고 본문을 찾지 못했어요.', 422);
}

const server = createServer(async (req, res) => {
  const u = new URL(req.url ?? '/', 'http://local');
  if (req.method === 'GET' && u.pathname === '/health') return send(res, 200, { ok: true, agent: USER_AGENT });
  if (req.method !== 'GET' || (u.pathname !== '/v1/posting' && u.pathname !== '/v1/homepage' && u.pathname !== '/v1/company' && u.pathname !== '/v1/company-jobs' && u.pathname !== '/v1/company-job' && u.pathname !== '/v1/career-jobs')) return send(res, 404, { error: '없는 주소예요.' });
  if (!authorized(req)) return send(res, 401, { error: '인증이 필요해요.' });
  if (u.pathname === '/v1/career-jobs') {
    const g = u.searchParams.get('group') ?? '';
    const group = (['대기업', '공공기관', '외국계', '스타트업'] as const).includes(g as SiteGroup) ? (g as SiteGroup) : '';
    try {
      return send(res, 200, await groupCareerJobs(group, (u.searchParams.get('q') ?? '').slice(0, 60)));
    } catch (e) {
      console.error(e);
      return send(res, 500, { error: '잠깐 문제가 생겼어요.' });
    }
  }
  if (u.pathname === '/v1/company-jobs') {
    const company = (u.searchParams.get('company') ?? '').slice(0, 60);
    try {
      return send(res, 200, { results: await companyCareerJobs(company) });
    } catch (e) {
      const status = e instanceof ReadError ? e.status : 500;
      return send(res, status, { error: e instanceof ReadError ? e.message : '잠깐 문제가 생겼어요.' });
    }
  }
  if (u.pathname === '/v1/company-job') {
    const id = (u.searchParams.get('id') ?? '').slice(0, 60);
    const key = `job:${id}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return send(res, hit.status, hit.value);
    try {
      const detail = await companyCareerDetail(id);
      const [status, body] = detail ? [200, { detail }] : [404, { error: '공고 본문을 찾지 못했어요.' }];
      cache.set(key, { at: Date.now(), value: body, status });
      return send(res, status, body);
    } catch (e) {
      const status = e instanceof ReadError ? e.status : 500;
      const body = { error: e instanceof ReadError ? e.message : '잠깐 문제가 생겼어요.' };
      if (!(e instanceof ReadError)) console.error(e);
      // 막힌 곳은 하루 동안 다시 두드리지 않는다
      if (status === 451 || status === 422 || status === 404) cache.set(key, { at: Date.now(), value: body, status });
      return send(res, status, body);
    }
  }
  if (u.pathname === '/v1/homepage' || u.pathname === '/v1/company') {
    const byName = u.pathname === '/v1/company';
    const arg = (u.searchParams.get(byName ? 'name' : 'url') ?? '').slice(0, byName ? 80 : 600);
    const key = `${byName ? 'co' : 'home'}:${arg}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS * 7) return send(res, hit.status, hit.value);
    try {
      const body = byName ? await companyByName(arg) : await companyOf(arg);
      cache.set(key, { at: Date.now(), value: body, status: 200 });
      return send(res, 200, body);
    } catch (e) {
      const status = e instanceof ReadError ? e.status : 500;
      return send(res, status, { error: e instanceof ReadError ? e.message : '잠깐 문제가 생겼어요.' });
    }
  }
  const url = (u.searchParams.get('url') ?? '').slice(0, 600);
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return send(res, hit.status, hit.value);
  try {
    const posting = await read(url);
    cache.set(url, { at: Date.now(), value: { posting }, status: 200 });
    send(res, 200, { posting });
  } catch (e) {
    const status = e instanceof ReadError ? e.status : 500;
    const body = { error: e instanceof ReadError ? e.message : '잠깐 문제가 생겼어요.' };
    if (!(e instanceof ReadError)) console.error(e);
    // 막힌 곳이나 그림 공고도 잠시 기억해서 같은 주소를 다시 두드리지 않는다
    if (status === 451 || status === 422 || status === 404) cache.set(url, { at: Date.now(), value: body, status });
    send(res, status, body);
  }
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
});

server.listen(PORT, () => console.log(`posting-reader :${PORT} (${TOKEN ? '토큰 필요' : '토큰 없음, 로컬 전용'})`));
