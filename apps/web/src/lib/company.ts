import { COMPANY_CACHE_MAX, companyCacheKey, isCompanyFresh, overflowKeys } from '@cc/core';
import { apiUrl } from './api.ts';
import { kv } from './kv.ts';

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

/*
 * 회사 정보 조회. 받은 답은 이 기기(kv, 동기화하지 않음)에 회사마다 따로 두고, 앱을 다시 켜도 바로 쓴다.
 * - 찾은 회사는 7일, 못 찾았거나 여러 곳이면 하루가 지나면, 지난 답을 먼저 보여 주고 뒤에서 새로 받는다
 * - 최근 300곳까지만 두고 오래된 것부터 지운다. 실패는 기억하지 않는다
 */
const SAVED_PREFIX = 'cc.coInfo.v1:';
interface Saved {
  at: number;
  res: CompanyLookup;
}
const memo = new Map<string, Promise<CompanyLookup>>();
/** 지난 답을 주고 뒤에서 새로 받는 중인 것 */
const refreshing = new Map<string, Promise<unknown>>();
const changed = new Set<(key: string) => void>();
/** 뒤에서 새로 받은 답이 저장된 답과 다를 때 */
export function onCompanyChange(fn: (key: string) => void): () => void {
  changed.add(fn);
  return () => void changed.delete(fn);
}
function readSaved(key: string): Saved | null {
  try {
    const v = JSON.parse(kv.getItem(SAVED_PREFIX + key) || 'null') as Saved | null;
    return v && typeof v.at === 'number' && v.res?.status ? v : null;
  } catch {
    return null;
  }
}
function writeSaved(key: string, res: CompanyLookup) {
  try {
    kv.setItem(SAVED_PREFIX + key, JSON.stringify({ at: Date.now(), res } satisfies Saved));
    const keys = kv.keys().filter((k) => k.startsWith(SAVED_PREFIX));
    if (keys.length <= COMPANY_CACHE_MAX) return;
    const all = keys.map((k) => ({ key: k, at: readSaved(k.slice(SAVED_PREFIX.length))?.at ?? 0 }));
    for (const k of overflowKeys(all)) kv.removeItem(k);
  } catch {
    // 저장 공간이 차도 화면에는 보여 준다
  }
}

/** 기다리지 않고 지금 가진 답 (없으면 null). 지역만 다른 답이 있으면 찾은 회사일 때만 먼저 쓴다 */
export function peekCompany(name: string, pick?: string, location = ''): CompanyLookup | null {
  const exact = readSaved(companyCacheKey(name, pick, location));
  if (exact) return exact.res;
  const head = SAVED_PREFIX + companyCacheKey(name, pick, '');
  let best: Saved | null = null;
  for (const k of kv.keys()) {
    if (!k.startsWith(head)) continue;
    const s = readSaved(k.slice(SAVED_PREFIX.length));
    if (s?.res.status === 'found' && (!best || s.at > best.at)) best = s;
  }
  return best?.res ?? null;
}

/** 이미 받아 두어 새로 받을 필요가 없는지 (미리 받기가 쓴다) */
export function hasFreshCompany(name: string, pick?: string, location = ''): boolean {
  const key = companyCacheKey(name, pick, location);
  if (memo.has(key)) return true;
  const s = readSaved(key);
  return !!s && isCompanyFresh({ at: s.at, status: s.res.status }, Date.now());
}

function fetchCompany(key: string, name: string, pick: string | undefined, location: string): Promise<CompanyLookup | null> {
  const p = new URLSearchParams({ name, ...(pick ? { pick } : {}), ...(location ? { location: location.slice(0, 200) } : {}) });
  return fetch(apiUrl(`/api/company?${p}`), { signal: AbortSignal.timeout(60_000) })
    .then((r) => (r.ok ? (r.json() as Promise<CompanyLookup>) : Promise.reject(new Error(String(r.status)))))
    .then((res) => {
      writeSaved(key, res);
      return res;
    })
    .catch(() => null);
}

export function companyLookup(name: string, pick?: string, location = ''): Promise<CompanyLookup> {
  const key = companyCacheKey(name, pick, location);
  const hit = memo.get(key);
  if (hit) return hit;
  const saved = readSaved(key);
  if (saved) {
    // 지난 답을 바로 주고, 기한이 지났으면 뒤에서 새로 받아 바뀐 경우에만 알린다
    const now = Promise.resolve(saved.res);
    memo.set(key, now);
    if (!isCompanyFresh({ at: saved.at, status: saved.res.status }, Date.now())) {
      const again = fetchCompany(key, name, pick, location).then((res) => {
        refreshing.delete(key);
        if (!res) return;
        memo.set(key, Promise.resolve(res));
        if (JSON.stringify(res) !== JSON.stringify(saved.res)) changed.forEach((fn) => fn(key));
      });
      refreshing.set(key, again);
    }
    return now;
  }
  const job = fetchCompany(key, name, pick, location).then((res): CompanyLookup => {
    if (res) return res;
    memo.delete(key);
    return { status: 'none' };
  });
  memo.set(key, job);
  return job;
}

/** 미리 받기: 받아 둔 답이 새것이 될 때까지 기다린다 (지난 답이면 새로 받는 것까지) */
export async function prefetchCompany(name: string, pick?: string, location = ''): Promise<void> {
  await companyLookup(name, pick, location);
  await refreshing.get(companyCacheKey(name, pick, location));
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

/** 로고에 쓰는 회사 이름: (주), 주식회사 같은 말을 뺀다 */
export const logoName = (company: string) => company.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사|\(재\)|\(사\)/g, '').trim();
/** 회사 로고 주소. 줄의 동그라미와 미리 받기가 같은 주소를 써야 브라우저가 한 번만 받는다 */
export const logoUrl = (name: string, url?: string, again = false) => import.meta.env.VITE_CC_DEMO ? `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" fill="#2b2840"/><circle cx="24" cy="24" r="12" fill="#ffd86b"/><circle cx="29" cy="20" r="10" fill="#2b2840"/></svg>')}` : apiUrl(`/api/logo?company=${encodeURIComponent(name)}${url ? `&url=${encodeURIComponent(url)}` : ''}${again ? '&again=1' : ''}`);
