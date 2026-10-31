import { politeRequest } from '../../fetcher.ts';
import { ymd, type CareerJob, type CareerSite } from '../types.ts';
import { careerFromTitle } from './kakao.ts';
import { parseGreenhouse, parseLever } from './foreign.ts';

/**
 * 그 밖의 대기업, 큰 IT 회사 채용 사이트.
 * 기아(대기열), 우아한형제들(robots.txt), 넥슨(robots.txt), 엔씨소프트(403)는 막혀 있어 넣지 않았다.
 */

const text = (s = '') => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/** 2099년처럼 먼 마감일은 상시 */
const deadlineOf = (v: unknown) => {
  const d = ymd(v);
  return !d || d >= '2090-01-01' ? null : d;
};

// ───────── HD현대 (recruit.hd.com): 그룹 전체가 JSON 한 번에. 마감된 공고도 섞여 있다 ─────────

interface HdItem {
  recruitNoticeSn?: number;
  companyCategory?: string;
  recruitNoticeName?: string;
  recruitClassName?: string;
  recruitSectorList?: { area?: string; companyName?: string; job?: string; jobDetail?: string }[];
  receiveStartDatetime?: string;
  receiveEndDatetime?: string;
  recruitNoticeUrl?: string;
}

export function parseHd(json: string, now = today()): CareerJob[] {
  return ((JSON.parse(json) as { data?: HdItem[] }).data ?? [])
    .filter((j) => j.recruitNoticeSn && j.recruitNoticeName && ymd(j.receiveEndDatetime) >= now)
    .map((j) => {
      const sectors = j.recruitSectorList ?? [];
      return {
        id: `hd-${j.recruitNoticeSn}`,
        company: j.companyCategory?.trim() || sectors[0]?.companyName?.trim() || 'HD현대',
        title: j.recruitNoticeName!.replace(/^\[[^\]]+\]\s*/, '').trim(),
        career: j.recruitClassName?.replace(/^기간제.*/, '계약직').trim() ?? '',
        field: [...new Set(sectors.map((s) => s.jobDetail || s.job).filter(Boolean))].slice(0, 3).join(', '),
        location: [...new Set(sectors.map((s) => s.area).filter(Boolean))].slice(0, 3).join(', '),
        startDate: ymd(j.receiveStartDatetime),
        deadline: deadlineOf(j.receiveEndDatetime),
        url: j.recruitNoticeUrl || 'https://recruit.hd.com',
      };
    });
}

const hd: CareerSite = {
  id: 'hd',
  label: 'HD현대 채용',
  companies: /^(hd|에이치디|현대중공업|현대건설기계|현대오일뱅크|현대일렉트릭|현대삼호)/,
  async list() {
    return parseHd(await politeRequest('https://recruit.hd.com/api/v1/jobda/getRecruitNoticeList?isPost=true&LANG=KR', { headers: { 'X-User-Role': 'FRONT' }, maxBytes: 20_000_000 }));
  },
};

// ───────── 두산 (career.doosan.com): 서버가 그린 HTML 한 쪽 ─────────

export function parseDoosan(html: string, now = today()): CareerJob[] {
  const out: CareerJob[] = [];
  for (const block of html.split(/onclick="goDetail\(/).slice(1)) {
    const id = block.match(/^\s*'(\d+)'/)?.[1];
    const title = text(block.match(/<strong>([\s\S]*?)<\/strong>/)?.[1]);
    if (!id || !title) continue;
    const companyHtml = block.match(/class="company">([\s\S]*?)<span/)?.[1] ?? '';
    const career = text(block.match(/class="badge-type">([\s\S]*?)<\/span>/)?.[1]);
    const dates = block.match(/(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})/);
    if (dates && dates[2] < now) continue;
    out.push({
      id: `doosan-${id}`,
      company: text(companyHtml).replace(/^\(주\)/, '') || '두산',
      title,
      career: career.replace('신입/인턴십', '신입').replace(/^전문\/생산\/계약직$/, '계약직'),
      field: '',
      location: '',
      startDate: dates?.[1] ?? '',
      deadline: dates?.[2] ?? null,
      // 상세는 POST 폼으로만 열려서 목록 주소를 둔다
      url: 'https://career.doosan.com/dsp/sa/RecList.jsp',
    });
  }
  return out;
}

const doosan: CareerSite = {
  id: 'doosan',
  label: '두산 채용',
  companies: /^(두산|doosan|오리콤)/,
  async list() {
    return parseDoosan(await politeRequest('https://career.doosan.com/dsp/sa/RecList.jsp', { accept: 'text/html' }));
  },
};

// ───────── 토스 (Greenhouse와 같은 꼴의 자체 API) ─────────

interface TossItem {
  id?: number;
  title?: string;
  location?: { name?: string };
  first_published?: string;
  absolute_url?: string;
  metadata?: { name?: string; value?: unknown }[];
}

export function parseToss(json: string): CareerJob[] {
  const meta = (j: TossItem, re: RegExp) => {
    const v = j.metadata?.find((m) => re.test(m.name ?? ''))?.value;
    return Array.isArray(v) ? v.join(', ') : typeof v === 'string' ? v : '';
  };
  return ((JSON.parse(json) as { success?: TossItem[] }).success ?? [])
    .filter((j) => j.id && j.title && !/미노출/.test(meta(j, /미노출/)))
    .map((j) => ({
      id: `toss-${j.id}`,
      company: meta(j, /소속 자회사/).trim() || '토스',
      title: j.title!.trim(),
      career: careerFromTitle(j.title!),
      field: meta(j, /Job Category/i).trim(),
      location: /seoul|서울/i.test(j.location?.name ?? '') || !j.location?.name ? '서울' : j.location.name,
      startDate: ymd(j.first_published),
      deadline: null,
      url: j.absolute_url ?? `https://toss.im/career/job-detail?gh_jid=${j.id}`,
    }));
}

const toss: CareerSite = {
  id: 'toss',
  label: '토스 채용',
  companies: /^(토스|toss|비바리퍼블리카)/,
  async list() {
    return parseToss(await politeRequest('https://api-public.toss.im/api/v3/ipd-eggnog/career/jobs', { maxBytes: 20_000_000 }));
  },
};

// ───────── 스마일게이트 ─────────

interface SgItem {
  announceSeq?: number;
  companyNm?: string;
  title?: string;
  careerTypeNm?: string;
  hireTypeNm?: string;
  jobMainNm?: string;
  jobDtlNm?: string;
  endDate?: string;
}

export function parseSmilegate(json: string): { jobs: CareerJob[]; total: number } {
  const d = JSON.parse(json) as { announceCount?: number; announce?: SgItem[] };
  const list = d.announce ?? [];
  const jobs = list
    .filter((j) => j.announceSeq && j.title)
    .map((j) => ({
      id: `smilegate-${j.announceSeq}`,
      company: j.companyNm?.trim() || '스마일게이트',
      title: j.title!.trim(),
      career: j.careerTypeNm === '무관' ? '신입/경력' : (j.careerTypeNm?.trim() ?? ''),
      field: j.jobDtlNm?.trim() || j.jobMainNm?.trim() || '',
      location: '',
      employment: j.hireTypeNm?.trim() || undefined,
      startDate: '',
      deadline: deadlineOf(j.endDate),
      url: `https://careers.smilegate.com/apply/announce/view?seq=${j.announceSeq}`,
    }));
  return { jobs, total: d.announceCount ?? jobs.length };
}

const smilegate: CareerSite = {
  id: 'smilegate',
  label: '스마일게이트 채용',
  companies: /^(스마일게이트|smilegate)/,
  async list() {
    const out: CareerJob[] = [];
    for (let page = 1; page <= 5; page++) {
      const body = JSON.stringify({ careerTypeCd: [], companyCd: [], gameGenreCd: [], hireTypeCd: [], jobDtlCd: [], jobMainCd: [], keyword: null, pageIndex: page, pageSize: 100, projectSeq: null, usreId: null });
      const r = parseSmilegate(await politeRequest('https://careers.smilegate.com/api/apply/announce/guest', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } }));
      out.push(...r.jobs);
      if (page * 100 >= r.total || r.jobs.length < 100) break;
    }
    return out;
  },
};

// ───────── 그리팅(greetinghr): 회사 채용 페이지에 공고가 모두 실려 온다 ─────────

interface GreetingItem {
  openingId?: number;
  title?: string;
  deploy?: boolean;
  openDate?: string;
  dueDate?: string | null;
  workspaceDivision?: { division?: string };
  group?: { name?: string };
  openingJobPosition?: {
    openingJobPositions?: {
      workspaceJob?: { job?: string } | null;
      workspacePlace?: { location?: string } | null;
      jobPositionCareer?: { careerType?: string } | null;
      jobPositionEmployment?: { employmentType?: string } | null;
    }[];
  };
}

const CAREER: Record<string, string> = { EXPERIENCED: '경력', NEW_COMER: '신입', NOT_MATTER: '신입/경력' };
const EMPLOY: Record<string, string> = { FULL_TIME_WORKER: '정규직', CONTRACT_WORKER: '계약직', INTERN: '인턴' };

/** useDivision: 계열사가 여럿인 곳(하이브)만 공고의 소속을 회사 이름으로 쓴다. 다른 곳은 소속에 "상시", "인재풀" 같은 말이 들어 있다 */
export function parseGreeting(html: string, base: string, fallbackCompany: string, now = today(), useDivision = false): CareerJob[] {
  const raw = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!raw) return [];
  const queries = (JSON.parse(raw) as { props?: { pageProps?: { dehydratedState?: { queries?: { queryKey?: unknown[]; state?: { data?: unknown } }[] } } } }).props?.pageProps?.dehydratedState?.queries ?? [];
  const data = queries.find((q) => q.queryKey?.[0] === 'openings')?.state?.data;
  const list = (Array.isArray(data) ? data : []) as GreetingItem[];
  return list
    .filter((j) => j.openingId && j.title && j.deploy !== false && (!j.dueDate || ymd(j.dueDate) >= now))
    // 공고가 아닌 글 (커피챗 신청, "열린 포지션이 없어요" 안내)
    .filter((j) => !/커피\s?챗|coffee\s?chat|오픈되어 있지 않|열려 있지 않/i.test(j.title!))
    .map((j) => {
      const pos = j.openingJobPosition?.openingJobPositions ?? [];
      const careers = [...new Set(pos.map((p) => CAREER[p.jobPositionCareer?.careerType ?? '']).filter(Boolean))];
      return {
        id: `greeting-${j.openingId}`,
        company: (useDivision && j.workspaceDivision?.division?.trim()) || fallbackCompany,
        title: j.title!.replace(/\p{Extended_Pictographic}\uFE0F?/gu, '').replace(/\s+/g, ' ').trim(),
        career: careers.length > 1 ? '신입/경력' : (careers[0] ?? careerFromTitle(j.title!)),
        field: [...new Set(pos.map((p) => p.workspaceJob?.job).filter(Boolean))].slice(0, 3).join(', '),
        location: [...new Set(pos.map((p) => p.workspacePlace?.location).filter(Boolean))].slice(0, 2).join(', '),
        employment: EMPLOY[pos[0]?.jobPositionEmployment?.employmentType ?? ''],
        startDate: ymd(j.openDate),
        deadline: deadlineOf(j.dueDate),
        url: `${base}/ko/o/${j.openingId}`,
      };
    });
}

/** 그리팅 채용 페이지 (공고 목록이 실린 첫 화면 주소) */
const greeting = (id: string, page: string, company: string, names: RegExp, useDivision = false): CareerSite => ({
  id: `greeting-${id}`,
  label: `${company} 채용`,
  companies: names,
  async list() {
    return parseGreeting(await politeRequest(page, { accept: 'text/html', maxBytes: 20_000_000 }), new URL(page).origin, company, today(), useDivision);
  },
});

const lever = (name: string, company: string, names: RegExp): CareerSite => ({
  id: `lever-${name}`,
  label: `${company} 채용`,
  companies: names,
  async list() {
    return parseLever(await politeRequest(`https://api.lever.co/v0/postings/${name}?mode=json&limit=500`), company, `lever-${name}`);
  },
});

const greenhouse = (token: string, company: string, names: RegExp): CareerSite => ({
  id: `gh-${token}`,
  label: `${company} 채용`,
  companies: names,
  async list() {
    return parseGreenhouse(await politeRequest(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs`), company, `gh-${token}`);
  },
});

/** 스타트업, 큰 IT 스타트업 (그리팅, Greenhouse) */
export const STARTUP_SITES: CareerSite[] = [
  greeting('kurly', 'https://kurly.career.greetinghr.com/ko/home', '컬리', /^(컬리|kurly|마켓컬리)/),
  greeting('zigbang', 'https://zigbang.career.greetinghr.com/ko/home', '직방', /^(직방|zigbang)/),
  greeting('spoonlabs', 'https://career.spoonlabs.com/ko/story', '스푼랩스', /^(스푼랩스|스푼라디오|spoon)/),
  greeting('myrealtrip', 'https://myrealtrip.career.greetinghr.com/ko/home', '마이리얼트립', /^(마이리얼트립|myrealtrip)/),
  greeting('gangnamunni', 'https://career.gangnamunni.com/ko/home', '힐링페이퍼(강남언니)', /^(힐링페이퍼|강남언니)/),
  greeting('goodoc', 'https://www.teamgoodoc.co.kr/ko/home', '굿닥', /^(굿닥|goodoc)/),
  greeting('upstage', 'https://careers.upstage.ai/ko/upstage', '업스테이지', /^(업스테이지|upstage)/),
  greeting('rebellions', 'https://rebellions.career.greetinghr.com/ko/accelerate-your-career', '리벨리온', /^(리벨리온|rebellions)/),
  greeting('mathpresso', 'https://recruit.mathpresso.com/ko/home', '매스프레소(콴다)', /^(매스프레소|콴다|mathpresso|qanda)/),
  greeting('scatterlab', 'https://www.scatterlab.co.kr/ko/intro', '스캐터랩', /^(스캐터랩|scatterlab)/),
  greeting('makinarocks', 'https://makinarocks.career.greetinghr.com/ko/home', '마키나락스', /^(마키나락스|makinarocks)/),
  greeting('finda', 'https://finda.career.greetinghr.com/ko/career', '핀다', /^(핀다|finda)/),
  greeting('bagelcode', 'https://career.bagelcode.com/ko/intro', '베이글코드', /^(베이글코드|bagelcode)/),
  greeting('buzzvil', 'https://buzzvil.career.greetinghr.com/ko/home', '버즈빌', /^(버즈빌|buzzvil)/),
  greeting('dable', 'https://dable.career.greetinghr.com/ko/intro', '데이블', /^(데이블|dable)/),
  greeting('backpacker', 'https://team.backpac.kr/ko/home', '백패커(아이디어스)', /^(백패커|아이디어스|idus)/),
  greeting('wrtn', 'https://career.wrtn.io/ko/career', '뤼튼테크놀로지스', /^(뤼튼|wrtn)/),
  greeting('igaworks', 'https://igaworks.career.greetinghr.com/ko/home', '아이지에이웍스', /^(아이지에이웍스|igaworks)/),
  greeting('mediquitous', 'https://www.mediquitouscareer.com/ko/home', '메디쿼터스', /^(메디쿼터스|mediquitous)/),
  greeting('mobidoo', 'https://mobidoo.career.greetinghr.com/ko/home', '모비두', /^(모비두|mobidoo)/),
  greeting('modusign', 'https://recruit.modusign.co.kr/ko/intro', '모두싸인', /^(모두싸인|modusign)/),
  greenhouse('sendbird', '센드버드', /^(센드버드|sendbird)/),
];

export const MORE_SITES: CareerSite[] = [
  hd,
  doosan,
  toss,
  smilegate,
  greenhouse('krafton', '크래프톤', /^(크래프톤|krafton)/),
  greenhouse('daangn', '당근', /^(당근|daangn|karrot)/),
  greeting('hybe', 'https://careers.hybecorp.com/ko/home', '하이브', /^(하이브|hybe|빅히트|플레디스|쏘스뮤직|어도어|위버스)/, true),
  greeting('musinsa', 'https://www.musinsacareers.com/ko/home', '무신사', /^(무신사|musinsa|29cm)/),
  greeting('oliveyoung', 'https://career.oliveyoung.com/ko/home', 'CJ올리브영', /^(cj올리브영|올리브영)/),
  greeting('kakaopay', 'https://careers.kakaopay.com/ko/main', '카카오페이', /^(카카오페이|kakaopay)/),
  greeting('kakaomobility', 'https://kakaomobility.career.greetinghr.com/ko/home', '카카오모빌리티', /^(카카오모빌리티|kakaomobility)/),
  greeting('11st', 'https://11st.career.greetinghr.com/ko/career', '11번가', /^(11번가|11st)/),
  greeting('hancom', 'https://hancom.career.greetinghr.com/ko/guide', '한글과컴퓨터', /^(한글과컴퓨터|한컴|hancom)/),
  lever('neowiz', '네오위즈', /^(네오위즈|neowiz)/),
];
