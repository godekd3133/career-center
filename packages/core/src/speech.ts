import type { PauseSpan, TimedSegment } from './types.ts';

/**
 * 발화 분석. AI 없이 결정적으로 계산하는 전달력 지표.
 * 음성 인식 결과(최종 + 중간 결과)와 오디오 에너지로 감지한 침묵 구간을 입력으로 받는다.
 */

/** 단독 어절로 나왔을 때 필러로 보는 표현 */
const FILLER_TOKENS = ['음', '음..', '으음', '흠', '어', '어..', '어어', '아', '에', '으', '그', '저', '뭐', '막', '약간', '이제', '좀', '그냥'];
/** 여러 어절이 붙는 필러 구 */
// "~것 같습니다"는 흐린 말끝(hedge)으로 따로 센다
const FILLER_PHRASES = ['뭐랄까', '그러니까', '그니까', '어떻게 보면', '사실상', '말하자면', '그런 거', '그런 게', '같은 경우에는'];
/** 문장 맥락상 의미가 있을 수 있어 단독으로 반복될 때만 감점하는 표현 */
const SOFT_FILLERS = new Set(['그', '저', '좀', '그냥', '이제', '약간', '막']);

export interface FillerHit {
  word: string;
  count: number;
}

export interface SpeechMetrics {
  durationSec: number;
  timeLimitSec: number;
  timeStatus: 'too-short' | 'ok' | 'over';
  overBySec: number;
  charCount: number;
  /** 한국어 음절(공백 제외 한글) 기준 분당 음절 수 */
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
  deliveryScore: number;
  notes: string[];
}

const LONG_PAUSE_MS = 2500;
const SHORT_PAUSE_MS = 1200;

export function normalizeKo(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function tokenize(text: string): string[] {
  return normalizeKo(text)
    .replace(/[.,!?…~"'“”‘’()]/g, ' ')
    .split(' ')
    .filter(Boolean);
}

function countPhrase(text: string, phrase: string): number {
  if (!phrase) return 0;
  let count = 0;
  let idx = text.indexOf(phrase);
  while (idx !== -1) {
    count += 1;
    idx = text.indexOf(phrase, idx + phrase.length);
  }
  return count;
}

export function detectFillers(text: string): FillerHit[] {
  const tokens = tokenize(text);
  const counts = new Map<string, number>();
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].replace(/\.+$/, '');
    const next = tokens[i + 1];
    // "저 저 저는", "그 그러니까"처럼 뒤 낱말을 더듬은 것은 말버릇이 아니라 더듬음으로 센다
    if (SOFT_FILLERS.has(t) && next && (next === t || (next.startsWith(t) && /^[가-힣]+$/.test(next)))) continue;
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
const EMPHASIS = new Set(['진짜', '정말', '너무', '아주', '많이', '계속', '하나', '조금', '점점', '차근', '천천히', '빨리']);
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
  const tokens = tokenize(text);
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
      if (SELF_CORRECTION.has(b) && tokens[i + 2]) {
        reps.push(`${a} → ${b} ${tokens[i + 2]}`);
        i += 3;
        continue;
      }
      const hangul = /^[가-힣]+$/.test(a);
      // 음절 더듬음: 한두 음절을 꺼냈다가 그 말로 시작하는 낱말을 다시 말한다
      if (hangul && a.length <= 2 && b.length > a.length && b.startsWith(a) && !FILLER_TOKENS.includes(a) && a !== '이') {
        reps.push(`${a} → ${b}`);
        i += 2;
        continue;
      }
      if ((a === '그' || a === '저' || a === '이') && b.startsWith(a) && b !== a && DETERMINER_STUTTER.test(b)) {
        reps.push(`${a} → ${b}`);
        i += 2;
        continue;
      }
      // 말 고침: "개발을 개발자로" 처럼 앞 2글자 이상이 같고 바로 이어지는 경우
      if (a.length >= 3 && b.length >= 3 && a.slice(0, 2) === b.slice(0, 2) && a !== b && /[가-힣]/.test(a)) {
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

export function countHedges(text: string): number {
  const flat = normalizeKo(text);
  return HEDGES.reduce((sum, h) => sum + countPhrase(flat, h), 0);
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
const RESULT_CUE = /결과|덕분에|개선|줄였|줄어|늘렸|늘어|달성|성공|배웠|바뀌|바꿨|높였|낮췄|해결|완성|마쳤|끝냈|\d+\s?(?:%|퍼센트|배|명|건|개|시간|분|일|주|달|만)/;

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

export function countSyllables(text: string): number {
  return (text.match(/[가-힣]/g) ?? []).length + Math.round((text.match(/[A-Za-z]+/g) ?? []).join('').length / 3);
}

export interface AnalyzeInput {
  transcript: string;
  /** 중간 결과 포함 원문. 음성인식이 최종본에서 '음' 같은 필러를 지우는 경우가 많아 필러 계산은 둘 중 큰 쪽을 쓴다 */
  rawTranscript?: string;
  durationMs: number;
  timeLimitSec: number;
  pauses?: PauseSpan[];
  segments?: TimedSegment[];
}

export function analyzeSpeech(input: AnalyzeInput): SpeechMetrics {
  const transcript = normalizeKo(input.transcript);
  const durationSec = Math.max(0, input.durationMs / 1000);
  const minutes = Math.max(durationSec / 60, 1 / 60);

  const finalFillers = detectFillers(transcript);
  const rawFillers = input.rawTranscript ? detectFillers(input.rawTranscript) : [];
  const fillers = sumOf(rawFillers) > sumOf(finalFillers) ? rawFillers : finalFillers;
  const fillerTotal = sumOf(fillers);

  const repetitions = detectRepetitions(transcript);
  const hedgeCount = countHedges(transcript);

  const pauses = input.pauses ?? [];
  const startLatencyMs = input.segments?.[0]?.startMs ?? (pauses[0]?.startMs === 0 ? pauses[0].durationMs : 0);
  // 답변 시작 전 대기는 길게 멈춤에서 제외
  const innerPauses = pauses.filter((p) => p.startMs > 0 && p.durationMs >= LONG_PAUSE_MS);
  const shortPauses = pauses.filter((p) => p.startMs > 0 && p.durationMs >= SHORT_PAUSE_MS && p.durationMs < LONG_PAUSE_MS).length;
  const shortPerMin = shortPauses / minutes;
  const longestPauseSec = innerPauses.reduce((m, p) => Math.max(m, p.durationMs), 0) / 1000;

  const syllables = countSyllables(transcript);
  // 침묵 시간을 뺀 실제 발화 시간 기준 말속도
  const silentMs = pauses.reduce((s, p) => s + p.durationMs, 0);
  const speakingMin = Math.max((input.durationMs - silentMs) / 60000, minutes * 0.4);
  const syllablesPerMin = Math.round(syllables / speakingMin);
  const paceStatus = syllables < 10 ? 'ok' : syllablesPerMin < 230 ? 'slow' : syllablesPerMin > 400 ? 'fast' : 'ok';

  const limit = input.timeLimitSec;
  const overBySec = Math.max(0, Math.round(durationSec - limit));
  const timeStatus = durationSec > limit + 10 ? 'over' : durationSec < limit * 0.35 ? 'too-short' : 'ok';

  const fillerPerMin = Math.round((fillerTotal / minutes) * 10) / 10;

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
  if (fillerPerMin >= 3) notes.push(`${fillers.slice(0, 3).map((f) => `"${f.word}"`).join(', ')} 같은 말버릇이 1분에 ${fillerPerMin}번 나왔어요. 생각할 땐 말 대신 잠깐 쉬어 보세요.`);
  if (repetitions.length) notes.push(`말이 막혀 되풀이하거나 고쳐 말한 곳이 ${repetitions.length}번 있었어요. 첫 낱말을 떠올린 뒤 한 박자 쉬고 말해 보세요.`);
  if (shortPerMin >= 3) notes.push(`짧게 머뭇거린 곳이 ${shortPauses}번 있었어요. 말할 순서(결론, 이유, 예시)를 먼저 정해 두면 줄어요.`);
  if (innerPauses.length) notes.push(`말이 2초 넘게 멈춘 곳이 ${innerPauses.length}번 있었어요. 가장 길게는 ${longestPauseSec.toFixed(1)}초였어요.`);
  if (hedgeCount >= 2) notes.push(`"~것 같습니다"로 끝낸 말이 ${hedgeCount}번이에요. "~했습니다"로 끝내면 더 자신 있게 들려요.`);
  if (timeStatus === 'over') notes.push(`${limit}초 안에 말하면 좋은데 ${overBySec}초 더 걸렸어요. 결론부터 말하고 이유는 한두 개만 남겨 보세요.`);
  if (timeStatus === 'too-short') notes.push('답이 많이 짧았어요. 어떤 장면이었는지, 결과가 어땠는지 더 말해 보세요.');
  if (paceStatus === 'fast') notes.push('말이 빨라요. 중요한 문장 뒤에서 한 박자 쉬어 주세요.');
  if (paceStatus === 'slow') notes.push('말이 조금 느려요. 문장을 짧게 끊어 보세요.');
  if (startLatencyMs > 5000) notes.push(`첫마디까지 ${(startLatencyMs / 1000).toFixed(1)}초가 걸렸어요. 첫 문장을 미리 정해 두면 편해요.`);

  return {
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
    deliveryScore: Math.max(0, Math.round(score)),
    notes,
  };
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
