import { detectRepetitions, FILLER_TOKENS, type FillerHit, type HabitSpan } from './speech.ts';

/**
 * 받아 적은 답 원문에서 말 습관을 다시 읽는다. "내 말버릇"(habitBook.ts)이 여러 답을 모을 때 쓴다.
 *
 * 답마다 재는 말하기 분석(speech.ts)은 점수와 이어져 있어서 그대로 두고, 여기서 저장된 원문을 다시 읽어 보강한다.
 * 그래서 예전 기록에도 똑같이 적용된다.
 * - "음", "음..", "으음", "음음"처럼 같은 소리의 여러 꼴을 한 말로 센다 (speech.ts는 "음", "으음", "음/어"로 나눠 센다)
 * - "일단", "뭔가", "솔직히", "아무튼"처럼 버릇이 되기 쉬운 말도 센다
 * - 받아쓰기에 흔한 "거 같아요", 붙여 쓴 "것같습니다"도 흐린 말끝으로 센다. "그런 것 같"을 두 번 세지 않는다
 * - 문장부호가 없는 받아쓰기(서버 안 받아쓰기)도 "~요", "~니다" 같은 말끝으로 문장을 나눈다
 * - 형태소 분석기가 없어도 "그래서", "그리고" 같은 이어 주는 말을 낱말로 센다
 */

interface Tok {
  word: string;
  start: number;
  end: number;
  /** 뒤에 쉼표, 말줄임 같은 끊김 표시가 있었는지 */
  pause: boolean;
  /** 마침표, 물음표, 느낌표로 끝났는지 */
  stop: boolean;
}

const LEAD = /^[.,!?…~"'“”‘’()[\]\-]+/;
const TRAIL = /[.,!?…~"'“”‘’()[\]\-]+$/;

function toks(text: string): Tok[] {
  const out: Tok[] = [];
  for (const m of text.matchAll(/\S+/g)) {
    const raw = m[0];
    const lead = raw.length - raw.replace(LEAD, '').length;
    const word = raw.replace(LEAD, '').replace(TRAIL, '');
    const pause = /[,…]|\.\.|-$/.test(raw);
    const stop = /[.?!]$/.test(raw) && !/\.\.$/.test(raw);
    if (!word) {
      if (out.length) {
        out[out.length - 1].pause ||= pause;
        out[out.length - 1].stop ||= stop;
      }
      continue;
    }
    out.push({ word, start: m.index! + lead, end: m.index! + lead + word.length, pause, stop });
  }
  return out;
}

const isHangul = (c: string | undefined) => !!c && c >= '가' && c <= '힣';
/** 마지막 글자의 받침 번호 (없으면 0). ㄴ은 4, ㄹ은 8 */
const jong = (c: string | undefined) => (isHangul(c) ? (c!.charCodeAt(0) - 0xac00) % 28 : 0);

// ───────── 말버릇 낱말 ─────────

/** 같은 소리의 여러 꼴을 한 말로 ("으음", "음음" → "음") */
const SOUND: [RegExp, string][] = [
  [/^으*음+$/, '음'],
  [/^어+$/, '어'],
  [/^아+$/, '아'],
  [/^에+$/, '에'],
  [/^으+$/, '으'],
  [/^흠+$/, '흠'],
];
export function soundFiller(word: string): string | null {
  for (const [re, key] of SOUND) if (re.test(word)) return key;
  return null;
}

/** 나올 때마다 버릇으로 세는 말 */
const ALWAYS = new Set(['뭐', '일단', '뭔가', '솔직히', '아무튼', '뭐랄까', '그러니까', '그니까', '말하자면', '사실은']);
/** 뜻이 있을 수 있어서, 한 답에 두 번 이상 나올 때만 버릇으로 세는 말 (speech.ts의 SOFT_FILLERS와 같은 규칙) */
const SOFT = new Set(['그', '저', '좀', '그냥', '이제', '약간', '막']);
/** 지시어로 흔히 쓰는 말: 뒤에 끊김이나 다른 말버릇이 올 때만 센다 ("그 프로젝트"는 정상 문장) */
const DEMONSTRATIVE = new Set(['그', '저']);
/** 여러 낱말로 된 말버릇 */
const PHRASES = ['어떻게 보면', '그런 거', '그런 게', '뭐라고 해야 할까', '뭐라고 할까'];

const isFillerWord = (w: string | undefined) => !!w && (!!soundFiller(w) || ALWAYS.has(w) || FILLER_TOKENS.includes(w));

/** 이 낱말을 말버릇으로 셀 때의 이름. 말버릇이 아니면 null */
function habitKey(ts: Tok[], i: number): string | null {
  const t = ts[i];
  const next = ts[i + 1]?.word;
  const sound = soundFiller(t.word);
  if (sound) return sound;
  // "저 저 저는", "그 그러니까"처럼 뒤 낱말을 더듬은 것은 말이 막힌 것으로 센다 (stumblesIn)
  if (SOFT.has(t.word) && next && (next === t.word || (next.startsWith(t.word) && /^[가-힣]+$/.test(next)))) return null;
  if (DEMONSTRATIVE.has(t.word)) return t.pause || !next || isFillerWord(next) ? t.word : null;
  if (ALWAYS.has(t.word) || SOFT.has(t.word)) return t.word;
  // "사실"은 말을 꺼낼 때만 ("사실 저는"), 이름씨로 쓴 "사실 확인"은 세지 않는다
  if (t.word === '사실' && (i === 0 || t.pause || ts[i - 1].pause || ts[i - 1].stop)) return '사실은';
  return null;
}

/**
 * 여러 낱말로 된 말버릇이 낱말 경계에서 나온 자리. 오래된 브라우저(iOS 16.3 이하)에서도 돌게 뒤보기(lookbehind)를 쓰지 않는다.
 * "그런 거 같아요"의 "그런 거"는 흐린 말끝으로 세니 여기서는 빼서 두 번 세지 않는다
 */
function phraseHits(text: string, phrase: string): { start: number; end: number }[] {
  const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
  const re = new RegExp(`(^|[\\s,.…])(${esc})(?=$|[\\s,.…!?])`, 'g');
  const out: { start: number; end: number }[] = [];
  for (const m of text.matchAll(re)) {
    const start = m.index! + m[1].length;
    const end = start + m[2].length;
    if (/^\s*같(?!이)/.test(text.slice(end))) continue;
    out.push({ start, end });
  }
  return out;
}

/** 답 하나에 나온 말버릇과 습관이 된 말, 많이 쓴 순서로 */
export function habitWordsIn(text: string): FillerHit[] {
  const ts = toks(text);
  const counts = new Map<string, number>();
  ts.forEach((_, i) => {
    const key = habitKey(ts, i);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  for (const p of PHRASES) {
    const c = phraseHits(text, p).length;
    if (c) counts.set(p, (counts.get(p) ?? 0) + c);
  }
  return [...counts]
    .filter(([word, count]) => !(SOFT.has(word) && count < 2))
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count);
}

// ───────── 첫마디 ─────────

/** 답을 이렇게 시작하면 버릇으로 본다. "저는", "네" 같은 평범한 시작은 넣지 않는다 */
const OPENERS = new Set([...FILLER_TOKENS.filter((w) => !DEMONSTRATIVE.has(w) && !soundFiller(w)), '일단', '그래서', '그러니까', '그니까', '근데', '그런데', '아무튼', '사실', '사실은', '뭔가', '솔직히']);

/** 답의 첫 어절이 말버릇이나 이어 주는 말이면 그 말 (같은 소리의 꼴은 묶는다). 아니면 null */
export function openerOf(text: string): string | null {
  const first = toks(text)[0];
  if (!first) return null;
  const sound = soundFiller(first.word);
  if (sound) return sound;
  if (DEMONSTRATIVE.has(first.word)) return first.pause ? first.word : null;
  return OPENERS.has(first.word) ? (first.word === '사실' ? '사실은' : first.word) : null;
}

// ───────── 흐린 말끝 ─────────

type HedgeKind = 'same' | 'deut' | 'ama' | 'maybe' | 'unsure' | 'nareum';
const HEDGE_RE = /(것|거)\s?같(?!이(?![가-힣]))[가-힣]*|듯\s?(?:해|하|합|싶)[가-힣]*|잘\s?모르겠[가-힣]*|아마도?|어쩌면|나름(?:대로)?/g;
const HEDGE_LABEL: Record<HedgeKind, string> = { same: '것 같아요', deut: '듯해요', ama: '아마', maybe: '어쩌면', unsure: '잘 모르겠어요', nareum: '나름' };

function hedgeMatches(text: string): { start: number; end: number; kind: HedgeKind }[] {
  const out: { start: number; end: number; kind: HedgeKind }[] = [];
  for (const m of text.matchAll(HEDGE_RE)) {
    const s = m.index!;
    const e = s + m[0].length;
    const prev = text[s - 1];
    const w = m[0];
    let kind: HedgeKind;
    if (m[1]) {
      // "거 같아요"의 "거"는 띄어 쓰거나 "한거", "할거"처럼 붙을 때만 ("과거 같은"은 아니다)
      if (m[1] === '거' && isHangul(prev) && ![4, 8].includes(jong(prev))) continue;
      kind = 'same';
    } else if (w.startsWith('듯')) {
      // "그럴듯하게"(그럴싸하게)는 흐린 말끝이 아니다. 띄어 쓴 "그럴 듯해요"는 흐린 말끝이다
      if (text.slice(Math.max(0, s - 2), s) === '그럴') continue;
      kind = 'deut';
    }
    else if (w.startsWith('잘')) kind = 'unsure';
    else {
      // 홀로 쓴 부사만 ("아마존", "나름의"는 아니다)
      if (isHangul(prev) || isHangul(text[e])) continue;
      kind = w.startsWith('아마') ? 'ama' : w.startsWith('어쩌면') ? 'maybe' : 'nareum';
    }
    out.push({ start: s, end: e, kind });
  }
  return out;
}

/** 흐린 말끝 수: "것 같아요", "거 같아요", "것같습니다", "듯해요", "잘 모르겠어요", 홀로 쓴 "아마", "어쩌면", "나름" */
export function countSpokenHedges(text: string): number {
  return hedgeMatches(text).length;
}

/** 여러 글에서 가장 많이 쓴 흐린 말끝을 화면에 쓸 말로 ("것 같아요"). 없으면 null */
export function dominantHedge(texts: string[]): string | null {
  const tally = new Map<HedgeKind, number>();
  for (const t of texts) for (const h of hedgeMatches(t)) tally.set(h.kind, (tally.get(h.kind) ?? 0) + 1);
  const top = [...tally].sort((a, b) => b[1] - a[1])[0];
  return top ? HEDGE_LABEL[top[0]] : null;
}

// ───────── 문장 ─────────

/** 끝에 "요"가 붙어도 문장 끝이 아닌 낱말 */
const NOT_END = new Set(['필요', '중요', '주요', '수요', '소요', '강요']);
const CONJUNCTIONS = ['그래서', '그리고', '그런데', '근데', '하지만', '그러면', '그럼', '그래도', '그러나', '또한', '그러다가', '그러다', '그래가지고', '그래갖고', '그러므로', '따라서', '게다가', '그러고', '그리고는', '그다음에'];
const CONJ = new Set(CONJUNCTIONS);

/** "~다"로 끝날 때 문장 끝으로 볼 앞 글자 받침: ㅆ(했다, 있다), ㄴ(한다), ㅄ(없다), ㄶ(많다), ㅌ(같다), ㅎ(좋다) */
const PREDICATE_JONG = new Set([20, 4, 18, 6, 25, 27]);

/** 말끝으로 문장이 끝나는 낱말인지 ("맡았어요", "늘렸습니다", "했죠", "했다"). "작년보다", "바다", "그러다"는 아니다 */
function endsSentence(word: string): boolean {
  if (!/[가-힣]$/.test(word) || word.length < 2 || NOT_END.has(word) || CONJ.has(word)) return false;
  if (/(?:요|니다|습니까|죠)$/.test(word)) return true;
  if (!word.endsWith('다')) return false;
  const prev = word[word.length - 2];
  return prev === '이' || PREDICATE_JONG.has(jong(prev));
}

/** 문장 조각: [시작 글자, 끝 글자] */
function sentenceSpans(text: string): [number, number][] {
  const ts = toks(text);
  const spans: [number, number][] = [];
  let from = -1;
  ts.forEach((t, i) => {
    if (from < 0) from = t.start;
    if (t.stop || endsSentence(t.word) || i === ts.length - 1) {
      // 끝 낱말 뒤의 문장부호까지 넣는다
      let end = t.end;
      while (end < text.length && /[.,!?…~"'”’)]/.test(text[end])) end++;
      spans.push([from, end]);
      from = -1;
    }
  });
  return spans;
}

/** 문장 수. 문장부호가 없는 받아쓰기도 "~요", "~니다" 같은 말끝으로 나눈다 */
export function countSentences(text: string): number {
  return sentenceSpans(text).length;
}

/** 이 글 안의 문장들 (앞뒤 공백을 뗀 것) */
export function sentencesOf(text: string): string[] {
  return sentenceSpans(text).map(([s, e]) => text.slice(s, e).trim());
}

/** 보기 문장 길이 (이보다 길면 그 말 앞뒤만 남긴다) */
const EXAMPLE_MAX = 90;
const EXAMPLE_SIDE = 42;

/** at 자리가 든 문장. 길면 그 자리 앞뒤만 남기고 잘린 쪽에 말줄임표를 붙인다 */
export function sentenceAround(text: string, at: number): string {
  const spans = sentenceSpans(text);
  const [s, e] = spans.find(([a, b]) => at >= a && at < b) ?? spans[0] ?? [0, text.length];
  const whole = text.slice(s, e).trim();
  if (whole.length <= EXAMPLE_MAX) return whole;
  let from = Math.max(s, at - EXAMPLE_SIDE);
  let to = Math.min(e, at + EXAMPLE_SIDE);
  // 낱말 가운데에서 자르지 않는다
  if (from > s) from = text.indexOf(' ', from) + 1 || from;
  if (to < e) {
    const space = text.lastIndexOf(' ', to);
    if (space > at) to = space;
  }
  return `${from > s ? '…' : ''}${text.slice(from, to).trim()}${to < e ? '…' : ''}`;
}

// ───────── 이어 주는 말 ─────────

/** 낱말 그대로 쓴 이어 주는 말 ("그래서인지"는 아니다). "그러니까"는 말버릇에서 센다 */
export function conjunctionsIn(text: string): FillerHit[] {
  const counts = new Map<string, number>();
  for (const t of toks(text)) if (CONJ.has(t.word)) counts.set(t.word, (counts.get(t.word) ?? 0) + 1);
  return [...counts].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count);
}

// ───────── 말이 막힌 곳 ─────────

/**
 * 말이 막혀 되풀이하거나 고쳐 말한 곳 (speech.ts의 detectRepetitions)과, 막힌 뒤 끝내 말한 낱말.
 * at은 원문에서 그곳이 시작하는 자리 (보기 문장을 자를 때 쓴다)
 */
export function stumblesIn(text: string): { word: string; raw: string; at: number }[] {
  let cursor = 0;
  return detectRepetitions(text).map((raw) => {
    const parts = raw.split(/\s+|→/).filter(Boolean);
    const found = text.indexOf(parts[0], cursor);
    const at = found < 0 ? cursor : found;
    cursor = at + 1;
    return { word: parts[parts.length - 1], raw, at };
  });
}

// ───────── 칠하기 ─────────

/**
 * 원문을 고른 말버릇(words의 이름, 여러 꼴 포함)과 흐린 말끝 자리로 나눈다. 나눈 조각을 이으면 원문 그대로다.
 * "그", "저"는 끊김이 있을 때만 칠한다 (지시어로 쓴 "그 프로젝트"는 칠하지 않는다)
 */
export function markHabits(text: string, opts: { words?: string[]; hedges?: boolean }): HabitSpan[] {
  const want = new Set(opts.words ?? []);
  const hits: { start: number; end: number; kind: 'filler' | 'hedge' }[] = [];
  const ts = toks(text);
  // 셀 때와 같은 규칙(habitKey)으로 칠한다: 지시어 "그 프로젝트", 더듬은 "저 저는"은 칠하지 않는다
  ts.forEach((t, i) => {
    const key = habitKey(ts, i);
    if (key && want.has(key)) hits.push({ start: t.start, end: t.end, kind: 'filler' });
  });
  for (const p of PHRASES) if (want.has(p)) for (const h of phraseHits(text, p)) hits.push({ ...h, kind: 'filler' });
  if (opts.hedges) for (const h of hedgeMatches(text)) hits.push({ start: h.start, end: h.end, kind: 'hedge' });
  hits.sort((a, b) => a.start - b.start);
  const spans: HabitSpan[] = [];
  let at = 0;
  for (const h of hits) {
    if (h.start < at) continue;
    if (h.start > at) spans.push({ text: text.slice(at, h.start), kind: null });
    spans.push({ text: text.slice(h.start, h.end), kind: h.kind });
    at = h.end;
  }
  if (at < text.length) spans.push({ text: text.slice(at), kind: null });
  return spans;
}
