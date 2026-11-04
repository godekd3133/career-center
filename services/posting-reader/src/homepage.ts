import { siteOf } from './extract.ts';
import { allowedTarget, politeGet, ReadError } from './fetcher.ts';

/**
 * 공고를 낸 회사의 공식 홈페이지 주소와 로고를 찾는다.
 * 채용 사이트 공고 페이지나 회사 소개 페이지에 적힌 "홈페이지" 링크와 회사 로고 그림을 읽는다.
 * 공고 주소가 없거나 읽을 수 없는 사이트(잡플래닛)면 회사 이름으로 잡코리아, 사람인 기업 검색을 한다.
 */

// 회사 홈페이지가 아닌 주소 (채용 사이트, 검색, SNS, 지도 등)
const NOT_HOME = /(saramin|jobkorea|wanted|jumpit|incruit|jobplanet|rocketpunch|catch\.co|linkareer|career\.co\.kr|albamon|alba\.co\.kr|work\.go\.kr|work24|peoplenjob|superookie|programmers|remember|greetinghr|ninehire|recruiter\.co\.kr|thevc|innoforest|kisline|creditjob|bizno|google|naver|daum|kakao|facebook|instagram|youtube|youtu\.be|twitter|x\.com|linkedin|blog\.|tistory|notion\.site|nicebizinfo|dataline|apple\.com|microsoft|adobe)/i;

function normalize(raw: string): string | null {
  let s = raw.trim().replace(/&amp;/g, '&').replace(/[)\].,;'"<>]+$/, '');
  if (!/^https?:\/\//i.test(s)) s = `https://${s.replace(/^\/\//, '')}`;
  try {
    const u = new URL(s);
    // IP 주소, 사용자 정보, 다른 포트가 붙은 주소는 홈페이지로 보지 않는다
    if (!/\./.test(u.hostname) || /^[\d.]+$|^\[/.test(u.hostname) || u.username || u.port || NOT_HOME.test(u.hostname)) return null;
    // 로고는 https로만 가져오므로 https origin으로 맞춘다
    return `https://${u.hostname}`;
  } catch {
    return null;
  }
}

/** 페이지 HTML에서 홈페이지 링크를 찾는다 */
export function findHomepage(html: string): string | null {
  const candidates: string[] = [];
  // "홈페이지" 글자 바로 뒤에 적힌 주소 (사람인 기업 정보 등)
  // 빈 칸이면 다음 항목(다른 줄, 광고)의 주소를 잘못 집지 않게 칸을 넘어가지 않는다
  for (const m of html.matchAll(/(홈페이지|홈 페이지|웹사이트|Homepage|Website)((?:(?!<th|<\/tr|<dt|<\/dl|<\/li|<\/td>\s*<t)[\s\S]){0,240}?)((?:https?:)?\/\/[^\s"'<>]+|www\.[^\s"'<>]+)/gi)) candidates.push(m[3]);
  // 홈 버튼이나 "홈페이지" 글자가 붙은 링크
  for (const m of html.matchAll(/<a[^>]+href="(https?:\/\/[^"]+)"[^>]*(?:class="[^"]*(?:home|homepage)[^"]*"|>\s*(?:홈페이지|홈페이지 바로가기|https?:\/\/[^<]+)\s*<)/gi)) candidates.push(m[1]);
  for (const c of candidates) {
    const n = normalize(c);
    if (n) return n;
  }
  return null;
}

/** 채용 사이트 페이지에 실린 회사 로고 그림 주소 (채용 사이트 자체 로고나 광고 그림은 아니다) */
export function findLogo(html: string): string | null {
  // 잡코리아: 페이지에 실린 그대로 (원본이 있으면 커리어센터 서버가 원본을 먼저 받는다)
  const jk = html.match(/imgs\.jobkorea\.co\.kr\/img1\/((?:_whitebg\/\d+X\d+\/)?Co_Logo\/Logo\/[\w/.-]+\.(?:png|jpe?g|gif|webp))/i)?.[1];
  if (jk) return `https://imgs.jobkorea.co.kr/img1/${jk}`;
  // 원티드: 회사 소개 페이지의 회사 정보(JSON-LD, 페이지 데이터)
  const wanted = html.match(/"logo":"(https:\/\/static\.wanted\.co\.kr\/images\/wdes\/[\w.-]+)"/)?.[1];
  if (wanted) return wanted;
  // 사람인: 회사 정보 페이지의 대표 그림(og:image)이 그 회사 로고다. 추천 회사 로고와 헷갈리지 않게 거기서만 꺼낸다
  const saramin = html.match(/og:image" content="(https:\/\/clogo\.saramin\.co\.kr\/company\/logo\/[\w/.-]+\.(?:png|jpe?g|gif|webp))"/i)?.[1];
  if (saramin) return saramin;
  const saraminOld = html.match(/(?:https?:)?\/\/pds\.saramin\.co\.kr\/company\/logo\/[\w/.-]+\.(?:png|jpe?g|gif|webp)/i)?.[0];
  if (saraminOld) return `https:${saraminOld.replace(/^https?:/, '')}`;
  return null;
}

/** 회사 이름을 견줄 수 있게: (주), 영문 이름 괄호, 공백을 뺀다 */
export const nameKey = (name: string) =>
  name
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/\(주\)|㈜|주식회사|\(유\)|유한회사|\(재\)|\(사\)|\(([^)]*)\)/g, '')
    .replace(/[\s.,·]/g, '')
    .toLowerCase();

/** 잡코리아 기업 검색 결과에서 이름이 똑같은 회사의 소개 페이지 */
export function companyPageFromSearch(html: string, name: string): string | null {
  const want = nameKey(name);
  if (!want) return null;
  // 기업 카드의 링크는 /Company/123 이거나 /Recruit/Co_Read/C/123 이다
  for (const m of html.matchAll(/<a href="https:\/\/www\.jobkorea\.co\.kr(\/Company\/\d+|\/Recruit\/Co_Read\/C\/[\w-]+)"[^>]*>([\s\S]{0,300}?)<\/a>/g)) {
    if (nameKey(m[2]) === want) return `https://www.jobkorea.co.kr${m[1]}`;
  }
  return null;
}

/** 사람인 기업 검색 결과에서 이름이 똑같은 회사의 기업정보 페이지 */
export function saraminPageFromSearch(html: string, name: string): string | null {
  const want = nameKey(name);
  if (!want) return null;
  for (const m of html.matchAll(/<a[^>]+href="(\/zf_user\/company-info\/view\?csn=[\w%=-]+)"[^>]*>([\s\S]{0,200}?)<\/a>/g)) {
    if (nameKey(m[2]) === want) return `https://www.saramin.co.kr${m[1]}`;
  }
  return null;
}

/** 사이트마다 홈페이지가 적혀 있을 만한 페이지 (가까운 것부터) */
async function pagesFor(url: URL): Promise<string[]> {
  const site = siteOf(url);
  if (!site) return [];
  if (site.id === 'saramin') return [url.toString()];
  if (site.id === 'jobkorea') {
    // 잡코리아 공고 페이지에 있는 회사 링크는 추천 공고의 다른 회사 것이라, 공고를 낸 회사 이름으로 기업 검색을 한다
    const page = await politeGet(url.toString());
    const name = page.match(/<meta name="writer" content="([^"]+)"/)?.[1];
    const co = name ? companyPageFromSearch(await politeGet(searchUrl(name)), name) : null;
    return co ? [co] : [];
  }
  if (site.id === 'wanted') {
    const page = await politeGet(url.toString());
    const id = page.match(/"company_id":(\d+)/)?.[1];
    return id ? [`https://www.wanted.co.kr/company/${id}`] : [];
  }
  return [url.toString()];
}

export type CompanySize = '대기업' | '중견기업' | '중소기업' | '스타트업' | '공공기관' | '외국계';

/** 회사 소개 페이지의 "기업구분", "기업형태", "사원수"로 규모를 짐작한다 */
export function findCompanySize(html: string): { size: CompanySize | null; employees: number | null } {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const kind = text.match(/(기업구분|기업형태|기업 형태|기업규모|기업 규모)\s*:?\s*(대기업|중견기업|중소기업|스타트업|공기업|공공기관|외국계|벤처기업|1000대기업)/)?.[2] ?? null;
  const emp = text.match(/(사원수|직원수|임직원 ?수|사원 수)\s*:?\s*([\d,]+)\s*명/)?.[2];
  const employees = emp ? Number(emp.replace(/,/g, '')) : null;
  const map: Record<string, CompanySize> = { 대기업: '대기업', '1000대기업': '대기업', 중견기업: '중견기업', 중소기업: '중소기업', 스타트업: '스타트업', 벤처기업: '스타트업', 공기업: '공공기관', 공공기관: '공공기관', 외국계: '외국계' };
  let size = kind ? map[kind] : null;
  if (!size && employees !== null) size = employees >= 1000 ? '대기업' : employees >= 300 ? '중견기업' : '중소기업';
  return { size, employees };
}

export interface CompanyInfo {
  homepage: string | null;
  /** 채용 사이트에 실린 회사 로고 그림 주소 */
  logo: string | null;
  size: CompanySize | null;
  employees: number | null;
}

export async function companyOf(postingUrl: string): Promise<CompanyInfo> {
  let u: URL;
  try {
    u = new URL(postingUrl);
  } catch {
    throw new ReadError('공고 주소를 다시 확인해 주세요.', 400);
  }
  if (u.protocol !== 'https:') throw new ReadError('https 주소만 읽어요.', 400);
  if (!allowedTarget(u)) throw new ReadError('아직 읽을 수 없는 채용 사이트예요.', 422);
  return infoFrom(await pagesFor(u));
}

async function infoFrom(pages: string[]): Promise<CompanyInfo> {
  const info: CompanyInfo = { homepage: null, logo: null, size: null, employees: null };
  for (const p of pages) {
    let html: string;
    try {
      html = await politeGet(p);
    } catch (e) {
      // 회사 소개 페이지 하나가 없어도 다음 페이지를 본다
      if (e instanceof ReadError && e.status === 404) continue;
      throw e;
    }
    info.homepage ??= findHomepage(html);
    info.logo ??= findLogo(html);
    if (!info.size) Object.assign(info, Object.fromEntries(Object.entries(findCompanySize(html)).filter(([, v]) => v !== null)));
    if (info.homepage && info.logo && info.size) break;
  }
  return info;
}

const searchWord = (name: string) => encodeURIComponent(name.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, '').replace(/\([^)]*\)/g, '').trim());
const searchUrl = (name: string) => `https://www.jobkorea.co.kr/Search/?stext=${searchWord(name)}&tabType=corp`;

/**
 * 회사 이름으로 잡코리아 기업 검색을 해서 이름이 똑같은 회사의 홈페이지, 로고, 규모를 찾는다.
 * 잡코리아에 로고나 홈페이지가 없으면 사람인 기업 검색에서 채운다.
 */
export async function companyByName(name: string): Promise<CompanyInfo> {
  if (!nameKey(name)) throw new ReadError('회사 이름을 다시 확인해 주세요.', 400);
  const jk = companyPageFromSearch(await politeGet(searchUrl(name)), name);
  const info = jk ? await infoFrom([jk]) : { homepage: null, logo: null, size: null, employees: null };
  if (info.homepage && info.logo) return info;
  const sr = saraminPageFromSearch(await politeGet(`https://www.saramin.co.kr/zf_user/search/company?searchword=${searchWord(name)}`), name);
  if (!sr) return info;
  const more = await infoFrom([sr]);
  return { homepage: info.homepage ?? more.homepage, logo: info.logo ?? more.logo, size: info.size ?? more.size, employees: info.employees ?? more.employees };
}

export async function homepageOf(postingUrl: string): Promise<string | null> {
  return (await companyOf(postingUrl)).homepage;
}
