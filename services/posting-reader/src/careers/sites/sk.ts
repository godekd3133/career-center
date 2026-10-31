import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { fromHtml, innerOf, orNull, type CareerDetail } from '../detail.ts';

/** SK 채용 (skcareers.com): JSON 목록 한 번에 모두. 검색어는 주소에 넣지 않는다 (robots.txt가 막은 꼴) */

const BASE = 'https://www.skcareers.com';

interface SkItem {
  noticeID?: string;
  title?: string;
  corpName?: string;
  recruitType?: string;
  jobRole?: string;
  workingArea?: string;
  start?: string;
  end?: string;
  remainDay?: number;
}

export function parseSk(json: string): CareerJob[] {
  const list = (JSON.parse(json) as { list?: SkItem[] }).list ?? [];
  return list
    .filter((j) => j.noticeID && j.title && (j.remainDay ?? 0) >= 0)
    .map((j) => ({
      id: `sk-${j.noticeID}`,
      company: j.corpName?.trim() || 'SK',
      title: j.title!.trim(),
      career: j.recruitType === '무관' ? '신입/경력' : (j.recruitType?.trim() ?? ''),
      field: (j.jobRole ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 3).join(', '),
      location: j.workingArea?.trim() ?? '',
      startDate: ymd(j.start),
      deadline: ymd(j.end) || null,
      url: `${BASE}/Recruit/Detail/${encodeURIComponent(j.noticeID!)}`,
    }));
}

/** 상세 HTML: 본문은 detail-content-wrapper 안에 있다 */
export function parseSkDetail(html: string, url: string): CareerDetail | null {
  const body = innerOf(html, 'detail-content-wrapper');
  return body ? orNull(fromHtml(body, url)) : null;
}

export const sk: CareerSite = {
  id: 'sk',
  label: 'SK 채용',
  companies: /^(sk|에스케이)/,
  detail: async (id) => {
    const url = `${BASE}/Recruit/Detail/${encodeURIComponent(id)}`;
    return parseSkDetail(await politeRequest(url, { accept: 'text/html' }), url);
  },
  async list() {
    const body = 'sort=2&searchText=&corpCode=&jobRole=&recruitType=&workingType=&workingRegion=';
    return parseSk(await politeRequest(`${BASE}/Recruit/GetRecruitList`, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }));
  },
};
