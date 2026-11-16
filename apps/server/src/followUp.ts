import type { FollowUp, FollowUpProbe } from '@cc/core';
import { unescapeDeep } from './postprocess.ts';
import { englishProbeQuestion, isGenericEnglishFollowUp } from './english.ts';

/**
 * 답변 직후 꼬리질문을 다듬는다.
 * - 꼬리질문이 집은 구절(quote)이 실제 답변에 있는지 확인한다. 띄어쓰기나 말끝만 다르면 답변의 말로 바꾸고, 없으면 인용 없는 질문으로 바꾼다
 * - 이 면접에서 이미 파고든 구절을 또 집으면 묻지 않는다
 * - "더 자세히 말씀해 주세요"처럼 어느 답에나 붙는 질문은 집은 말로 다시 묻는다
 */

// 비교할 때 무시하는 글자: 띄어쓰기와 문장부호, 따옴표
const SKIP = /[\s.,!?…~"'“”‘’「」『』()\[\]·-]/;
const squash = (s: string) => [...s.toLowerCase()].filter((c) => !SKIP.test(c)).join('');

const QUOTE_EDGE = /^["“'‘「『\s]+|["”'’」』\s]+$/g;

/** 받침이 있는 글자인지 (한글이 아니면 false) */
function hasBatchim(ch: string): boolean {
  const code = ch.charCodeAt(0) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
}

/** 인용 뒤에 붙는 말: '조율했다'고, '책임감'이라고, '팀장'이라고 */
function quoteTail(quote: string): string {
  const last = quote.trim().slice(-1);
  if (last === '다' || last === '요') return '고';
  return hasBatchim(last) ? '이라고' : '라고';
}

/**
 * 답변에서 구절을 찾아 답변에 적힌 그대로 돌려준다. 못 찾으면 null.
 * 띄어쓰기와 문장부호는 무시하고, 말끝이 다르면("조율했다"와 "조율했고") 앞부분이 60% 넘게 같을 때 답변의 낱말 끝까지 잡는다
 */
export function locateQuote(transcript: string, quote: string): string | null {
  const q = squash(quote.replace(QUOTE_EDGE, ''));
  if (q.length < 2) return null;
  // 답변 글자 중 비교에 쓰는 글자만 모으고, 원래 위치를 기억한다
  const chars = [...transcript];
  const idx: number[] = [];
  let flat = '';
  chars.forEach((c, i) => {
    if (SKIP.test(c)) return;
    idx.push(i);
    // 영어는 대소문자를 가리지 않는다 (squash와 같게)
    const lc = c.toLowerCase();
    flat += lc.length === 1 ? lc : c;
  });
  const slice = (start: number, len: number, extend: boolean) => {
    let end = idx[start + len - 1] + 1;
    // 말끝이 잘렸으면 답변의 낱말 끝까지
    if (extend) while (end < chars.length && !SKIP.test(chars[end])) end += 1;
    return chars.slice(idx[start], end).join('').trim();
  };
  const exact = flat.indexOf(q);
  if (exact >= 0) return slice(exact, q.length, false);
  const min = Math.max(4, Math.ceil(q.length * 0.6));
  for (let len = q.length - 1; len >= min; len--) {
    const at = flat.indexOf(q.slice(0, len));
    if (at >= 0) return slice(at, len, true);
  }
  return null;
}

/** 두 구절이 같은 말을 집은 것인지 (한쪽이 다른 쪽에 들어 있으면 같다고 본다) */
export function sameQuote(a: string, b: string): boolean {
  const x = squash(a);
  const y = squash(b);
  if (x.length < 2 || y.length < 2) return false;
  return x.includes(y) || y.includes(x);
}

// 어느 답에나 붙는 뻔한 꼬리질문
const GENERIC = /(좀\s*)?더\s*자세(히|하게)|자세(히|하게)\s*(말|설명|얘기|이야기)|구체적으로\s*(말|설명|얘기|이야기)|다른\s*(경험|사례|예시)|또\s*다른|추가로\s*(말|설명|하실)|덧붙이|하고\s*싶은\s*말|더\s*(말씀|설명)해/;

export function isGenericFollowUp(text: string): boolean {
  return GENERIC.test(text);
}

/** 집은 말로 묻는 기본 질문. AI 질문이 뻔하거나 인용이 틀렸을 때 쓴다 */
export function probeQuestion(probe: FollowUpProbe | null, quote: string | null): string {
  if (!quote || !probe || probe === 'example') return '예를 들면 어떤 일이었어요? 그때 있었던 일 하나만 말씀해 주세요.';
  const head = `아까 '${quote}'${quoteTail(quote)} 하셨는데,`;
  switch (probe) {
    case 'didIt':
      return `${head} 그때 실제로 직접 하신 일은 뭐였어요?`;
    case 'myPart':
      return `${head} 그중에 직접 맡으신 부분은 어디까지였어요?`;
    case 'result':
      return `${head} 그래서 결과는 어떻게 됐어요?`;
    case 'redo':
      return `${head} 다시 한다면 무엇을 바꾸시겠어요?`;
    case 'learned':
      return `${head} 그 일로 무엇을 배우셨어요?`;
  }
}

/** 질문 글에서 따옴표로 짚은 말을 꺼낸다 (AI가 quote 칸을 비웠을 때) */
function quotedIn(text: string, en = false): string | null {
  // 영어는 you'd, don't의 작은따옴표를 인용으로 잘못 읽지 않게 큰따옴표만 본다
  const m = en ? text.match(/["“]([^"”]{2,80})["”]/) : text.match(/['‘"“「]([^'’"”」]{2,60})['’"”」]/);
  return m ? m[1].trim() : null;
}

const EMPTY: FollowUp = { followUpQuestion: null, quote: null, probe: null };

/** lang='en'이면 영어 꼬리질문: 뻔한 질문을 고르는 말과 대신 묻는 말이 영어다 */
export function cleanFollowUp(raw: FollowUp, transcript: string, asked: string[] = [], lang: 'ko' | 'en' = 'ko'): FollowUp {
  const en = lang === 'en';
  const fallback = (p: FollowUpProbe | null, q: string | null) => (en ? englishProbeQuestion(p, q) : q ? probeQuestion(p, q) : p && p !== 'example' ? noQuoteQuestion(p) : probeQuestion('example', null));
  const out = unescapeDeep(raw);
  let text = (out.followUpQuestion ?? '').trim();
  if (!text) return EMPTY;
  let probe: FollowUpProbe | null = out.probe ?? null;
  const given = (out.quote ?? '').replace(QUOTE_EDGE, '').trim() || quotedIn(text, en);
  let quote: string | null = null;
  if (given) {
    const found = locateQuote(transcript, given);
    if (found) {
      // 화면에는 답변에 적힌 말 그대로 보인다. 질문 속 인용은 말끝만 다를 수 있어 그대로 둔다
      quote = found;
    } else if (text.includes(given)) {
      // 답변에 없는 말을 인용했다: 인용 없이 다시 묻는다
      text = fallback(probe, null);
    }
  }
  if (quote && asked.some((a) => sameQuote(a, quote!))) return EMPTY; // 이미 파고든 말
  if (quote && !probe) probe = 'didIt';
  if (!quote && !probe) probe = 'example';
  if (en ? isGenericEnglishFollowUp(text) : isGenericFollowUp(text)) text = fallback(probe, quote);
  return { followUpQuestion: text, quote, probe };
}

/** 인용 없이 묻는 질문 */
function noQuoteQuestion(probe: Exclude<FollowUpProbe, 'example'>): string {
  switch (probe) {
    case 'didIt':
      return '방금 말씀하신 일, 그때 실제로 직접 하신 건 뭐였어요?';
    case 'myPart':
      return '방금 말씀하신 일에서 직접 맡으신 부분은 어디까지였어요?';
    case 'result':
      return '방금 말씀하신 일, 그래서 결과는 어떻게 됐어요?';
    case 'redo':
      return '방금 말씀하신 일을 다시 한다면 무엇을 바꾸시겠어요?';
    case 'learned':
      return '방금 말씀하신 일로 무엇을 배우셨어요?';
  }
}
