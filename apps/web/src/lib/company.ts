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

/** AI 회사 보고서 (apps/server/src/company/report.ts 와 같은 모양) */
export interface CompanyReport {
  headline: string;
  money: string;
  people: string;
  good: string[];
  watch: string[];
  ask: { question: string; why: string }[];
}

// 받은 보고서는 이 기기에 두고, 같은 회사를 다시 열면 바로 보여 준다 (최근 30곳)
const REPORT_KEY = 'cc.companyReport.v1';
type SavedReports = Record<string, { at: string; report: CompanyReport }>;
const reportKey = (company: string, pick?: string) => `${company}\n${pick ?? ''}`;
function readReports(): SavedReports {
  try {
    return JSON.parse(localStorage.getItem(REPORT_KEY) || '{}') as SavedReports;
  } catch {
    return {};
  }
}
export function savedReport(company: string, pick?: string): { at: string; report: CompanyReport } | null {
  return readReports()[reportKey(company, pick)] ?? null;
}
export function saveReport(company: string, pick: string | undefined, report: CompanyReport): void {
  const all = { ...readReports(), [reportKey(company, pick)]: { at: new Date().toISOString(), report } };
  const kept = Object.entries(all).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, 30);
  try {
    localStorage.setItem(REPORT_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // 저장 공간이 차도 보고서는 화면에 보여 준다
  }
}

/** 처음 해와 마지막 해 사이 변화율 ("+74%") */
export function change(from: number | null, to: number | null): string | null {
  if (from === null || to === null || from <= 0) return null;
  const p = Math.round(((to - from) / from) * 100);
  return `${p > 0 ? '+' : ''}${p}%`;
}
