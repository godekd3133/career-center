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
}

export interface ProsodyMetrics {
  /** 목소리 높이가 퍼진 정도(반음). 말한 높이의 표준편차 */
  pitchSpreadSt: number;
  monotone: boolean;
  /** 말 덩어리 수와 그중 끝에서 목소리가 작아진 수 */
  phrases: number;
  trailedPhrases: number;
  trailOff: boolean;
}

/** 높이를 잴 만큼 말했는지 (말한 칸 기준 3초) */
const MIN_PITCHED = 30;
/** 높이가 이 반음 아래로만 퍼지면 단조롭다고 본다. 한국어는 영어보다 높낮이가 작아 낮게 잡는다 */
const MONOTONE_ST = 1.5;
/** 말 덩어리로 칠 최소 길이와, 덩어리 안에서 허용하는 짧은 쉼 */
const MIN_PHRASE_MS = 1000;
const GAP_MS = 300;
/** 덩어리 끝 0.5초 음량이 가운데 음량의 이 비율보다 작으면 끝을 흐린 것으로 본다 */
const TRAIL_RATIO = 0.45;
const TAIL_MS = 500;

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

export function analyzeProsody(track: ProsodyTrack): ProsodyMetrics | undefined {
  const { intervalMs, levels, pitches, voiced } = track;
  const hz = pitches.filter((p, i): p is number => p !== null && voiced[i]);
  if (hz.length < MIN_PITCHED) return undefined;

  // 반음으로 바꿔 퍼짐을 잰다. 한 옥타브 넘게 튄 값은 높이를 잘못 잡은 것으로 보고 뺀다
  const mid = median(hz);
  const st = hz.map((p) => 12 * Math.log2(p / mid)).filter((s) => Math.abs(s) <= 12);
  const mean = st.reduce((a, b) => a + b, 0) / st.length;
  const spread = Math.sqrt(st.reduce((a, s) => a + (s - mean) ** 2, 0) / st.length);

  const tail = Math.max(1, Math.round(TAIL_MS / intervalMs));
  const ps = speechPhrases(voiced, intervalMs);
  let trailed = 0;
  for (const [a, b] of ps) {
    const body = median(levels.slice(a, b + 1));
    const end = levels.slice(Math.max(a, b + 1 - tail), b + 1);
    const endMean = end.reduce((x, y) => x + y, 0) / end.length;
    if (body > 0 && endMean < body * TRAIL_RATIO) trailed += 1;
  }

  return {
    pitchSpreadSt: Math.round(spread * 10) / 10,
    monotone: spread < MONOTONE_ST,
    phrases: ps.length,
    trailedPhrases: trailed,
    // 덩어리가 3개 이상이고 절반 넘게 흐렸을 때만
    trailOff: ps.length >= 3 && trailed / ps.length > 0.5,
  };
}
