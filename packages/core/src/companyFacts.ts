import type { CompanyInsight } from './schemas.ts';

/**
 * 회사 조사에 담는 사업 사실(임원면접 질문 재료)과 제품 목록을 다듬는다.
 * 서버 후처리와 화면(예전에 저장한 조사)에서 함께 쓴다.
 * 출처를 댈 수 없는 것은 남기지 않는다.
 */

export type BusinessFact = NonNullable<CompanyInsight['businessFacts']>[number];
export type ProductItem = NonNullable<CompanyInsight['products']>[number];
export type BusinessFactKind = BusinessFact['kind'];

export const BUSINESS_FACT_LABEL: Record<BusinessFactKind, string> = {
  model: '돈을 버는 구조',
  revenue: '주요 수익원',
  performance: '최근 실적',
  issue: '요즘 사업 이슈',
  competitor: '경쟁사와 견주면',
};
const KIND_ORDER: BusinessFactKind[] = ['model', 'revenue', 'performance', 'issue', 'competitor'];
const KIND_MAX: Record<BusinessFactKind, number> = { model: 2, revenue: 4, performance: 2, issue: 3, competitor: 3 };

// 웹 페이지 주소 없이도 믿을 수 있는 출처 (서버가 직접 받은 공개 자료와 공고)
const OFFLINE_SOURCE = /전자공시|DART|국민연금|채용\s?공고|공고\s?원문|채용\s?사이트/i;
const NOT_A_SOURCE = /^(없음|미상|모름|알\s*수\s*없음|unknown|n\/?a|none|-)?$|추정|예상|일반적|널리\s*알려|업계\s*통념|\bAI\b/i;
// 조사의 한계를 말하는 글이나 짐작하는 말
const GUESS = /추정|짐작|예상(돼|됨|된다|됩니다)|것으로\s*보(여|입니다|인다)|알\s*수\s*없|확인(하지|되지|할\s*수)\s*(못|없|않)|자료(가|를)?\s*(없|못\s*찾|찾지\s*못)/;

const isUrl = (u: string | null | undefined): u is string => !!u && /^https?:\/\//i.test(u.trim());
const tidy = (s: string) => s.trim().replace(/\s*·\s*/g, ', ').replace(/\s+/g, ' ');
const key = (s: string) => s.replace(/[\s()'"·.,]/g, '').toLowerCase();

/** 출처가 확인되는지. 웹 검색을 못 했으면 공시와 공고처럼 서버가 직접 받은 자료만 */
function sourced(f: { source: string; url: string | null }, web: boolean): boolean {
  const source = f.source?.trim() ?? '';
  if (source.length < 2 || NOT_A_SOURCE.test(source)) return false;
  if (OFFLINE_SOURCE.test(source)) return true;
  return web && isUrl(f.url);
}

function monthsAgo(when: string | null, now: Date): number | null {
  const m = /^(\d{4})(?:\D+(\d{1,2}))?/.exec(when ?? '');
  if (!m) return null;
  return (now.getFullYear() - Number(m[1])) * 12 + (now.getMonth() + 1 - Number(m[2] ?? 1));
}

export function cleanBusinessFacts(facts: BusinessFact[] | undefined, opts: { web?: boolean; now?: Date } = {}): BusinessFact[] {
  if (!facts?.length) return [];
  const web = opts.web !== false;
  const now = opts.now ?? new Date();
  const seen = new Set<string>();
  const count: Partial<Record<BusinessFactKind, number>> = {};
  return facts
    .filter((f) => KIND_ORDER.includes(f.kind))
    .map((f) => ({ kind: f.kind, text: tidy(f.text ?? ''), when: f.when?.trim() || null, source: tidy(f.source ?? ''), url: isUrl(f.url) ? f.url.trim() : null }))
    .filter((f) => f.text.length >= 6 && !GUESS.test(f.text) && sourced(f, web))
    // 이슈는 최근 2년 안의 것만
    .filter((f) => f.kind !== 'issue' || (monthsAgo(f.when, now) ?? 0) <= 24)
    .filter((f) => !seen.has(key(f.text)) && !!seen.add(key(f.text)))
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
    .filter((f) => (count[f.kind] = (count[f.kind] ?? 0) + 1) <= KIND_MAX[f.kind]);
}

export function cleanProducts(products: ProductItem[] | undefined, opts: { web?: boolean; now?: Date } = {}): ProductItem[] {
  if (!products?.length) return [];
  const web = opts.web !== false;
  const now = opts.now ?? new Date();
  const seen = new Set<string>();
  const list = products
    .map((p) => {
      const when = p.when?.trim() || null;
      const age = monthsAgo(when, now);
      // 1년 반이 넘은 것은 신제품이라고 하지 않는다
      return { name: tidy(p.name ?? ''), isNew: !!p.isNew && (age === null || age <= 18), note: p.note ? tidy(p.note) || null : null, when, source: tidy(p.source ?? ''), url: isUrl(p.url) ? p.url.trim() : null };
    })
    .filter((p) => p.name.length >= 1 && p.name.length <= 40 && !GUESS.test(`${p.name} ${p.note ?? ''}`) && sourced(p, web))
    .filter((p) => !seen.has(key(p.name)) && !!seen.add(key(p.name)));
  return [...list.filter((p) => !p.isNew).slice(0, 6), ...list.filter((p) => p.isNew).slice(0, 3)];
}

/** 질문 아래 한 줄: 어떤 회사 사실에서 나온 질문인지 */
export function factLine(f: Pick<BusinessFact, 'text' | 'source'>): string {
  return `${f.source}: ${f.text.trim()}`;
}

/**
 * 임원면접 질문의 basis("F2")를 그 회사 사실 한 줄로 바꾼다. 번호가 없거나 틀리면 cleaned에 남은 표시를 그대로 둔다.
 * raw: AI가 낸 질문(번호가 남아 있는 것), cleaned: 같은 순서로 다듬은 질문
 */
export function factBasis<Q extends { basis: string | null }>(cleaned: Q[], raw: { basis: string | null }[], facts: Pick<BusinessFact, 'text' | 'source'>[] | undefined): Q[] {
  return cleaned.map((q, i) => {
    const m = /F\s?(\d{1,2})/i.exec(raw[i]?.basis ?? '');
    const fact = m ? facts?.[Number(m[1]) - 1] : undefined;
    if (fact) return { ...q, basis: factLine(fact) };
    // 번호만 남은 표시는 보여 줄 수 없다
    return q.basis && /^\s*F\s?\d{1,2}\s*$/i.test(q.basis) ? { ...q, basis: null } : q;
  });
}
