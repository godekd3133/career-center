import { siteOf } from './extract.ts';
import { allowedTarget, politeGet, ReadError } from './fetcher.ts';

/**
 * 공고를 낸 회사의 공식 홈페이지 주소를 찾는다 (회사 로고를 홈페이지에서 가져오려고).
 * 채용 사이트 공고 페이지나 회사 소개 페이지에 적힌 "홈페이지" 링크를 읽는다.
 */

// 회사 홈페이지가 아닌 주소 (채용 사이트, 검색, SNS, 지도 등)
const NOT_HOME = /(saramin|jobkorea|wanted|jumpit|incruit|jobplanet|rocketpunch|catch\.co|linkareer|google|naver|daum|kakao|facebook|instagram|youtube|youtu\.be|twitter|x\.com|linkedin|blog\.|tistory|notion\.site|nicebizinfo|dataline|apple\.com|microsoft|adobe)/i;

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
  for (const m of html.matchAll(/(홈페이지|홈 페이지|웹사이트|Homepage|Website)[\s\S]{0,240}?((?:https?:)?\/\/[^\s"'<>]+|www\.[^\s"'<>]+)/gi)) candidates.push(m[2]);
  // 홈 버튼이나 "홈페이지" 글자가 붙은 링크
  for (const m of html.matchAll(/<a[^>]+href="(https?:\/\/[^"]+)"[^>]*(?:class="[^"]*(?:home|homepage)[^"]*"|>\s*(?:홈페이지|홈페이지 바로가기|https?:\/\/[^<]+)\s*<)/gi)) candidates.push(m[1]);
  for (const c of candidates) {
    const n = normalize(c);
    if (n) return n;
  }
  return null;
}

/** 사이트마다 홈페이지가 적혀 있을 만한 페이지 (가까운 것부터) */
async function pagesFor(url: URL): Promise<string[]> {
  const site = siteOf(url);
  if (!site) return [];
  if (site.id === 'saramin') return [url.toString()];
  if (site.id === 'jobkorea') {
    // 공고 페이지에서 회사 소개 페이지 주소를 찾는다
    const page = await politeGet(url.toString());
    const co = page.match(/\/Recruit\/Co_Read\/C\/[\w-]+/)?.[0];
    return co ? [`https://www.jobkorea.co.kr${co}`] : [];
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
  const info: CompanyInfo = { homepage: null, size: null, employees: null };
  for (const p of await pagesFor(u)) {
    const html = await politeGet(p);
    info.homepage ??= findHomepage(html);
    if (!info.size) Object.assign(info, Object.fromEntries(Object.entries(findCompanySize(html)).filter(([, v]) => v !== null)));
    if (info.homepage && info.size) break;
  }
  return info;
}

export async function homepageOf(postingUrl: string): Promise<string | null> {
  return (await companyOf(postingUrl)).homepage;
}
