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
