/**
 * 녹음 분석에 쓰는 계산만 모은 곳 (브라우저 API를 쓰지 않아 node 테스트로 돌린다).
 * - 표본마다 찍은 시각으로 100ms 칸에 다시 담는다. 화면이 뒤로 가 타이머가 1초에 한 번만 돌아도 끊김과 첫마디 시간이 제자리에 놓인다
 * - 다 말한 뒤 멈춤 버튼을 누르기까지의 침묵은 답변 길이에서 뺀다
 * - 받아쓰기 없이 소리만으로 "음", "어" 같은 머뭇거림 소리를 센다 (브라우저 받아쓰기는 이 소리를 지운다)
 */

export interface TimeSpan {
  startMs: number;
  durationMs: number;
}

/**
 * 시각(ms)이 붙은 표본을 intervalMs 칸 length개에 나눠 담는다.
 * 한 칸에 표본이 여럿이면 merge로 합치고(없으면 나중 것), 빈 칸은 carry면 앞 칸 값을, 아니면 empty를 넣는다.
 */
export function toGrid<T>(times: number[], values: T[], intervalMs: number, length: number, opts: { empty: T; carry?: boolean; merge?: (a: T, b: T) => T }): T[] {
  const out: T[] = new Array(Math.max(0, length)).fill(opts.empty);
  const filled: boolean[] = new Array(out.length).fill(false);
  for (let i = 0; i < times.length && i < values.length; i++) {
    const at = Math.floor(times[i] / intervalMs);
    if (!Number.isFinite(at) || at < 0 || at >= out.length) continue;
    out[at] = filled[at] && opts.merge ? opts.merge(out[at], values[i]) : values[i];
    filled[at] = true;
  }
  if (opts.carry) {
    let seen = false;
    for (let i = 0; i < out.length; i++) {
      if (filled[i]) seen = true;
      else if (seen) out[i] = out[i - 1];
    }
  }
  return out;
}

/**
 * 목소리 감지 모델의 프레임 시각. 프레임은 오디오 시계로 일정한 간격(frameMs)마다 나오지만, 화면 스레드가 바쁘면 알림이 늦게 몰려 온다.
 * 늦게 올 수는 있어도 일찍 올 수는 없으니, k번째 프레임 = 시작 + k * frameMs에서 "시작"을 알림 시각이 가리키는 가장 이른 값으로 잡는다.
 * 돌려주는 값은 각 프레임의 가운데 시각.
 */
export function vadFrameTimes(arrivals: number[], frameMs: number): number[] {
  if (!arrivals.length) return [];
  let anchor = Infinity;
  for (let k = 0; k < arrivals.length; k++) anchor = Math.min(anchor, arrivals[k] - (k + 1) * frameMs);
  return arrivals.map((_, k) => anchor + k * frameMs + frameMs / 2);
}

/** 칸마다 가장 큰 말소리 확률(없으면 -1)에 문턱 두 개(켜기 on, 끄기 off)를 걸어 말하는 중인지 정한다. -1 칸은 null */
export function voicedFromProbs(probs: number[], on: number, off: number): (boolean | null)[] {
  let speaking = false;
  return probs.map((p) => {
    if (p < 0) return null;
    speaking = speaking ? p > off : p >= on;
    return speaking;
  });
}

/** 처음으로 minBins칸 넘게 이어서 말한 칸의 시작 시각(ms). 없으면 -1. 짧은 딸깍 소리를 첫마디로 치지 않는다 */
export function speechOnsetMs(voiced: boolean[], intervalMs: number, minBins = 2): number {
  let run = 0;
  for (let i = 0; i < voiced.length; i++) {
    run = voiced[i] ? run + 1 : 0;
    if (run >= minBins) return (i - run + 1) * intervalMs;
  }
  return -1;
}

/**
 * 답변 길이를 마지막으로 소리가 난 때(또는 받아쓰기의 마지막 단어 끝) + tailMs까지로 자른다.
 * 다 말하고 멈춤 버튼을 누르기까지 기다린 시간이 말속도와 답변 길이에 들어가지 않게 한다. 소리가 없었으면 그대로 둔다
 */
export function clipSpeechEnd(durationMs: number, ends: number[], tailMs = 300): number {
  const last = ends.filter((e) => Number.isFinite(e) && e > 0).reduce((a, b) => Math.max(a, b), -1);
  if (last <= 0) return durationMs;
  return Math.max(0, Math.min(durationMs, Math.round(last + tailMs)));
}

/** 핸즈프리 자동 멈춤: 목소리가 한 번이라도 들렸고(speechStartMs ≥ 0), 그 뒤로 waitMs 넘게 조용하면 true. 받아쓰기가 없어도 된다 */
export function shouldAutoStop(u: { speechStartMs: number; silentMs: number }, waitMs: number): boolean {
  return u.speechStartMs >= 0 && u.silentMs >= waitMs;
}

/** 소리 크기가 바뀌어도 같게 나오도록, 크기 합을 1로 맞춘 두 스펙트럼 사이에서 커진 칸만 더한다 (0~1) */
export function spectralFlux(prev: Float32Array | number[] | null, cur: Float32Array | number[]): number | null {
  if (!prev || prev.length !== cur.length) return null;
  let sp = 0;
  let sc = 0;
  for (let i = 0; i < cur.length; i++) {
    sp += prev[i];
    sc += cur[i];
  }
  if (sp <= 0 || sc <= 0) return null;
  let flux = 0;
  for (let i = 0; i < cur.length; i++) flux += Math.max(0, cur[i] / sc - prev[i] / sp);
  return flux;
}

export interface FilledPauseFrames {
  intervalMs: number;
  pitches: (number | null)[];
  voiced: boolean[];
  /** 칸마다 스펙트럼 변화량. 잴 수 없던 칸은 null */
  flux: (number | null)[];
}

export interface FilledPauseOptions {
  minMs?: number;
  maxMs?: number;
  /** 높이가 퍼진 정도(반음, 표준편차)가 이 아래여야 한다 */
  maxSpreadSt?: number;
  /** 구간의 평균 변화량이 말한 칸 전체 가운데값의 이 배 아래여야 한다 */
  fluxRatio?: number;
}

const semitone = (hz: number) => 12 * Math.log2(hz / 100);
const std = (xs: number[]) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
};

/**
 * "음~", "어~"처럼 소리는 나는데 높이와 입 모양이 그대로인 머뭇거림을 소리만으로 찾는다.
 * 말하는 중이고 높이가 잡히는 칸이 minMs(300ms) 넘게 이어지면서, 높이가 반음 반 안에서만 움직이고
 * 스펙트럼 변화가 이 답변의 보통 말소리보다 확실히 작은 구간만 센다.
 * 길게 끄는 말끝도 비슷해 보여서 문턱은 일부러 빡빡하게 둔다 (놓치는 쪽이 잘못 세는 쪽보다 낫다).
 * 말한 칸이 1초도 안 되면 비교할 기준이 없어 세지 않는다.
 */
export function detectFilledPauses(f: FilledPauseFrames, opts: FilledPauseOptions = {}): TimeSpan[] {
  const minBins = Math.max(2, Math.ceil((opts.minMs ?? 300) / f.intervalMs));
  const maxBins = Math.floor((opts.maxMs ?? 2500) / f.intervalMs);
  const maxSpread = opts.maxSpreadSt ?? 0.5;
  const ratio = opts.fluxRatio ?? 0.5;
  const n = Math.min(f.pitches.length, f.voiced.length, f.flux.length);
  const ok = (i: number) => f.voiced[i] && f.pitches[i] != null && f.pitches[i]! > 0;
  const speechFlux: number[] = [];
  for (let i = 0; i < n; i++) if (ok(i) && f.flux[i] != null) speechFlux.push(f.flux[i]!);
  if (speechFlux.length < Math.ceil(1000 / f.intervalMs)) return [];
  const median = [...speechFlux].sort((a, b) => a - b)[Math.floor(speechFlux.length / 2)];
  if (!(median > 0)) return [];

  const out: TimeSpan[] = [];
  let i = 0;
  while (i < n) {
    if (!ok(i)) {
      i++;
      continue;
    }
    // i에서 시작해 높이가 고르게 이어지는 데까지 늘린다
    const st: number[] = [semitone(f.pitches[i]!)];
    let j = i + 1;
    while (j < n && ok(j)) {
      const next = semitone(f.pitches[j]!);
      if (Math.abs(next - st[0]) > maxSpread * 2 || std([...st, next]) >= maxSpread) break;
      st.push(next);
      j++;
    }
    const len = j - i;
    if (len >= minBins && len <= maxBins) {
      // 첫 칸은 앞 소리에서 넘어오며 변화가 커서 뺀다
      const fl = f.flux.slice(i + 1, j).filter((x): x is number => x != null);
      const mean = fl.length ? fl.reduce((a, b) => a + b, 0) / fl.length : Infinity;
      if (fl.length >= minBins - 1 && mean < median * ratio) {
        out.push({ startMs: i * f.intervalMs, durationMs: len * f.intervalMs });
        i = j;
        continue;
      }
    }
    i++;
  }
  return out;
}

/** 받아쓰기 서버에 넘길 낱말 (회사 이름, 기술 이름 등). 쉼표를 빼고 겹친 것을 지워 30개까지, 헤더에 넣을 수 있게 URL 인코딩한다 */
export function encodeKeyterms(terms: readonly string[] | undefined, max = 30): string {
  if (!terms?.length) return '';
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of terms) {
    const clean = t.replace(/[,\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out.length ? encodeURIComponent(out.join(',')) : '';
}

/**
 * 서버가 준 단어 시각을 ms로 맞춘다. startMs/endMs가 있으면 그대로, unit이 'ms'면 그대로,
 * 아무 표시가 없으면 예전 서버처럼 초로 본다 (단, 값이 답변 길이로 말이 안 될 만큼 크면 ms로 본다)
 */
export function wordTimesMs(words: { start?: number | null; end?: number | null; startMs?: number; endMs?: number }[], unit?: string): { startMs: number; endMs: number }[] {
  const maxEnd = words.reduce((a, w) => Math.max(a, Number(w.end ?? 0)), 0);
  // 한 번 녹음은 길어야 몇 분이라 초로 900을 넘을 일은 없다
  const ms = unit === 'ms' || (unit !== 's' && maxEnd > 900);
  return words.map((w) => {
    if (typeof w.startMs === 'number' && typeof w.endMs === 'number') return { startMs: Math.round(w.startMs), endMs: Math.round(w.endMs) };
    const k = ms ? 1 : 1000;
    return { startMs: Math.round(Number(w.start ?? 0) * k), endMs: Math.round(Number(w.end ?? w.start ?? 0) * k) };
  });
}
