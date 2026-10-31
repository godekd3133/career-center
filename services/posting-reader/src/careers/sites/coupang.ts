import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { fromHtml, orNull, type CareerDetail } from '../detail.ts';
import { careerFromTitle } from './kakao.ts';

/**
 * 쿠팡 채용: coupang.jobs는 봇을 막아서(Cloudflare 403) 읽지 않고,
 * 쿠팡이 공고를 올리는 Greenhouse의 공개 공고 API를 읽는다. 한국 근무 공고만 남긴다.
 */

const API = 'https://boards-api.greenhouse.io/v1/boards/coupang/jobs';
const AFFILIATE: Record<string, string> = { 쿠팡풀필먼트서비스: '쿠팡풀필먼트서비스', 쿠팡페이: '쿠팡페이', 쿠팡이츠서비스: '쿠팡이츠서비스', 쿠팡로지스틱스서비스: '쿠팡로지스틱스서비스', 씨피엘비: '씨피엘비' };

interface GhItem {
  id?: number;
  title?: string;
  location?: { name?: string };
  first_published?: string;
  application_deadline?: string | null;
}

export function parseCoupang(json: string): CareerJob[] {
  const d = JSON.parse(json) as { jobs?: GhItem[] };
  return (d.jobs ?? [])
    .filter((j) => j.id && j.title && /korea|seoul|서울|한국/i.test(j.location?.name ?? '') && !/test|template/i.test(j.location?.name ?? ''))
    .map((j) => {
      const prefix = j.title!.match(/^\[([^\]]+)\]/)?.[1]?.trim() ?? '';
      const title = j.title!.replace(/^\[[^\]]+\]\s*/, '').trim();
      return {
        id: `coupang-${j.id}`,
        company: AFFILIATE[prefix] ?? '쿠팡',
        title,
        career: careerFromTitle(j.title!),
        field: '',
        location: (j.location?.name ?? '').replace(/,\s*South Korea$/i, '').replace(/^Seoul$/i, '서울'),
        startDate: ymd(j.first_published),
        deadline: ymd(j.application_deadline) || null,
        url: `https://www.coupang.jobs/kr/jobs/?gh_jid=${j.id}`,
      };
    });
}

/** 상세 JSON: content는 HTML을 엔티티로 한 번 더 감싼 글이라, 한 번 풀어야 HTML이 된다 */
export function parseCoupangDetail(json: string): CareerDetail | null {
  const content = (JSON.parse(json) as { content?: string }).content ?? '';
  const html = content.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  return orNull(fromHtml(html, 'https://www.coupang.jobs/'));
}

export const coupang: CareerSite = {
  id: 'coupang',
  label: '쿠팡 채용',
  companies: /^(쿠팡|coupang|씨피엘비)/,
  detail: async (id) => parseCoupangDetail(await politeRequest(`${API}/${encodeURIComponent(id)}`)),
  async list() {
    return parseCoupang(await politeRequest(API));
  },
};
