import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Video, X } from 'lucide-react';
import type { CameraData } from '@cc/core';
import type { FaceLive, FaceTracker } from '../lib/faceTrack.ts';
import '../cameraPractice.css';

/**
 * 화상면접 연습: 면접장 앞에서 "카메라도 켜기"를 고르면, 면접 중 내 얼굴을 작게 비추고 시선과 표정을 기기 안에서만 잰다.
 * 재는 일은 lib/faceTrack.ts가 하고, 이 파일은 고르기와 미리보기만 맡는다. faceTrack.ts와 MediaPipe는 카메라를 켤 때만 불러온다.
 */

const KEY = 'cc.cameraPractice';

/** 카메라도 켜고 연습할지 (다음 면접에도 이어 간다). 체험판에는 얼굴 모델을 싣지 않아 늘 꺼짐 */
export function cameraPracticeOn(): boolean {
  if (import.meta.env.VITE_CC_DEMO) return false;
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

function setCameraPractice(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* 저장하지 못하면 이번만 */
  }
}

/** 면접장 앞에서 고르는 칸. 말로 답할 때만 보여 준다 */
export function CameraToggle() {
  const [on, setOn] = useState(cameraPracticeOn);
  if (import.meta.env.VITE_CC_DEMO) return null;
  return (
    <label className="toggle cam-toggle">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          setOn(e.target.checked);
          setCameraPractice(e.target.checked);
        }}
      />
      <span className="toggle-text">
        카메라도 켜기 (화상면접 연습)
        <span className="muted small">카메라를 본 시간과 표정 변화를 재 드려요. 영상은 저장하거나 보내지 않고, 이 기기에서 숫자만 남겨요.</span>
      </span>
    </label>
  );
}

export interface CameraHandle {
  /** 답 녹음을 시작할 때 */
  beginAnswer: () => void;
  /** 답을 마칠 때. 카메라가 꺼져 있거나 3초도 재지 못했으면 undefined */
  endAnswer: () => CameraData | undefined;
}

type Status = { kind: 'loading' } | { kind: 'on'; live: FaceLive } | { kind: 'error'; message: string } | { kind: 'closed' };

/**
 * 면접 중 오른쪽 위에 작게 비추는 내 얼굴(좌우 반전). 켜면 먼저 3초 동안 카메라를 보게 해서 기준 자세를 맞춘다.
 * 화면에서 사라지면(면접을 마치거나 글로 바꾸면) 카메라와 모델을 정리한다. 고르지 않았으면 아무것도 그리지 않는다.
 */
export const CameraPreview = forwardRef<CameraHandle>(function CameraPreview(_props, ref) {
  const [enabled] = useState(cameraPracticeOn);
  const video = useRef<HTMLVideoElement>(null);
  const tracker = useRef<FaceTracker | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'loading' });

  useImperativeHandle(ref, () => ({
    beginAnswer: () => tracker.current?.beginAnswer(),
    endAnswer: () => tracker.current?.endAnswer(),
  }));

  useEffect(() => {
    if (!enabled || !video.current) return;
    let alive = true;
    const el = video.current;
    // 화면이 사라지면(개발 중 React가 효과를 두 번 돌릴 때도) 켜던 카메라를 그만두게 해서, 늦게 켜진 카메라가 같은 화면 요소를 덮지 않게 한다
    const ctrl = new AbortController();
    void import('../lib/faceTrack.ts').then(async ({ startFaceTracker, cameraErrorMessage }) => {
      try {
        const t = await startFaceTracker(el, (live) => alive && setStatus({ kind: 'on', live }), ctrl.signal);
        if (!alive) return t.stop();
        tracker.current = t;
        void t.calibrate();
      } catch (e) {
        if (alive) setStatus({ kind: 'error', message: cameraErrorMessage(e) });
      }
    }).catch(() => alive && setStatus({ kind: 'error', message: '카메라 분석을 불러오지 못했어요. 이번 면접은 카메라 없이 이어 갈게요.' }));
    return () => {
      alive = false;
      ctrl.abort();
      tracker.current?.stop();
      tracker.current = null;
    };
  }, [enabled]);

  if (!enabled || status.kind === 'closed') return null;

  const close = () => {
    tracker.current?.stop();
    tracker.current = null;
    setStatus({ kind: 'closed' });
  };

  const live = status.kind === 'on' ? status.live : null;
  const caption =
    status.kind === 'loading'
      ? '카메라를 켜고 있어요'
      : status.kind === 'error'
        ? status.message
        : live!.calibrating
          ? `카메라 렌즈를 봐 주세요 ${live!.calibrating}`
          : !live!.face
            ? '얼굴이 보이지 않아요'
            : live!.calibrated === false
              ? '시선을 맞추지 못했어요'
              : '카메라를 켜고 연습하는 중이에요';

  return (
    <aside className={`cam-preview ${live?.calibrating ? 'is-calibrating' : ''} ${status.kind === 'error' ? 'is-error' : ''}`} aria-label="내 카메라 미리보기">
      <div className="cam-frame">
        {status.kind === 'error' ? <Video size={22} aria-hidden /> : <video ref={video} muted playsInline aria-hidden />}
        <button className="cam-close" onClick={close} aria-label="카메라 끄기">
          <X size={14} />
        </button>
      </div>
      <p className="cam-caption" role="status" aria-live="polite">
        {caption}
      </p>
      {live && !live.calibrating && live.calibrated === false && (
        <button className="btn btn--ghost btn--sm cam-again" onClick={() => void tracker.current?.calibrate()}>
          다시 맞추기
        </button>
      )}
    </aside>
  );
});
