import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { fromHtml, orNull, type CareerDetail } from '../detail.ts';

/** KT 그룹 채용 (recruit.kt.com): JSON 목록. 진행 중 목록에도 마감이 섞여 있어 접수 중(isInTime)만 남긴다 */

const BASE = 'https://recruit.kt.com';

interface KtItem {
  recruitNoticeSn?: number;
  title?: string;
  recruitNoticeName?: string;
  company?: string;
  recruitClassName?: string;
  recruitSectorList?: { recruitSectorName?: string }[];
  receiveStartDatetime?: string;
  receiveEndDatetime?: string;
  isInTime?: boolean;
}

export function parseKt(json: string): CareerJob[] {
  const d = JSON.parse(json) as { data?: KtItem[] };
  return (d.data ?? [])
    .filter((j) => j.recruitNoticeSn && j.isInTime && (j.title || j.recruitNoticeName))
    .map((j) => {
      // 모집 분야는 "직무-지역" 꼴
      const sectors = (j.recruitSectorList ?? []).map((s) => (s.recruitSectorName ?? '').trim()).filter(Boolean);
      const fields = [...new Set(sectors.map((s) => s.split('-')[0].trim()).filter(Boolean))];
      const places = [...new Set(sectors.map((s) => s.split('-').slice(1).join('-').trim()).filter(Boolean))];
      const company = (j.company ?? '').trim() || 'KT';
      return {
        id: `kt-${j.recruitNoticeSn}`,
        company: /^kt$/i.test(company) ? 'KT' : company,
        title: (j.title || j.recruitNoticeName!.replace(/^\[[^\]]+\]\s*/, '')).trim(),
        career: (j.recruitClassName ?? '').replace('신입경력', '신입/경력').trim(),
        field: fields.slice(0, 3).join(', '),
        location: places.slice(0, 3).join(', '),
        startDate: ymd(j.receiveStartDatetime),
        deadline: ymd(j.receiveEndDatetime) || null,
        url: `${BASE}/careers/${j.recruitNoticeSn}`,
      };
    });
}

/** 진행 중 목록(본문 포함)에서 한 건의 본문을 꺼낸다. 대부분 그림이다 */
export function parseKtDetail(json: string, id: string): CareerDetail | null {
  const item = ((JSON.parse(json) as { data?: (KtItem & { contents?: string })[] }).data ?? []).find((j) => String(j.recruitNoticeSn) === id);
  if (!item?.contents) return null;
  const d = fromHtml(item.contents, BASE);
  // 그림 아래 짧은 안내 한두 줄만 있으면 글로 치지 않는다
  return orNull(d.images.length && d.text.length < 200 ? { text: '', images: d.images } : d);
}

export const kt: CareerSite = {
  id: 'kt',
  label: 'KT 그룹 채용',
  companies: /^(kt|케이티|비씨카드|bc카드|나스미디어|이니텍|initech)/,
  // 한 건만 주는 공개 API가 없어 진행 중 목록을 본문과 함께 읽는다 (원문 읽기 서버가 하루 기억한다)
  detail: async (id) => parseKtDetail(await politeRequest(`${BASE}/api/recruit?currentPage=1&pageSize=100&isInProgress=true&isContainsContents=true`), id),
  async list() {
    return parseKt(await politeRequest(`${BASE}/api/recruit?currentPage=1&pageSize=100&isInProgress=true&isContainsContents=false`));
  },
};
