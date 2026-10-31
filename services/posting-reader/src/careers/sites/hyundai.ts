import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { composeParts, orNull, type CareerDetail } from '../detail.ts';

/**
 * 현대자동차 채용 (talent.hyundai.com): JSON API. 현대자동차 공고만 있다 (기아 등은 따로).
 * 화면은 대기열(NetFunnel) 뒤에 있지만 목록 API는 그렇지 않다. 대기열을 우회하지 않고 API만 읽는다.
 */

const BASE = 'https://talent.hyundai.com';

interface HdItem {
  recuYy?: string;
  recuType?: string;
  recuCls?: number | string;
  recuNoticeNm?: string;
  channelCodeNm?: string;
  secCodeNm?: string;
  fldCodeNm?: string;
  workPlaceCodeNm?: string;
  applyStartDt?: string;
  applyEndDt?: string;
  jdRecuCateNm?: string;
}

export function parseHyundai(json: string): CareerJob[] {
  const list = (JSON.parse(json) as { data?: { list?: HdItem[] } }).data?.list ?? [];
  return list
    .filter((j) => j.recuYy && j.recuType && j.recuCls != null && j.recuNoticeNm)
    .map((j) => {
      const key = `${j.recuYy}-${j.recuType}-${j.recuCls}`;
      const q = new URLSearchParams({ recuYy: j.recuYy!, recuType: j.recuType!, recuCls: String(j.recuCls) });
      return {
        id: `hyundai-${key}`,
        company: '현대자동차',
        title: j.recuNoticeNm!.trim(),
        career: j.channelCodeNm === '기타' ? '' : (j.channelCodeNm?.trim() ?? ''),
        field: [j.secCodeNm, j.fldCodeNm].filter((s) => s && s !== '기타').join(', '),
        location: j.workPlaceCodeNm?.trim() ?? '',
        startDate: ymd(j.applyStartDt),
        deadline: j.jdRecuCateNm === '상시공고' ? null : ymd(j.applyEndDt) || null,
        url: `${BASE}/apply/applyView.hc?${q}`,
      };
    });
}

interface HdDetail {
  privJdDtl?: string;
  privMustReq?: string;
  prefReq?: string;
  aboutTeamNtc?: string;
  etc?: string;
}

/** 상세 JSON: 직무 소개, 필수 요건, 우대 요건이 글로 온다 */
export function parseHyundaiDetail(json: string): CareerDetail | null {
  const a = (JSON.parse(json) as { data?: { applyInfo?: HdDetail } }).data?.applyInfo;
  if (!a) return null;
  return orNull({ text: composeParts([{ duties: a.privJdDtl, requirements: a.privMustReq, preferred: a.prefReq }], [['조직 소개', a.aboutTeamNtc ?? ''], ['유의사항', a.etc ?? '']]), images: [] });
}

export const hyundai: CareerSite = {
  id: 'hyundai',
  label: '현대자동차 채용',
  companies: /^(현대자동차|현대차|hyundai)/,
  async detail(id) {
    const [recuYy, recuType, recuCls] = id.split('-');
    if (!recuYy || !recuType || !recuCls) return null;
    const q = new URLSearchParams({ hgrCd: '1', lang: 'ko', recuYy, recuType, recuCls });
    return parseHyundaiDetail(await politeRequest(`${BASE}/api/rec/AP-HM-FO-02800?${q}`, { headers: { 'X-HKMC-SERVICE': 'HM', 'X-HKMC-TOKEN': 'null' } }));
  },
  async list() {
    const url = `${BASE}/api/rec/AP-HM-FO-02700?hgrCd=1&lang=ko&page=1&pageblock=100&searchFieldList=&searchOccupList=&searchPlaceList=&searchSectorList=&searchText=&jdSec=&srcOrd=`;
    return parseHyundai(await politeRequest(url, { headers: { 'X-HKMC-SERVICE': 'HM' } }));
  },
};
