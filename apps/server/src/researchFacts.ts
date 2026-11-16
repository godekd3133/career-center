import type { BusinessFact, SourceRef } from '@cc/core';
import { lookupCompany, type CompanyInfo } from './company/index.ts';
import { companyFacts, wonText } from './company/report.ts';

/**
 * 회사 조사(/api/research)에 넣을 확인된 회사 정보.
 * 공고 화면의 회사 정보(국민연금 가입 정보, 전자공시, 채용 사이트 회사 소개)를 그대로 다시 쓴다.
 * 어느 회사인지 하나로 정해지지 않거나(이름이 같은 곳이 여러 곳), 늦거나, 실패하면 없는 것으로 하고 조사는 그대로 한다.
 */

export interface ResearchFacts {
  /** 프롬프트에 넣을 글 */
  text: string;
  sources: SourceRef[];
  /** 전자공시 재무로 만든 최근 실적 한 줄 (임원면접 질문 재료). 공시 재무가 없으면 null */
  performance?: BusinessFact | null;
}

const LOOKUP_TIMEOUT_MS = 12_000;
const DART_URL = 'https://dart.fss.or.kr';

export function researchFactsOf(info: CompanyInfo): ResearchFacts {
  const lines = [companyFacts(info)];
  if (info.homepage) lines.push(`홈페이지: ${info.homepage}`);
  const sources: SourceRef[] = [];
  if (info.sources.includes('nps')) sources.push({ title: '국민연금 사업장 가입 정보', url: null });
  if (info.sources.includes('dart')) sources.push({ title: '금융감독원 전자공시', url: DART_URL });
  if (info.sources.includes('site')) sources.push({ title: '채용 사이트 회사 소개', url: null });
  if (info.homepage) sources.push({ title: `${info.name} 홈페이지`, url: info.homepage });
  return { text: lines.join('\n'), sources, performance: performanceFact(info) };
}

/** 전자공시 매출과 영업이익으로 최근 실적 흐름 한 문장. 숫자는 받은 그대로 쓴다 */
export function performanceFact(info: Pick<CompanyInfo, 'finance'>): BusinessFact | null {
  const fin = [...info.finance].sort((a, b) => b.year - a.year);
  const now = fin[0];
  if (!now || (now.revenue === null && now.operatingProfit === null)) return null;
  const before = fin.find((y) => y.year === now.year - 1);
  const parts: string[] = [];
  if (now.revenue !== null) {
    const r = before?.revenue ? ((now.revenue - before.revenue) / before.revenue) * 100 : null;
    const change = r === null ? '' : Math.abs(r) < 0.5 ? ' 전년과 비슷했' : ` 전년보다 ${Math.abs(r).toFixed(1)}% ${r > 0 ? '늘었' : '줄었'}`;
    parts.push(change ? `매출은 ${wonText(now.revenue)}으로${change}` : `매출은 ${wonText(now.revenue)}이었`);
  }
  const op = now.operatingProfit;
  if (op !== null) {
    const was = before?.operatingProfit ?? null;
    const turn = was !== null && was <= 0 && op > 0 ? '으로 흑자로 돌아섰' : was !== null && was > 0 && op <= 0 ? '으로 적자로 돌아섰' : '이었';
    const rate = now.revenue && op > 0 ? `(영업이익률 ${((op / now.revenue) * 100).toFixed(1)}%)` : '';
    parts.push(op > 0 ? `영업이익은 ${wonText(op)}${rate}${turn}` : `영업손실은 ${wonText(-op)}${turn}`);
  }
  // 앞 절은 "~고", 마지막 절은 "~어요"로 맺는다
  const text = `${now.year}년 ${parts.map((p, i) => p + (i < parts.length - 1 ? '고' : '어요')).join(', ')}`;
  return { kind: 'performance', text, when: String(now.year), source: '금융감독원 전자공시', url: DART_URL };
}

/** 전자공시로 만든 실적 한 줄을 사업 사실 맨 앞에 둔다. AI가 공시에서 옮겨 적은 실적은 숫자가 틀릴 수 있어 이것으로 바꾼다 */
export function withPerformance(facts: BusinessFact[] | undefined, rf: ResearchFacts | null): BusinessFact[] {
  const list = facts ?? [];
  if (!rf?.performance) return list;
  const rest = list.filter((f) => !(f.kind === 'performance' && /전자공시|DART|사업보고서/i.test(f.source)));
  return [rf.performance, ...rest];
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
