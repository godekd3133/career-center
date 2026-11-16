/**
 * 회사 알아보기 결과를 화면에 띄울 때 쓰는 다듬기. 서버 후처리와 화면(예전에 저장한 조사)에서 함께 쓴다.
 */

// 조사의 한계를 사용자에게 말하는 문장 ("자료가 없어 포함하지 않았습니다" 같은 것). 화면에는 내부 사정을 띄우지 않는다
const INTERNAL_NOTE = /자료(가|를)?\s*(없|못\s*찾|찾지\s*못|부족)|포함하지\s*않|확인(하지|되지|할\s*수)\s*(못|없|않)|추정|알\s*수\s*없|정보(가|를)?\s*(없|부족|찾지)|이번\s*조사/;
// 회사가 무엇을 하는지 말하지 않는 빈 문장 ("브랜드 마케팅 직무 채용을 진행하는 회사입니다", "인재를 모집하고 있습니다")
const EMPTY_SENTENCE = /채용(을|를)?\s*(진행|하고\s*있|중(인|입|이에|이)|하는\s*(회사|곳|기업))|(모집|채용)(을|를)?\s*(진행하|하고\s*있)|(인재|직원|사원|신입|경력)(을|를)\s*(모집|뽑|채용)/;

/** 회사 요약에서 조사 한계를 말하는 문장과 채용 이야기만 하는 빈 문장을 뺀다. 다 빠지면 빈 문자열(화면은 요약 줄을 숨긴다) */
export function cleanCompanySummary(summary: string): string {
  return (summary.match(/[^.!?。]+[.!?。]*/g) ?? [])
    .map((s) => s.trim())
    .filter((s) => s && !INTERNAL_NOTE.test(s) && !EMPTY_SENTENCE.test(s))
    .join(' ');
}

export interface RecentNews {
  title: string;
  when: string | null;
  url: string | null;
}

/** "2026-09" → "2026년 9월". 알아볼 수 없으면 빈 문자열 */
export function newsWhen(when: string | null | undefined): string {
  const m = /^(\d{4})(?:[-.\/년]\s*(\d{1,2}))?/.exec((when ?? '').trim());
  if (!m) return '';
  return m[2] ? `${m[1]}년 ${Number(m[2])}월` : `${m[1]}년`;
}

/**
 * 최근 소식을 다듬는다. 확인한 페이지 주소가 있는 것만, 2년이 넘은 것은 빼고 두 개까지.
 * 웹 검색을 하지 않았으면(web=false) 확인할 수 없으니 모두 뺀다.
 */
export function cleanRecentNews(news: RecentNews[] | undefined, opts: { web?: boolean; now?: Date } = {}): RecentNews[] {
  if (opts.web === false || !news?.length) return [];
  const now = opts.now ?? new Date();
  const seen = new Set<string>();
  return news
    .map((n) => ({ title: n.title.trim(), when: n.when?.trim() || null, url: n.url?.trim() || null }))
    .filter((n) => n.title && n.url && /^https?:\/\//i.test(n.url) && !INTERNAL_NOTE.test(n.title))
    .filter((n) => {
      const m = /^(\d{4})(?:\D+(\d{1,2}))?/.exec(n.when ?? '');
      if (!m) return true;
      const months = (now.getFullYear() - Number(m[1])) * 12 + (now.getMonth() + 1 - Number(m[2] ?? 1));
      return months <= 24 && months >= -1;
    })
    .filter((n) => !seen.has(n.title) && !!seen.add(n.title))
    .slice(0, 2);
}
