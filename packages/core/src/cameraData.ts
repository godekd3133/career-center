/**
 * 카메라 데이터 (화상면접 연습). 기기 안의 얼굴 표지점 모델(MediaPipe Face Landmarker)이 0.2초마다 낸 값을 답 하나의 숫자 묶음으로 바꾼다.
 * - 영상은 저장하지도 보내지도 않는다. 칸마다 머리 각도, 눈동자 방향, 웃음 정도만 받아 이 숫자와 30칸으로 줄인 흐름을 답 기록(SpeechMetrics.camera)에 남긴다.
 * - 화면을 보는 곳과 카메라 렌즈의 자리가 달라서, 시작할 때 3초 동안 카메라를 보게 하고(보정) 그때의 값에서 얼마나 벗어났는지로 잰다.
 * - 점수에는 넣지 않는다. 결과 화면의 안내 한두 줄과 AI 코치의 참고값으로만 쓰고, 확신이 낮으면(보정 실패, 얼굴이 자주 빠짐) 말하지 않는다.
 * 목소리 데이터(voiceData.ts)와 같은 원칙이다.
 * 계산(여기)은 카메라를 켤 때만 받는 묶음에, 안내 문장(cameraNotes.ts)은 결과 화면 묶음에, 믿을지와 AI에 넘길 값(cameraCoach.ts)은 첫 화면 묶음에 들어가도록 파일을 나눈다.
 */

/** 0.2초 한 칸의 값. 얼굴이 잡히지 않은 칸은 face만 false */
export interface FaceFrame {
  face: boolean;
  /** 머리 좌우 각도(도). 부호는 방향만 다르고 크기로만 읽는다 */
  yaw?: number;
  /** 머리 위아래 각도(도). 고개를 숙이면 양수 */
  pitch?: number;
  /** 눈동자 좌우(-1~1)와 위아래(위가 양수, -1~1). 눈을 감은 칸은 비어 있다 */
  gazeX?: number;
  gazeY?: number;
  /** 웃음 정도(0~1). 입꼬리 올림(mouthSmile) 왼쪽 오른쪽의 평균 */
  smile?: number;
}

export interface CameraTrack {
  intervalMs: number;
  frames: FaceFrame[];
}

/** 카메라를 보고 있을 때의 값 (보정) */
export interface CameraBaseline {
  yaw: number;
  pitch: number;
  gazeX: number;
  gazeY: number;
}

export interface CameraData {
  /** 데이터 모양의 버전. 칸을 바꾸면 올린다 */
  v: 1;
  intervalMs: number;
  frames: number;
  /** 잰 시간(초). 탭이 가려진 동안은 재지 않아 답한 시간보다 짧을 수 있다 */
  measuredSec: number;
  /** 시작할 때 카메라를 보는 값을 맞췄는지. 못 맞췄으면 시선 값은 덜 믿는다 */
  calibrated: boolean;
  /** 얼굴이 잡힌 시간과 화면 밖으로 벗어난 시간(초) */
  faceSec: number;
  awaySec: number;
  /** 얼굴이 잡힌 동안 카메라를 본 비율(0~1). 얼굴이 3초 넘게 잡혔을 때만 */
  cameraRatio: number | null;
  /** 화면 아래(고개를 숙이거나 눈을 내림)를 본 비율, 옆을 본 비율(0~1) */
  lowRatio: number | null;
  sideRatio: number | null;
  /** 고개를 숙인 시간과 가장 길게 이어 숙인 시간(초) */
  headDownSec: number;
  longestHeadDownSec: number;
  /** 웃음 정도의 평균(0~1)과 표정 변화 폭(아래 10%와 위 10% 자리의 차이, 0~1) */
  smileMean: number | null;
  expressionRange: number | null;
  /** 답 전체를 같은 간격으로 나눈 흐름: 칸마다 카메라를 본 비율. 얼굴이 없던 칸은 null */
  timeline: { binMs: number; looking: (number | null)[] };
}

/** 카메라를 보고 있다고 칠 머리 각도(도)와 눈동자 차이 */
export const LOOK_HEAD_DEG = 12;
export const LOOK_GAZE = 0.3;
/** 고개를 숙였다고 칠 각도(도). 화면 아래를 봤다고 칠 머리 각도와 눈동자 차이 */
export const HEAD_DOWN_DEG = 15;
const LOW_HEAD_DEG = 10;
const LOW_GAZE = 0.25;
/** 눈을 감았다고 보는 깜빡임 정도. 이때는 눈동자 값을 쓰지 않는다 */
const BLINK = 0.5;
/** 잴 만큼 찍혔는지 (3초) */
const MIN_FRAMES = 15;
/** 보정이 되려면 얼굴이 잡힌 칸이 이만큼 있어야 하고, 이보다 크게 돌린 채면 보정으로 쓰지 않는다 */
const MIN_CALIB_FRAMES = 8;
const MAX_CALIB_DEG = 35;
export const CAMERA_TIMELINE_POINTS = 30;

const sortNum = (xs: number[]) => [...xs].sort((a, b) => a - b);
const at = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
const median = (xs: number[]) => at(sortNum(xs), 0.5);
const round1 = (x: number) => Math.round(x * 10) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;
const deg = (rad: number) => (rad * 180) / Math.PI;
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/**
 * 얼굴 변환 행렬(4x4, 열 우선)에서 머리 각도를 꺼낸다.
 * 얼굴 모델의 앞쪽(z축, 카메라를 향함)이 어디를 보는지로 잰다: 좌우는 x 쪽으로 돈 정도, 위아래는 y가 내려간 정도(고개를 숙이면 양수).
 */
export function headAngles(m: ArrayLike<number>): { yaw: number; pitch: number } | null {
  if (!m || m.length < 16) return null;
  // 열 우선: 셋째 열(8, 9, 10)이 얼굴 앞쪽 방향
  const fx = m[8];
  const fy = m[9];
  const fz = m[10];
  const len = Math.hypot(fx, fy, fz);
  if (!(len > 0)) return null;
  return { yaw: round1(deg(Math.atan2(fx, fz))), pitch: round1(deg(Math.asin(Math.max(-1, Math.min(1, -fy / len))))) };
}

/**
 * 표정 점수(blendshape)에서 눈동자 방향과 웃음 정도를 꺼낸다.
 * 왼쪽 눈의 바깥(Out)과 오른쪽 눈의 안쪽(In)은 같은 쪽이라 둘을 묶는다. 눈을 감은 칸은 눈동자 값을 비운다.
 */
export function faceSignals(scores: Record<string, number>): Pick<FaceFrame, 'gazeX' | 'gazeY' | 'smile'> {
  const s = (k: string) => (isNum(scores[k]) ? scores[k] : 0);
  const avg = (a: string, b: string) => (s(a) + s(b)) / 2;
  const out: Pick<FaceFrame, 'gazeX' | 'gazeY' | 'smile'> = { smile: round2(avg('mouthSmileLeft', 'mouthSmileRight')) };
  if (avg('eyeBlinkLeft', 'eyeBlinkRight') < BLINK) {
    out.gazeX = round2(avg('eyeLookOutLeft', 'eyeLookInRight') - avg('eyeLookInLeft', 'eyeLookOutRight'));
    out.gazeY = round2(avg('eyeLookUpLeft', 'eyeLookUpRight') - avg('eyeLookDownLeft', 'eyeLookDownRight'));
  }
  return out;
}

/** 보정 3초 동안 모은 칸에서 카메라를 볼 때의 값을 정한다. 얼굴이 잘 잡히지 않았거나 크게 돌아가 있었으면 null */
export function cameraBaseline(frames: FaceFrame[]): CameraBaseline | null {
  const faced = frames.filter((f) => f.face && isNum(f.yaw) && isNum(f.pitch));
  if (faced.length < MIN_CALIB_FRAMES || faced.length < frames.length * 0.6) return null;
  const yaw = median(faced.map((f) => f.yaw as number));
  const pitch = median(faced.map((f) => f.pitch as number));
  if (Math.abs(yaw) > MAX_CALIB_DEG || Math.abs(pitch) > MAX_CALIB_DEG) return null;
  const gx = faced.filter((f) => isNum(f.gazeX)).map((f) => f.gazeX as number);
  const gy = faced.filter((f) => isNum(f.gazeY)).map((f) => f.gazeY as number);
  return { yaw: round1(yaw), pitch: round1(pitch), gazeX: gx.length ? round2(median(gx)) : 0, gazeY: gy.length ? round2(median(gy)) : 0 };
}

/** 한 칸을 보정값과 견줘 어디를 봤는지 가른다 */
export function classifyFrame(f: FaceFrame, b: CameraBaseline): { looking: boolean; low: boolean; side: boolean; headDown: boolean } | null {
  if (!f.face || !isNum(f.yaw) || !isNum(f.pitch)) return null;
  const dYaw = f.yaw - b.yaw;
  const dPitch = f.pitch - b.pitch;
  const gaze = isNum(f.gazeX) && isNum(f.gazeY);
  const dGx = gaze ? (f.gazeX as number) - b.gazeX : 0;
  const dGy = gaze ? (f.gazeY as number) - b.gazeY : 0;
  const looking = Math.abs(dYaw) <= LOOK_HEAD_DEG && Math.abs(dPitch) <= LOOK_HEAD_DEG && Math.abs(dGx) <= LOOK_GAZE && Math.abs(dGy) <= LOOK_GAZE;
  const low = !looking && (dPitch >= LOW_HEAD_DEG || dGy <= -LOW_GAZE);
  return { looking, low, side: !looking && !low, headDown: dPitch >= HEAD_DOWN_DEG };
}

/**
 * 답 하나 동안 모은 칸을 카메라 데이터로 바꾼다. 3초도 재지 못했으면 undefined.
 * 보정값이 없으면 정면(0)을 카메라로 치고 calibrated를 false로 둔다.
 */
export function analyzeCamera(track: CameraTrack, baseline: CameraBaseline | null): CameraData | undefined {
  const { intervalMs, frames } = track;
  const n = frames.length;
  if (!(intervalMs > 0) || n < MIN_FRAMES) return undefined;
  const b = baseline ?? { yaw: 0, pitch: 0, gazeX: 0, gazeY: 0 };
  const sec = (k: number) => round1((k * intervalMs) / 1000);

  const kinds = frames.map((f) => classifyFrame(f, b));
  const faced = kinds.filter((k) => k !== null);
  const enough = faced.length >= MIN_FRAMES;
  const ratio = (pick: (k: NonNullable<(typeof kinds)[number]>) => boolean) => (enough ? round2(faced.filter(pick).length / faced.length) : null);

  // 고개를 숙인 채 이어진 가장 긴 구간. 얼굴이 잠깐(한 칸) 빠진 곳은 끊지 않는다
  let longest = 0;
  let run = 0;
  let gap = 0;
  for (const k of kinds) {
    if (k?.headDown) {
      run += 1 + gap;
      gap = 0;
    } else if (k === null && run > 0 && gap < 1) gap += 1;
    else {
      run = 0;
      gap = 0;
    }
    longest = Math.max(longest, run);
  }

  const smiles = frames.filter((f) => f.face && isNum(f.smile)).map((f) => f.smile as number);
  const smileSorted = sortNum(smiles);

  const bins = Math.min(CAMERA_TIMELINE_POINTS, n);
  const looking: (number | null)[] = [];
  for (let i = 0; i < bins; i++) {
    const part = kinds.slice(Math.floor((i * n) / bins), Math.floor(((i + 1) * n) / bins)).filter((k) => k !== null);
    looking.push(part.length ? round2(part.filter((k) => k.looking).length / part.length) : null);
  }

  return {
    v: 1,
    intervalMs,
    frames: n,
    measuredSec: sec(n),
    calibrated: !!baseline,
    faceSec: sec(faced.length),
    awaySec: sec(n - faced.length),
    cameraRatio: ratio((k) => k.looking),
    lowRatio: ratio((k) => k.low),
    sideRatio: ratio((k) => k.side),
    headDownSec: sec(faced.filter((k) => k.headDown).length),
    longestHeadDownSec: sec(longest),
    smileMean: smiles.length >= MIN_FRAMES ? round2(smiles.reduce((a, x) => a + x, 0) / smiles.length) : null,
    expressionRange: smiles.length >= MIN_FRAMES ? round2(at(smileSorted, 0.9) - at(smileSorted, 0.1)) : null,
    timeline: { binMs: Math.round((n * intervalMs) / bins), looking },
  };
}
