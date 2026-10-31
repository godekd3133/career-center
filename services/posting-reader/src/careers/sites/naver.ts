import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { fromHtml, innerOf, orNull, type CareerDetail } from '../detail.ts';

/** 네이버 채용 (recruit.navercorp.com): JSON 목록, 한 쪽에 10개 */

const BASE = 'https://recruit.navercorp.com';
const AREA: Record<string, string> = { '0010': '분당', '0020': '서울', '0030': '춘천', '0040': '세종', '0050': '글로벌' };
const COMPANY: Record<string, string> = { NAVER: '네이버', 'NAVER WEBTOON': '네이버웹툰', 'NAVER Cloud': '네이버클라우드', SNOW: '스노우', 'NAVER I&S': '네이버아이앤에스' };

interface NvItem {
  annoId?: number;
  annoSubject?: string;
  sysCompanyCdNm?: string;
  entTypeCdNm?: string;
  classCdNm?: string;
  subJobCdNm?: string;
  workAreaCd?: string;
  staYmdTime?: string;
  endYmdTime?: string;
}

export function parseNaver(json: string): { jobs: CareerJob[]; total: number } {
  const d = JSON.parse(json) as { totalSize?: number; list?: NvItem[] };
  const jobs = (d.list ?? [])
    .filter((j) => j.annoId && j.annoSubject)
    .map((j) => ({
      id: `naver-${j.annoId}`,
      company: COMPANY[j.sysCompanyCdNm?.trim() ?? ''] ?? (j.sysCompanyCdNm?.trim() || '네이버'),
      title: j.annoSubject!.trim(),
      career: j.entTypeCdNm === '무관' ? '신입/경력' : (j.entTypeCdNm ?? ''),
      field: j.subJobCdNm?.trim() || j.classCdNm?.trim() || '',
      location: AREA[j.workAreaCd ?? ''] ?? '',
      startDate: ymd(j.staYmdTime),
      deadline: ymd(j.endYmdTime) || null,
      url: `${BASE}/rcrt/view.do?annoId=${j.annoId}&lang=ko`,
    }));
  return { jobs, total: d.totalSize ?? jobs.length };
}

/** 상세 HTML: 본문은 detail_wrap 안에 있다 */
export function parseNaverDetail(html: string, url: string): CareerDetail | null {
  const body = innerOf(html, 'detail_wrap');
  return body ? orNull(fromHtml(body, url)) : null;
}

export const naver: CareerSite = {
  id: 'naver',
  label: '네이버 채용',
  companies: /^(네이버|naver|스노우)/,
  detail: async (id) => {
    const url = `${BASE}/rcrt/view.do?annoId=${encodeURIComponent(id)}&lang=ko`;
    return parseNaverDetail(await politeRequest(url, { accept: 'text/html' }), url);
  },
  async list() {
    const out: CareerJob[] = [];
    for (let at = 0; at < 100; at += 10) {
      const r = parseNaver(await politeRequest(`${BASE}/rcrt/loadJobList.do?firstIndex=${at}`));
      out.push(...r.jobs);
      if (!r.jobs.length || at + 10 >= r.total) break;
    }
    return out;
  },
};
