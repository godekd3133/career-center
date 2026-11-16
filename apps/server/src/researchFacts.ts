import type { SourceRef } from '@cc/core';
import { lookupCompany, type CompanyInfo } from './company/index.ts';
import { companyFacts } from './company/report.ts';

/**
 * 회사 조사(/api/research)에 넣을 확인된 회사 정보.
 * 공고 화면의 회사 정보(국민연금 가입 정보, 전자공시, 채용 사이트 회사 소개)를 그대로 다시 쓴다.
 * 어느 회사인지 하나로 정해지지 않거나(이름이 같은 곳이 여러 곳), 늦거나, 실패하면 없는 것으로 하고 조사는 그대로 한다.
 */

export interface ResearchFacts {
  /** 프롬프트에 넣을 글 */
  text: string;
  sources: SourceRef[];
}

const LOOKUP_TIMEOUT_MS = 12_000;

export function researchFactsOf(info: CompanyInfo): ResearchFacts {
  const lines = [companyFacts(info)];
  if (info.homepage) lines.push(`홈페이지: ${info.homepage}`);
  const sources: SourceRef[] = [];
  if (info.sources.includes('nps')) sources.push({ title: '국민연금 사업장 가입 정보', url: null });
  if (info.sources.includes('dart')) sources.push({ title: '금융감독원 전자공시', url: 'https://dart.fss.or.kr' });
  if (info.sources.includes('site')) sources.push({ title: '채용 사이트 회사 소개', url: null });
  if (info.homepage) sources.push({ title: `${info.name} 홈페이지`, url: info.homepage });
  return { text: lines.join('\n'), sources };
}

export async function researchFacts(name: string, opts: { pick?: string; location?: string } = {}, timeoutMs = LOOKUP_TIMEOUT_MS): Promise<ResearchFacts | null> {
  if (opts.pick === 'none') return null;
  let timer: NodeJS.Timeout | undefined;
  try {
    const found = await Promise.race([
      lookupCompany(name, opts.pick, opts.location ?? ''),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    return found?.status === 'found' ? researchFactsOf(found.info) : null;
  } catch (err) {
    console.warn('[research] company lookup', (err as Error).message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 확인된 회사 자료의 출처를 조사 결과 출처 앞에 붙인다 (같은 주소나 이름은 한 번만) */
export function withFactSources(sources: SourceRef[], facts: ResearchFacts | null): SourceRef[] {
  if (!facts) return sources;
  const key = (s: SourceRef) => s.url?.replace(/\/+$/, '') || s.title;
  const have = new Set(sources.map(key));
  return [...facts.sources.filter((s) => !have.has(key(s))), ...sources];
}
