import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';

/**
 * 공공기관 채용 (잡알리오, job.alio.go.kr): 공기업, 준정부기관, 기타공공기관 350여 곳의 공고가 한곳에 모인다.
 * 목록은 서버가 그린 HTML, 한 쪽에 50개. 진행 중(ing=2)만 읽는다. 지방공기업은 여기 없다.
 */

const BASE = 'https://job.alio.go.kr';
const text = (s = '') => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** "26.10.25" → "2026-10-25" */
const shortYmd = (s: string) => {
  const m = s.match(/(\d{2,4})\.(\d{1,2})\.(\d{1,2})/);
  return m ? ymd(`${m[1].length === 2 ? `20${m[1]}` : m[1]}.${m[2]}.${m[3]}`) : '';
};

export function parseAlio(html: string): { jobs: CareerJob[]; pages: number } {
  const pages = Number(html.match(/goPage\((\d+)\);[^>]*class="end"/)?.[1] ?? 1);
  const jobs: CareerJob[] = [];
  for (const row of html.split(/<tr>/).slice(1)) {
    const idx = row.match(/name="idxs"\s+value="(\d+)"/)?.[1];
    if (!idx) continue;
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
    // 체크, 번호, 제목, 기관명, 근무지, 고용형태, 등록일, 마감일, 상태
    if (cells.length < 8) continue;
    const title = text(cells[2].match(/<a[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? cells[2]);
    const state = text(cells[8] ?? '');
    if (!title || /마감/.test(state)) continue;
    const employment = text(cells[5]);
    jobs.push({
      id: `alio-${idx}`,
      company: text(cells[3]),
      title,
      career: /인턴/.test(employment) ? '인턴' : '',
      field: '',
      employment,
      location: text(cells[4]),
      startDate: ymd(text(cells[6])),
      deadline: shortYmd(text(cells[7])) || null,
      url: `${BASE}/recruitview.do?idx=${idx}`,
    });
  }
  return { jobs, pages: Number.isFinite(pages) && pages > 0 ? pages : 1 };
}

export const alio: CareerSite = {
  id: 'alio',
  label: '잡알리오',
  // 공공기관 이름에 흔한 말. 이 사이트는 이름이 정확히 맞는 기관 공고만 보여 준다
  companies: /(공사|공단|진흥원|연구원|재단|공항|위원회|한국|국립|국민|중앙회|원$)/,
  async list() {
    const out: CareerJob[] = [];
    for (let page = 1; page <= 15; page++) {
      const r = parseAlio(await politeRequest(`${BASE}/recruit.do?ing=2&pageSet=50&pageNo=${page}&order=REG_DATE&sort=DESC`, { accept: 'text/html' }));
      out.push(...r.jobs);
      if (page >= r.pages || !r.jobs.length) break;
    }
    return out;
  },
};
