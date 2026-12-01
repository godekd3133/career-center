import { summarizeTremor, tremorRoseLate, type CycleFrame } from './voiceQuality.ts';

/**
 * 목소리 높낮이와 크기로 보는 말투. 녹음기가 100ms마다 모은 음량, 높이(Hz), 말하는 중인지를 받는다.
 * 기기와 마이크마다 음량이 달라서, 절대 크기는 보지 않고 한 답변 안에서의 상대 변화만 본다.
 */

export interface ProsodyTrack {
  intervalMs: number;
  /** 음량(RMS) */
  levels: number[];
  /** 목소리 높이(Hz). 잡히지 않은 칸은 null */
  pitches: (number | null)[];
  /** 말하는 중이었는지 */
  voiced: boolean[];
  /**
   * 음색 (Meyda, apps/web/src/lib/timbre.ts). levels와 같은 칸이고, 말하지 않았거나 재지 못한 칸은 null.
   * Meyda를 불러오기 전이나 예전 녹음에는 없다
   */
  timbre?: {
    /** 스펙트럼 중심(Hz). 밝기 */
    centroidHz: (number | null)[];
    /** 스펙트럼 평탄도(0~1). 숨소리, 잡음이 섞인 정도 */
    flatness: (number | null)[];
    /** 영교차율(0~1) */
    zcr: (number | null)[];
    /** 귀로 느끼는 크기(Meyda loudness total) */
    loudness: (number | null)[];
  };
  /** 20ms마다 잰 주기 길이와 크기 (voiceQuality.ts). AudioWorklet이 없는 브라우저나 예전 녹음에는 없다 */
  cycles?: CycleFrame[];
}

export interface ProsodyMetrics {
  /** 목소리 높이가 퍼진 정도(반음). 말한 높이의 표준편차 */
  pitchSpreadSt: number;
  monotone: boolean;
  /** 말 덩어리 수와 그중 끝에서 목소리가 작아진 수 */
  phrases: number;
  trailedPhrases: number;
  trailOff: boolean;
  /**
   * 목소리 떨림 근사값 (voiceQuality.ts). jitterLocal(%)과 shimmerLocaldB(dB). 주기를 충분히 재지 못했으면 없다.
   * 점수에는 넣지 않고 AI 코치에게 참고로만 넘긴다
   */
  jitterPct?: number;
  shimmerDb?: number;
  /** 답 끝으로 갈수록 떨림이 커졌는지 (tremorRoseLate). 확신이 낮으면 없다 */
  lateTremor?: boolean;
}

/** 높이를 잴 만큼 말했는지 (말한 칸 기준 3초) */
const MIN_PITCHED = 30;
/** 높이가 이 반음 아래로만 퍼지면 단조롭다고 본다. 한국어는 영어보다 높낮이가 작아 낮게 잡는다 */
const MONOTONE_ST = 1.5;
/** 말 덩어리로 칠 최소 길이와, 덩어리 안에서 허용하는 짧은 쉼 */
const MIN_PHRASE_MS = 1000;
const GAP_MS = 300;
/** 덩어리 끝 0.5초 음량이 가운데 음량의 이 비율보다 작으면 끝을 흐린 것으로 본다 */
export const TRAIL_RATIO = 0.45;
const TAIL_MS = 500;
/** 끝을 흐렸다고 보려면 말 끝 칸 중 이만큼이 이어서 작아야 한다 (한 칸만 튀어 작은 것은 흐림이 아니다) */
export const TRAIL_MIN_FRAMES = 2;
/**
 * 말이 실제로 끝난 칸: 높이가 잡혔거나 음량이 바닥소리(말하지 않는 칸 음량의 가운데값)의 이 배를 넘는 마지막 칸.
 * 음성 감지(VAD)는 말이 끝난 뒤에도 잠깐 "말하는 중"으로 남아서, 그 꼬리를 끝으로 보면 늘 흐린 것으로 잡힌다
 */
export const SPEECH_FLOOR_RATIO = 2;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** 말 덩어리: 말하는 칸이 이어진 구간([시작 칸, 끝 칸]). 짧은 쉼(GAP_MS 이하)은 덩어리 안으로 본다. 목소리 데이터(voiceData.ts)도 같은 덩어리로 잰다 */
export function speechPhrases(voiced: boolean[], intervalMs: number): [number, number][] {
  const gap = Math.round(GAP_MS / intervalMs);
  const out: [number, number][] = [];
  let start = -1;
  let lastOn = -1;
  for (let i = 0; i <= voiced.length; i++) {
    const on = i < voiced.length && voiced[i];
    if (on) {
      if (start < 0) start = i;
      lastOn = i;
    } else if (start >= 0 && (i === voiced.length || i - lastOn > gap)) {
      if ((lastOn - start + 1) * intervalMs >= MIN_PHRASE_MS) out.push([start, lastOn]);
      start = -1;
    }
  }
  return out;
}

/** 덩어리 [a, b] 안에서 말이 실제로 끝난 칸 (SPEECH_FLOOR_RATIO). 그런 칸이 없으면 b */
export function phraseEnd(levels: number[], pitches: (number | null)[], a: number, b: number, floor: number): number {
  for (let i = b; i >= a; i--) if (pitches[i] != null || levels[i] > floor) return i;
  return b;
}

export function analyzeProsody(track: ProsodyTrack): ProsodyMetrics | undefined {
  const { intervalMs, levels, pitches, voiced } = track;
  const hz = pitches.filter((p, i): p is number => p !== null && voiced[i]);
  if (hz.length < MIN_PITCHED) return undefined;

  // 반음으로 바꿔 퍼짐을 잰다. 한 옥타브 넘게 튄 값은 높이를 잘못 잡은 것으로 보고 뺀다
  const mid = median(hz);
  const st = hz.map((p) => 12 * Math.log2(p / mid)).filter((s) => Math.abs(s) <= 12);
  const mean = st.reduce((a, b) => a + b, 0) / st.length;
  const spread = Math.sqrt(st.reduce((a, s) => a + (s - mean) ** 2, 0) / st.length);

  const tail = Math.max(TRAIL_MIN_FRAMES, Math.round(TAIL_MS / intervalMs));
  const ps = speechPhrases(voiced, intervalMs);
  const floor = median(levels.filter((_, i) => !voiced[i])) * SPEECH_FLOOR_RATIO;
  let trailed = 0;
  for (const [a, b] of ps) {
    const end = phraseEnd(levels, pitches, a, b, floor);
    const body = median(levels.slice(a, end + 1));
    const last = levels.slice(Math.max(a, end + 1 - tail), end + 1);
    if (body <= 0 || last.length < TRAIL_MIN_FRAMES) continue;
    const endMean = last.reduce((x, y) => x + y, 0) / last.length;
    const quietRun = last.slice(-TRAIL_MIN_FRAMES).every((l) => l < body * TRAIL_RATIO);
    if (endMean < body * TRAIL_RATIO && quietRun) trailed += 1;
  }

  const tremor = summarizeTremor(track.cycles, voiced, intervalMs);
  return {
    pitchSpreadSt: Math.round(spread * 10) / 10,
    monotone: spread < MONOTONE_ST,
    phrases: ps.length,
    trailedPhrases: trailed,
    // 덩어리가 3개 이상이고 절반 넘게 흐렸을 때만
    trailOff: ps.length >= 3 && trailed / ps.length > 0.5,
    ...(tremor ? { jitterPct: tremor.jitterPct, shimmerDb: tremor.shimmerDb, ...(tremorRoseLate(tremor) ? { lateTremor: true } : {}) } : {}),
  };
}
