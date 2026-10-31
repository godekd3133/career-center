/**
 * 대기업 채용 사이트 읽기.
 * 대기업 본 채용(공채, 신입, R&D)은 자기 채용 사이트에만 올라오는 경우가 많아,
 * 사용자가 그 회사를 찾을 때 그 사이트의 공개 공고 목록을 한 번 읽어 온다 (대량 수집 없음).
 */

import type { CareerDetail } from './detail.ts';

export interface CareerJob {
  /** 사이트 안에서 겹치지 않는 id (사이트 id를 앞에 붙인다) */
  id: string;
  /** 공고를 낸 계열사 이름 (예: 삼성전자, 카카오뱅크) */
  company: string;
  title: string;
  /** 신입, 경력, 신입/경력, 인턴 등. 모르면 빈 문자열 */
  career: string;
  /** 직무 분야 (예: 연구개발, 영업). 모르면 빈 문자열 */
  field: string;
  location: string;
  /** 정규직, 계약직 등. 모르면 없음 */
  employment?: string;
  /** YYYY-MM-DD, 모르면 빈 문자열 */
  startDate: string;
  /** YYYY-MM-DD, 상시면 null */
  deadline: string | null;
  url: string;
}

export interface CareerSite {
  id: string;
  /** 화면에 보일 이름 (예: 삼성 채용) */
  label: string;
  /** 이 사이트에서 공고를 내는 그룹, 계열사 이름 (검색어와 맞춰 본다) */
  companies: RegExp;
  /** 지금 열린 공고 목록 */
  list(): Promise<CareerJob[]>;
  /** 공고 한 건의 본문. id는 사이트 id를 뗀 원래 id (예: samsung-23324 → 23324) */
  detail?(id: string): Promise<CareerDetail | null>;
}

/** "2026.10.16", "2026-10-16 09:00", "20261016" → "2026-10-16" */
export function ymd(v: unknown): string {
  const s = String(v ?? '').trim();
  const m = s.match(/(\d{4})[.\-/년\s]*(\d{1,2})[.\-/월\s]*(\d{1,2})/) ?? s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}
