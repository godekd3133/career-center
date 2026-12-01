import type { PauseSpan, TimedSegment } from './types.ts';
import type { CameraData } from './cameraData.ts';
import { analyzeProsody, type ProsodyMetrics, type ProsodyTrack } from './prosody.ts';
import { analyzeVoice, type VoiceData } from './voiceData.ts';
import { analyzeLanguage, tooManyConjunctions, type LanguageMetrics, type Morph } from './language.ts';
import { analyzeEnglishSpeech } from './english.ts';

/**
 * 발화 분석. AI 없이 결정적으로 계산하는 전달력 지표.
 * 음성 인식 결과(최종 + 중간 결과)와 오디오 에너지로 감지한 침묵 구간을 입력으로 받는다.
 */

/** 단독 어절로 나왔을 때 필러로 보는 표현 */
export const FILLER_TOKENS = ['음', '음..', '으음', '흠', '어', '어..', '어어', '아', '에', '으', '그', '저', '뭐', '막', '약간', '이제', '좀', '그냥', '뭔가', '되게', '있잖아요', '있잖아'];
/**
 * 여러 어절이 붙는 필러 구. "~것 같습니다"는 흐린 말끝(hedge)으로 따로 센다.
 * "그런 거", "그런 게"는 "그런 게 중요했습니다"처럼 뜻 있는 말이 많아 넣지 않는다.
 */
const FILLER_PHRASES = ['뭐랄까', '어떻게 보면', '말하자면', '그래 가지고', '그래가지고'];
/** 문장 맥락상 의미가 있을 수 있어 단독으로 반복될 때만 감점하는 표현 */
const SOFT_FILLERS = new Set(['그', '저', '좀', '그냥', '이제', '약간', '막', '뭔가', '되게']);
/**
 * 절 첫머리에서만 말버릇인 말. "사실,"로 말을 여는 건 버릇이지만 "그 사실을"은 아니다.
 * "그러니까", "그니까"는 "그러니까 제 말은"처럼 이어 주는 말로도 써서, 말 첫머리(처음이나 끊김 뒤)에서 바로 뒤에 쉼표나 끊김이 붙거나,
 * 다른 말버릇 바로 뒤에 올 때만 센다
 */
const CLAUSE_START_FILLERS = new Set(['사실', '그러니까', '그니까']);

export interface FillerHit {
  word: string;
  count: number;
}

export interface SpeechMetrics {
  /**
   * 말버릇과 되풀이를 셀 수 있는 받아쓰기인지. 브라우저 받아쓰기는 "음, 어"를 지우고 "제 제가"를 "제가"로 합쳐서,
   * 그 결과로는 세지 않는다 (false면 fillers, repetitions는 비어 있고 점수에도 넣지 않는다). 예전 기록에는 없다.
   */
  wordsMeasured?: boolean;
  /** 점수를 매길 만큼 말한 답변인지 (받아쓰기가 비었거나 거의 없으면 false). 예전 기록에는 없다 */
  measured?: boolean;
  durationSec: number;
  timeLimitSec: number;
  timeStatus: 'too-short' | 'ok' | 'over';
  overBySec: number;
  charCount: number;
  /** 분당 음절 수. 숫자와 영어는 읽은 소리로 센다 (spokenSyllables) */
  syllablesPerMin: number;
  paceStatus: 'slow' | 'ok' | 'fast';
  fillers: FillerHit[];
  fillerTotal: number;
  fillerPerMin: number;
  repetitions: string[];
  longPauses: number;
  /** 1.2~2.5초 짧게 멈칫한 횟수 (말할 거리를 찾느라 생기는 머뭇거림) */
  shortPauses: number;
  longestPauseSec: number;
  /** 답변 시작까지 걸린 시간 */
  startLatencySec: number;
  hedgeCount: number;
  /** 목소리 높낮이와 문장 끝 크기. 녹음 정보가 없거나 짧으면 없다 (점수에는 넣지 않는다) */
  prosody?: ProsodyMetrics;
  /**
   * 목소리 데이터: 높이, 음량, 리듬을 숫자로 바꾼 것과 60칸으로 줄인 흐름 (voiceData.ts). 3초 넘게 말로 답했을 때만 있다.
   * 점수에는 넣지 않고, 기기에만 두며 AI로 보내지 않는다. 예전 기록에는 없다
   */
  voice?: VoiceData;
  /**
   * 카메라 데이터(화상면접 연습): 시선, 고개 숙임, 표정 변화, 얼굴이 벗어난 시간 (cameraData.ts). 카메라를 켜고 답했을 때만 있다.
   * 영상은 저장하지 않고 이 숫자만 남긴다. 점수에는 넣지 않고, AI 코치에는 cameraForCoach로 고른 숫자만 참고로 간다
   */
  camera?: CameraData;
  /** 형태소로 센 문장 습관. 형태소 분석을 쓸 수 없었으면 없다 (흐린 말끝은 hedgeCount에 반영한다) */
  language?: LanguageMetrics;
  /** 운전하면서 한 답변이라 말 끊김과 첫마디까지 걸린 시간은 세지 않았는지. 예전 기록에는 없다 */
  driving?: boolean;
  /** 영어로 한 답변이면 'en' (english.ts). 말버릇은 um, like 같은 영어 말버릇이고 말속도는 분당 단어(wordsPerMin)다. 없으면 한국어 */
  lang?: 'en';
  /** 영어 답변의 분당 단어 수 */
  wordsPerMin?: number;
  /**
   * "말 막힘과 되풀이를 점수와 안내에서 빼기"를 켜고 답했는지 (말더듬 같은 이유). 말버릇, 되풀이, 끊김, 머뭇거림,
   * 첫마디까지 걸린 시간을 세지 않고 감점과 안내도 하지 않는다. 예전 기록에는 없다
   */
  fluencyExempt?: boolean;
  deliveryScore: number;
  notes: string[];
}

const LONG_PAUSE_MS = 2500;
const SHORT_PAUSE_MS = 1200;

export function normalizeKo(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function tokenize(text: string): string[] {
  return words(text).map((w) => w.word);
}

/** 낱말과, 그 낱말 뒤에 쉼표나 말줄임 같은 끊김 표시가 있었는지 */
function words(text: string): { word: string; pause: boolean }[] {
  const out: { word: string; pause: boolean }[] = [];
  for (const raw of normalizeKo(text).split(' ')) {
    const word = raw.replace(/[.,!?…~"'“”‘’()]/g, '');
    const pause = /[,…]|\.\.|-$/.test(raw);
    if (word) out.push({ word, pause });
    else if (pause && out.length) out[out.length - 1].pause = true;
  }
  return out;
}

/** 구가 낱말 경계에서 시작하고 끝날 때만 센다 ("그런 게임"의 "그런 게"는 세지 않는다) */
function countPhrase(text: string, phrase: string): number {
  if (!phrase) return 0;
  const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (text.match(new RegExp(`(?<=^|[\\s,.…])${esc}(?=$|[\\s,.…!?])`, 'g')) ?? []).length;
}

/** 지시어로 흔히 쓰는 말: 뒤에 끊김이나 다른 말버릇이 올 때만 말버릇으로 센다 ("그 프로젝트"는 정상 문장) */
const DEMONSTRATIVE = new Set(['그', '저']);

export function detectFillers(text: string): FillerHit[] {
  const ws = words(text);
  const tokens = ws.map((w) => w.word);
  const counts = new Map<string, number>();
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].replace(/\.+$/, '');
    const next = tokens[i + 1];
    // "저 저 저는", "그 그러니까"처럼 뒤 낱말을 더듬은 것은 말버릇이 아니라 더듬음으로 센다
    if (SOFT_FILLERS.has(t) && next && (next === t || (next.startsWith(t) && /^[가-힣]+$/.test(next)))) continue;
    if (DEMONSTRATIVE.has(t) && !ws[i].pause && next && !FILLER_TOKENS.includes(next)) continue;
    if (CLAUSE_START_FILLERS.has(t)) {
      const prev = tokens[i - 1]?.replace(/\.+$/, '');
      const afterFiller = !!prev && (FILLER_TOKENS.includes(prev) || /^(으*음+|어+|아{2,}|흠+)$/.test(prev));
      const clauseStart = i === 0 || ws[i - 1].pause;
      if ((clauseStart && ws[i].pause) || afterFiller) counts.set(t, (counts.get(t) ?? 0) + 1);
      continue;
    }
    if (FILLER_TOKENS.includes(t)) counts.set(t, (counts.get(t) ?? 0) + 1);
    else if (/^(으*음+|어{2,}|아{2,}|흠+|으{2,}|에{2,})$/.test(t)) counts.set('음/어', (counts.get('음/어') ?? 0) + 1);
  }
  const flat = normalizeKo(text);
  for (const p of FILLER_PHRASES) {
    const c = countPhrase(flat, p);
    if (c) counts.set(p, (counts.get(p) ?? 0) + c);
  }
  const hits: FillerHit[] = [];
  for (const [word, count] of counts) {
    // 의미가 있을 수 있는 표현은 2회 이상일 때만 말버릇으로 본다
    if (SOFT_FILLERS.has(word) && count < 2) continue;
    hits.push({ word, count });
  }
  return hits.sort((a, b) => b.count - a.count);
}

/** 강조로 일부러 되풀이하는 말 ("정말 정말", "하나 하나")은 더듬음으로 보지 않는다 */
const EMPHASIS = new Set(['진짜', '정말', '너무', '아주', '많이', '계속', '하나', '조금', '점점', '차근', '천천히', '빨리', '다시', '네', '예', '매일', '가끔', '각각', '여러', '자주', '한번', '따로', '서로', '꼭', '잘', '더', '쭉', '빨리빨리', '어서', '얼른', '조심', '하루', '한명', '한분']);
/** 지시어 "그, 저, 이"는 뒤 낱말 앞부분과 같아도 대개 정상 문장이라("그 그룹"), 흔한 더듬음 꼴만 잡는다 */
const DETERMINER_STUTTER = /^(그(러니까|래서|런데|게|거|러면|리고)|저(는|희|도)|제가|이(제|번|게|거))/;
/** 말 고침 신호: "작년에, 아니 재작년에" */
const SELF_CORRECTION = new Set(['아니', '아니아니']);

/**
 * 말이 막히거나 고쳐 말한 곳.
 * - 같은 말 되풀이: "제가 제가", "저 저 저는", "그 그 그러니까"
 * - 음절 더듬음: "데, 데이터베이스"
 * - 고쳐 말하기: "개발을 개발자로서", "작년에, 아니 재작년에"
 */
export function detectRepetitions(text: string): string[] {
  const ws = words(text);
  const tokens = ws.map((w) => w.word);
  const reps: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const a = tokens[i];
    // 같은 낱말이 이어지는 묶음
    let j = i + 1;
    while (j < tokens.length && tokens[j] === a) j++;
    const run = j - i;
    const next = tokens[j];
    if (run >= 2 && !EMPHASIS.has(a)) {
      // 바로 뒤 낱말이 이 말로 시작하면 함께 보여 준다 ("저 저 저는")
      const tail = next && next !== a && next.startsWith(a) ? ` ${next}` : '';
      reps.push(`${tokens.slice(i, j).join(' ')}${tail}`);
      i = tail ? j + 1 : j;
      continue;
    }
    const b = tokens[i + 1];
    if (b) {
      // "작년에, 아니 재작년에": 앞이나 "아니" 뒤에 끊김이 있을 때만 ("아니 땐 굴뚝"은 아니다)
      if (SELF_CORRECTION.has(b) && tokens[i + 2] && (ws[i].pause || ws[i + 1].pause)) {
        reps.push(`${a} → ${b} ${tokens[i + 2]}`);
        i += 3;
        continue;
      }
      const hangul = /^[가-힣]+$/.test(a);
      // 음절 더듬음: 한 음절을 꺼냈다가 그 말로 시작하는 낱말을 다시 말한다 ("제 제가", "데, 데이터베이스")
      // 두 음절은 끊김 표시가 있을 때만 ("회의 회의록을", "사람 사람마다"는 정상 문장)
      if (hangul && (a.length === 1 || (a.length === 2 && ws[i].pause)) && b.length > a.length && b.startsWith(a) && !FILLER_TOKENS.includes(a) && a !== '이') {
        reps.push(`${a} → ${b}`);
        i += 2;
        continue;
      }
      if ((a === '그' || a === '저' || a === '이') && b.startsWith(a) && b !== a && DETERMINER_STUTTER.test(b)) {
        reps.push(`${a} → ${b}`);
        i += 2;
        continue;
      }
      // 말 고침: "개발을, 개발자로"처럼 앞 2글자가 같고 사이에 끊김이 있는 경우
      // (끊김 없이 이어지면 "회의 회의록을", "고객 고객사"처럼 정상 문장이 많다)
      if (ws[i].pause && a.length >= 3 && b.length >= 3 && a.slice(0, 2) === b.slice(0, 2) && a !== b && /[가-힣]/.test(a)) {
        const stemA = a.slice(0, 2);
        if (!['그래', '그리', '하지', '그런'].includes(stemA)) {
          reps.push(`${a} → ${b}`);
          i += 2;
          continue;
        }
      }
    }
    i++;
  }
  return reps;
}

const HEDGES = ['것 같', '아마', '잘 모르', '어쩌면', '나름', '일단은', '그런 것 같'];
/** 긴 말부터 맞춰서 "그런 것 같"을 "것 같"과 두 번 세지 않는다 */
const HEDGE_RE = new RegExp([...HEDGES].sort((a, b) => b.length - a.length).join('|'), 'g');

export function countHedges(text: string): number {
  // 흐린 말끝은 낱말 가운데에서도 센다 ("것 같습니다"). 겹치는 곳은 가장 긴 것 하나만 센다
  return (normalizeKo(text).match(HEDGE_RE) ?? []).length;
}

/** 형태소로 셀 때 절 첫머리에서 말버릇으로 보는 부사 */
const MORPH_FILLER_ADVERBS = new Set(['뭐', '막', '약간', '사실', '되게', '뭔가', '그냥', '이제', '좀']);

/**
 * 형태소 분석기(Kiwi)가 나눈 조각으로 센 말버릇. 서버에서 품사를 받았을 때 detectFillers 대신 쓴다.
 * - IC(감탄사): "음", "어", "아" 같은 소리
 * - MAG(일반 부사): "뭐", "막", "약간", "사실", "되게", "뭔가"가 절 첫머리(문장 처음, 문장부호나 감탄사 뒤)에 올 때
 * 여러 어절로 된 말버릇 구("뭐랄까", "그래 가지고")는 받아 적은 글(text)에서 함께 센다
 */
export function detectFillersFromMorphs(morphs: Morph[], text = ''): FillerHit[] {
  const counts = new Map<string, number>();
  const add = (w: string) => counts.set(w, (counts.get(w) ?? 0) + 1);
  morphs.forEach((m, i) => {
    const prev = morphs[i - 1];
    const clauseStart = !prev || prev.sent !== m.sent || prev.tag.startsWith('S') || prev.tag === 'IC';
    if (m.tag === 'IC') add(/^(으*음+|어+|아+|흠+|에+)$/.test(m.form) ? m.form.replace(/(.)\1+$/, '$1') : m.form);
    else if (m.tag === 'MAG' && clauseStart && MORPH_FILLER_ADVERBS.has(m.form)) add(m.form);
  });
  const flat = normalizeKo(text);
  for (const p of FILLER_PHRASES) {
    const c = countPhrase(flat, p);
    if (c) counts.set(p, (counts.get(p) ?? 0) + c);
  }
  return [...counts]
    .filter(([word, count]) => !(SOFT_FILLERS.has(word) && count < 2))
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count);
}

// ───────── 글로 쓴 답변의 습관 ─────────
// 글에는 시간과 소리가 없어서 말버릇 계산(detectFillers)을 그대로 쓰면 "그 프로젝트"의 "그"까지 잡힌다.
// 글에서도 분명히 군말인 꼴만 센다: 홀로 쓴 "음", "어", 쉼표나 말줄임표가 붙은 "그", "저", 그리고 군말 구.

/** 글에서 군말로 보는 구. FILLER_PHRASES 중 글에서도 뜻 없이 끼어드는 것만 */
const WRITTEN_FILLER_PHRASES = ['뭐랄까', '뭐라고 해야 할까', '어떻게 보면', '말하자면', '그니까'];
const WRITTEN_FILLER = new RegExp(
  `(?<=^|[\\s,.…])(?:으*음+|어+|흠+|에{2,}|아{2,}|(?:그|저)(?=[,…]|\\.{2,}))(?=$|[\\s,.…!?])|${WRITTEN_FILLER_PHRASES.join('|')}`,
  'g',
);
/** 흐린 말끝: "~것 같아요", "~듯해요", "아마", "어쩌면" */
const WRITTEN_HEDGE = /것\s?같[가-힣]*|듯(?:해|하|합|싶)[가-힣]*|(?<=^|\s)(?:아마|어쩌면)(?=\s|,|$)|잘 모르겠[가-힣]*/g;
/** 결과를 말한 문장의 흔한 꼴 */
export const RESULT_CUE = /결과|덕분에|개선|줄였|줄어|늘렸|늘어|달성|성공|배웠|바뀌|바꿨|높였|낮췄|해결|완성|마쳤|끝냈|\d+\s?(?:%|퍼센트|배|명|건|개|시간|분|일|주|달|만)/;

export interface WritingHabits {
  fillers: FillerHit[];
  fillerTotal: number;
  hedgeCount: number;
  hasResult: boolean;
}

export interface HabitSpan {
  text: string;
  kind: 'filler' | 'hedge' | null;
}

/** 글 답변을 군말과 흐린 말끝 위치로 나눈다. 보고서에서 칠하는 곳과 세는 곳이 같도록 한 군데서 찾는다 */
export function markWritingHabits(text: string): HabitSpan[] {
  const hits: { start: number; end: number; kind: 'filler' | 'hedge' }[] = [];
  for (const m of text.matchAll(WRITTEN_FILLER)) hits.push({ start: m.index!, end: m.index! + m[0].length, kind: 'filler' });
  for (const m of text.matchAll(WRITTEN_HEDGE)) hits.push({ start: m.index!, end: m.index! + m[0].length, kind: 'hedge' });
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

/** 글로 쓴 답변에서도 보이는 습관. 소리 내어 답할 때 그대로 나오기 쉬운 것들이다 */
export function writingHabits(text: string): WritingHabits {
  const spans = markWritingHabits(text);
  const counts = new Map<string, number>();
  let hedgeCount = 0;
  for (const s of spans) {
    if (s.kind === 'hedge') hedgeCount += 1;
    if (s.kind !== 'filler') continue;
    const word = /^(으*음+|어+|흠+|에+|아+)$/.test(s.text) ? s.text.replace(/(.)\1+$/, '$1') : s.text;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const fillers = [...counts].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count);
  return { fillers, fillerTotal: sumOf(fillers), hedgeCount, hasResult: RESULT_CUE.test(text) };
}

/** 받아쓰기 글자 수로 어림하는 음절 수 (한글 + 영어 글자/3). 글 길이를 가늠할 때 쓴다. 말속도에는 spokenSyllables를 쓴다 */
export function countSyllables(text: string): number {
  return (text.match(/[가-힣]/g) ?? []).length + Math.round((text.match(/[A-Za-z]+/g) ?? []).join('').length / 3);
}

// ───────── 소리 내어 읽은 음절 수 ─────────

const SINO_DIGIT = ['영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
const SMALL_UNITS = ['', '십', '백', '천'];
const BIG_UNITS = ['', '만', '억', '조', '경'];

/** 0 이상 정수를 한자어 수로 읽는다 (2023 → 이천이십삼, 10000 → 만, 15000 → 만오천) */
export function sinoKorean(n: number | string): string {
  const digits = String(n).replace(/^0+(?=\d)/, '');
  if (!/^\d+$/.test(digits)) return '';
  if (/^0+$/.test(digits)) return '영';
  // 경 단위를 넘으면 숫자를 하나씩 읽는다 (전화번호 같은 긴 숫자)
  if (digits.length > 20) return [...digits].map((d) => SINO_DIGIT[+d]).join('');
  const groups: string[] = [];
  for (let end = digits.length; end > 0; end -= 4) groups.unshift(digits.slice(Math.max(0, end - 4), end));
  let out = '';
  groups.forEach((g, gi) => {
    const big = BIG_UNITS[groups.length - 1 - gi];
    const ds = g.padStart(4, '0');
    let part = '';
    for (let k = 0; k < 4; k++) {
      const d = +ds[k];
      if (!d) continue;
      const unit = SMALL_UNITS[3 - k];
      // 십, 백, 천 앞의 "일"은 읽지 않는다 (일천이 아니라 천)
      part += (d === 1 && unit ? '' : SINO_DIGIT[d]) + unit;
    }
    if (!part) return;
    // 만 앞의 "일"도 읽지 않는다 (일만이 아니라 만). 억, 조는 "일억"으로 읽는다
    if (part === '일' && big === '만') part = '';
    out += part + big;
  });
  return out;
}

/** 숫자 하나를 읽은 소리: 1,200 → 천이백, 3.5 → 삼 점 오, 30% → 삼십 퍼센트 */
export function readNumberKo(token: string): string {
  const m = /^(\d[\d,]*)(?:\.(\d+))?(%)?$/.exec(token);
  if (!m) return '';
  let out = sinoKorean(m[1].replace(/,/g, ''));
  if (m[2]) out += ` 점 ${[...m[2]].map((d) => SINO_DIGIT[+d]).join('')}`;
  if (m[3]) out += ' 퍼센트';
  return out;
}

/** 영어 알파벳 이름을 한국어로 읽었을 때 음절 수 (A 에이 2, W 더블유 3, Z 제트 2) */
const LETTER_SYLLABLES: Record<string, number> = {
  A: 2, B: 1, C: 1, D: 1, E: 1, F: 2, G: 1, H: 3, I: 2, J: 2, K: 2, L: 1, M: 1,
  N: 1, O: 1, P: 1, Q: 1, R: 1, S: 2, T: 1, U: 1, V: 2, W: 3, X: 2, Y: 2, Z: 2,
};

/**
 * 영어 낱말 하나를 말했을 때 음절 수.
 * - 2~5글자 대문자(와 홀로 쓴 대문자 한 글자)는 줄임말로 보고 글자 이름으로 읽는다 (API 에이피아이 5, AWS 에이더블유에스 7). 뒤 소문자 "s"는 "즈" 한 음절
 * - 그 밖의 낱말은 모음 덩어리 수로 어림한다 (끝의 묵음 e는 뺀다). 최소 1
 */
export function englishSyllables(word: string): number {
  const acr = /^([A-Z]{1,5})(s?)$/.exec(word);
  if (acr && (acr[1].length > 1 || word.length === 1)) return [...acr[1]].reduce((n, c) => n + LETTER_SYLLABLES[c], 0) + (acr[2] ? 1 : 0);
  const w = word.toLowerCase();
  const groups = w.match(/[aeiouy]+/g)?.length ?? 0;
  const silentE = groups > 1 && /[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w) ? 1 : 0;
  return Math.max(1, groups - silentE);
}

/**
 * 소리 내어 말한 음절 수. 말속도(분당 음절)를 잴 때 쓴다.
 * - 한글은 한 글자가 한 음절
 * - 숫자는 한자어 수로 읽는다 (2023 → 이천이십삼 5, 30% → 삼십 퍼센트 5, 3.5 → 삼 점 오 3). 뒤에 붙은 단위(년, 개, 명)는 한글이라 따로 센다
 * - 영어는 englishSyllables
 */
export function spokenSyllables(text: string): number {
  let n = 0;
  for (const m of text.matchAll(/[가-힣]+|\d[\d,]*(?:\.\d+)?%?|[A-Za-z]+/g)) {
    const t = m[0];
    if (/^[가-힣]/.test(t)) n += t.length;
    else if (/^\d/.test(t)) n += (readNumberKo(t.replace(/,+$/, '')).match(/[가-힣]/g) ?? []).length;
    else n += englishSyllables(t);
  }
  return n;
}

// ───────── 말속도 기준 ─────────

/**
 * 한국어 말속도 기준 (분당 음절, 쉰 시간을 뺀 말한 시간으로 잰다). 모의면접, 말속도 훈련, 읽는 시간 어림이 모두 이 값을 쓴다.
 * - targetLow~targetHigh 260~360: 듣기 편한 속도. 연습 화면에서 "딱 좋아요"로 보여 주는 칸
 * - slowBelow 230 / fastAbove 400: 이 밖이면 느리다, 빠르다고 판정한다 (전달력 감점과 약점 지도).
 *   편한 칸과 사이에 여유를 둬서, 긴장해 조금 빨라진 정도로는 약점으로 잡지 않는다
 * - typical 310: 보통 속도. 글을 소리 내어 읽으면 몇 초 걸릴지 어림할 때
 */
export const KO_PACE = { slowBelow: 230, targetLow: 260, targetHigh: 360, fastAbove: 400, typical: 310 } as const;
/** 듣기 편한 말속도 칸 (KO_PACE.targetLow~targetHigh) */
export const TARGET_SPM = { low: KO_PACE.targetLow, high: KO_PACE.targetHigh } as const;

/** 분당 음절로 느림, 알맞음, 빠름을 판정한다 (KO_PACE.slowBelow, fastAbove) */
export function paceStatusOf(syllablesPerMin: number): 'slow' | 'ok' | 'fast' {
  return syllablesPerMin < KO_PACE.slowBelow ? 'slow' : syllablesPerMin > KO_PACE.fastAbove ? 'fast' : 'ok';
}

/** 듣기 편한 칸(TARGET_SPM) 안인지 */
export function inTargetPace(syllablesPerMin: number): boolean {
  return syllablesPerMin >= TARGET_SPM.low && syllablesPerMin <= TARGET_SPM.high;
}

export interface AnalyzeInput {
  transcript: string;
  /** 중간 결과 포함 원문. 음성인식이 최종본에서 '음' 같은 필러를 지우는 경우가 많아 필러 계산은 둘 중 큰 쪽을 쓴다 */
  rawTranscript?: string;
  durationMs: number;
  timeLimitSec: number;
  pauses?: PauseSpan[];
  segments?: TimedSegment[];
  /**
   * 받아쓰기가 말한 그대로(말버릇, 더듬음 포함)인지. 서버의 받아쓰기 모델 결과면 true.
   * 브라우저 받아쓰기는 말버릇을 지우므로 false로 두고, 말버릇과 되풀이는 세지 않는다.
   */
  verbatim?: boolean;
  /** 녹음기가 모은 음량과 목소리 높이 */
  prosody?: ProsodyTrack;
  /** 받아 적은 답변(transcript)의 형태소 */
  morphs?: Morph[];
  /**
   * 운전하면서 한 답변인지. 신호, 끼어들기, 네비 안내로 말이 끊기는 게 당연해서 끊김과 첫마디까지 걸린 시간은 세지 않는다
   */
  driving?: boolean;
  /** 답변 언어. 'en'이면 영어 말버릇과 분당 단어로 잰다 (english.ts). 없으면 한국어 */
  lang?: 'ko' | 'en';
  /**
   * 녹음기 음성 감지(VAD)가 잡은 첫 소리 시각(ms, 녹음 시작부터). 말이 없었으면 -1.
   * 브라우저 받아쓰기 첫 조각 시각은 인식이 늦게 붙어 실제보다 늦어서, 있으면 첫마디까지 걸린 시간에 이 값을 먼저 쓴다
   */
  speechStartMs?: number;
  /**
   * 말한 그대로 받아 적은 답변(verbatim)의 형태소(Kiwi). 있으면 말버릇을 품사로 센다 (감탄사 IC, 절 첫머리 부사 MAG).
   * 없으면 글에서 센다 (detectFillers)
   */
  fillerMorphs?: Morph[];
  /** 말 막힘과 되풀이를 점수와 안내에서 뺀다 (SpeechMetrics.fluencyExempt) */
  fluencyExempt?: boolean;
}

/** 첫마디까지 걸린 시간(ms). VAD 첫 소리 → 받아쓰기 첫 조각 → 맨 앞 침묵 순서로 본다. 운전 중이면 0 */
export function startLatencyOf(input: Pick<AnalyzeInput, 'speechStartMs' | 'segments' | 'pauses' | 'driving'>): number {
  if (input.driving) return 0;
  if (typeof input.speechStartMs === 'number' && input.speechStartMs >= 0) return input.speechStartMs;
  const first = input.segments?.[0]?.startMs;
  if (typeof first === 'number') return first;
  const p0 = input.pauses?.[0];
  return p0?.startMs === 0 ? p0.durationMs : 0;
}

export function analyzeSpeech(input: AnalyzeInput): SpeechMetrics {
  if (input.lang === 'en') return analyzeEnglishSpeech(input);
  const transcript = normalizeKo(input.transcript);
  const durationSec = Math.max(0, input.durationMs / 1000);
  const minutes = Math.max(durationSec / 60, 1 / 60);

  const wordsMeasured = !!input.verbatim;
  // 말 막힘과 되풀이를 빼기로 했으면 말버릇, 되풀이, 끊김, 첫마디까지 걸린 시간을 세지 않는다
  const exempt = !!input.fluencyExempt;
  const finalFillers = !wordsMeasured || exempt ? [] : input.fillerMorphs?.length ? detectFillersFromMorphs(input.fillerMorphs, transcript) : detectFillers(transcript);
  const rawFillers = wordsMeasured && !exempt && input.rawTranscript ? detectFillers(input.rawTranscript) : [];
  const fillers = sumOf(rawFillers) > sumOf(finalFillers) ? rawFillers : finalFillers;
  const fillerTotal = sumOf(fillers);

  const repetitions = wordsMeasured && !exempt ? detectRepetitions(transcript) : [];
  const language = input.morphs?.length ? analyzeLanguage(input.morphs) : undefined;
  const hedgeCount = language ? language.hedgeCount : countHedges(transcript);

  const pauses = input.driving || exempt ? [] : input.pauses ?? [];
  const startLatencyMs = exempt ? 0 : startLatencyOf(input);
  // 답변 시작 전 대기는 길게 멈춤에서 제외
  const innerPauses = pauses.filter((p) => p.startMs > 0 && p.durationMs >= LONG_PAUSE_MS);
  const shortPauses = pauses.filter((p) => p.startMs > 0 && p.durationMs >= SHORT_PAUSE_MS && p.durationMs < LONG_PAUSE_MS).length;
  const shortPerMin = shortPauses / minutes;
  const longestPauseSec = innerPauses.reduce((m, p) => Math.max(m, p.durationMs), 0) / 1000;

  const syllables = spokenSyllables(transcript);
  // 받아쓰기가 비었거나 거의 없으면 점수를 매기지 않는다 (빈 답변이 만점이 되지 않게)
  const measured = syllables >= 10;
  // 침묵 시간을 뺀 실제 발화 시간 기준 말속도
  // 운전 중에도 말속도는 말한 시간으로 재야 해서 끊긴 시간은 그대로 뺀다
  const silentMs = (input.pauses ?? []).reduce((s, p) => s + p.durationMs, 0);
  const speakingMin = Math.max((input.durationMs - silentMs) / 60000, minutes * 0.4);
  const syllablesPerMin = Math.round(syllables / speakingMin);
  const paceStatus = syllables < 10 ? 'ok' : paceStatusOf(syllablesPerMin);

  const limit = input.timeLimitSec;
  const overBySec = Math.max(0, Math.round(durationSec - limit));
  const timeStatus = durationSec > limit + 10 ? 'over' : durationSec < limit * 0.35 ? 'too-short' : 'ok';

  const fillerPerMin = Math.round((fillerTotal / minutes) * 10) / 10;
  const prosody = input.prosody ? analyzeProsody(input.prosody) : undefined;
  const voice = input.prosody ? analyzeVoice(input.prosody) : undefined;

  let score = 100;
  score -= Math.min(30, fillerPerMin * 4);
  score -= Math.min(15, repetitions.length * 3);
  score -= Math.min(15, innerPauses.length * 4);
  // 짧은 멈칫은 자주 나올 때만 (1분에 3번 이상)
  if (shortPerMin >= 3) score -= Math.min(8, shortPauses * 1.5);
  score -= Math.min(10, hedgeCount * 2);
  if (timeStatus === 'over') score -= Math.min(20, 5 + overBySec / 3);
  if (timeStatus === 'too-short') score -= 12;
  if (paceStatus !== 'ok') score -= 8;
  if (startLatencyMs > 5000) score -= 5;

  const notes: string[] = [];
  if (!measured) notes.push('말한 내용이 거의 받아 적히지 않았어요. 마이크 가까이에서 다시 답해 보세요.');
  if (fillerPerMin >= 3) notes.push(`${fillers.slice(0, 3).map((f) => `"${f.word}"`).join(', ')} 같은 말버릇이 1분에 ${fillerPerMin}번 나왔어요. 생각할 땐 말 대신 잠깐 쉬어 보세요.`);
  if (repetitions.length) notes.push(`말이 막혀 되풀이하거나 고쳐 말한 곳이 ${repetitions.length}번 있었어요. 첫 낱말을 떠올린 뒤 한 박자 쉬고 말해 보세요.`);
  if (shortPerMin >= 3) notes.push(`짧게 머뭇거린 곳이 ${shortPauses}번 있었어요. 말할 순서(결론, 이유, 예시)를 먼저 정해 두면 줄어요.`);
  if (innerPauses.length) notes.push(`말이 2초 넘게 멈춘 곳이 ${innerPauses.length}번 있었어요. 가장 길게는 ${longestPauseSec.toFixed(1)}초였어요.`);
  if (hedgeCount >= 2) notes.push(`"~것 같습니다"로 끝낸 말이 ${hedgeCount}번이에요. "~했습니다"로 끝내면 더 자신 있게 들려요.`);
  if (timeStatus === 'over') notes.push(`${limit}초 안에 말하면 좋은데 ${overBySec}초 더 걸렸어요. 결론부터 말하고 이유는 한두 개만 남겨 보세요.`);
  if (timeStatus === 'too-short') notes.push('답이 많이 짧았어요. 어떤 장면이었는지, 결과가 어땠는지 더 말해 보세요.');
  if (paceStatus === 'fast') notes.push('말이 빨라요. 중요한 문장 뒤에서 한 박자 쉬어 주세요.');
  if (paceStatus === 'slow') notes.push('말이 조금 느려요. 문장을 짧게 끊어 보세요.');
  if (language?.longSentences) notes.push(`끝맺지 않고 "~는데", "~해서"로 길게 이어 간 문장이 ${language.longSentences}개예요. 한 문장에 한 가지만 말해 보세요.`);
  if (language && tooManyConjunctions(language)) notes.push(`${language.conjunctions.slice(0, 2).map((c) => `"${c.word}"`).join(', ')}로 문장을 이어 붙인 곳이 ${language.conjunctionTotal}번이에요. 문장을 끝맺고 새로 시작해 보세요.`);
  if (prosody?.monotone) notes.push('목소리 높낮이가 거의 없었어요. 강조하고 싶은 낱말에서 목소리를 조금 올려 보세요.');
  if (prosody?.trailOff) notes.push(`말 끝에서 목소리가 작아진 곳이 ${prosody.phrases}번 중 ${prosody.trailedPhrases}번이에요. "~했습니다"까지 또렷하게 말해 보세요.`);
  if (input.driving) notes.push('운전 중 연습이라 말 끊김은 세지 않았어요.');
  if (startLatencyMs > 5000) notes.push(`첫마디까지 ${(startLatencyMs / 1000).toFixed(1)}초가 걸렸어요. 첫 문장을 미리 정해 두면 편해요.`);

  return {
    wordsMeasured,
    measured,
    durationSec: Math.round(durationSec),
    timeLimitSec: limit,
    timeStatus,
    overBySec,
    charCount: transcript.length,
    syllablesPerMin,
    paceStatus,
    fillers,
    fillerTotal,
    fillerPerMin,
    repetitions,
    longPauses: innerPauses.length,
    shortPauses,
    longestPauseSec,
    startLatencySec: Math.round(startLatencyMs / 100) / 10,
    hedgeCount,
    prosody,
    ...(voice ? { voice } : {}),
    language,
    ...(input.driving ? { driving: true } : {}),
    ...(exempt ? { fluencyExempt: true } : {}),
    deliveryScore: measured ? Math.max(0, Math.round(score)) : 0,
    notes,
  };
}

/** 전달력 점수를 성장, 비교, 다시 묻기에 써도 되는 답변인지 (말로 답했고, 점수를 매길 만큼 말했다) */
export function deliveryCounts(a: { typed?: boolean; metrics: Pick<SpeechMetrics, 'measured'> }): boolean {
  return !a.typed && a.metrics.measured !== false;
}

/** 말버릇 수를 비교해도 되는 답변인지 (말한 그대로 받아 적은 답변만) */
export function fillersCount(a: { typed?: boolean; metrics: Pick<SpeechMetrics, 'measured' | 'wordsMeasured' | 'fluencyExempt'> }): boolean {
  // 말 막힘과 되풀이를 빼고 잰 답은 말버릇을 세지 않았다
  return deliveryCounts(a) && a.metrics.wordsMeasured === true && !a.metrics.fluencyExempt;
}

function sumOf(hits: FillerHit[]): number {
  return hits.reduce((s, h) => s + h.count, 0);
}

/**
 * 오디오 RMS 샘플(일정 간격)에서 침묵 구간을 찾는다. 브라우저 Web Audio에서 수집한 값을 넘긴다.
 * threshold는 녹음 초반 배경소음을 기준으로 정하는 것을 권장.
 */
export function detectPauses(levels: number[], intervalMs: number, threshold: number, minPauseMs = 1200): PauseSpan[] {
  const spans: PauseSpan[] = [];
  let start = -1;
  for (let i = 0; i <= levels.length; i++) {
    const silent = i < levels.length && levels[i] < threshold;
    if (silent && start === -1) start = i;
    if (!silent && start !== -1) {
      const durationMs = (i - start) * intervalMs;
      // 끝에 남은 침묵(답변 종료 후)은 제외
      if (durationMs >= minPauseMs && i < levels.length) spans.push({ startMs: start * intervalMs, durationMs });
      start = -1;
    }
  }
  return spans;
}
