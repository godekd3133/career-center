import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { fromHtml, orNull, type CareerDetail } from '../detail.ts';

/** 카카오 채용 (careers.kakao.com): 공개 JSON API. 분야(part)마다 따로 묻는다, 한 쪽에 15개 */

const BASE = 'https://careers.kakao.com';
const PARTS = ['TECHNOLOGY', 'BUSINESS_SERVICES', 'DESIGN', 'STAFF'];

interface KkItem {
  realId?: string;
  jobOfferTitle?: string;
  companyName?: string;
  jobTypeName?: string;
  locationName?: string;
  regDate?: string;
  endDate?: string | null;
  closeFlag?: boolean;
}

/** 제목 끝의 "(경력)", "(신입/경력)"에서 신입/경력을 읽는다 */
export function careerFromTitle(title: string): string {
  const m = title.match(/\((신입\s*\/\s*경력|경력\s*\/\s*신입|신입|경력|인턴|체험형\s*인턴|채용연계형\s*인턴)\)/);
  return m ? m[1].replace(/\s/g, '').replace('경력/신입', '신입/경력') : '';
}

export function parseKakao(json: string): { jobs: CareerJob[]; totalPage: number } {
  const d = JSON.parse(json) as { jobList?: KkItem[]; totalPage?: number };
  const jobs = (d.jobList ?? [])
    .filter((j) => j.realId && j.jobOfferTitle && !j.closeFlag)
    .map((j) => ({
      id: `kakao-${j.realId}`,
      company: j.companyName?.trim() || '카카오',
      title: j.jobOfferTitle!.trim(),
      career: careerFromTitle(j.jobOfferTitle!),
      field: j.jobTypeName?.trim() ?? '',
      location: j.locationName?.trim() ?? '',
      startDate: ymd(j.regDate),
      deadline: ymd(j.endDate) || null,
      url: `${BASE}/jobs/${encodeURIComponent(j.realId!)}`,
    }));
  return { jobs, totalPage: d.totalPage ?? 1 };
}

/** 상세 JSON: 대개 introduction 하나에 조직 소개부터 우대사항까지 HTML로 들어 있다 */
export function parseKakaoDetail(json: string): CareerDetail | null {
  const d = JSON.parse(json) as { introduction?: string; workContentDesc?: string; qualification?: string; jobOfferProcessDesc?: string };
  const html = [d.introduction, d.workContentDesc, d.qualification, d.jobOfferProcessDesc].filter(Boolean).join('\n');
  return orNull(fromHtml(html, BASE));
}

export const kakao: CareerSite = {
  id: 'kakao',
  label: '카카오 채용',
  companies: /^(카카오|kakao)/,
  detail: async (id) => parseKakaoDetail(await politeRequest(`${BASE}/public/api/job-detail?id=${encodeURIComponent(id)}`)),
  async list() {
    const byId = new Map<string, CareerJob>();
    for (const part of PARTS) {
      for (let page = 1; page <= 6; page++) {
        const r = parseKakao(await politeRequest(`${BASE}/public/api/job-list?part=${part}&company=ALL&page=${page}`));
        for (const j of r.jobs) byId.set(j.id, j);
        if (page >= r.totalPage || !r.jobs.length) break;
      }
    }
    return [...byId.values()];
  },
};
