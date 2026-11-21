import type { SpeechMetrics } from './speech.ts';

/**
 * 답 길이와 자를 곳: 권장 시간을 넘겨 길게 말한 답에서 "없어도 되는 부분"을 AI가 답에서 그대로 인용해 짚는다.
 * 어디를 자를지는 AI가 정하고, 여기서는 짚을 답인지와 자르면 몇 초 줄어드는지 같은 셀 수 있는 것만 한다.
 * 인용이 실제 답에 있는지는 서버 postprocess.ts cleanCuts가 확인한다
 */

/** 한 답에서 짚는 자를 곳 수 */
export const CUT_MAX = 3;

/** 자를 곳을 짚을 답인지: 말로 답했고, 받아 적혔고, 권장 시간을 넘겼다 */
export function needsCut(a: { typed?: boolean; metrics: Pick<SpeechMetrics, 'timeStatus'> & { measured?: boolean } }): boolean {
  return !a.typed && a.metrics.measured !== false && a.metrics.timeStatus === 'over';
}

const squash = (s: string) => (s ?? '').replace(/[\s.,!?…~"'“”‘’]/g, '');

/** 잘라 낼 부분만큼 줄어드는 시간(초). 받아 적은 글자 수 비율로 어림한다 */
export function cutSavedSec(transcript: string, quotes: string[], durationSec: number): number {
  const total = squash(transcript).length;
  if (!total || !(durationSec > 0)) return 0;
  const cut = quotes.reduce((n, q) => n + squash(q).length, 0);
  return Math.round((Math.min(cut, total) / total) * durationSec);
}
