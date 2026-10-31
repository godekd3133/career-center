import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { composeParts, orNull, type CareerDetail } from '../detail.ts';

/** LG 채용 (careers.lg.com): JSON API 한 번에 열린 공고가 모두 온다 */

const API = 'https://api.careers.lg.com/rmk/job/retrieveJobNoticesList';

interface LgItem {
  jobNoticeId?: number;
  jobNoticeName?: string;
  companyName?: string;
  careerTypeName?: string;
  jobGroupName?: string;
  workLocationName?: string;
  recEndDateTime?: string;
  noticeStatus?: string;
}

export function parseLg(json: string): CareerJob[] {
  const list = (JSON.parse(json) as { data?: { jobNoticeList?: LgItem[] } }).data?.jobNoticeList ?? [];
  return list
    .filter((j) => j.jobNoticeId && j.jobNoticeName && (!j.noticeStatus || j.noticeStatus === 'POSTING' || j.noticeStatus === 'SAVE'))
    .map((j) => ({
      id: `lg-${j.jobNoticeId}`,
      company: j.companyName?.trim() || 'LG',
      title: j.jobNoticeName!.trim(),
      career: j.careerTypeName?.trim() ?? '',
      field: j.jobGroupName?.trim() ?? '',
      location: j.workLocationName?.trim() ?? '',
      startDate: '',
      // 인재 Pool(SAVE)은 늘 열려 있다
      deadline: j.noticeStatus === 'SAVE' ? null : ymd(j.recEndDateTime) || null,
      url: `https://careers.lg.com/apply/detail?id=${j.jobNoticeId}`,
    }));
}

interface LgRec {
  orgName?: string;
  jobGroupName?: string;
  detailContext?: string;
  mainTask?: string;
  requiredItem?: string;
  preferredItem?: string;
  majorCodeName?: string;
  locationName?: string;
}

/** 상세 JSON: 모집 분야(recList)마다 주요 업무, 자격요건, 우대사항이 HTML로 온다 */
export function parseLgDetail(json: string): CareerDetail | null {
  const d = (JSON.parse(json) as { data?: { jobNoticesDetail?: { recList?: LgRec[]; jobNoticesDetail?: { qualForAppInfo?: string; recProcessInfo?: string } } } }).data?.jobNoticesDetail;
  const parts = (d?.recList ?? []).map((r) => ({
    title: [r.jobGroupName, r.orgName].filter((s) => s && s !== 'null').join(', '),
    duties: r.mainTask || r.detailContext,
    requirements: r.requiredItem,
    preferred: r.preferredItem,
    extra: [['전공', r.majorCodeName ?? ''], ['근무지', r.locationName ?? '']] as [string, string][],
  }));
  const info = d?.jobNoticesDetail;
  return orNull({ text: composeParts(parts, [['지원 자격', info?.qualForAppInfo ?? ''], ['채용 절차', info?.recProcessInfo ?? '']]), images: [] });
}

export const lg: CareerSite = {
  id: 'lg',
  label: 'LG 채용',
  companies: /^(lg|엘지|hsad|지투알)/,
  detail: async (id) =>
    parseLgDetail(await politeRequest('https://api.careers.lg.com/rmk/job/retrieveJobNoticesDetail', { method: 'POST', body: JSON.stringify({ jobNoticeId: Number(id) }), headers: { 'Content-Type': 'application/json' } })),
  async list() {
    const body = JSON.stringify({ lnbSearch: '', hashTagText: '', recDate: 'POST_START_DATE', order: 'DESC', careerList: [], companyCodeList: [], desireLocList: [], jobGroupList: [] });
    return parseLg(await politeRequest(API, { method: 'POST', body, headers: { 'Content-Type': 'application/json' } }));
  },
};
