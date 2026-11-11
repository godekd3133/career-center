import { apiUrl } from './api.ts';

/** 서버 /api/company 의 답 (apps/server/src/company/index.ts 와 같은 모양) */
export interface FinanceYear {
  year: number;
  revenue: number | null;
  operatingProfit: number | null;
  netIncome: number | null;
}
export interface CompanyInfo {
  name: string;
  employees: number | null;
  asOf: string | null;
  hires12: number | null;
  leaves12: number | null;
  months: { ym: string; employees: number | null; hires: number; leaves: number }[];
  industry: string | null;
  address: string | null;
  ceo: string | null;
  founded: string | null;
  homepage: string | null;
  listed: string | null;
  finance: FinanceYear[];
  business?: string | null;
  revenueText?: string | null;
  sources: ('nps' | 'dart' | 'site')[];
}
export interface CompanyCandidate {
  id: string;
  name: string;
  address: string | null;
  employees: number | null;
}
export type CompanyLookup = { status: 'found'; info: CompanyInfo } | { status: 'many'; candidates: CompanyCandidate[]; total?: number } | { status: 'none' };

// 같은 회사를 다시 열면 지난 답을 쓴다 (실패는 기억하지 않는다)
const memo = new Map<string, Promise<CompanyLookup>>();
export function companyLookup(name: string, pick?: string, location = ''): Promise<CompanyLookup> {
  const key = `${name}\n${pick ?? ''}\n${location}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const p = new URLSearchParams({ name, ...(pick ? { pick } : {}), ...(location ? { location: location.slice(0, 200) } : {}) });
  const job = fetch(apiUrl(`/api/company?${p}`), { signal: AbortSignal.timeout(60_000) })
    .then((r) => (r.ok ? (r.json() as Promise<CompanyLookup>) : Promise.reject(new Error(String(r.status)))))
    .catch((): CompanyLookup => {
      memo.delete(key);
      return { status: 'none' };
    });
  memo.set(key, job);
  return job;
}

/** 원 단위 금액을 조, 억, 만 원으로 */
export function won(n: number): string {
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (a >= 1e12) {
    const jo = Math.floor(a / 1e12);
    const eok = Math.round((a % 1e12) / 1e8);
    return `${sign}${jo.toLocaleString('ko-KR')}조${eok ? ` ${eok.toLocaleString('ko-KR')}억` : ''}원`;
  }
  if (a >= 1e8) return `${sign}${Math.round(a / 1e8).toLocaleString('ko-KR')}억원`;
  if (a >= 1e4) return `${sign}${Math.round(a / 1e4).toLocaleString('ko-KR')}만원`;
  return `${sign}${a.toLocaleString('ko-KR')}원`;
}

/** 20160122 → 2016년 1월 22일 */
export const ymd = (s: string) => `${s.slice(0, 4)}년 ${Number(s.slice(4, 6))}월 ${Number(s.slice(6, 8))}일`;
/** 2026-08 → 2026년 8월 */
export const ym = (s: string) => `${s.slice(0, 4)}년 ${Number(s.slice(5, 7))}월`;
