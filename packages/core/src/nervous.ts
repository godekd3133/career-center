import { deliveryCounts, fillersCount } from './speech.ts';
import type { AnswerRecord, InterviewSession } from './types.ts';
import { voiceClean, type VoiceData } from './voiceData.ts';

/**
 * 긴장 신호: 내 평소 답과 견줘 이번 답에서 말이 빨라졌는지, 군말이 늘었는지, 목소리가 떨리거나 높아졌는지.
 * 마이크와 사람마다 절대값이 달라서, 숫자는 같은 사람의 다른 답(평소)과만 견준다. 점수에는 넣지 않는다.
 */

/** 평소로 삼는 답 수 (최근 것부터) */
const BASELINE_MAX = 20;
/** 평소 값을 말할 만큼 모인 답 수 */
const BASELINE_MIN = 3;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const round1 = (x: number) => Math.round(x * 10) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;

const spoken = (a: AnswerRecord) => deliveryCounts(a) && !a.metrics.driving;
const sameLang = (a: AnswerRecord, b: AnswerRecord) => (a.metrics.lang ?? 'ko') === (b.metrics.lang ?? 'ko');

/**
 * 이 답과 견줄 평소 답: 이번 연습보다 먼저 한 연습의 말 답(최근 것부터)과, 이번 연습의 다른 질문 첫 답.
 * 같은 말(한국어, 영어)로 한 답만, 운전 중 답은 뺀다.
 */
export function answerBaseline(sessions: InterviewSession[], session: InterviewSession, answer: AnswerRecord): AnswerRecord[] {
  const firsts = (s: InterviewSession) => s.answers.filter((a, i) => s.answers.findIndex((b) => b.questionId === a.questionId) === i);
  const here = firsts(session).filter((a) => a.questionId !== answer.questionId);
  const before = sessions
    .filter((s) => s.id !== session.id && s.createdAt < session.createdAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap((s) => [...firsts(s)].reverse());
  return [...here, ...before].filter((a) => spoken(a) && sameLang(a, answer)).slice(0, BASELINE_MAX);
}

/** 이전 연습의 목소리 데이터만 (회차 비교용). 최근 것부터 */
export function pastVoices(sessions: InterviewSession[], session: InterviewSession): VoiceData[] {
  return sessions
    .filter((s) => s.id !== session.id && s.createdAt < session.createdAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap((s) => s.answers.filter((a) => spoken(a)).map((a) => a.metrics.voice))
    .filter((v): v is VoiceData => !!v)
    .slice(0, BASELINE_MAX);
}

export interface TremorTrend {
  /** 지난 연습 답들의 떨림(jitter, %) 가운데 값과 이번 답의 값 */
  before: number;
  now: number;
  /** 견준 지난 답 수 */
  count: number;
  /** 줄었으면 down, 늘었으면 up, 비슷하면 same */
  change: 'down' | 'up' | 'same';
}

/** 떨림이 줄었다(늘었다)고 말할 만큼의 차이: 비율과 차이(%p)를 함께 넘어야 한다 */
const TREND_DOWN_RATIO = 0.8;
const TREND_UP_RATIO = 1.25;
const TREND_MIN_DIFF = 0.3;

/**
 * 이번 답의 떨림을 지난 연습 답들과 견준다. 같은 사람의 답끼리라 마이크 차이가 덜 섞인다.
 * 이번 답이나 지난 답이 시끄러웠으면 빼고, 지난 답이 BASELINE_MIN보다 적으면 null
 */
export function tremorTrend(v: VoiceData | undefined, past: VoiceData[]): TremorTrend | null {
  if (!v?.tremor || !voiceClean(v)) return null;
  const xs = past.filter((p) => p.tremor && voiceClean(p)).map((p) => p.tremor!.jitterPct);
  if (xs.length < BASELINE_MIN) return null;
  const before = round2(median(xs));
  const now = v.tremor.jitterPct;
  const diff = Math.abs(now - before);
  const change = before > 0 && now <= before * TREND_DOWN_RATIO && diff >= TREND_MIN_DIFF ? 'down' : now >= before * TREND_UP_RATIO && diff >= TREND_MIN_DIFF ? 'up' : 'same';
  return { before, now, count: xs.length, change };
}

export type NervousKind = 'fast' | 'filler' | 'shaky' | 'high';

export interface NervousSignal {
  kind: NervousKind;
  /** 칩에 쓰는 짧은 이름 */
  label: string;
  /** 칩을 눌러 보면 나오는 숫자 */
  detail: string;
}

/** 말이 빨라졌다고 보는 비율과 차이 (한국어 분당 음절, 영어 분당 단어) */
const FAST_RATIO = 1.15;
const FAST_DIFF_KO = 30;
const FAST_DIFF_EN = 15;
/** 군말이 늘었다고 보는 차이(분당)와 비율 */
const FILLER_DIFF = 2;
const FILLER_RATIO = 1.5;
/** 떨림(jitter)이 평소보다 커졌다고 보는 비율과 차이(%p) */
const SHAKY_RATIO = 1.3;
const SHAKY_DIFF = 0.3;
/** 목소리가 평소보다 높아졌다고 보는 차이(반음)와, 답 안에서 뒤로 갈수록 높아졌다고 보는 차이 */
const HIGH_ST = 1.5;
const DRIFT_UP_ST = 2;
/** 긴장했다고 말하려면 신호가 이만큼 겹쳐야 한다 (하나만으로는 말하지 않는다) */
export const NERVOUS_MIN_SIGNALS = 2;

/**
 * 이번 답에서 보인 긴장 신호. baseline은 answerBaseline으로 모은 평소 답이다.
 * 평소 값이 모자라면 답 안에서 볼 수 있는 것(말속도가 빠름, 끝에서 떨림, 뒤로 갈수록 높아짐)만 본다
 */
export function nervousSignals(a: AnswerRecord, baseline: AnswerRecord[]): NervousSignal[] {
  if (!spoken(a)) return [];
  const m = a.metrics;
  const out: NervousSignal[] = [];
  const en = m.lang === 'en';

  // 말속도
  const rateOf = (x: AnswerRecord) => (en ? x.metrics.wordsPerMin ?? 0 : x.metrics.syllablesPerMin);
  const rate = rateOf(a);
  const rates = baseline.map(rateOf).filter((r) => r > 0);
  const unit = en ? '분당 단어' : '분당 음절';
  if (rates.length >= BASELINE_MIN) {
    const base = median(rates);
    if (rate >= base * FAST_RATIO && rate - base >= (en ? FAST_DIFF_EN : FAST_DIFF_KO)) out.push({ kind: 'fast', label: '말이 빨라짐', detail: `${unit} 평소 ${Math.round(base)}, 이번 ${Math.round(rate)}` });
  } else if (m.paceStatus === 'fast') out.push({ kind: 'fast', label: '말이 빠름', detail: `${unit} ${Math.round(rate)}` });

  // 군말: 말한 그대로 받아 적은 답끼리만
  if (fillersCount(a)) {
    const fs = baseline.filter(fillersCount).map((x) => x.metrics.fillerPerMin);
    if (fs.length >= BASELINE_MIN) {
      const base = median(fs);
      if (m.fillerPerMin - base >= FILLER_DIFF && m.fillerPerMin >= base * FILLER_RATIO) out.push({ kind: 'filler', label: '군말이 늘어남', detail: `1분에 평소 ${round1(base)}번, 이번 ${round1(m.fillerPerMin)}번` });
    }
  }

  // 떨림과 높이: 조용히 녹음한 답끼리만
  const v = m.voice;
  if (v && voiceClean(v)) {
    const voices = baseline.map((x) => x.metrics.voice).filter((x): x is VoiceData => !!x && voiceClean(x));
    const t = v.tremor;
    if (t) {
      const js = voices.filter((x) => x.tremor).map((x) => x.tremor!.jitterPct);
      const base = js.length >= BASELINE_MIN ? median(js) : null;
      const aboveUsual = base !== null && t.jitterPct >= base * SHAKY_RATIO && t.jitterPct - base >= SHAKY_DIFF;
      if (aboveUsual) out.push({ kind: 'shaky', label: '목소리 떨림', detail: `떨림 평소 ${round2(base!)}%, 이번 ${t.jitterPct}%` });
      else if (t.roseLate) out.push({ kind: 'shaky', label: '목소리 떨림', detail: `떨림 처음 ${t.earlyJitterPct ?? '-'}%, 끝 ${t.lateJitterPct ?? '-'}%` });
      else if (t.spikes?.length) out.push({ kind: 'shaky', label: '목소리 떨림', detail: `떨린 곳 ${t.spikes.length}군데` });
    }
    const p = v.pitch;
    if (p) {
      const hz = voices.filter((x) => x.pitch).map((x) => x.pitch!.medianHz);
      const up = hz.length >= BASELINE_MIN ? 12 * Math.log2(p.medianHz / median(hz)) : 0;
      if (up >= HIGH_ST) out.push({ kind: 'high', label: '목소리가 높아짐', detail: `목소리 높이 평소 ${median(hz)}Hz, 이번 ${p.medianHz}Hz` });
      else if (p.driftSt >= DRIFT_UP_ST) out.push({ kind: 'high', label: '목소리가 높아짐', detail: `뒤로 갈수록 ${p.driftSt}반음 높아짐` });
    }
  }
  return out;
}

/** 긴장했다고 한 줄로 말할 만큼 신호가 겹쳤는지 */
export const looksNervous = (signals: NervousSignal[]) => signals.length >= NERVOUS_MIN_SIGNALS;
