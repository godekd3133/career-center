/**
 * 공고의 회사 이름을 국민연금 사업장과 DART 기업에 맞춰 보는 규칙.
 * - 회사 형태((주), ㈜, 주식회사, 유한회사 등), 영어가 든 괄호, 공백과 문장부호를 뗀 이름이 정확히 같을 때만 맞다고 본다.
 * - 국민연금은 한 회사가 사업장 여러 곳으로 나오기도 해서, 사업자등록번호가 같으면 한 회사로 본다.
 *   그래도 여러 회사면 공고 지역, 법인 여부 순으로 좁힌다.
 * - 끝까지 여러 곳이면 고르지 않고 'many'로 돌려준다. 사용자가 화면에서 고른다.
 * - 바깥 호출 없는 순수 함수만 둔다. 더 나은 규칙으로 이 파일만 바꿔 끼울 수 있게 했다.
 */

/** 국민연금 사업장 (같은 사업장의 가장 최근 달 한 줄) */
export interface NpsSite {
  /** 이 달 자료의 번호. 상세와 기간별 현황을 물을 때 쓴다 */
  seq: number;
  wkplNm: string;
  /** 사업자등록번호 (뒤 4자리는 가려져 있다) */
  bzowrRgstNo: string;
  dataCrtYm: string;
  /** 도로명 주소 (번지 없이) */
  address: string;
  /** 1 법인, 2 개인 */
  wkplStylDvcd: string;
}

/** DART 기업 목록의 한 줄 */
export interface DartCorp {
  corpCode: string;
  corpName: string;
  stockCode: string;
}

export type Match<T> = { kind: 'one'; item: T } | { kind: 'many'; items: T[] } | { kind: 'none' };

const FORMS = /주식회사|유한책임회사|유한회사|합자회사|합명회사|재단법인|사단법인|협동조합|\((주|유|재|사|합)\)|㈜|㈔|㈕/g;

/** 맞춰 볼 때 쓰는 이름: 회사 형태, 영어가 든 괄호, 공백과 문장부호를 뗀다 */
export function normalizeCompany(name: string): string {
  return name
    .normalize('NFKC')
    .replace(/\([^()]*[A-Za-z][^()]*\)/g, '')
    .replace(FORMS, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
}

/** 국민연금 검색에 넣을 말: 회사 형태와 괄호를 뗀 이름 (검색은 부분 일치라 짧을수록 넓게 찾는다) */
export function searchTerm(name: string): string {
  return name.normalize('NFKC').replace(/\([^()]*\)/g, ' ').replace(FORMS, ' ').replace(/\s+/g, ' ').trim();
}

function matchBy<T>(name: string, list: T[], nameOf: (t: T) => string): Match<T> {
  const key = normalizeCompany(name);
  if (!key) return { kind: 'none' };
  const hits = list.filter((t) => normalizeCompany(nameOf(t)) === key);
  if (hits.length === 0) return { kind: 'none' };
  if (hits.length === 1) return { kind: 'one', item: hits[0] };
  return { kind: 'many', items: hits };
}

// 공고 지역의 첫 낱말 → 국민연금 주소 앞부분
const AREA: Record<string, RegExp> = {
  서울: /^서울/, 부산: /^부산/, 대구: /^대구/, 인천: /^인천/, 광주: /^광주광역시/, 대전: /^대전/, 울산: /^울산/, 세종: /^세종/,
  경기: /^경기/, 강원: /^강원/, 충북: /^충청북도|^충북/, 충남: /^충청남도|^충남/, 전북: /^전라북도|^전북/, 전남: /^전라남도|^전남/,
  전남광주: /^광주광역시|^전라남도|^전남/, 경북: /^경상북도|^경북/, 경남: /^경상남도|^경남/, 제주: /^제주/,
};
/** 공고 지역("서울 강남구 · 경기 성남시")에 든 시도들 */
export function areasOf(location: string): RegExp[] {
  return [...new Set(location.split(/[·,]/).map((p) => p.trim().split(/\s/)[0]))].flatMap((w) => (AREA[w] ? [AREA[w]] : []));
}

// 공사 현장마다 따로 든 사업장 ("(주)세움조경/일용/여천천 정원화 사업", "(주)거석건업-(상용)...")
const SITE_WORK = /[/(-]\s*(일용|상용)\s*[/)-]/;
const CORP_FORM = /주식회사|\(주\)|㈜/;

/** 사업자등록번호(가려진 것)가 같은 사업장은 한 회사다 */
const businesses = <T extends NpsSite>(xs: T[]) => new Set(xs.map((s) => s.bzowrRgstNo || s.wkplNm)).size;

/**
 * 국민연금 사업장 고르기. 사업장이 여러 곳인 한 회사면 공고 지역에 있는 곳을 대표로 쓴다.
 * location은 공고의 근무 지역 (없으면 지역으로 좁히지 않는다).
 */
export function matchNps<T extends NpsSite>(name: string, items: T[], location = ''): Match<T> {
  const key = normalizeCompany(name);
  if (!key) return { kind: 'none' };
  const hits = items.filter((s) => !SITE_WORK.test(s.wkplNm) && normalizeCompany(s.wkplNm) === key);
  if (hits.length === 0) return { kind: 'none' };
  const areas = areasOf(location);
  const inArea = hits.filter((s) => areas.some((re) => re.test(s.address)));
  const one = (xs: T[]): Match<T> => ({ kind: 'one', item: inArea.find((s) => xs.includes(s)) ?? xs[0] });
  if (businesses(hits) === 1) return one(hits);
  if (inArea.length && businesses(inArea) === 1) return one(inArea);
  const pool = inArea.length ? inArea : hits;
  if (CORP_FORM.test(name)) {
    const corp = pool.filter((s) => s.wkplStylDvcd === '1');
    if (corp.length && businesses(corp) === 1) return one(corp);
  }
  return { kind: 'many', items: hits };
}

// 영문 약자의 한글 읽기 (국민연금에는 DB손해보험이 디비손해보험으로, 쌍용C&B가 쌍용씨앤비로 들기도 한다)
const LETTER: Record<string, string> = { A: '에이', B: '비', C: '씨', D: '디', E: '이', F: '에프', G: '지', H: '에이치', I: '아이', J: '제이', K: '케이', L: '엘', M: '엠', N: '엔', O: '오', P: '피', Q: '큐', R: '알', S: '에스', T: '티', U: '유', V: '브이', W: '더블유', X: '엑스', Y: '와이', Z: '지', '&': '앤' };
/** 한글 이름에 붙은 영문 대문자 약자를 한글로 읽은 이름. 바꿀 것이 없거나 영문만인 이름이면 null */
export function hangulReading(name: string): string | null {
  const s = name.normalize('NFKC').replace(/\([^()]*\)/g, '');
  if (!/[가-힣]/.test(s)) return null;
  const read = s.replace(/[A-Z](?:[A-Z&]*[A-Z])?/g, (m) => [...m].map((c) => LETTER[c]).join(''));
  return read === s ? null : read;
}
export const matchDart = <T extends DartCorp>(name: string, list: T[]): Match<T> => matchBy(name, list, (c) => c.corpName);

/** 같은 회사인지: DART 사업자등록번호와 국민연금의 가려진 번호에서 보이는 앞자리가 같은지 */
export function sameBusiness(dartBizrNo: string | null | undefined, npsMasked: string | null | undefined): boolean | null {
  const shown = (npsMasked ?? '').replace(/\*.*$/, '');
  const full = (dartBizrNo ?? '').replace(/\D/g, '');
  if (shown.length < 5 || full.length !== 10) return null;
  return full.startsWith(shown);
}

/**
 * 주소가 공고 지역과 맞는지: 맞으면 true, 다른 시도면 false, 주소나 공고 지역을 모르면 null.
 * 채용 사이트 주소는 "서울 강남구"처럼 줄여 적어서 시도 이름 앞부분으로 본다.
 */
export function inPostingArea(address: string | null | undefined, location: string): boolean | null {
  const areas = areasOf(location);
  if (!address || !areas.length) return null;
  const a = address.normalize('NFKC').trim();
  const short = a.replace(/^(서울|부산|대구|인천|광주|대전|울산|세종)(특별시|광역시|특별자치시)?/, '$1').replace(/^(경기|강원|제주)(도|특별자치도)?/, '$1');
  const full = short.replace(/^(서울|부산|대구|인천|대전|울산|세종)/, (m) => m).replace(/^광주/, '광주광역시').replace(/^충북/, '충청북도').replace(/^충남/, '충청남도').replace(/^전북/, '전라북도').replace(/^전남/, '전라남도').replace(/^경북/, '경상북도').replace(/^경남/, '경상남도');
  return areas.some((re) => re.test(a) || re.test(short) || re.test(full));
}

// 이름을 바꾼 회사 (공고에 옛 이름이 그대로 남아 있는 경우가 있다). 옛 이름 → 지금 이름
const RENAMED: Record<string, string> = {
  기아자동차: '기아',
  두산중공업: '두산에너빌리티',
  대우조선해양: '한화오션',
  현대중공업: 'HD현대중공업',
  한국조선해양: 'HD한국조선해양',
  lg상사: 'LX인터내셔널',
  한화테크윈: '한화비전',
};
/** 옛 이름이면 지금 이름, 아니면 null */
export function renamedTo(name: string): string | null {
  return RENAMED[normalizeCompany(name)] ?? null;
}

/** 공고에서 잘려 온 이름의 닫히지 않은 괄호를 뗀다: "베네펀㈜(benefun Co" → "베네펀㈜" */
export function cleanName(name: string): string {
  return name.normalize('NFKC').replace(/\s*\([^()]*$/, '').trim() || name.trim();
}

const AREA_WORD = '(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주|수도권|호남|영남)';
const BRANCH = new RegExp(`(${AREA_WORD}\\s*)*(영업소|지점|지사|출장소)$`);
/** 지점 이름이면 본사 이름: "신진마스타대구경북영업소" → "신진마스타". 아니면 null */
export function headOffice(name: string): string | null {
  const base = cleanName(name).replace(BRANCH, '').trim();
  return base !== cleanName(name) && normalizeCompany(base).length >= 2 ? base : null;
}
