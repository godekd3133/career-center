/**
 * 회사 정보와 로고를 목록에서 미리 받아 두는 규칙 (화면 쪽은 apps/web/src/lib/companyPrefetch.ts).
 * - 회사 정보 조회 결과는 기기에 두고, 유효기간이 지나도 먼저 보여 준 뒤 뒤에서 새로 받는다
 * - 미리 받기는 보이는 것부터, 한 화면에서 정해 둔 개수까지만
 */

export type CompanyLookupStatus = 'found' | 'many' | 'none';

const DAY = 24 * 60 * 60 * 1000;
/** 찾은 회사는 7일, 못 찾았거나 여러 곳이면 하루 (그사이 새로 찾을 수 있게) */
export const COMPANY_CACHE_TTL: Record<CompanyLookupStatus, number> = { found: 7 * DAY, many: DAY, none: DAY };
/** 기기에 두는 회사 수 */
export const COMPANY_CACHE_MAX = 300;
/** 한 화면에서 미리 받는 회사 수 */
export const PREFETCH_PER_SCREEN = 12;
/** 동시에 보내는 미리 받기 요청 수 */
export const PREFETCH_CONCURRENCY = 3;

/** 회사 정보 조회 열쇠. CompanyCard와 미리 받기가 같은 열쇠를 써야 카드를 열자마자 맞는다 */
export function companyCacheKey(name: string, pick: string | undefined, location: string): string {
  return `${name}\n${pick ?? ''}\n${location.slice(0, 200)}`;
}

/** 저장한 답이 아직 새것인지 (지난 것도 보여 주되 뒤에서 새로 받는다) */
export function isCompanyFresh(entry: { at: number; status: CompanyLookupStatus }, now: number): boolean {
  const age = now - entry.at;
  return age >= 0 && age < COMPANY_CACHE_TTL[entry.status];
}

/** 상한을 넘으면 오래된 것부터 지울 열쇠들 */
export function overflowKeys(entries: { key: string; at: number }[], max = COMPANY_CACHE_MAX): string[] {
  if (entries.length <= max) return [];
  return [...entries]
    .sort((a, b) => a.at - b.at)
    .slice(0, entries.length - max)
    .map((e) => e.key);
}

export interface PrefetchCandidate {
  key: string;
  /** 화면에 보이는지 */
  visible: boolean;
  /** 목록에서의 순서 (작을수록 위) */
  order: number;
}

/**
 * 다음에 미리 받을 것들: 보이는 것 먼저, 그다음 위쪽부터. 이미 받았거나 받는 중인 것은 빼고, 남은 예산만큼만
 */
export function pickPrefetch(candidates: PrefetchCandidate[], skip: (key: string) => boolean, budget: number): string[] {
  if (budget <= 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  const sorted = [...candidates].sort((a, b) => Number(b.visible) - Number(a.visible) || a.order - b.order);
  for (const c of sorted) {
    if (out.length >= budget) break;
    if (seen.has(c.key) || skip(c.key)) continue;
    seen.add(c.key);
    out.push(c.key);
  }
  return out;
}

/** 데이터 절약 모드나 느린 연결(2g)이면 미리 받지 않는다 (줄에 그리는 로고와 누를 때 받는 정보는 그대로) */
export function shouldPrefetch(conn: { saveData?: boolean; effectiveType?: string } | undefined): boolean {
  if (!conn) return true;
  return !conn.saveData && conn.effectiveType !== 'slow-2g' && conn.effectiveType !== '2g';
}
