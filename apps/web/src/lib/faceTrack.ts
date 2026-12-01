// 이 파일이 통째로 카메라를 켤 때만 불러오는 묶음(faceTrack)이라, MediaPipe도 그 묶음에 함께 들어간다
import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { analyzeCamera, cameraBaseline, faceSignals, headAngles, type CameraBaseline, type CameraData, type FaceFrame } from '@cc/core';

/**
 * 화상면접 연습: 카메라로 시선과 표정을 기기 안에서만 잰다.
 * - MediaPipe Face Landmarker(@mediapipe/tasks-vision, Apache-2.0)를 앱에 함께 실은 파일(/mediapipe/)로 돌린다. 바깥 주소에서 받지 않는다.
 * - 이 파일은 카메라를 켤 때만 동적으로 불러온다(첫 화면 묶음에 들어가지 않는다). 모델과 wasm도 그때 받고, sw.js가 저장해 둔다.
 * - 영상은 어디에도 저장하거나 보내지 않는다. 0.2초마다 머리 각도, 눈동자 방향, 웃음 정도만 꺼내 답이 끝나면 숫자 묶음(CameraData)으로 줄인다.
 */

/** vite.config.ts의 mediapipeAssets가 내는 자리. 패키지 버전이 바뀌면 같이 바꾼다 (apps/web/test/faceTrack.test.ts가 확인한다) */
export const MEDIAPIPE_DIR = '/mediapipe/0.10.35';
/** 프레임을 재는 간격 */
export const FRAME_MS = 200;
/** 시작할 때 카메라를 보게 하는 시간 */
export const CALIBRATE_MS = 3000;

export interface FaceLive {
  /** 지금 얼굴이 보이는지 */
  face: boolean;
  /** 보정을 하는 중이면 남은 초 */
  calibrating: number;
  /** 보정 결과: 아직 안 함(null), 됨(true), 못 함(false) */
  calibrated: boolean | null;
  /** 실제로 쓰는 계산 장치 */
  delegate: 'GPU' | 'CPU';
}

const makeLandmarker = (delegate: 'GPU' | 'CPU') => {
  const fileset = { wasmLoaderPath: `${MEDIAPIPE_DIR}/vision_wasm_internal.js`, wasmBinaryPath: `${MEDIAPIPE_DIR}/vision_wasm_internal.wasm` };
  return FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: `${MEDIAPIPE_DIR}/face_landmarker.task`, delegate },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  });
};

/** GPU로 만들어졌어도 실제 프레임에서 계속 실패하면(아이폰 웹뷰의 WebGL 제한 등) 이만큼 연달아 놓친 뒤 CPU로 바꾼다 (약 3초) */
const GPU_FAIL_LIMIT = 15;

async function createLandmarker(): Promise<{ landmarker: FaceLandmarker; delegate: 'GPU' | 'CPU' }> {
  // 휴대폰과 노트북 모두 GPU를 먼저 써 보고, 안 되면 CPU로
  try {
    return { landmarker: await makeLandmarker('GPU'), delegate: 'GPU' };
  } catch {
    return { landmarker: await makeLandmarker('CPU'), delegate: 'CPU' };
  }
}

const aborted = () => Object.assign(new Error('Aborted'), { name: 'AbortError' });

/**
 * 카메라를 켜고 얼굴을 재기 시작한다. 실패하면 켠 카메라를 끄고 오류를 던진다.
 * signal로 그만두면(화면이 사라짐) 카메라를 끄고 AbortError를 던진다. 그만둔 뒤에는 화면 요소(video)를 건드리지 않는다
 */
export async function startFaceTracker(video: HTMLVideoElement, onLive: (l: FaceLive) => void, signal?: AbortSignal): Promise<FaceTracker> {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('NoMediaDevices'), { name: 'NoMediaDevices' });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15, max: 30 } }, audio: false });
  try {
    if (signal?.aborted) throw aborted();
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play().catch(() => undefined);
    const { landmarker, delegate } = await createLandmarker();
    if (signal?.aborted) {
      landmarker.close();
      throw aborted();
    }
    return new FaceTracker(video, stream, landmarker, delegate, onLive);
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    if (video.srcObject === stream) video.srcObject = null;
    throw e;
  }
}

export class FaceTracker {
  private timer = 0;
  private lastTs = 0;
  private stopped = false;
  private calib: FaceFrame[] | null = null;
  private calibEnd = 0;
  private calibDone: ((b: CameraBaseline | null) => void) | null = null;
  private baseline: CameraBaseline | null = null;
  private calibrated: boolean | null = null;
  private answer: FaceFrame[] | null = null;
  private lastFace = false;
  private failures = 0;
  private switching = false;

  constructor(
    private video: HTMLVideoElement,
    private stream: MediaStream,
    private landmarker: FaceLandmarker,
    public delegate: 'GPU' | 'CPU',
    private onLive: (l: FaceLive) => void,
  ) {
    document.addEventListener('visibilitychange', this.onVisibility);
    this.schedule();
  }

  /** 탭이 가려지면 재지 않는다. 다시 보이면 이어서 잰다 */
  private onVisibility = () => {
    window.clearTimeout(this.timer);
    if (document.hidden) return;
    // 아이폰은 앱을 내렸다 오면 카메라 화면이 멈춰 있을 수 있어 다시 튼다
    if (this.video.paused) void this.video.play().catch(() => undefined);
    this.schedule();
  };

  /** GPU가 계속 실패하면 CPU 모델로 바꾼다. 그동안은 재지 않는다 */
  private async fallbackToCpu() {
    this.switching = true;
    try {
      const cpu = await makeLandmarker('CPU');
      if (this.stopped) return cpu.close();
      try {
        this.landmarker.close();
      } catch {
        /* 이미 닫힘 */
      }
      this.landmarker = cpu;
      this.delegate = 'CPU';
      this.failures = 0;
      this.emit();
    } catch {
      // CPU도 안 되면 그대로 둔다 (얼굴을 못 찾은 것으로 보인다)
    } finally {
      this.switching = false;
    }
  }

  private schedule() {
    if (this.stopped || document.hidden) return;
    this.timer = window.setTimeout(() => {
      this.tick();
      this.schedule();
    }, FRAME_MS);
  }

  private tick() {
    if (this.stopped || this.switching || document.hidden || this.video.readyState < 2 || !this.video.videoWidth) return;
    // 시각은 늘 앞으로만 가야 한다
    const ts = Math.max(performance.now(), this.lastTs + 1);
    this.lastTs = ts;
    let frame: FaceFrame = { face: false };
    try {
      const r = this.landmarker.detectForVideo(this.video, ts);
      if (r.faceLandmarks.length > 0) {
        const angles = headAngles(r.facialTransformationMatrixes?.[0]?.data ?? []);
        const scores: Record<string, number> = {};
        for (const c of r.faceBlendshapes?.[0]?.categories ?? []) scores[c.categoryName] = c.score;
        frame = angles ? { face: true, ...angles, ...faceSignals(scores) } : { face: false };
      }
    } catch {
      // 한 칸을 놓쳐도 다음 칸에서 이어 간다. GPU에서 연달아 놓치면 CPU로 바꾼다
      this.failures += 1;
      if (this.delegate === 'GPU' && this.failures >= GPU_FAIL_LIMIT) void this.fallbackToCpu();
      return;
    }
    this.failures = 0;
    this.answer?.push(frame);
    if (this.calib) {
      this.calib.push(frame);
      if (ts >= this.calibEnd) this.finishCalibration();
    }
    if (frame.face !== this.lastFace || this.calib) {
      this.lastFace = frame.face;
      this.emit();
    }
  }

  private emit() {
    const left = this.calib ? Math.max(1, Math.ceil((this.calibEnd - performance.now()) / 1000)) : 0;
    this.onLive({ face: this.lastFace, calibrating: left, calibrated: this.calibrated, delegate: this.delegate });
  }

  private finishCalibration() {
    const frames = this.calib ?? [];
    this.calib = null;
    this.baseline = cameraBaseline(frames);
    this.calibrated = !!this.baseline;
    this.calibDone?.(this.baseline);
    this.calibDone = null;
    this.emit();
  }

  /** 3초 동안 카메라를 보게 하고 그때의 값을 기준 자세로 삼는다. 얼굴이 잘 안 보였으면 null */
  calibrate(): Promise<CameraBaseline | null> {
    if (this.stopped) return Promise.resolve(null);
    this.calibDone?.(null);
    this.calib = [];
    this.calibEnd = performance.now() + CALIBRATE_MS;
    this.emit();
    return new Promise((resolve) => (this.calibDone = resolve));
  }

  /** 답을 시작할 때 부른다. 앞에 모은 칸은 버린다 */
  beginAnswer() {
    this.answer = [];
  }

  /** 답을 마칠 때 부른다. 3초도 재지 못했으면 undefined */
  endAnswer(): CameraData | undefined {
    const frames = this.answer;
    this.answer = null;
    if (!frames) return undefined;
    return analyzeCamera({ intervalMs: FRAME_MS, frames }, this.baseline);
  }

  /** 카메라 트랙과 모델을 모두 정리한다. 여러 번 불러도 된다 */
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    window.clearTimeout(this.timer);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.calibDone?.(null);
    this.calibDone = null;
    this.stream.getTracks().forEach((t) => t.stop());
    // 같은 화면 요소를 새 카메라가 이어 쓰고 있을 수 있다 (React가 다시 그리며 효과를 두 번 돌릴 때). 내 것일 때만 비운다
    if (this.video.srcObject === this.stream) this.video.srcObject = null;
    try {
      this.landmarker.close();
    } catch {
      /* 이미 닫힘 */
    }
  }
}

/** 카메라를 켜지 못한 까닭을 쉬운 말로 */
export function cameraErrorMessage(e: unknown): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return '카메라 권한이 꺼져 있어요. 주소창 옆 설정에서 카메라를 허용하면 다음 면접부터 쓸 수 있어요.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NoMediaDevices') return '이 기기에서 카메라를 찾지 못했어요.';
  if (name === 'NotReadableError') return '다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 켜 주세요.';
  return '카메라 분석을 시작하지 못했어요. 이번 면접은 카메라 없이 이어 갈게요.';
}
