/**
 * 공고의 회사 이름을 국민연금 사업장과 DART 기업에 맞춰 보는 규칙 (첫 버전).
 * - 회사 형태((주), ㈜, 주식회사, 유한회사 등), 영어가 든 괄호, 공백과 문장부호를 뗀 이름이 정확히 같을 때만 맞다고 본다.
 * - 맞는 곳이 여러 곳이면 고르지 않고 'many'로 돌려준다. 사용자가 화면에서 고른다.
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

export const matchNps = <T extends NpsSite>(name: string, items: T[]): Match<T> => matchBy(name, items, (s) => s.wkplNm);
export const matchDart = <T extends DartCorp>(name: string, list: T[]): Match<T> => matchBy(name, list, (c) => c.corpName);

/** 같은 회사인지: DART 사업자등록번호와 국민연금의 가려진 번호에서 보이는 앞자리가 같은지 */
export function sameBusiness(dartBizrNo: string | null | undefined, npsMasked: string | null | undefined): boolean | null {
  const shown = (npsMasked ?? '').replace(/\*.*$/, '');
  const full = (dartBizrNo ?? '').replace(/\D/g, '');
  if (shown.length < 5 || full.length !== 10) return null;
  return full.startsWith(shown);
}
