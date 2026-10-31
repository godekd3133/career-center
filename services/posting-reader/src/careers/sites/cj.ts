import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { fromHtml, innerOf, orNull, type CareerDetail } from '../detail.ts';

/** CJ 채용 (recruit.cj.net): JSON 목록. 마감된 공고도 섞여 있어 열린 것만 남긴다 */

const BASE = 'https://recruit.cj.net/recruit/ko/recruit/recruit';
const TARGET: Record<string, string> = { A: '신입', B: '경력', C: '인턴', E: '신입/경력' };

interface CjItem {
  gubun?: string;
  zz_jo_num?: string;
  zz_title?: string;
  compnm?: string;
  zz_target_1?: string;
  job_cd_nm?: string;
  location_cd_nm?: string;
  zz_str_dt_str?: string;
  zz_end_dt_str?: string | null;
  zz_till_hire?: string;
  dday?: number;
  zz_close_yn?: string;
}

export function parseCj(json: string): CareerJob[] {
  const list = (JSON.parse(json) as { ds_newRecruitList?: CjItem[] }).ds_newRecruitList ?? [];
  return list
    .filter((j) => j.zz_jo_num && j.zz_close_yn !== 'Y' && j.dday !== 0)
    .map((j) => ({
      id: `cj-${j.zz_jo_num}`,
      company: j.compnm?.trim() || 'CJ',
      title: (j.zz_title ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
      career: TARGET[j.zz_target_1 ?? ''] ?? '',
      field: j.job_cd_nm?.trim() ?? '',
      location: j.location_cd_nm?.trim() ?? '',
      startDate: ymd(j.zz_str_dt_str),
      deadline: j.zz_till_hire === 'Y' || j.dday === 88888 ? null : ymd(j.zz_end_dt_str) || null,
      url: j.gubun === '2' ? `${BASE}/bestDetail.fo?direct=N&zz_jo_num=${encodeURIComponent(j.zz_jo_num!)}` : `${BASE}/detail.fo?zz_jo_num=${encodeURIComponent(j.zz_jo_num!)}`,
    }))
    .filter((j) => j.title);
}

/** 상세 HTML: 본문은 detail-list 안에 있다. 통이미지 공고(포스터)는 그림 하나뿐이다 */
export function parseCjDetail(html: string, url: string): CareerDetail | null {
  const body = innerOf(html, 'detail-list');
  if (!body) return null;
  const d = fromHtml(body.replace(/<style\b[\s\S]*?<\/style>/gi, ''), url);
  // 포스터 위 투명 링크 글자(공고리스트, 채용블로그)는 본문이 아니다
  if (/poster_type/.test(body)) return orNull({ text: '', images: d.images });
  return orNull(d);
}

export const cj: CareerSite = {
  id: 'cj',
  label: 'CJ 채용',
  companies: /^(cj|씨제이)/,
  async detail(id) {
    // 목록에서 J로 시작하는 번호는 bestDetail, 숫자만이면 detail 화면이다
    const url = /^J/.test(id) ? `${BASE}/bestDetail.fo?direct=N&zz_jo_num=${encodeURIComponent(id)}` : `${BASE}/detail.fo?zz_jo_num=${encodeURIComponent(id)}`;
    return parseCjDetail(await politeRequest(url, { accept: 'text/html' }), url);
  },
  async list() {
    const jobs: CareerJob[] = [];
    // 한 쪽에 50개씩, 넉넉히 4쪽까지만
    for (let page = 1; page <= 4; page++) {
      const body = JSON.stringify({ pageVal: String(page), pageIndex: '50', orderDesc: '1', sch_title: '', arrGubun: '', arrRecBu: '', arrRecJob: '', arrRecArea: '', schArea: 'N' });
      const raw = await politeRequest(`${BASE}/searchNewGonggoList.fo`, { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
      const parsed = JSON.parse(raw) as { ds_newRecruitList?: unknown[] };
      jobs.push(...parseCj(raw));
      if ((parsed.ds_newRecruitList?.length ?? 0) < 50) break;
    }
    return jobs;
  },
};
