import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { fromHtml, innerOf, orNull, type CareerDetail } from '../detail.ts';

/** 롯데 채용 (recruit.lotte.co.kr): 서버가 그린 HTML 한 페이지에 열린 공고가 모두 있다 */

const BASE = 'https://recruit.lotte.co.kr';
const text = (s = '') => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function parseLotte(html: string): CareerJob[] {
  const out: CareerJob[] = [];
  for (const block of html.split(/<div[^>]+class="[^"]*\bjob-card-group\b/).slice(1)) {
    const id = block.match(/\/apply\/announcement\/detail\/(\d+)/)?.[1] ?? block.match(/setrecFavorite\(\s*'(\d+)'/)?.[1];
    if (!id) continue;
    const title = text(block.match(/class="[^"]*\bline-clamp\b[^"]*"[^>]*>([\s\S]*?)<\/a>/)?.[1]);
    const company = text(block.match(/class="[^"]*\bcmp-name\b[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1]);
    const career = text(block.match(/class="[^"]*\bico-bage-anncmtype\b[^"]*"[^>]*>([\s\S]*?)<\/span>/)?.[1]);
    const date = text(block.match(/<p[^>]+class="[^"]*\bdate\b[^"]*"[^>]*>([\s\S]*?)<\/p>/)?.[1]);
    const [start, end] = date.split('~').map((d) => ymd(d));
    if (!title) continue;
    out.push({ id: `lotte-${id}`, company: company || '롯데', title, career, field: '', location: '', startDate: start ?? '', deadline: end || null, url: `${BASE}/apply/announcement/detail/${id}` });
  }
  return out;
}

/** 상세 HTML: 본문은 board-content 안에 있다 (모집 부문은 표) */
export function parseLotteDetail(html: string, url: string): CareerDetail | null {
  const body = innerOf(html, 'board-content');
  return body ? orNull(fromHtml(body, url)) : null;
}

export const lotte: CareerSite = {
  id: 'lotte',
  label: '롯데 채용',
  companies: /^롯데/,
  detail: async (id) => {
    const url = `${BASE}/apply/announcement/detail/${encodeURIComponent(id)}`;
    return parseLotteDetail(await politeRequest(url, { accept: 'text/html' }), url);
  },
  async list() {
    return parseLotte(await politeRequest(`${BASE}/apply/announcement`, { accept: 'text/html' }));
  },
};
