/**
 * 받아쓰기 비교 시험의 지표. AI를 부르지 않고 글자만 견준다.
 *
 * - 글자 오류율(CER): 정답과 받아쓴 글을 "읽은 소리"로 맞춘 뒤(숫자는 한자어 수로, 대문자 줄임말은 글자 이름으로) 빈칸과 문장부호를 빼고
 *   글자 단위 편집 거리를 정답 글자 수로 나눈다. "1,200명"을 "천이백 명"으로 적어도 틀린 것으로 세지 않는다
 * - 글자 그대로 오류율(cerRaw): 숫자, 영어를 바꾸지 않고 빈칸과 문장부호만 뺀다 (표기 차이까지 센다)
 * - 말버릇 재현율: 정답에 있는 말버릇 낱말 하나하나가 받아쓴 글의 같은 자리에 그대로 있는지
 * - 더듬기 재현율: 정답에서 detectRepetitions가 찾은 더듬기를 받아쓴 글에서도 찾는지
 * - 숫자: 표기 일치(정답 숫자를 같은 숫자로 적었는지)와 소리 일치(읽은 소리가 같은 자리에 있는지)
 * - 시간: 대본의 말 묶음(쉼으로 나눈 조각)마다 시작과 끝을, 그 묶음에 맞춰진 단어의 시간과 견준 오차
 */
import { detectRepetitions, FILLER_TOKENS, readNumberKo } from '../../packages/core/src/speech.ts';

// ───────── 읽은 소리로 맞추기 ─────────

/** 대문자 알파벳 이름 (API → 에이피아이) */
const LETTER_KO: Record<string, string> = {
  A: '에이', B: '비', C: '씨', D: '디', E: '이', F: '에프', G: '지', H: '에이치', I: '아이', J: '제이', K: '케이', L: '엘', M: '엠',
  N: '엔', O: '오', P: '피', Q: '큐', R: '알', S: '에스', T: '티', U: '유', V: '브이', W: '더블유', X: '엑스', Y: '와이', Z: '지',
};

const NUMBER_RE = /\d[\d,]*(?:\.\d+)?%?/g;

/** 낱말 하나를 읽은 소리 글자로. 빈칸, 문장부호는 뺀다 */
export function spokenForm(token: string): string {
  let t = token.replace(NUMBER_RE, (m) => readNumberKo(m.replace(/,+$/, '')).replace(/\s+/g, '') || m);
  // 대문자 줄임말(2~5글자, 뒤 소문자 s 허용)은 글자 이름으로
  t = t.replace(/[A-Z]{1,5}(?![a-z])/g, (m) => [...m].map((c) => LETTER_KO[c] ?? c).join(''));
  return t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** 글자 그대로: 빈칸과 문장부호만 뺀다 */
export function rawForm(token: string): string {
  return token.toLowerCase().replace(/[^\p{L}\p{N}%.]/gu, '').replace(/\.(?!\d)/g, '');
}

/** 글을 낱말로 나누고, 낱말마다 맞춘 글자와 그 글자가 이어 붙인 글에서 차지하는 자리를 함께 돌려준다 */
export function tokenize(text: string, form: (t: string) => string = spokenForm): { words: { raw: string; norm: string; from: number; to: number }[]; joined: string } {
  const words: { raw: string; norm: string; from: number; to: number }[] = [];
  let joined = '';
  for (const raw of text.split(/\s+/).filter(Boolean)) {
    const norm = form(raw);
    words.push({ raw, norm, from: joined.length, to: joined.length + norm.length });
    joined += norm;
  }
  return { words, joined };
}

// ───────── 편집 거리와 줄 맞춤 ─────────

/** 두 글자열의 편집 거리 (넣기, 빼기, 바꾸기 모두 1) */
export function editDistance(a: string, b: string): number {
  const A = [...a];
  const B = [...b];
  let prev = Array.from({ length: B.length + 1 }, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[B.length];
}

/**
 * 정답 글자마다 받아쓴 글의 어느 글자와 맞춰졌는지 (빠졌으면 -1).
 * 같은 글자거나 바꾼 글자면 짝을 짓는다. 두 글자열은 코드 단위로 다룬다 (한글은 한 글자가 한 단위)
 */
export function alignChars(ref: string, hyp: string): number[] {
  const n = ref.length;
  const m = hyp.length;
  const d: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = 0; i <= n; i++) d[i][0] = i;
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (ref[i - 1] === hyp[j - 1] ? 0 : 1));
  const map = new Array<number>(n).fill(-1);
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (d[i][j] === d[i - 1][j - 1] + (ref[i - 1] === hyp[j - 1] ? 0 : 1)) {
      map[i - 1] = j - 1;
      i--;
      j--;
    } else if (d[i][j] === d[i - 1][j] + 1) i--;
    else j--;
  }
  return map;
}

// ───────── 지표 ─────────

/** 글자 오류율. 정답이 비면 받아쓴 글도 비었을 때 0, 아니면 1 */
export function cer(ref: string, hyp: string, form: (t: string) => string = spokenForm): number {
  const r = tokenize(ref, form).joined;
  const h = tokenize(hyp, form).joined;
  if (!r.length) return h.length ? 1 : 0;
  return editDistance(r, h) / r.length;
}

/** 말버릇으로 보는 낱말: 소리만 내는 말("음", "어어")과 말버릇 사전의 낱말. "그", "저"는 뒤에 끊김(쉼표, 말줄임)이 있거나 다른 말버릇이 올 때만 */
const HESITATION = /^(으*음+|어+|아+|흠+|으+|에+)$/;
const DEMONSTRATIVE = new Set(['그', '저']);
const bare = (w: string) => w.replace(/[.,!?…~"'“”‘’()]/g, '');

export function fillerIndices(text: string): number[] {
  const toks = text.split(/\s+/).filter(Boolean);
  const out: number[] = [];
  toks.forEach((raw, i) => {
    const w = bare(raw);
    if (!w) return;
    if (HESITATION.test(w)) return void out.push(i);
    if (!FILLER_TOKENS.includes(w)) return;
    if (DEMONSTRATIVE.has(w)) {
      const pause = /[,…]|\.\.$/.test(raw);
      const next = toks[i + 1] ? bare(toks[i + 1]) : '';
      if (!pause && !(next && (FILLER_TOKENS.includes(next) || HESITATION.test(next)))) return;
    }
    out.push(i);
  });
  return out;
}

export interface FillerRecall {
  /** 정답의 말버릇 수 */
  total: number;
  /** 받아쓴 글의 같은 자리에 그대로 적힌 수 */
  kept: number;
  /** kept / total. 정답에 말버릇이 없으면 null */
  recall: number | null;
  /** 놓친 말버릇 */
  missed: string[];
}

/**
 * 말버릇 재현율. 정답의 말버릇 낱말마다, 그 글자들이 받아쓴 글에서 모두 같은 글자와 짝지어졌고
 * 그 글자들이 받아쓴 글의 한 낱말 안에서 따로 서 있으면(앞뒤 낱말에 붙지 않았으면) 적은 것으로 센다
 * ("음저는"처럼 붙었어도 zipformer는 낱말 조각을 나눠 주므로 낱말 경계는 받아쓴 글의 빈칸으로 본다)
 */
export function fillerRecall(ref: string, hyp: string): FillerRecall {
  const R = tokenize(ref);
  const H = tokenize(hyp);
  const map = alignChars(R.joined, H.joined);
  // 받아쓴 글자 위치 → 몇 번째 낱말
  const wordAt = new Array<number>(H.joined.length);
  H.words.forEach((w, k) => {
    for (let c = w.from; c < w.to; c++) wordAt[c] = k;
  });
  const idx = fillerIndices(ref);
  let kept = 0;
  const missed: string[] = [];
  for (const i of idx) {
    const w = R.words[i];
    let ok = w.to > w.from;
    const hw = new Set<number>();
    for (let c = w.from; c < w.to && ok; c++) {
      const h = map[c];
      if (h < 0 || H.joined[h] !== R.joined[c]) ok = false;
      else hw.add(wordAt[h]);
    }
    // 받아쓴 쪽에서도 한 낱말이고, 그 낱말이 말버릇 글자만으로 되어 있어야 한다
    if (ok) ok = hw.size === 1 && H.words[[...hw][0]].norm === w.norm;
    if (ok) kept++;
    else missed.push(bare(w.raw));
  }
  return { total: idx.length, kept, recall: idx.length ? kept / idx.length : null, missed };
}

export interface StutterRecall {
  total: number;
  kept: number;
  recall: number | null;
}

/** 더듬기 재현율: 정답에서 찾은 더듬기(detectRepetitions)를 받아쓴 글에서도 같은 모양으로 찾는지. 문장부호는 보지 않는다 */
export function stutterRecall(ref: string, hyp: string): StutterRecall {
  const strip = (t: string) => t.replace(/[.,!?…~"'“”‘’()]/g, ' ');
  const key = (r: string) => r.replace(/\s+/g, '');
  const want = detectRepetitions(strip(ref)).map(key);
  const got = detectRepetitions(strip(hyp)).map(key);
  let kept = 0;
  for (const w of want) {
    const at = got.indexOf(w);
    if (at >= 0) {
      kept++;
      got.splice(at, 1);
    }
  }
  return { total: want.length, kept, recall: want.length ? kept / want.length : null };
}

export interface NumberMatch {
  total: number;
  /** 같은 숫자 표기로 적은 수 ("1,200명" ↔ "1200명"은 같다고 본다. 쉼표만 무시) */
  written: number;
  /** 읽은 소리로 같은 자리에 있는 수 ("천이백 명"도 맞다) */
  spoken: number;
  items: { ref: string; written: boolean; spoken: boolean }[];
}

/** 정답의 숫자마다 받아쓴 글이 어떻게 적었는지 */
export function numberMatch(ref: string, hyp: string): NumberMatch {
  const R = tokenize(ref);
  const H = tokenize(hyp);
  const map = alignChars(R.joined, H.joined);
  const hypDigits = hyp.replace(/(\d),(?=\d{3})/g, '$1').replace(/\s+(?=%)/g, '');
  const items: NumberMatch['items'] = [];
  for (const w of R.words) {
    for (const m of w.raw.matchAll(NUMBER_RE)) {
      const num = m[0].replace(/,+$/, '');
      const plain = num.replace(/,/g, '');
      const esc = plain.replace(/[.%]/g, (c) => `\\${c}`);
      const written = new RegExp(`(?<![\\d.])${esc}(?![\\d]|\\.\\d)`).test(hypDigits);
      // 소리: 이 숫자의 읽은 소리가 정답 낱말 안 어디서 시작하는지 찾아 그 글자들이 모두 같은 글자와 맞춰졌는지
      const sound = readNumberKo(num).replace(/\s+/g, '');
      const at = w.norm.indexOf(sound);
      let spoken = at >= 0 && sound.length > 0;
      for (let c = w.from + at; spoken && c < w.from + at + sound.length; c++) spoken = map[c] >= 0 && H.joined[map[c]] === R.joined[c];
      items.push({ ref: num, written, spoken });
    }
  }
  return { total: items.length, written: items.filter((i) => i.written).length, spoken: items.filter((i) => i.spoken).length, items };
}

export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

export interface Chunk {
  text: string;
  /** 초 */
  start: number;
  end: number;
}

export interface TimingError {
  /** 단어가 맞춰진 말 묶음 수 */
  chunks: number;
  /** 시작, 끝 오차 평균 (밀리초) */
  startMs: number | null;
  endMs: number | null;
}

/**
 * 말 묶음 경계의 시간 오차. 정답은 묶음 글을 빈칸으로 이은 것이어야 한다.
 * 받아쓴 단어를 글자로 맞춰 어느 묶음에 들어가는지 정하고, 묶음의 첫 단어 시작과 마지막 단어 끝을 묶음 시간과 견준다
 */
export function timingError(chunks: Chunk[], timed: TimedWord[]): TimingError {
  const ref = chunks.map((c) => c.text).join(' ');
  const R = tokenize(ref);
  // 글자가 없는 단어(문장부호만)는 빼야 낱말 순서가 tokenize 결과와 맞는다
  const words = timed.map((w) => ({ ...w, text: w.text.replace(/\s+/g, '') })).filter((w) => w.text);
  const H = tokenize(words.map((w) => w.text).join(' '));
  if (!words.length || !R.joined.length) return { chunks: 0, startMs: null, endMs: null };
  const map = alignChars(R.joined, H.joined);
  const wordAt = new Array<number>(H.joined.length);
  H.words.forEach((w, k) => {
    for (let c = w.from; c < w.to; c++) wordAt[c] = k;
  });
  const starts: number[] = [];
  const ends: number[] = [];
  let from = 0;
  for (const ch of chunks) {
    const len = tokenize(ch.text).joined.length;
    const hw = new Set<number>();
    for (let c = from; c < from + len; c++) if (map[c] >= 0) hw.add(wordAt[map[c]]);
    from += len;
    if (!hw.size) continue;
    const ks = [...hw].sort((a, b) => a - b);
    starts.push(Math.abs(words[ks[0]].start - ch.start) * 1000);
    ends.push(Math.abs(words[ks[ks.length - 1]].end - ch.end) * 1000);
  }
  const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  return { chunks: starts.length, startMs: mean(starts), endMs: mean(ends) };
}
