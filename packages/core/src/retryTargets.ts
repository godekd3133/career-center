import { answerDiff } from './answer-diff.ts';
import { foldForMatch, numberValues } from './numberNorm.ts';
import { sentencesOf } from './speechHabits.ts';

/**
 * 다시 답할 때 "이번에 넣을 것": 다듬은 답에서 첫 답에 없던 핵심 문장 한두 개.
 * 다듬은 답과 첫 답을 낱말로 견주고(jsdiff), 새로 들어간 숫자와 낱말이 많은 문장을 고른다.
 * 다시 한 답이 그걸 넣었는지는 숫자 표기를 맞춰(numberNorm) 숫자와 낱말로 가늠한다
 */

export interface RetryGoalLine {
  /** 다듬은 답의 문장 그대로 */
  text: string;
  /** 첫 답에 없던 숫자 (표기를 맞춘 값) */
  numbers: string[];
  /** 첫 답에 없던 낱말 */
  words: string[];
}

// 낱말 끝의 조사와 말끝을 떼어 "앞당겼습니다"와 "앞당겼어요"를 같은 말로 본다
const TAIL = /(에서|으로|부터|까지|처럼|했습니다|했어요|습니다|입니다|니다|어요|아요|해요|이에요|예요|을|를|이|가|은|는|에|로|와|과|의|도|만|요|다)$/;

/** 견줄 때 쓰는 낱말 줄기 */
export function wordStem(word: string): string {
  const f = foldForMatch(word);
  const cut = f.replace(TAIL, '');
  return cut.length >= 2 ? cut : f;
}

const tokens = (s: string) =>
  s
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%]+$/gu, ''))
    .filter((w) => w.length >= 2 && /[\p{L}\p{N}]/u.test(w));

export function retryTargets(first: string, improved: string, max = 2): RetryGoalLine[] {
  const before = first.trim();
  const after = improved.trim();
  if (!before || !after) return [];
  const diff = answerDiff(before, after);
  const addedStems = new Set(diff.parts.filter((p) => p.kind === 'added').flatMap((p) => tokens(p.text)).map(wordStem));
  const folded = foldForMatch(before);
  const firstNums = new Set(numberValues(before));
  const picked = sentencesOf(after)
    .map((text, at) => {
      const numbers = [...new Set(numberValues(text).filter((n) => !firstNums.has(n)))];
      const words = [...new Set(tokens(text).filter((w) => !/^\d/.test(w)))].filter((w) => {
        const s = wordStem(w);
        return addedStems.has(s) && !folded.includes(s);
      });
      return { text, numbers, words, at, score: numbers.length * 3 + words.length };
    })
    .filter((t) => t.numbers.length > 0 || t.words.length >= 2)
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, max)
    .sort((a, b) => a.at - b.at);
  return picked.map(({ text, numbers, words }) => ({ text, numbers, words }));
}

/** 다시 한 답이 이 문장을 넣었는지. 숫자는 모두 있어야 하고, 새 낱말은 절반쯤(숫자가 있으면 셋에 하나) 들어 있으면 넣었다고 본다 */
export function targetHit(t: RetryGoalLine, said: string): boolean {
  if (!said.trim()) return false;
  const nums = new Set(numberValues(said));
  const numsOk = t.numbers.every((n) => nums.has(n));
  if (!numsOk) return false;
  if (!t.words.length) return t.numbers.length > 0;
  const folded = foldForMatch(said);
  const hits = t.words.filter((w) => folded.includes(wordStem(w))).length;
  const ratio = hits / t.words.length;
  return t.numbers.length ? t.words.length < 2 || ratio >= 0.3 : ratio >= 0.5;
}
