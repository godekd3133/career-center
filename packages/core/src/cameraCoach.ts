import type { CameraData } from './cameraData.ts';

/**
 * 카메라 데이터(cameraData.ts)를 믿고 말해 줄지와, AI 코치에 넘길 숫자 고르기.
 * 앱 첫 화면 묶음(api.ts)에서도 쓰여서 작은 파일로 따로 둔다. 얼굴 분석 계산은 카메라를 켤 때만 받는 묶음에 남는다.
 */

/** 얼굴이 잰 시간의 이만큼 넘게 잡혀야 다른 값을 믿는다 */
const TRUST_FACE = 0.5;

/** 안내를 말할 만큼 믿을 수 있는지: 보정을 했고 얼굴이 충분히 잡혔다. AI 코치에 넘길지도 이걸로 정한다 */
export function cameraTrusted(c: CameraData): boolean {
  return c.calibrated && c.cameraRatio !== null && c.faceSec >= c.measuredSec * TRUST_FACE;
}

/** AI 코치에 넘기는 값. 숫자 몇 개만 고르고 흐름(timeline)과 칸별 값은 넣지 않는다. 믿을 수 없으면 undefined */
export function cameraForCoach(c: CameraData | undefined): Omit<CameraData, 'v' | 'intervalMs' | 'frames' | 'timeline'> | undefined {
  if (!c || !cameraTrusted(c)) return undefined;
  const { v: _v, intervalMs: _i, frames: _f, timeline: _t, ...rest } = c;
  return rest;
}
