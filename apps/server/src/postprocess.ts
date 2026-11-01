import type { AnswerFeedback, SessionSummary } from '@cc/core';

/**
 * AI 응답을 사용자에게 보이기 전에 다듬는다.
 * - 모든 글에서 이스케이프된 따옴표(\") 같은 찌꺼기를 지운다
 * - "어색한 표현 고치기"는 답변에 실제로 있는 말만, 서류와 다른 곳으로 이미 짚은 말은 빼고 남긴다
 */

/** 문자열 안의 \" \n 같은 이스케이프가 그대로 보이지 않게 */
export function unescapeDeep<T>(v: T): T {
  if (typeof v === 'string') return v.replace(/\\(["'])/g, '$1').replace(/\\n/g, '\n') as T;
  if (Array.isArray(v)) return v.map(unescapeDeep) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unescapeDeep(x)])) as T;
  return v;
}

const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’]/g, '');

/** 짧은 구절이 긴 글에 들어 있는지 (띄어쓰기와 문장부호는 무시) */
function contains(text: string, part: string): boolean {
  const p = squash(part);
  return p.length >= 2 && squash(text).includes(p);
}

export function cleanFeedback(fb: AnswerFeedback, transcript: string): AnswerFeedback {
  const f = unescapeDeep(fb);
  const flagged = f.consistencyIssues.map((c) => c.answerSays);
  const seen = new Set<string>();
  const awkwardExpressions = f.awkwardExpressions.filter((a) => {
    const key = squash(a.original);
    if (!contains(transcript, a.original)) return false; // 답변에 없는 말을 고치라고 하지 않는다
    if (squash(a.suggestion) === key) return false; // 고친 게 없다
    if (flagged.some((x) => contains(x, a.original) || contains(a.original, x))) return false; // 서류 불일치로 이미 짚었다
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { ...f, awkwardExpressions };
}

/** 보고서: "다음 한 가지"가 없으면(예전 응답) 첫 우선순위의 첫 문장으로 채운다 */
export function cleanSummary(s: SessionSummary): SessionSummary {
  const out = unescapeDeep(s);
  const first = out.topPriorities[0] ?? '';
  const nextOne = (out.nextOne || first.split(/(?<=[.!?。])\s|\n/)[0] || '').trim();
  return { ...out, nextOne };
}
