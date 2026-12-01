import type { InterviewTarget } from './types.ts';

/**
 * 면접 형식마다 다른 시간 규칙. 면접 화면이 상수 대신 이 값을 쓴다 (다른 작업자도 여기서 꺼내 쓴다).
 * - 보통 면접: 생각할 시간 5초(켜고 끄기), 권장 시간이 지나면 알림과 정리 부탁, 1.5배에서 저절로 마침, 다시 답하기 있음
 * - AI 면접: 준비 시간 30초를 늘 화면에 세어 보이고, 답 시간이 끝나면 그 자리에서 끊는다. 마무리 알림과 다시 답하기, 꼬리질문이 없다
 */

export type InterviewFormatKey = NonNullable<InterviewTarget['format']>;

export interface InterviewTiming {
  /** 답하기 전 생각할(준비할) 시간(초) */
  thinkSec: number;
  /** 생각할 시간을 늘 갖는지. false면 사용자가 켰을 때만 */
  thinkAlways: boolean;
  /** 생각할 시간 이름 ("생각할 시간", "준비 시간") */
  thinkLabel: string;
  /** 권장 시간의 이 배수가 되면 답을 저절로 마친다. 1이면 답 시간이 끝나는 그 순간 */
  hardLimitRatio: number;
  /** 권장 시간이 지나면 화면 알림과 면접관의 정리 부탁을 하는지 */
  wrapUpWarning: boolean;
  /** 권장 시간이 지나고 이만큼 더 말하면 면접관이 정리를 부탁한다 */
  wrapUpAfterMs: number;
  /** 너무 짧은 답에 다시 답하기를 권하는지 */
  retry: boolean;
  /** 질문을 다시 들을 수 있는지 */
  replay: boolean;
  /** 질문을 읽은 뒤 준비 시간과 녹음이 저절로 이어지는지 (핸즈프리를 켜지 않아도) */
  autoFlow: boolean;
}

export const DEFAULT_TIMING: InterviewTiming = {
  thinkSec: 5,
  thinkAlways: false,
  thinkLabel: '생각할 시간',
  hardLimitRatio: 1.5,
  wrapUpWarning: true,
  wrapUpAfterMs: 15_000,
  retry: true,
  replay: true,
  autoFlow: false,
};

/** AI 면접 준비 시간(초) */
export const AI_PREP_SEC = 30;
/** AI 면접 답 시간 범위(초) */
export const AI_ANSWER_MIN_SEC = 60;
export const AI_ANSWER_MAX_SEC = 90;

const AI_TIMING: InterviewTiming = {
  thinkSec: AI_PREP_SEC,
  thinkAlways: true,
  thinkLabel: '준비 시간',
  hardLimitRatio: 1,
  wrapUpWarning: false,
  wrapUpAfterMs: 0,
  retry: false,
  replay: false,
  autoFlow: true,
};

/** 면접 형식의 시간 규칙 */
export function interviewTiming(format?: InterviewTarget['format']): InterviewTiming {
  return format === 'ai' ? AI_TIMING : DEFAULT_TIMING;
}

/** 이번 답에서 생각할 시간을 갖는지 (형식이 늘 갖거나, 사용자가 켰거나) */
export function wantsThinkTime(timing: InterviewTiming, userOn: boolean): boolean {
  return timing.thinkAlways || userOn;
}

/** 답을 저절로 마치는 시각(ms). 권장 시간 × 형식의 배수 */
export function hardLimitMs(timing: InterviewTiming, timeLimitSec: number): number {
  return Math.round(timeLimitSec * 1000 * timing.hardLimitRatio);
}

/** AI 면접 답 시간을 60~90초 안으로 맞춘다 */
export function aiAnswerSec(sec: number | undefined): number {
  const n = Number.isFinite(sec) && sec ? Math.round(sec) : AI_ANSWER_MIN_SEC;
  return Math.min(AI_ANSWER_MAX_SEC, Math.max(AI_ANSWER_MIN_SEC, n));
}

/**
 * 모의면접 답 시간과 생각할 시간 (접근성, WCAG 2.2.1 시간 조절).
 * 권장 시간이 지나도 말을 이어 가야 하는 사람이 있어서, 저절로 끝내는 시점을 늦추거나 끌 수 있게 한다.
 * 화면과 녹음기는 이 값만 받아 쓴다 (설정 저장은 웹 lib/answerPrefs.ts)
 */

/** 답 시간: 보통은 권장 시간의 1.5배, 넉넉히는 2배에서 저절로 끝낸다. 끄면 사용자가 끝낼 때까지 */
export type AnswerTimeMode = 'normal' | 'relaxed' | 'off';
export const ANSWER_TIME_MODES: AnswerTimeMode[] = ['normal', 'relaxed', 'off'];
export const ANSWER_TIME_RATIO: Record<Exclude<AnswerTimeMode, 'off'>, number> = { normal: 1.5, relaxed: 2 };
export const ANSWER_TIME_LABEL: Record<AnswerTimeMode, string> = { normal: '보통 (1.5배)', relaxed: '넉넉히 (2배)', off: '끄기' };

/** 답하기 전 생각할 시간 (초) */
export const THINK_SEC_OPTIONS = [5, 15, 30] as const;
export type ThinkSec = (typeof THINK_SEC_OPTIONS)[number];
export const DEFAULT_THINK_SEC: ThinkSec = 5;

/** 저장된 값이 깨졌거나 예전 값이면 보통으로 */
export function answerTimeModeOf(v: unknown): AnswerTimeMode {
  return ANSWER_TIME_MODES.includes(v as AnswerTimeMode) ? (v as AnswerTimeMode) : 'normal';
}

export function thinkSecOf(v: unknown): ThinkSec {
  return THINK_SEC_OPTIONS.includes(v as ThinkSec) ? (v as ThinkSec) : DEFAULT_THINK_SEC;
}

export interface AnswerCut {
  /** 이 시간이 되면 저절로 끝낸다 (ms). null이면 끝내지 않는다 */
  maxMs: number | null;
  /** 권장 시간의 몇 배에서 끝내는지. 끝내지 않으면 null */
  ratio: number | null;
  /** 형식이 정한 시간과 접근성 설정이 부딪혀 설정을 따랐을 때 알릴 한 줄 */
  note: string | null;
}

export interface AnswerCutInput {
  /** 이 질문의 권장 시간 (초) */
  limitSec: number;
  mode: AnswerTimeMode;
  /**
   * 실제 면접처럼 정확히 끊는 형식(AI 면접 형식)인지. 이때는 연습이라도 권장 시간에서 끊는다.
   * 다만 접근성 설정에서 답 시간을 껐으면 그 설정을 따르고 한 줄 알린다
   */
  strict?: boolean;
  /** 정확히 끊는 형식이 정한 시간 (초). 없으면 권장 시간 */
  strictSec?: number;
}

export const STRICT_OVERRIDE_NOTE = '답 시간을 꺼 두셔서 이 형식에서도 시간이 지나도 끊지 않아요.';

/** 답을 저절로 끝낼 시점 */
export function answerCut({ limitSec, mode, strict, strictSec }: AnswerCutInput): AnswerCut {
  const limitMs = Math.max(1, limitSec) * 1000;
  if (strict) {
    if (mode === 'off') return { maxMs: null, ratio: null, note: STRICT_OVERRIDE_NOTE };
    const sec = strictSec && strictSec > 0 ? strictSec : limitSec;
    return { maxMs: Math.round(Math.max(1, sec) * 1000), ratio: Math.round((sec / Math.max(1, limitSec)) * 100) / 100, note: null };
  }
  if (mode === 'off') return { maxMs: null, ratio: null, note: null };
  const ratio = ANSWER_TIME_RATIO[mode];
  return { maxMs: Math.round(limitMs * ratio), ratio, note: null };
}

/** 저절로 끝냈을 때 알리는 말 */
export function cutToastBody(cut: AnswerCut): string {
  if (cut.ratio == null) return '';
  if (cut.ratio === 1) return '실제 면접처럼 권장 시간이 되면 끊어요';
  return `권장 시간의 ${cut.ratio}배가 지나면 저절로 다음으로 넘어가요. 설정에서 늘리거나 끌 수 있어요`;
}

/**
 * 말이 멈추면 저절로 끝내기(핸즈프리)를 쓸지. 답 시간을 껐을 때는 사용자가 고른 대로(keepSilenceStop),
 * 켜 둔 동안은 늘 쓴다
 */
export function silenceStopOn(mode: AnswerTimeMode, keepSilenceStop: boolean): boolean {
  return mode !== 'off' || keepSilenceStop;
}

/** 질문 듣기만 하기는 질문을 소리로 읽어 줄 때만 쓸 수 있다 */
export function listenOnlyAvailable(speakQuestions: boolean): boolean {
  return speakQuestions;
}

export const LISTEN_ONLY_BLOCKED = '질문 읽어주기가 꺼져 있으면 질문을 들을 수 없어서 쓸 수 없어요.';

/** 보고서에 짧게 남기는 다시 들은 횟수 */
export function replayLabel(replays: number | undefined): string | null {
  if (!replays || replays < 1) return null;
  return `질문을 ${replays}번 다시 들었어요`;
}
