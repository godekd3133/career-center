/**
 * 목소리 떨림: 주기마다 길이와 크기가 얼마나 흔들리는지.
 * 녹음기가 0.02초(20ms)마다 높이(F0)를 잰 뒤, 그 구간의 소리를 한 주기씩 잘라 길이와 크기를 넘긴다 (apps/web/src/lib/tremor.ts).
 * 이 파일은 그 숫자를 받는 순수 함수만 둔다. 브라우저 없이 테스트할 수 있다.
 *
 * 이름과 단위는 eGeMAPS(Eyben 외, 2016, openSMILE의 음성 연구 표준 특징 묶음)를 따랐다.
 * - jitterLocal: 이웃한 두 주기 길이 차이의 절댓값 평균 ÷ 주기 길이 평균. 단위 없는 비율이고, 여기서는 100을 곱해 %로 적는다.
 *   eGeMAPS는 F0 주기마다 재고 말한 구간(유성음)에서만 평균 낸다 (jitterLocal_sma3nz).
 * - shimmerLocaldB: 이웃한 두 주기의 크기(봉우리) 차이를 dB로 바꾼 값의 절댓값 평균. 단위는 dB (shimmerLocaldB_sma3nz).
 * openSMILE과 Praat은 성대가 한 번 떨 때마다 표시를 찍어 주기를 찾는다. 우리는 브라우저에서 가볍게 돌리려고
 * 한 주기를 다음 주기와 겹쳐 보며 가장 잘 맞는 거리(자기 상관)를 주기로 본다. 그래서 같은 녹음에서도 값이 조금 다를 수 있어
 * "근사값"으로만 쓰고 점수에는 넣지 않는다.
 * 건강한 목소리의 대략값(Praat 문서): jitter 1% 아래, shimmer 0.35dB 안팎. 휴대폰 마이크와 잡음 억제를 거치면 이보다 크게 나온다.
 */

/** 한 구간(20ms)에서 잰 주기 묶음. 합과 개수만 담아서 여러 구간을 더하기 쉽다 */
export interface CycleStats {
  /** 잰 주기 수와 길이의 합(초) */
  periods: number;
  periodSum: number;
  /** 이웃한 주기 쌍의 수와 길이 차이 절댓값의 합(초) */
  periodPairs: number;
  periodDiffSum: number;
  /** 크기를 견준 주기 쌍의 수와 dB 차이 절댓값의 합 */
  ampPairs: number;
  ampDbDiffSum: number;
}

/** 20ms마다 하나. 녹음 시작부터의 시각(ms, 구간 가운데)과 그때 잡힌 높이 */
export interface CycleFrame extends CycleStats {
  atMs: number;
  f0Hz: number;
}

export const emptyCycles = (): CycleStats => ({ periods: 0, periodSum: 0, periodPairs: 0, periodDiffSum: 0, ampPairs: 0, ampDbDiffSum: 0 });

export function addCycles(a: CycleStats, b: CycleStats): CycleStats {
  return {
    periods: a.periods + b.periods,
    periodSum: a.periodSum + b.periodSum,
    periodPairs: a.periodPairs + b.periodPairs,
    periodDiffSum: a.periodDiffSum + b.periodDiffSum,
    ampPairs: a.ampPairs + b.ampPairs,
    ampDbDiffSum: a.ampDbDiffSum + b.ampDbDiffSum,
  };
}

/** 사람 목소리로 볼 높이 범위(Hz). 녹음기의 PITCH_MIN_HZ, PITCH_MAX_HZ와 같다 */
export const CYCLE_MIN_HZ = 70;
export const CYCLE_MAX_HZ = 500;
/** 이웃한 주기가 이 배 넘게 다르면 주기를 잘못 찾은 것으로 보고 쌍에서 뺀다 (Praat의 period factor, amplitude factor와 같은 값) */
const PERIOD_FACTOR = 1.3;
const AMP_FACTOR = 1.6;
/** 한 주기를 다음 주기와 겹쳐 볼 때 이 값보다 덜 닮았으면 목소리 주기가 아니다 (숨소리, 잡음) */
const MIN_CORRELATION = 0.7;

/** samples 안에서 주기를 찾는 데 필요한 뒤쪽 여유(표본 수). from~to에서 시작하는 주기를 재려면 to 뒤로 이만큼 더 있어야 한다 */
export const cycleTailSamples = (sampleRate: number) => Math.ceil((3.5 * sampleRate) / CYCLE_MIN_HZ);

/**
 * samples[from, to)에서 시작하는 주기를 하나씩 잰다. f0Hz는 이 구간의 높이(pitchy 등으로 잰 값)로, 주기를 찾을 범위를 좁히는 데만 쓴다.
 * 주기 길이: 지금 주기 [t, t+P)와 가장 닮은 다음 자리를 0.75P~1.3P 안에서 찾는다 (정규화한 자기 상관, 꼭짓점은 포물선으로 보간해 표본 사이까지 잰다).
 * 주기 크기: 그 주기 안의 가장 큰 값과 가장 작은 값의 차이 (봉우리에서 골까지).
 */
export function measureCycles(samples: ArrayLike<number>, sampleRate: number, f0Hz: number, from = 0, to = samples.length): CycleStats {
  const out = emptyCycles();
  if (!(sampleRate > 0) || !(f0Hz >= CYCLE_MIN_HZ && f0Hz <= CYCLE_MAX_HZ)) return out;
  const guess = sampleRate / f0Hz;
  const minLag = Math.max(2, Math.floor(guess * 0.75));
  const maxLag = Math.ceil(guess * 1.3);
  const periods: number[] = [];
  const amps: (number | null)[] = [];
  let t = from;
  let prev = guess;
  while (t < to) {
    const win = Math.round(prev);
    const start = Math.floor(t);
    if (start + maxLag + win + 1 >= samples.length) break;
    // 같은 길이 두 조각을 겹쳐 닮은 정도(-1~1)를 잰다
    const corr = (lag: number) => {
      let xy = 0;
      let xx = 0;
      let yy = 0;
      for (let k = 0; k < win; k++) {
        const x = samples[start + k];
        const y = samples[start + lag + k];
        xy += x * y;
        xx += x * x;
        yy += y * y;
      }
      return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0;
    };
    let best = -1;
    let bestLag = -1;
    const cs: number[] = [];
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) cs.push(corr(lag));
    for (let lag = minLag; lag <= maxLag; lag++) {
      const c = cs[lag - minLag + 1];
      if (c > best) {
        best = c;
        bestLag = lag;
      }
    }
    if (bestLag < 0 || best < MIN_CORRELATION) {
      // 이 자리에서는 주기가 안 보인다. 반 주기 건너뛰고, 앞 주기와는 쌍을 끊는다
      periods.push(NaN);
      amps.push(null);
      t += guess / 2;
      continue;
    }
    const y0 = cs[bestLag - minLag];
    const y1 = cs[bestLag - minLag + 1];
    const y2 = cs[bestLag - minLag + 2];
    const den = y0 - 2 * y1 + y2;
    const lag = bestLag + (den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den)) : 0);
    let hi = -Infinity;
    let lo = Infinity;
    for (let k = start; k < start + Math.round(lag); k++) {
      const v = samples[k];
      if (v > hi) hi = v;
      if (v < lo) lo = v;
    }
    periods.push(lag / sampleRate);
    amps.push(hi - lo > 0 ? hi - lo : null);
    prev = lag;
    t += lag;
  }
  for (let i = 0; i < periods.length; i++) {
    const p = periods[i];
    if (!Number.isFinite(p)) continue;
    out.periods += 1;
    out.periodSum += p;
    const q = periods[i + 1];
    if (i + 1 < periods.length && Number.isFinite(q) && Math.max(p, q) / Math.min(p, q) <= PERIOD_FACTOR) {
      out.periodPairs += 1;
      out.periodDiffSum += Math.abs(q - p);
    }
    const a = amps[i];
    const b = amps[i + 1];
    if (a && b && Math.max(a, b) / Math.min(a, b) <= AMP_FACTOR) {
      out.ampPairs += 1;
      out.ampDbDiffSum += Math.abs(20 * Math.log10(b / a));
    }
  }
  return out;
}

/** jitterLocal(%)와 shimmerLocaldB. 쌍이 없으면 null */
export function jitterShimmer(s: CycleStats): { jitterPct: number | null; shimmerDb: number | null } {
  const meanPeriod = s.periods ? s.periodSum / s.periods : 0;
  return {
    jitterPct: s.periodPairs && meanPeriod > 0 ? ((s.periodDiffSum / s.periodPairs) / meanPeriod) * 100 : null,
    shimmerDb: s.ampPairs ? s.ampDbDiffSum / s.ampPairs : null,
  };
}

/** 떨림을 말할 만큼 주기를 쟀는지: 전체 300쌍(150Hz 목소리로 2초 남짓), 앞뒤 3분의 1에 각각 100쌍 */
export const MIN_TREMOR_PAIRS = 300;
export const MIN_TREMOR_PART_PAIRS = 100;

export interface TremorSummary {
  /** 잰 주기 쌍 수 */
  pairs: number;
  jitterPct: number;
  shimmerDb: number;
  /** 답 앞 3분의 1과 뒤 3분의 1 (시간 순서로 나눈 주기 구간). 어느 한쪽이 모자라면 null */
  early: { jitterPct: number; shimmerDb: number } | null;
  late: { jitterPct: number; shimmerDb: number } | null;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * 20ms 구간들을 답 하나의 떨림으로 묶는다. voiced(intervalMs 칸)가 있으면 말한 칸에 든 구간만 쓴다.
 * 주기 쌍이 MIN_TREMOR_PAIRS보다 적으면 undefined (말을 짧게 했거나 높이가 잘 잡히지 않았다).
 */
export function summarizeTremor(frames: CycleFrame[] | undefined, voiced?: boolean[], intervalMs = 100): TremorSummary | undefined {
  if (!frames?.length) return undefined;
  const kept = frames
    .filter((f) => f.periodPairs > 0 || f.ampPairs > 0)
    .filter((f) => !voiced || voiced[Math.floor(f.atMs / intervalMs)] === true)
    .sort((a, b) => a.atMs - b.atMs);
  const all = kept.reduce<CycleStats>(addCycles, emptyCycles());
  const total = jitterShimmer(all);
  if (all.periodPairs < MIN_TREMOR_PAIRS || total.jitterPct === null || total.shimmerDb === null) return undefined;
  const part = (fs: CycleFrame[]) => {
    const s = fs.reduce<CycleStats>(addCycles, emptyCycles());
    const js = jitterShimmer(s);
    return s.periodPairs >= MIN_TREMOR_PART_PAIRS && js.jitterPct !== null && js.shimmerDb !== null ? { jitterPct: round2(js.jitterPct), shimmerDb: round2(js.shimmerDb) } : null;
  };
  const third = Math.floor(kept.length / 3);
  return {
    pairs: all.periodPairs,
    jitterPct: round2(total.jitterPct),
    shimmerDb: round2(total.shimmerDb),
    early: third ? part(kept.slice(0, third)) : null,
    late: third ? part(kept.slice(kept.length - third)) : null,
  };
}

/**
 * 답 끝으로 갈수록 떨렸는지. 확신이 낮으면 false라서 말하지 않는다.
 * jitter가 뒤에서 1.5배 넘게, 0.5%p 넘게 커졌거나, shimmer가 1.4배 넘게, 0.5dB 넘게 커졌을 때
 */
export function tremorRoseLate(t: TremorSummary | undefined): boolean {
  if (!t?.early || !t.late) return false;
  const { early, late } = t;
  const jitterUp = late.jitterPct >= early.jitterPct * 1.5 && late.jitterPct - early.jitterPct >= 0.5;
  const shimmerUp = late.shimmerDb >= early.shimmerDb * 1.4 && late.shimmerDb - early.shimmerDb >= 0.5;
  return jitterUp || shimmerUp;
}

/** 떨린 곳을 찾는 창 길이와 간격(ms). 1초 창을 0.5초씩 밀며 본다 */
const SPIKE_WINDOW_MS = 1000;
const SPIKE_HOP_MS = 500;
/** 창 하나에서 떨림을 말할 만큼의 주기 쌍 (150Hz 목소리로 0.5초 남짓) */
const MIN_SPIKE_PAIRS = 80;
/** 떨린 곳은 많아야 이만큼만 짚는다 */
const MAX_SPIKES = 3;
/** 구간 하나(20ms)의 반. 구간 시각은 가운데라 앞뒤로 이만큼 넓혀 구간 끝을 잡는다 */
const TREMOR_HALF_HOP_MS = 10;

/** 답 안에서 떨림이 튄 구간 (녹음 시작부터 ms) */
export interface TremorSpan {
  startMs: number;
  endMs: number;
}

/**
 * 답 안에서 떨림이 튄 곳. 1초 창을 0.5초씩 밀며 창마다 jitter와 shimmer를 재고, 답 전체보다 tremorRoseLate와 같은 만큼 커진 창을 고른다.
 * 겹치는 창은 하나로 합치고, 가장 많이 튄 곳부터 MAX_SPIKES개까지 시간 순으로 돌려준다.
 * 답 전체가 고르게 떨렸으면 튄 곳이 없다 (그건 답 전체 값과 회차 비교가 말한다).
 */
export function tremorSpikes(frames: CycleFrame[] | undefined, voiced?: boolean[], intervalMs = 100): TremorSpan[] {
  if (!frames?.length) return [];
  const kept = frames
    .filter((f) => f.periodPairs > 0 || f.ampPairs > 0)
    .filter((f) => !voiced || voiced[Math.floor(f.atMs / intervalMs)] === true)
    .sort((a, b) => a.atMs - b.atMs);
  const all = kept.reduce<CycleStats>(addCycles, emptyCycles());
  const total = jitterShimmer(all);
  if (all.periodPairs < MIN_TREMOR_PAIRS || total.jitterPct === null || total.shimmerDb === null) return [];
  const hits: (TremorSpan & { score: number })[] = [];
  const first = kept[0].atMs;
  const last = kept[kept.length - 1].atMs;
  for (let t = first; t <= Math.max(first, last - SPIKE_WINDOW_MS / 2); t += SPIKE_HOP_MS) {
    const inWin = kept.filter((f) => f.atMs >= t && f.atMs < t + SPIKE_WINDOW_MS);
    const s = inWin.reduce<CycleStats>(addCycles, emptyCycles());
    if (s.periodPairs < MIN_SPIKE_PAIRS) continue;
    const w = jitterShimmer(s);
    const jitterUp = w.jitterPct !== null && w.jitterPct >= total.jitterPct * 1.5 && w.jitterPct - total.jitterPct >= 0.5;
    const shimmerUp = w.shimmerDb !== null && w.shimmerDb >= total.shimmerDb * 1.4 && w.shimmerDb - total.shimmerDb >= 0.5;
    if (!jitterUp && !shimmerUp) continue;
    const score = Math.max(total.jitterPct > 0 ? (w.jitterPct ?? 0) / total.jitterPct : 0, total.shimmerDb > 0 ? (w.shimmerDb ?? 0) / total.shimmerDb : 0);
    const span = { startMs: inWin[0].atMs - TREMOR_HALF_HOP_MS, endMs: inWin[inWin.length - 1].atMs + TREMOR_HALF_HOP_MS, score };
    const prev = hits[hits.length - 1];
    if (prev && span.startMs <= prev.endMs) {
      prev.endMs = Math.max(prev.endMs, span.endMs);
      prev.score = Math.max(prev.score, span.score);
    } else hits.push(span);
  }
  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_SPIKES)
    .sort((a, b) => a.startMs - b.startMs)
    .map(({ startMs, endMs }) => ({ startMs: Math.max(0, Math.round(startMs)), endMs: Math.round(endMs) }));
}

