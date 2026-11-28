import type { CompanyInsight } from './schemas.ts';

export type PastQuestion = CompanyInsight['pastQuestions'][number];

/** 사용자가 메모에 직접 적은 질문의 출처 이름 */
export const USER_SOURCE = '사용자 입력';

// 출처라고 할 수 없는 이름. 이런 질문에는 아무 표기도 하지 않는다
const NOT_A_SOURCE = /^(없음|미상|모름|알\s*수\s*없음|unknown|n\/?a|none|-)$|추정|예상|일반적|비슷한\s*회사|유사한|\bAI\b|생성한|만든\s*질문/i;

/** 사용자가 직접 적은 질문인지 */
export const isUserPastQuestion = (q: Pick<PastQuestion, 'source'>) => q.source.trim() === USER_SOURCE;

/** 확인된 바깥 출처가 있는 기출인지. 비었거나 추정이면 false */
export function hasRealSource(q: Pick<PastQuestion, 'source'>): boolean {
  const s = q.source.trim();
  return s.length >= 2 && !isUserPastQuestion(q) && !NOT_A_SOURCE.test(s);
}

/** 쓸 만한 후기 연도만 남긴다 (2000년부터 올해까지) */
export function cleanYear(year: unknown, now = new Date()): number | null {
  const y = typeof year === 'number' ? Math.trunc(year) : typeof year === 'string' ? Number.parseInt(year, 10) : NaN;
  return Number.isFinite(y) && y >= 2000 && y <= now.getFullYear() ? y : null;
}

/**
 * 기출 질문 밑에 붙일 한 줄. 출처가 있을 때만 만든다.
 * - 바깥 후기: "2025년 잡플래닛 면접 후기에서 나온 질문이에요"
 * - 내가 메모에 적은 질문: "내가 적어 둔 질문이에요"
 * - 출처가 비었거나 확인 안 된 질문: null (아무 표기도 하지 않는다)
 */
export function pastQuestionNote(q: Pick<PastQuestion, 'source' | 'year'>): string | null {
  if (isUserPastQuestion(q)) return '내가 적어 둔 질문이에요';
  if (!hasRealSource(q)) return null;
  const year = cleanYear(q.year);
  // 출처 이름에 이미 연도가 들어 있으면 두 번 쓰지 않는다
  const name = q.source.trim().replace(/[.。]$/, '');
  const prefix = year && !name.includes(String(year)) ? `${year}년 ` : '';
  return `${prefix}${name}에서 나온 질문이에요`;
}

const norm = (s: string) => s.replace(/[\s?？.,!~'"“”‘’]/g, '').toLowerCase();

/**
 * 질문 문장과 가장 잘 맞는 기출을 찾는다. 모의면접 질문이 기출을 다듬은 것일 때 출처를 이어 주려고 쓴다.
 * min은 글자 두 개씩 겹치는 비율의 하한. AI가 기출에서 왔다고 밝힌 질문은 말투를 많이 바꾸므로 더 낮춰 부른다
 */
export function matchPastQuestion<T extends Pick<PastQuestion, 'question'>>(text: string, past: T[], min = 0.6): T | null {
  const t = norm(text);
  if (t.length < 4) return null;
  const exact = past.find((p) => {
    const n = norm(p.question);
    return n.length >= 4 && (n === t || t.includes(n) || n.includes(t));
  });
  if (exact) return exact;
  // 글자 두 개씩 묶어 겹치는 비율로 비교한다 (조사나 어미만 다른 경우)
  const grams = (s: string) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
  const tg = grams(t);
  let best: T | null = null;
  let bestScore = 0;
  for (const p of past) {
    const pg = grams(norm(p.question));
    if (!pg.size) continue;
    let hit = 0;
    for (const g of pg) if (tg.has(g)) hit++;
    const score = (2 * hit) / (pg.size + tg.size);
    if (score > bestScore) [best, bestScore] = [p, score];
  }
  return bestScore >= min ? best : null;
}
