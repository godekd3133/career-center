import type { PauseSpan, TimedSegment } from './types.ts';

/**
 * 발화 분석. AI 없이 결정적으로 계산하는 전달력 지표.
 * 음성 인식 결과(최종 + 중간 결과)와 오디오 에너지로 감지한 침묵 구간을 입력으로 받는다.
 */

/** 단독 어절로 나왔을 때 필러로 보는 표현 */
const FILLER_TOKENS = ['음', '음..', '으음', '흠', '어', '어..', '어어', '아', '그', '저', '뭐', '막', '약간', '이제', '좀', '그냥'];
/** 여러 어절이 붙는 필러 구 */
const FILLER_PHRASES = ['뭐랄까', '그러니까', '그니까', '어떻게 보면', '사실상', '말하자면', '그런 거', '그런 게', '같은 경우에는', '것 같습니다'];
/** 문장 맥락상 의미가 있을 수 있어 단독으로 반복될 때만 감점하는 표현 */
const SOFT_FILLERS = new Set(['그', '저', '좀', '그냥', '이제', '약간', '막', '것 같습니다']);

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
  longestPauseSec: number;
  /** 답변 시작까지 걸린 시간 */
  startLatencySec: number;
  hedgeCount: number;
  deliveryScore: number;
  notes: string[];
}

const LONG_PAUSE_MS = 2500;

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
  for (const raw of tokens) {
    const t = raw.replace(/\.+$/, '');
    if (FILLER_TOKENS.includes(t)) counts.set(t, (counts.get(t) ?? 0) + 1);
    else if (/^(으*음+|어{2,}|아{2,}|흠+)$/.test(t)) counts.set('음/어', (counts.get('음/어') ?? 0) + 1);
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

/** "제가 제가", "그래서 그래서" 같은 연속 반복(말 더듬음) */
export function detectRepetitions(text: string): string[] {
  const tokens = tokenize(text);
  const reps: string[] = [];
  for (let i = 1; i < tokens.length; i++) {
    const a = tokens[i - 1];
    const b = tokens[i];
    if (a === b && a.length >= 1 && !FILLER_TOKENS.includes(a)) reps.push(`${a} ${b}`);
    // 말 고침: "개발을 개발자로" 처럼 앞 2글자 이상이 같고 바로 이어지는 경우
    else if (a.length >= 3 && b.length >= 3 && a.slice(0, 2) === b.slice(0, 2) && a !== b && /[가-힣]/.test(a)) {
      const stemA = a.slice(0, 2);
      if (!['그래', '그리', '하지', '그런'].includes(stemA)) reps.push(`${a} → ${b}`);
    }
  }
  return reps;
}

const HEDGES = ['것 같', '아마', '잘 모르', '어쩌면', '나름', '일단은', '그런 것 같'];

export function countHedges(text: string): number {
  const flat = normalizeKo(text);
  return HEDGES.reduce((sum, h) => sum + countPhrase(flat, h), 0);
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
  score -= Math.min(10, hedgeCount * 2);
  if (timeStatus === 'over') score -= Math.min(20, 5 + overBySec / 3);
  if (timeStatus === 'too-short') score -= 12;
  if (paceStatus !== 'ok') score -= 8;
  if (startLatencyMs > 5000) score -= 5;

  const notes: string[] = [];
  if (fillerPerMin >= 3) notes.push(`필러워드가 분당 ${fillerPerMin}회로 많습니다 (${fillers.slice(0, 3).map((f) => `"${f.word}" ${f.count}회`).join(', ')}).`);
  if (repetitions.length) notes.push(`같은 말을 반복하거나 고쳐 말한 곳이 ${repetitions.length}번 있습니다.`);
  if (innerPauses.length) notes.push(`2.5초 이상 말이 끊긴 구간이 ${innerPauses.length}번 있습니다 (최장 ${longestPauseSec.toFixed(1)}초).`);
  if (hedgeCount >= 2) notes.push(`"~것 같습니다" 같은 불확실한 표현이 ${hedgeCount}번 나와 자신감이 약해 보일 수 있습니다.`);
  if (timeStatus === 'over') notes.push(`권장 ${limit}초보다 ${overBySec}초 길었습니다. 결론을 먼저 말하고 근거는 1~2개로 줄여보세요.`);
  if (timeStatus === 'too-short') notes.push(`권장 시간의 35%도 쓰지 않았습니다. 구체적인 사례나 결과를 더해보세요.`);
  if (paceStatus === 'fast') notes.push(`말이 빠릅니다 (분당 약 ${syllablesPerMin}음절). 핵심 문장 뒤에 짧게 쉬어주세요.`);
  if (paceStatus === 'slow') notes.push(`말이 느린 편입니다 (분당 약 ${syllablesPerMin}음절).`);
  if (startLatencyMs > 5000) notes.push(`답변을 시작하기까지 ${(startLatencyMs / 1000).toFixed(1)}초가 걸렸습니다.`);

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
