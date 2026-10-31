import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { composeParts, orNull, type CareerDetail } from '../detail.ts';

/** 삼성 채용 (samsungcareers.com): 목록은 서버가 그린 HTML 조각, 쪽 번호로 넘긴다 */

const BASE = 'https://www.samsungcareers.com';
const text = (s = '') => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function parseSamsung(html: string): { jobs: CareerJob[]; pages: number } {
  const pages = Number(html.match(/class="divCnt"[^>]*data-max="(\d+)"/)?.[1] ?? html.match(/data-max="(\d+)"[^>]*class="divCnt"/)?.[1] ?? 1);
  const jobs: CareerJob[] = [];
  for (const li of html.split(/<li\b/).slice(1)) {
    const seq = li.match(/<a[^>]+data-value="([\d,]+)"/)?.[1]?.replace(/,/g, '');
    const title = text(li.match(/<h3[^>]*class="[^"]*\btitle\b[^"]*"[^>]*>([\s\S]*?)<\/h3>/)?.[1]);
    if (!seq || !title) continue;
    const company = text(li.match(/<p[^>]*class="[^"]*\bcompany\b[^"]*"[^>]*>([\s\S]*?)<\/p>/)?.[1]);
    const info = li.match(/<p[^>]*class="[^"]*\binfo\b[^"]*"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? '';
    const career = text(info.match(/<span[^>]*>([\s\S]*?)<\/span>/)?.[1]);
    const period = text(li.match(/<span[^>]*class="[^"]*\bperiod\b[^"]*"[^>]*>([\s\S]*?)<\/span>/)?.[1]);
    const [start, end] = period.split('~').map((d) => ymd(d));
    const fields = [...li.matchAll(/<span[^>]*class="[^"]*\bflag\b[^"]*\bgrey\b[^"]*"[^>]*>([\s\S]*?)<\/span>/g)].map((m) => text(m[1])).filter(Boolean);
    jobs.push({ id: `samsung-${seq}`, company: company || '삼성', title, career, field: fields.slice(0, 3).join(', '), location: '', startDate: start ?? '', deadline: end || null, url: `${BASE}/hr/?no=${seq}` });
  }
  return { jobs, pages: Number.isFinite(pages) && pages > 0 ? pages : 1 };
}

interface SsItem {
  titleKr?: string;
  taskKr?: string;
  qlfctKr?: string;
  favorKr?: string;
  workPlaceKr?: string;
  memoKr?: string;
}

/** 상세 JSON: 직무(items)마다 주요 업무, 자격요건, 우대사항, 근무지가 있다 */
export function parseSamsungDetail(json: string): CareerDetail | null {
  const d = (JSON.parse(json) as { data?: { result?: { qlfctKr?: string; processKr?: string }; items?: SsItem[] } }).data;
  const parts = (d?.items ?? []).map((i) => ({ title: i.titleKr, duties: i.taskKr, requirements: i.qlfctKr, preferred: i.favorKr, extra: [['근무지', i.workPlaceKr ?? ''], ['기타', i.memoKr ?? '']] as [string, string][] }));
  return orNull({ text: composeParts(parts, [['지원 자격', d?.result?.qlfctKr ?? ''], ['채용 절차', d?.result?.processKr ?? '']]), images: [] });
}

export const samsung: CareerSite = {
  id: 'samsung',
  label: '삼성 채용',
  companies: /^(삼성|samsung|제일기획|에스원|호텔신라|신라)/,
  detail: async (id) => parseSamsungDetail(await politeRequest(`${BASE}/recruit/detail.data?seqno=${encodeURIComponent(id)}&strCode=`)),
  async list() {
    const out: CareerJob[] = [];
    for (let page = 1; page <= 10; page++) {
      const body = `currentPageNo=${page}&intNo=0&strVal=&strTxt=&strKey=&strCompany=&strType=&strOrderBy=&strEntity=`;
      const r = parseSamsung(await politeRequest(`${BASE}/hr/list.data`, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' }, accept: 'text/html' }));
      out.push(...r.jobs);
      if (page >= r.pages || !r.jobs.length) break;
    }
    return out;
  },
};
