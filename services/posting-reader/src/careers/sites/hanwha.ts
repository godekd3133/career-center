import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { composeParts, orNull, type CareerDetail } from '../detail.ts';

/** 한화 채용 (hanwhain.com): 화면은 Vue, 목록은 JSON API. 목록에 신입/경력이 없어 조건별로 한 번씩 묻는다 */

const API = 'https://hwadm.hanwhain.com/new-backend/portal/api/rcRecruit/search-rcrt';

interface HwItem {
  sdNm?: string;
  rtNm?: string;
  rtAcptStrtDttm?: string;
  rtAcptEndDttm?: string;
  rtSeq?: number;
}

export function parseHanwha(json: string, career = ''): { jobs: CareerJob[]; hasNext: boolean } {
  const data = (JSON.parse(json) as { data?: { list?: HwItem[]; hasNext?: boolean } }).data ?? {};
  const jobs = (data.list ?? [])
    .filter((j) => j.rtSeq && j.rtNm)
    .map((j) => ({
      id: `hanwha-${j.rtSeq}`,
      company: (j.sdNm ?? '').split('/')[0].trim() || '한화',
      title: j.rtNm!.trim(),
      career,
      field: '',
      location: '',
      startDate: ymd(j.rtAcptStrtDttm),
      deadline: ymd(j.rtAcptEndDttm) || null,
      url: `https://www.hanwhain.com/portal/apply/recruit/detail?rtSeq=${j.rtSeq}`,
    }));
  return { jobs, hasNext: !!data.hasNext };
}

async function search(flags: Record<string, string>, career: string): Promise<CareerJob[]> {
  const out: CareerJob[] = [];
  for (let page = 0; page < 5; page++) {
    const body = JSON.stringify({ langCd: 'ko', searchText: '', sdSeqList: null, rtNrcrtYn: '', rtCarrYn: '', rtIntnYn: '', rtPermanentWorkYn: '', rtTempWorkYn: '', djSeqList: null, rjSeqList: null, ...flags, page, size: 50 });
    const r = parseHanwha(await politeRequest(API, { method: 'POST', body, headers: { 'Content-Type': 'application/json' } }), career);
    out.push(...r.jobs);
    if (!r.hasNext) break;
  }
  return out;
}

interface HwUnit {
  ruNm?: string;
  ruDtlJob?: string;
  ruWorkpl?: string;
}

/** 상세 JSON: 모집 단위(unitDt)마다 상세 직무 글이 있다 */
export function parseHanwhaDetail(json: string): CareerDetail | null {
  const it = (JSON.parse(json) as { data?: { item?: { unitDt?: HwUnit[]; rtExmQlf?: string; rtExmProc?: string } } }).data?.item;
  if (!it) return null;
  // 상세 직무 글에 주요 업무와 자격요건이 머리글과 함께 들어 있어 그대로 둔다
  const parts = (it.unitDt ?? []).map((u) => ({ title: u.ruNm, extra: [['상세 내용', u.ruDtlJob ?? ''], ['근무지', u.ruWorkpl ?? '']] as [string, string][] }));
  return orNull({ text: composeParts(parts, [['지원 자격', it.rtExmQlf ?? ''], ['채용 절차', it.rtExmProc ?? '']]), images: [] });
}

export const hanwha: CareerSite = {
  id: 'hanwha',
  label: '한화 채용',
  companies: /^한화/,
  detail: async (id) =>
    parseHanwhaDetail(await politeRequest('https://hwadm.hanwhain.com/new-backend/portal/api/rcRecruit/get-rcrt', { method: 'POST', body: JSON.stringify({ rtSeq: Number(id), hidnKey: null, langCd: 'ko' }), headers: { 'Content-Type': 'application/json' } })),
  async list() {
    const byId = new Map<string, CareerJob>();
    for (const [flag, career] of [['rtNrcrtYn', '신입'], ['rtCarrYn', '경력'], ['rtIntnYn', '인턴']] as const) {
      for (const j of await search({ [flag]: 'Y' }, career)) {
        const had = byId.get(j.id);
        byId.set(j.id, had ? { ...had, career: had.career.includes(career) ? had.career : `${had.career}/${career}` } : j);
      }
    }
    return [...byId.values()];
  },
};
