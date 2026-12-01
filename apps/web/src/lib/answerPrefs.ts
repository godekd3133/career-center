import { useSyncExternalStore } from 'react';
import { answerTimeModeOf, thinkSecOf, type AnswerTimeMode, type ThinkSec } from '@cc/core';

/**
 * 모의면접 답하기 설정. 몸 상태나 말하는 방식에 맞춘 것이라 이 기기에만 두고, 동기화와 백업에는 넣지 않는다.
 * 시간 계산은 packages/core/src/interviewTiming.ts
 */
export interface AnswerPrefs {
  /** 질문 듣기만 하기: 면접관이 읽는 동안과 답하는 동안 질문 글을 가린다 (기본 꺼짐) */
  listenOnly: boolean;
  /** 답 시간: 보통(1.5배), 넉넉히(2배), 끄기 */
  answerTime: AnswerTimeMode;
  /** 답 시간을 껐을 때도 말이 멈추면 저절로 넘어갈지 (핸즈프리) */
  keepSilenceStop: boolean;
  /** 답하기 전 생각할 시간을 둘지 */
  thinkFirst: boolean;
  thinkSec: ThinkSec;
  /** 말 막힘과 되풀이를 점수와 안내에서 빼기 */
  fluencyExempt: boolean;
}

const KEY = 'cc.answerPrefs';
// 생각할 시간 켜기는 예전부터 이 이름으로 저장해 왔다
const THINK_KEY = 'cc.thinkFirst';

export const DEFAULT_ANSWER_PREFS: AnswerPrefs = { listenOnly: false, answerTime: 'normal', keepSilenceStop: true, thinkFirst: false, thinkSec: 5, fluencyExempt: false };

function load(): AnswerPrefs {
  let raw: Partial<AnswerPrefs> = {};
  let thinkFirst = false;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
    thinkFirst = localStorage.getItem(THINK_KEY) === '1';
  } catch {
    /* 읽을 수 없으면 기본값 */
  }
  return {
    listenOnly: raw.listenOnly === true,
    answerTime: answerTimeModeOf(raw.answerTime),
    keepSilenceStop: raw.keepSilenceStop !== false,
    thinkFirst,
    thinkSec: thinkSecOf(raw.thinkSec),
    fluencyExempt: raw.fluencyExempt === true,
  };
}

let cached: AnswerPrefs | null = null;
const listeners = new Set<() => void>();

export function readAnswerPrefs(): AnswerPrefs {
  if (!cached) cached = load();
  return cached;
}

export function writeAnswerPrefs(patch: Partial<AnswerPrefs>): void {
  const next = { ...readAnswerPrefs(), ...patch };
  cached = next;
  try {
    const { thinkFirst, ...rest } = next;
    localStorage.setItem(KEY, JSON.stringify(rest));
    if (thinkFirst) localStorage.setItem(THINK_KEY, '1');
    else localStorage.removeItem(THINK_KEY);
  } catch {
    /* 저장할 수 없으면 이번만 */
  }
  listeners.forEach((fn) => fn());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function useAnswerPrefs(): [AnswerPrefs, (patch: Partial<AnswerPrefs>) => void] {
  const prefs = useSyncExternalStore(subscribe, readAnswerPrefs, readAnswerPrefs);
  return [prefs, writeAnswerPrefs];
}
