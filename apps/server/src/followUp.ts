import { followUpTooLong, type FollowUp, type FollowUpProbe } from '@cc/core';
import { unescapeDeep } from './postprocess.ts';
import { englishProbeQuestion, isGenericEnglishFollowUp } from './english.ts';
import { anchorNumbers, docLabel, docPhrase, LEAD_SKIP, numbersOf, type DocLine } from './docAnchor.ts';

/**
 * 답변 직후 꼬리질문을 다듬는다.
 * - 꼬리질문이 집은 구절(quote)이 실제 답변에 있는지 확인한다. 띄어쓰기나 말끝만 다르면 답변의 말로 바꾸고, 없으면 인용 없는 질문으로 바꾼다
 * - 이 면접에서 이미 파고든 구절을 또 집으면 묻지 않는다
 * - "더 자세히 말씀해 주세요"처럼 어느 답에나 붙는 질문은 집은 말로 다시 묻는다
 * - 서류(자소서, 이력서)를 짚었으면(docQuote) 그 구절이 서류에 있는지 확인하고, 답과 서류에 없는 숫자를 지어낸 질문은 버린다
 * - 답도 서류도 인용하지 않은 내용 없는 되물음은 답의 숫자나 서류 문장으로 다시 묻는다 (AI에게 다시 묻기는 경로에서 한 번)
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
const GENERIC = /(좀\s*)?더\s*자세(히|하게)|자세(히|하게)\s*(말|설명|얘기|이야기)|구체적으로\s*(말|설명|얘기|이야기|알려)|좀\s*더\s*구체적|구체적인\s*(예|사례|내용|설명)를?\s*(들어|말|알려)|다른\s*(경험|사례|예시)|또\s*다른|추가로\s*(말|설명|하실)|덧붙이|하고\s*싶은\s*말|더\s*(말씀|설명)해|조금\s*더\s*(말|설명|풀어)/;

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
    case 'why':
      return `${head} 왜 그 방법을 고르셨어요?`;
    case 'alternative':
      return `${head} 다른 방법과 견주면 어때요?`;
    case 'principle':
      return `${head} 그건 안에서 어떻게 동작해요?`;
    case 'scale':
      return `${head} 사용자가 열 배로 늘면 어떻게 될까요?`;
    case 'failure':
      return `${head} 그 부분이 장애가 나면 어떻게 되나요?`;
    case 'basic':
      return BASIC_PROBE;
  }
}

/** 답이 무너졌을 때(모름, 틀림) 묻는 한 단계 쉬운 확인 질문 */
export const BASIC_PROBE = '괜찮아요. 그럼 기본 개념부터, 아시는 만큼만 설명해 주시겠어요?';

/** 질문 글에서 따옴표로 짚은 말을 꺼낸다 (AI가 quote 칸을 비웠을 때) */
function quotedIn(text: string, en = false): string | null {
  // 영어는 you'd, don't의 작은따옴표를 인용으로 잘못 읽지 않게 큰따옴표만 본다
  const m = en ? text.match(/["“]([^"”]{2,80})["”]/) : text.match(/['‘"“「]([^'’"”」]{2,60})['’"”」]/);
  return m ? m[1].trim() : null;
}

const EMPTY: FollowUp = { followUpQuestion: null, quote: null, probe: null };

/** 꼬리질문 후처리에 쓰는 서류. lines: 서류 문장 전부, related: 이 질문과 답에 이어지는 서류 문장 (docAnchor.ts) */
export interface FollowUpDocs {
  lines: DocLine[];
  related: DocLine[];
  /** 면접 질문 글. 질문에 있던 숫자는 지어낸 숫자로 보지 않는다 */
  question?: string;
}

/** 글에서 따옴표로 짚은 말 전부 */
function allQuoted(text: string): string[] {
  return [...text.matchAll(/['‘"“「]([^'’"”」]{2,60})['’"”」]/g)].map((m) => m[1].trim());
}

const bigNumbers = (s: string) => numbersOf(s).filter((n) => n.replace('.', '').length >= 2 && !/^(19|20)\d\d$/.test(n));

/**
 * 내용 없는 되물음인지: "더 구체적으로 말씀해 주세요" 같은 말이거나, 방금 한 답도 서류도 인용하지 않았다.
 * 경로가 이걸 보고 AI에게 한 번 더 묻는다. 꼬리질문이 없으면(null) 되물음이 아니다
 */
export function isEmptyFollowUp(raw: FollowUp, transcript: string, docText = ''): boolean {
  const text = (raw.followUpQuestion ?? '').trim();
  if (!text) return false;
  if (isGenericFollowUp(text)) return true;
  const quotes = [raw.quote, raw.docQuote, ...allQuoted(text)].filter((q): q is string => !!q && q.trim().length >= 2);
  if (quotes.some((q) => locateQuote(transcript, q) || (docText && locateQuote(docText, q)))) return false;
  const known = new Set([...bigNumbers(transcript), ...bigNumbers(docText)]);
  return !bigNumbers(text).some((n) => known.has(n));
}

/** 답에서 숫자가 든 구절을 답에 적힌 그대로 뽑는다 (숫자 앞 낱말 셋까지). 없으면 null */
export function numberPhrase(transcript: string): string | null {
  const clauses = transcript.split(/[.!?\n]+|,\s+/).map((c) => c.trim()).filter(Boolean);
  for (const c of clauses) {
    if (!bigNumbers(c).length) continue;
    // 마지막 숫자 낱말과 그 뒤 낱말 하나("3,400명이 됐고"), 앞으로 낱말 둘까지
    const ws = c.split(/\s+/);
    const i = ws.map((w) => bigNumbers(w).length > 0).lastIndexOf(true);
    const end = Math.min(ws.length, i + 2);
    let start = Math.max(0, i - 2);
    while (start < i && ws.slice(start, end).join(' ').length > 30) start++;
    while (start < i && LEAD_SKIP.test(ws[start])) start++;
    const phrase = ws.slice(start, end).join(' ');
    if (phrase.length >= 4) return phrase;
  }
  return null;
}

/**
 * 내용 있는 기본 꼬리질문. 답에 숫자가 있으면 그 숫자를 어떻게 쟀는지, 없고 이어지는 서류 문장이 있으면 "자소서엔 ~라고 쓰셨는데"로.
 * 둘 다 없으면 null (부르는 쪽이 원래 기본 질문을 쓴다)
 */
export function contentFollowUp(transcript: string, related: DocLine[]): FollowUp | null {
  const num = numberPhrase(transcript);
  // "쓰였습니다'고"보다 "쓰였습니다'라고"가 자연스럽다
  if (num) return { followUpQuestion: `아까 '${num}'${/니다$/.test(num) ? '라고' : quoteTail(num)} 하셨는데, 그 숫자는 어떻게 재셨어요?`, quote: num, probe: 'result', docQuote: null };
  // 숫자가 있는 서류 문장 먼저 (자소서 문장이 이력서보다 먼저: 면접관이 손에 든 글이다)
  const withNum = related.filter((l) => anchorNumbers(l.text).length);
  const line = withNum.find((l) => l.from === 'letter') ?? withNum[0] ?? related[0];
  if (!line) return null;
  const phrase = docPhrase(line.text);
  const hasNum = anchorNumbers(phrase).length > 0;
  return {
    followUpQuestion: `${docLabel(line.from)}엔 '${phrase}'${quoteTail(phrase)} 쓰셨는데, ${hasNum ? '그 숫자는 어떻게 확인하셨어요?' : '그때 직접 하신 일은 뭐였어요?'}`,
    quote: null,
    probe: hasNum ? 'result' : 'didIt',
    docQuote: phrase,
  };
}

/** 질문 글이 구절을 실제로 말하는지: 말끝이 달라도(locateQuote), 구절의 한 토막(8글자)이 그대로 들어 있어도 말한 것으로 본다 */
export function saysQuote(text: string, quote: string, span = 8): boolean {
  if (locateQuote(text, quote)) return true;
  const q = squash(quote);
  const t = squash(text);
  if (q.length <= span) return t.includes(q);
  for (let i = 0; i + span <= q.length; i++) if (t.includes(q.slice(i, i + span))) return true;
  return false;
}

/** 서류 구절이 어느 서류에서 왔는지 보고 "자소서"와 "이력서"를 맞춘다 */
function fixDocLabel(text: string, docQuote: string, lines: DocLine[]): string {
  const line = lines.find((l) => locateQuote(l.text, docQuote));
  if (!line) return text;
  if (line.from === 'resume') return text.replace(/자소서|자기소개서/, '이력서');
  return text.replace(/이력서/, '자소서');
}

/** lang='en'이면 영어 꼬리질문: 뻔한 질문을 고르는 말과 대신 묻는 말이 영어다. docs가 있으면 서류 인용을 확인하고 서류로 다시 묻는다 */
export function cleanFollowUp(raw: FollowUp, transcript: string, asked: string[] = [], lang: 'ko' | 'en' = 'ko', docs?: FollowUpDocs): FollowUp {
  const en = lang === 'en';
  const lines = en ? [] : (docs?.lines ?? []);
  const docText = lines.map((l) => l.text).join('\n');
  // 내용 있는 기본 질문: 답의 숫자나 서류 문장으로, 그것도 없으면 예전 기본 질문
  const fallback = (p: FollowUpProbe | null, q: string | null): { text: string; quote: string | null; probe: FollowUpProbe | null; docQuote: string | null } => {
    if (en) return { text: englishProbeQuestion(p, q), quote: q, probe: p, docQuote: null };
    if (q) return { text: probeQuestion(p, q), quote: q, probe: p, docQuote: null };
    const c = contentFollowUp(transcript, docs?.related ?? []);
    if (c) return { text: c.followUpQuestion!, quote: c.quote, probe: c.probe, docQuote: c.docQuote ?? null };
    return { text: p && p !== 'example' ? noQuoteQuestion(p) : probeQuestion('example', null), quote: null, probe: p, docQuote: null };
  };
  const out = unescapeDeep(raw);
  let text = (out.followUpQuestion ?? '').trim();
  if (!text) return EMPTY;
  let probe: FollowUpProbe | null = out.probe ?? null;
  let docQuote: string | null = null;
  let quote: string | null = null;
  let replaced = false;
  const use = (f: ReturnType<typeof fallback>) => {
    text = f.text;
    quote = f.quote;
    probe = f.probe;
    docQuote = f.docQuote;
    replaced = true;
  };
  // 서류 구절: 서류에 있으면 서류에 적힌 그대로, 없는데 질문에 넣었으면 지어낸 인용이라 다시 묻는다
  const givenDoc = (out.docQuote ?? '').replace(QUOTE_EDGE, '').trim();
  if (givenDoc && docText) {
    const found = locateQuote(docText, givenDoc);
    if (found) docQuote = found;
    else if (text.includes(givenDoc)) use(fallback(probe, null));
  }
  const given = replaced ? null : (out.quote ?? '').replace(QUOTE_EDGE, '').trim() || quotedIn(text, en);
  if (given) {
    const found = locateQuote(transcript, given);
    if (found) {
      // 화면에는 답변에 적힌 말 그대로 보인다. 질문 속 인용은 말끝만 다를 수 있어 그대로 둔다
      quote = found;
    } else if (docText && locateQuote(docText, given)) {
      // 답이 아니라 서류를 짚었다 ("자소서엔 ~라고 쓰셨는데")
      docQuote ??= locateQuote(docText, given);
    } else if (text.includes(given)) {
      // 답변에도 서류에도 없는 말을 인용했다: 인용 없이 다시 묻는다
      use(fallback(probe, null));
    }
  }
  // AI가 quote, docQuote 칸에 넣었지만 질문 글에는 없는 구절은 표시하지 않는다 (화면 인용과 질문이 어긋나지 않게)
  // 뻔한 질문이면 아래에서 그 구절로 다시 묻게 되니 남긴다
  const generic = en ? isGenericEnglishFollowUp(text) : isGenericFollowUp(text);
  if (!replaced && !generic && quote && !saysQuote(text, quote, 6)) quote = null;
  if (!replaced && docQuote && !saysQuote(text, docQuote)) docQuote = null;
  if (!replaced && docQuote) text = fixDocLabel(text, docQuote, lines);
  // 답, 서류, 면접 질문에 없는 숫자를 지어냈으면 버리고 다시 묻는다
  if (!en && !replaced) {
    const known = new Set(numbersOf(`${transcript}\n${docText}\n${docs?.question ?? ''}`));
    if (numbersOf(text).some((n) => !known.has(n))) use(fallback(probe, quote && !numbersOf(quote).some((n) => !known.has(n)) ? quote : null));
  }
  if (quote && asked.some((a) => sameQuote(a, quote!))) return EMPTY; // 이미 파고든 말
  if (!quote && docQuote && asked.some((a) => sameQuote(a, docQuote!))) return EMPTY;
  if (quote && !probe) probe = 'didIt';
  if (!quote && !probe) probe = docQuote ? 'myPart' : 'example';
  // 짚은 말 빼고 60자를 넘으면 소리로 듣기에 길다. 집은 말로 묻는 기본 질문으로 바꾼다
  if (!en && !replaced && followUpTooLong(text)) use(fallback(probe, quote));
  else if (en ? isGenericEnglishFollowUp(text) : isGenericFollowUp(text)) use(fallback(probe, quote));
  // 답도 서류도 짚지 않은 되물음은 답의 숫자나 서류 문장으로 바꾼다 (아무것도 짚지 않고 "예를 들면?"만 묻지 않게)
  else if (!en && !quote && !docQuote && !replaced && isEmptyFollowUp({ followUpQuestion: text, quote: null, probe }, transcript, docText)) {
    const c = contentFollowUp(transcript, docs?.related ?? []);
    if (c) use({ text: c.followUpQuestion!, quote: c.quote, probe: c.probe, docQuote: c.docQuote ?? null });
  }
  return docQuote ? { followUpQuestion: text, quote, probe, docQuote } : { followUpQuestion: text, quote, probe };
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
    case 'why':
      return '방금 말씀하신 방법, 왜 그걸 고르셨어요?';
    case 'alternative':
      return '방금 말씀하신 방법 말고 다른 선택지와 견주면 어때요?';
    case 'principle':
      return '방금 말씀하신 것, 안에서는 어떻게 동작해요?';
    case 'scale':
      return '방금 말씀하신 구조, 사용자가 열 배로 늘면 어떻게 될까요?';
    case 'failure':
      return '방금 말씀하신 부분이 장애가 나면 어떻게 되나요?';
    case 'basic':
      return BASIC_PROBE;
  }
}
