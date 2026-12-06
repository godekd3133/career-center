import { speechPhrases, type ProsodyTrack } from './prosody.ts';
import type { InterviewSession } from './types.ts';
import { summarizeTremor, tremorRoseLate, tremorSpikes, type TremorSpan } from './voiceQuality.ts';

/**
 * 목소리 데이터. 녹음기가 100ms마다 모은 음량, 높이(Hz), 말하는 중인지(ProsodyTrack)를 답 하나의 숫자 묶음으로 바꾼다.
 * - 녹음은 저장하지 않는다. 이 숫자와 60칸으로 줄인 흐름만 답 기록(SpeechMetrics.voice)에 남긴다.
 * - 기기와 마이크마다 음량이 달라서 절대 크기(dBFS)는 참고로만 두고, 읽을 때는 한 답 안에서의 변화(폭, 처음과 끝의 차이)를 본다.
 * - 점수에는 넣지 않는다. 결과 화면에 보여 주고, 표(CSV)로 내보내 여러 답을 견줄 때 쓴다.
 * 높이는 반음(semitone)으로 바꿔 잰다. 반음은 사람마다 다른 목소리 높이와 상관없이 "얼마나 움직였는지"를 같은 자로 잴 수 있다.
 */

export interface VoicePitch {
  /** 말한 높이의 가운데 값(Hz). 사람마다 다르다 (대략 남성 85~180, 여성 165~255) */
  medianHz: number;
  /** 낮은 쪽과 높은 쪽 높이(Hz). 튀는 값을 빼려고 아래 5%, 위 5% 자리의 값을 쓴다 */
  lowHz: number;
  highHz: number;
  /** 낮은 쪽에서 높은 쪽까지 폭(반음) */
  rangeSt: number;
  /** 높이가 퍼진 정도(반음, 표준편차). ProsodyMetrics.pitchSpreadSt와 같은 값 */
  spreadSt: number;
  /** 답 앞 3분의 1과 뒤 3분의 1의 높이 차이(반음). 양수면 뒤로 갈수록 높아졌다 */
  driftSt: number;
  /** 높이가 1초에 움직인 양(반음). 0.1초 사이 변화의 가운데 값에서 구한다. 클수록 억양이 살아 있다 */
  moveStPerSec: number;
  /** 말 덩어리 끝의 높이를 잴 수 있었던 수와, 그중 끝을 올린 수, 내린 수 */
  endsMeasured: number;
  risingEnds: number;
  fallingEnds: number;
}

export interface VoiceLoudness {
  /** 말한 음량의 가운데 값(dBFS, 0에 가까울수록 크다). 마이크와 거리에 따라 달라서 참고로만 쓴다 */
  medianDb: number;
  /** 작게 말한 곳에서 크게 말한 곳까지 폭(dB). 아래 5%와 위 5% 자리 사이 */
  rangeDb: number;
  /** 답 앞 3분의 1과 뒤 3분의 1의 음량 차이(dB). 음수면 뒤로 갈수록 작아졌다 */
  driftDb: number;
  /** 말소리가 말하지 않을 때의 소리보다 얼마나 큰지(dB). 작으면 주변이 시끄럽거나 마이크가 멀다. 조용한 칸이 모자라면 null */
  snrDb: number | null;
}

export interface VoiceRhythm {
  /** 말 덩어리 수와 길이(초). 덩어리는 1초 넘게 이어 말한 구간이고 0.3초 이하의 쉼은 붙여 센다 */
  phrases: number;
  meanPhraseSec: number;
  longestPhraseSec: number;
  /** 첫마디와 마지막 말 사이에서 0.3초 넘게 쉰 횟수와 평균 길이(초) */
  pauses: number;
  meanPauseSec: number;
}

/**
 * 음색 (Meyda로 잰 값의 말한 칸 가운데 값). 이름과 단위는 apps/web/src/lib/timbre.ts에 적었다.
 * 마이크와 잡음 억제에 따라 절대값이 달라서, 읽을 때는 한 답 안의 앞뒤 변화(drift)를 본다
 */
export interface VoiceTimbre {
  /** 음색을 잰 칸 수 (0.1초 칸) */
  frames: number;
  /** 밝기: 스펙트럼 중심의 가운데 값(Hz)과 앞 3분의 1에서 뒤 3분의 1로 바뀐 양(Hz) */
  centroidHz: number;
  centroidDriftHz: number;
  /** 숨소리 섞임: 스펙트럼 평탄도의 가운데 값(0~1)과, 뒤 3분의 1 ÷ 앞 3분의 1 (1보다 크면 뒤로 갈수록 숨소리가 늘었다) */
  flatness: number;
  flatnessRatio: number;
  /** 영교차율의 가운데 값(0~1) */
  zcr: number;
  /** 귀로 느끼는 크기(Meyda loudness)의 가운데 값 */
  loudness: number;
}

/** 목소리 떨림 근사값 (voiceQuality.ts). eGeMAPS의 jitterLocal, shimmerLocaldB와 같은 정의를 20ms 구간에서 잰다 */
export interface VoiceTremor {
  /** 잰 주기 쌍 수 */
  pairs: number;
  /** jitterLocal(%) */
  jitterPct: number;
  /** shimmerLocaldB(dB) */
  shimmerDb: number;
  /** 답 앞 3분의 1과 뒤 3분의 1. 주기가 모자라면 null */
  earlyJitterPct: number | null;
  lateJitterPct: number | null;
  earlyShimmerDb: number | null;
  lateShimmerDb: number | null;
  /** 답 끝으로 갈수록 떨림이 커졌는지 (tremorRoseLate) */
  roseLate: boolean;
  /** 답 안에서 떨림이 튄 곳 (tremorSpikes, 녹음 시작부터 ms). 받아 적은 글에 표시한다. 이 칸이 생기기 전 기록에는 없다 */
  spikes?: TremorSpan[];
}

/** 답 전체를 같은 간격으로 나눈 흐름. 그림(높낮이 선, 음량 띠)을 그릴 때 쓴다 */
export interface VoiceContour {
  /** 한 칸의 길이(ms) */
  binMs: number;
  /** 칸마다 높이(가운데 높이에서 몇 반음 위아래인지). 높이가 잡히지 않은 칸은 null */
  pitchSt: (number | null)[];
  /** 칸마다 음량(가운데 음량에서 몇 dB 위아래인지). 말하지 않은 칸은 null */
  levelDb: (number | null)[];
}

export interface VoiceData {
  /** 데이터 모양의 버전. 칸을 바꾸면 올린다. 2부터 timbre, tremor가 붙는다 (예전 1에는 없다) */
  v: 1 | 2;
  /** 잰 간격(ms)과 잰 칸 수 */
  intervalMs: number;
  frames: number;
  /** 말한 시간(초)과 녹음 전체에서 차지한 비율(0~1) */
  voicedSec: number;
  voicedRatio: number;
  /** 말한 칸 가운데 높이가 잡힌 비율(0~1). 낮으면 높이 값을 덜 믿는다 */
  pitchCoverage: number;
  /** 높이가 3초어치 넘게 잡혔을 때만 있다 */
  pitch: VoicePitch | null;
  loudness: VoiceLoudness;
  rhythm: VoiceRhythm;
  contour: VoiceContour;
  /** 음색. 3초어치 넘게 잰 칸이 있을 때만 있다. 예전 기록(v 1)과 Meyda를 불러오지 못한 녹음에는 없다 */
  timbre?: VoiceTimbre;
  /** 떨림. 주기를 충분히 쟀을 때만 있다 (summarizeTremor). AudioWorklet이 없는 브라우저와 예전 기록에는 없다 */
  tremor?: VoiceTremor;
}

/** 잴 만큼 말했는지 (말한 칸과 높이가 잡힌 칸 각각 3초) */
const MIN_VOICED = 30;
const MIN_PITCHED = 30;
/** 음색을 말할 만큼 잰 칸 (3초) */
const MIN_TIMBRE = 30;
/** 덩어리 끝으로 보는 길이와, 끝을 올렸다(내렸다)고 보는 높이 차이(반음) */
const TAIL_MS = 500;
const END_ST = 1.5;
/** 덩어리 사이 쉼으로 치는 길이. prosody.ts의 GAP_MS와 같다 */
const GAP_MS = 300;
/** 흐름을 줄여 담는 칸 수 */
export const VOICE_CONTOUR_POINTS = 60;
/** 음량이 0일 때 로그가 끝없이 내려가지 않게 두는 바닥 (-100dB) */
const LEVEL_FLOOR = 1e-5;

const sortNum = (xs: number[]) => [...xs].sort((a, b) => a - b);
/** 정렬한 값에서 p(0~1) 자리의 값 */
const at = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
const median = (xs: number[]) => at(sortNum(xs), 0.5);
const round1 = (x: number) => Math.round(x * 10) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;
const round4 = (x: number) => Math.round(x * 10000) / 10000;
const toDb = (level: number) => 20 * Math.log10(Math.max(level, LEVEL_FLOOR));
/** 시간 순서대로 놓인 값에서 뒤 3분의 1의 가운데 값 빼기 앞 3분의 1의 가운데 값 */
function drift(xs: number[]): number {
  const third = Math.floor(xs.length / 3);
  if (third < 1) return 0;
  return median(xs.slice(xs.length - third)) - median(xs.slice(0, third));
}

/** 녹음기가 모은 흐름을 목소리 데이터로 바꾼다. 3초도 말하지 않았으면 undefined */
export function analyzeVoice(track: ProsodyTrack): VoiceData | undefined {
  const { intervalMs, levels, pitches } = track;
  const n = Math.min(levels.length, pitches.length, track.voiced.length);
  if (!(intervalMs > 0) || n === 0) return undefined;
  const voiced = track.voiced.slice(0, n);
  const voicedIdx: number[] = [];
  for (let i = 0; i < n; i++) if (voiced[i]) voicedIdx.push(i);
  if (voicedIdx.length < MIN_VOICED) return undefined;
  const perSec = 1000 / intervalMs;

  // ───────── 음량 ─────────
  const voicedDb = voicedIdx.map((i) => toDb(levels[i]));
  const sortedDb = sortNum(voicedDb);
  const medianDb = at(sortedDb, 0.5);
  const quietDb: number[] = [];
  for (let i = 0; i < n; i++) if (!voiced[i]) quietDb.push(toDb(levels[i]));
  const loudness: VoiceLoudness = {
    medianDb: round1(medianDb),
    rangeDb: round1(at(sortedDb, 0.95) - at(sortedDb, 0.05)),
    driftDb: round1(drift(voicedDb)),
    snrDb: quietDb.length >= 5 ? round1(medianDb - median(quietDb)) : null,
  };

  // ───────── 리듬 ─────────
  const phraseSpans = speechPhrases(voiced, intervalMs);
  const phraseSec = phraseSpans.map(([a, b]) => ((b - a + 1) * intervalMs) / 1000);
  const pauseSec: number[] = [];
  let silent = 0;
  for (let i = voicedIdx[0]; i <= voicedIdx[voicedIdx.length - 1]; i++) {
    if (!voiced[i]) {
      silent += 1;
      continue;
    }
    if (silent * intervalMs > GAP_MS) pauseSec.push((silent * intervalMs) / 1000);
    silent = 0;
  }
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const rhythm: VoiceRhythm = {
    phrases: phraseSpans.length,
    meanPhraseSec: round1(mean(phraseSec)),
    longestPhraseSec: round1(phraseSec.reduce((m, x) => Math.max(m, x), 0)),
    pauses: pauseSec.length,
    meanPauseSec: round1(mean(pauseSec)),
  };

  // ───────── 높이 ─────────
  // 칸마다 가운데 높이에서 몇 반음 떨어졌는지. 한 옥타브 넘게 튄 값은 높이를 잘못 잡은 것으로 보고 뺀다 (prosody.ts와 같은 규칙)
  const st: (number | null)[] = new Array(n).fill(null);
  const pitchedIdx = voicedIdx.filter((i) => typeof pitches[i] === 'number' && (pitches[i] as number) > 0);
  let pitch: VoicePitch | null = null;
  if (pitchedIdx.length >= MIN_PITCHED) {
    const mid = median(pitchedIdx.map((i) => pitches[i] as number));
    const kept: number[] = [];
    for (const i of pitchedIdx) {
      const s = 12 * Math.log2((pitches[i] as number) / mid);
      if (Math.abs(s) > 12) continue;
      st[i] = s;
      kept.push(i);
    }
    const vals = kept.map((i) => st[i] as number);
    const avg = mean(vals);
    const spread = Math.sqrt(vals.reduce((a, s) => a + (s - avg) ** 2, 0) / vals.length);
    const hz = sortNum(kept.map((i) => pitches[i] as number));
    const lowHz = at(hz, 0.05);
    const highHz = at(hz, 0.95);
    // 이웃한 두 칸(0.1초 사이)의 높이 변화. 가운데 값을 써서 잘못 잡힌 칸 하나에 흔들리지 않게 한다
    const steps: number[] = [];
    for (let i = 0; i + 1 < n; i++) if (st[i] !== null && st[i + 1] !== null) steps.push(Math.abs((st[i + 1] as number) - (st[i] as number)));
    // 덩어리 끝 0.5초의 높이를 그 앞과 견준다
    const tail = Math.max(1, Math.round(TAIL_MS / intervalMs));
    let endsMeasured = 0;
    let risingEnds = 0;
    let fallingEnds = 0;
    for (const [a, b] of phraseSpans) {
      const tailFrom = Math.max(a, b + 1 - tail);
      const body: number[] = [];
      const end: number[] = [];
      for (let i = a; i <= b; i++) if (st[i] !== null) (i >= tailFrom ? end : body).push(st[i] as number);
      if (end.length < 2 || body.length < 4) continue;
      endsMeasured += 1;
      const d = median(end) - median(body);
      if (d >= END_ST) risingEnds += 1;
      else if (d <= -END_ST) fallingEnds += 1;
    }
    pitch = {
      medianHz: Math.round(mid),
      lowHz: Math.round(lowHz),
      highHz: Math.round(highHz),
      rangeSt: round1(12 * Math.log2(highHz / lowHz)),
      spreadSt: round1(spread),
      driftSt: round1(drift(vals)),
      moveStPerSec: round1(steps.length ? median(steps) * perSec : 0),
      endsMeasured,
      risingEnds,
      fallingEnds,
    };
  }

  // ───────── 흐름 (그림용) ─────────
  const bins = Math.min(VOICE_CONTOUR_POINTS, n);
  const pitchSt: (number | null)[] = [];
  const levelDb: (number | null)[] = [];
  for (let b = 0; b < bins; b++) {
    const from = Math.floor((b * n) / bins);
    const to = Math.floor(((b + 1) * n) / bins);
    const ps: number[] = [];
    const ls: number[] = [];
    for (let i = from; i < to; i++) {
      if (st[i] !== null) ps.push(st[i] as number);
      if (voiced[i]) ls.push(toDb(levels[i]) - medianDb);
    }
    pitchSt.push(ps.length ? round1(median(ps)) : null);
    levelDb.push(ls.length ? Math.round(median(ls)) : null);
  }

  // ───────── 음색 ─────────
  // 말한 칸에서만. 녹음기도 말할 때만 재지만, 음량으로 판단한 칸과 목소리 감지가 다시 판단한 칸이 다를 수 있어 여기서 한 번 더 거른다
  let timbre: VoiceTimbre | undefined;
  const tb = track.timbre;
  if (tb) {
    const idx = voicedIdx.filter((i) => [tb.centroidHz[i], tb.flatness[i], tb.zcr[i], tb.loudness[i]].every((x) => typeof x === 'number' && Number.isFinite(x)));
    if (idx.length >= MIN_TIMBRE) {
      const col = (xs: (number | null)[]) => idx.map((i) => xs[i] as number);
      const flat = col(tb.flatness);
      const third = Math.floor(flat.length / 3);
      const early = median(flat.slice(0, third));
      timbre = {
        frames: idx.length,
        centroidHz: Math.round(median(col(tb.centroidHz))),
        centroidDriftHz: Math.round(drift(col(tb.centroidHz))),
        flatness: round4(median(flat)),
        flatnessRatio: early > 0 ? round2(median(flat.slice(flat.length - third)) / early) : 1,
        zcr: round4(median(col(tb.zcr))),
        loudness: round2(median(col(tb.loudness))),
      };
    }
  }

  // ───────── 떨림 ─────────
  const tr = summarizeTremor(track.cycles, voiced, intervalMs);
  const tremor: VoiceTremor | undefined = tr && {
    pairs: tr.pairs,
    jitterPct: tr.jitterPct,
    shimmerDb: tr.shimmerDb,
    earlyJitterPct: tr.early?.jitterPct ?? null,
    lateJitterPct: tr.late?.jitterPct ?? null,
    earlyShimmerDb: tr.early?.shimmerDb ?? null,
    lateShimmerDb: tr.late?.shimmerDb ?? null,
    roseLate: tremorRoseLate(tr),
    spikes: tremorSpikes(track.cycles, voiced, intervalMs),
  };

  return {
    v: 2,
    intervalMs,
    frames: n,
    voicedSec: round1(voicedIdx.length / perSec),
    voicedRatio: round2(voicedIdx.length / n),
    pitchCoverage: round2(pitchedIdx.length / voicedIdx.length),
    pitch,
    loudness,
    rhythm,
    contour: { binMs: Math.round((n * intervalMs) / bins), pitchSt, levelDb },
    ...(timbre ? { timbre } : {}),
    ...(tremor ? { tremor } : {}),
  };
}

/** 이 값이면 목소리 데이터를 덜 믿는다: 주변 소리가 말소리와 비슷하게 크다 */
const NOISY_SNR_DB = 10;
/** 뒤로 갈수록 높아졌다(작아졌다)고 말해 줄 만큼의 차이 */
const DRIFT_UP_ST = 2;
const DRIFT_DOWN_DB = -4;
/** 떨림, 숨소리 안내는 주변이 이만큼 조용하고 높이가 절반 넘게 잡혔을 때만 한다. 잡음은 두 값을 모두 키운다 */
const QUALITY_SNR_DB = 15;
const QUALITY_COVERAGE = 0.5;
/** 답 뒤 3분의 1의 평탄도가 앞의 이 배를 넘으면 숨소리가 늘었다고 본다 */
const BREATHY_RATIO = 1.6;

/** 떨림과 숨소리 값을 믿을 만큼 조용하게 녹음했는지 (QUALITY_SNR_DB, QUALITY_COVERAGE) */
export function voiceClean(v: VoiceData): boolean {
  return (v.loudness.snrDb === null || v.loudness.snrDb >= QUALITY_SNR_DB) && v.pitchCoverage >= QUALITY_COVERAGE;
}

/** 받아 적은 글에 "목소리가 떨린 곳"으로 칠할 구간. 녹음이 시끄러웠으면 없다 */
export function shakySpans(v: VoiceData | undefined): TremorSpan[] {
  return v && voiceClean(v) ? v.tremor?.spikes ?? [] : [];
}

/**
 * 목소리 데이터에서 눈에 띄는 것을 말로 풀어 준다. 점수에는 넣지 않고 결과 화면의 목소리 데이터 아래에만 보여 준다.
 * 단조로움과 말끝 흐림은 말하기 분석(analyzeSpeech)의 안내에 이미 있어서 여기서는 되풀이하지 않는다.
 */
export function voiceNotes(v: VoiceData): string[] {
  const notes: string[] = [];
  const p = v.pitch;
  if (p && p.driftSt >= DRIFT_UP_ST) notes.push(`답 뒤쪽으로 갈수록 목소리가 ${p.driftSt}반음 높아졌어요. 긴장하면 목소리가 올라가요. 문장 사이에서 숨을 한 번 쉬어 보세요.`);
  if (v.loudness.driftDb <= DRIFT_DOWN_DB) notes.push(`답 뒤쪽으로 갈수록 목소리가 작아졌어요(${Math.abs(v.loudness.driftDb)}dB). 마지막 문장까지 처음 크기로 말해 보세요.`);
  if (p && p.endsMeasured >= 3 && p.risingEnds / p.endsMeasured > 0.5) notes.push(`말 덩어리 끝을 올려 말한 곳이 ${p.endsMeasured}번 중 ${p.risingEnds}번이에요. 끝을 내려 말하면 묻는 말처럼 들리지 않아요.`);
  // 음색과 떨림은 하나만 말한다. 떨림이 더 또렷한 신호라 먼저 본다
  const clean = voiceClean(v);
  if (clean && v.tremor?.roseLate) notes.push('답 끝으로 갈수록 목소리가 떨렸어요. 마지막 문장 앞에서 숨을 한 번 고르고 천천히 말해 보세요.');
  else if (clean && v.timbre && v.timbre.flatnessRatio >= BREATHY_RATIO) notes.push('답 뒤쪽으로 갈수록 숨소리가 많이 섞였어요. 문장을 짧게 끊고 숨을 채운 뒤 말해 보세요.');
  if (v.loudness.snrDb !== null && v.loudness.snrDb < NOISY_SNR_DB) notes.push('주변 소리가 커서 목소리 값이 덜 정확할 수 있어요. 조용한 곳에서 마이크 가까이 말하면 더 정확해요.');
  else if (v.pitchCoverage < 0.3) notes.push('목소리 높이가 잘 잡히지 않았어요. 높이 값은 참고만 해 주세요.');
  return notes;
}

// ───────── 표로 내보내기 ─────────

/** 표의 열. 이름은 분석 도구(엑셀, pandas)에서 바로 쓰게 영문으로 둔다. 뜻은 docs/wiki/음성과-말하기-분석.md에 있다 */
export const VOICE_COLUMNS = [
  'answered_at',
  'session_id',
  'company',
  'role',
  'question',
  'attempt',
  'lang',
  'duration_sec',
  'syllables_per_min',
  'filler_per_min',
  'long_pauses',
  'delivery_score',
  'voiced_sec',
  'voiced_ratio',
  'pitch_coverage',
  'pitch_median_hz',
  'pitch_low_hz',
  'pitch_high_hz',
  'pitch_range_st',
  'pitch_spread_st',
  'pitch_drift_st',
  'pitch_move_st_per_sec',
  'ends_measured',
  'rising_ends',
  'falling_ends',
  'loud_median_db',
  'loud_range_db',
  'loud_drift_db',
  'snr_db',
  'phrases',
  'mean_phrase_sec',
  'longest_phrase_sec',
  'pauses',
  'mean_pause_sec',
  'centroid_hz',
  'centroid_drift_hz',
  'flatness',
  'flatness_ratio',
  'zcr',
  'loudness',
  'jitter_pct',
  'shimmer_db',
  'jitter_early_pct',
  'jitter_late_pct',
  'shimmer_early_db',
  'shimmer_late_db',
  'tremor_pairs',
] as const;
export type VoiceColumn = (typeof VOICE_COLUMNS)[number];
export type VoiceRow = Record<VoiceColumn, string | number | null>;

type VoiceSession = Pick<InterviewSession, 'id' | 'createdAt' | 'target' | 'answers'>;

/**
 * 면접 기록에서 목소리 데이터가 있는 답을 한 줄씩 꺼낸다 (오래된 답부터). 글로 답한 답과 목소리 데이터가 없는 예전 답은 빠진다.
 * 말속도, 말버릇, 전달력처럼 같이 보면 좋은 말하기 지표 몇 개를 함께 넣는다. 답한 글(받아쓰기)은 넣지 않는다.
 */
export function voiceRows(sessions: VoiceSession[]): VoiceRow[] {
  const rows: VoiceRow[] = [];
  for (const s of [...sessions].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const tries = new Map<string, number>();
    for (const a of s.answers ?? []) {
      const attempt = (tries.get(a.questionId) ?? 0) + 1;
      tries.set(a.questionId, attempt);
      const v = a.metrics?.voice;
      if (a.typed || !v) continue;
      const m = a.metrics;
      rows.push({
        answered_at: s.createdAt,
        session_id: s.id,
        company: s.target?.company ?? '',
        role: s.target?.role ?? '',
        question: a.question?.text ?? '',
        attempt,
        lang: m.lang === 'en' ? 'en' : 'ko',
        duration_sec: m.durationSec,
        // 영어 답의 말속도는 분당 단어라 음절 칸은 비운다
        syllables_per_min: m.lang === 'en' ? null : m.syllablesPerMin,
        // 기기 받아쓰기는 말버릇을 지워서 세지 않았다
        filler_per_min: m.wordsMeasured === false ? null : m.fillerPerMin,
        long_pauses: m.longPauses,
        delivery_score: m.measured === false ? null : m.deliveryScore,
        voiced_sec: v.voicedSec,
        voiced_ratio: v.voicedRatio,
        pitch_coverage: v.pitchCoverage,
        pitch_median_hz: v.pitch?.medianHz ?? null,
        pitch_low_hz: v.pitch?.lowHz ?? null,
        pitch_high_hz: v.pitch?.highHz ?? null,
        pitch_range_st: v.pitch?.rangeSt ?? null,
        pitch_spread_st: v.pitch?.spreadSt ?? null,
        pitch_drift_st: v.pitch?.driftSt ?? null,
        pitch_move_st_per_sec: v.pitch?.moveStPerSec ?? null,
        ends_measured: v.pitch?.endsMeasured ?? null,
        rising_ends: v.pitch?.risingEnds ?? null,
        falling_ends: v.pitch?.fallingEnds ?? null,
        loud_median_db: v.loudness.medianDb,
        loud_range_db: v.loudness.rangeDb,
        loud_drift_db: v.loudness.driftDb,
        snr_db: v.loudness.snrDb,
        phrases: v.rhythm.phrases,
        mean_phrase_sec: v.rhythm.meanPhraseSec,
        longest_phrase_sec: v.rhythm.longestPhraseSec,
        pauses: v.rhythm.pauses,
        mean_pause_sec: v.rhythm.meanPauseSec,
        // 음색과 떨림은 v 2부터. 예전 답은 비운다
        centroid_hz: v.timbre?.centroidHz ?? null,
        centroid_drift_hz: v.timbre?.centroidDriftHz ?? null,
        flatness: v.timbre?.flatness ?? null,
        flatness_ratio: v.timbre?.flatnessRatio ?? null,
        zcr: v.timbre?.zcr ?? null,
        loudness: v.timbre?.loudness ?? null,
        jitter_pct: v.tremor?.jitterPct ?? null,
        shimmer_db: v.tremor?.shimmerDb ?? null,
        jitter_early_pct: v.tremor?.earlyJitterPct ?? null,
        jitter_late_pct: v.tremor?.lateJitterPct ?? null,
        shimmer_early_db: v.tremor?.earlyShimmerDb ?? null,
        shimmer_late_db: v.tremor?.lateShimmerDb ?? null,
        tremor_pairs: v.tremor?.pairs ?? null,
      });
    }
  }
  return rows;
}

/**
 * 글자 칸을 CSV에 넣게 다듬는다.
 * 엑셀은 =, +, -, @로 시작하는 칸을 수식으로 실행한다. 질문 문장은 AI가 만든 글이라, 그런 칸은 앞에 작은따옴표를 붙여 글자로만 읽히게 한다.
 */
function csvText(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 목소리 데이터 표(CSV). 엑셀이 한글을 깨뜨리지 않게 맨 앞에 BOM을 붙인다 */
export function voiceCsv(rows: VoiceRow[]): string {
  const cell = (x: string | number | null) => (x === null ? '' : typeof x === 'number' ? (Number.isFinite(x) ? String(x) : '') : csvText(x));
  const lines = [VOICE_COLUMNS.join(','), ...rows.map((r) => VOICE_COLUMNS.map((c) => cell(r[c])).join(','))];
  return `﻿${lines.join('\r\n')}\r\n`;
}
