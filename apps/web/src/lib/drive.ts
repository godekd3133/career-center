import { findDriveCommand, type DriveCommand } from '@cc/core';

/**
 * 차 안 핸즈프리 모의면접에서 화면 밖 일을 맡는다.
 * - 화면 꺼짐 막기: 앱(iOS)은 로컬 플러그인 DriveMode, 브라우저는 Wake Lock. 화면이 꺼지면 마이크와 음성이 멈춰서 꼭 필요하다
 * - 오디오 세션: 앱에서 차 블루투스로 듣고 말하게
 * - 오디오가 끊김: 전화나 시리로 끊기면 앱이 알려 준다
 * - 말 명령 듣기: 답을 녹음하지 않는 동안(꼬리질문 기다리기, 멈춤)에도 "다음 질문", "이어서 해"를 듣는다
 */

export interface Bridge {
  isNativePlatform?: () => boolean;
  nativePromise?: (plugin: string, method: string, options?: unknown) => Promise<unknown>;
  addListener?: (plugin: string, event: string, fn: (data: unknown) => void) => { remove: () => Promise<void> } | unknown;
}
export const bridge = (): Bridge | null => {
  const c = (window as unknown as { Capacitor?: Bridge }).Capacitor;
  return c?.isNativePlatform?.() && c.nativePromise ? c : null;
};

interface WakeLockSentinelLike {
  release(): Promise<void>;
  released?: boolean;
}
let lock: WakeLockSentinelLike | null = null;
let wanted = false;

async function requestWebLock() {
  const wl = (navigator as unknown as { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } }).wakeLock;
  if (!wl || lock) return;
  try {
    lock = await wl.request('screen');
    (lock as unknown as EventTarget).addEventListener?.('release', () => {
      lock = null;
    });
  } catch {
    lock = null;
  }
}

// 다른 앱에 다녀오면 브라우저가 잠금을 풀어서, 돌아왔을 때 다시 건다
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (wanted && document.visibilityState === 'visible') void requestWebLock();
  });
}

/** 화면이 저절로 꺼지지 않게 한다. 막을 수 있으면 true */
export async function keepScreenOn(on: boolean): Promise<boolean> {
  wanted = on;
  const b = bridge();
  if (b) {
    try {
      await b.nativePromise!('DriveMode', 'keepAwake', { on });
      return true;
    } catch {
      /* 예전 앱이면 아래 웹 방식으로 */
    }
  }
  if (on) {
    await requestWebLock();
    return !!lock;
  }
  const l = lock;
  lock = null;
  await l?.release().catch(() => undefined);
  return true;
}

/** 화면 꺼짐을 막을 수 있는 환경인지 (시작 화면 안내에 쓴다) */
export function canKeepScreenOn(): boolean {
  return !!bridge() || 'wakeLock' in navigator;
}

/** 앱이면 차 블루투스로 듣고 말하게 오디오 세션을 맞춘다. 브라우저에서는 할 일이 없다 */
export async function driveAudio(on: boolean): Promise<void> {
  const b = bridge();
  if (!b) return;
  await b.nativePromise!('DriveMode', 'audioSession', { on }).catch(() => undefined);
}

/** 전화, 시리, 블루투스 끊김으로 오디오가 끊기면 부른다. 되돌릴 함수를 준다 */
export function onAudioInterrupted(fn: () => void): () => void {
  const b = bridge();
  const handle = b?.addListener?.('DriveMode', 'interrupted', () => fn()) as { remove?: () => Promise<void> } | undefined;
  return () => void handle?.remove?.();
}

// ───────── 말 명령만 듣기 ─────────

interface SRAlternative { transcript: string }
interface SRResult { isFinal: boolean; 0: SRAlternative; length: number }
interface SREvent { resultIndex: number; results: { length: number; [i: number]: SRResult } }
interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SREvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

/**
 * 답을 녹음하지 않는 동안 말 명령만 듣는다. 들은 말이 명령 하나일 때만 부른다 (옆 사람 말, 라디오에 속지 않게).
 * 브라우저 받아쓰기를 쓸 수 없으면 아무것도 하지 않는다 (그때는 시간이 지나면 저절로 넘어간다)
 */
export class CommandListener {
  private rec: RecognitionLike | null = null;
  private stopped = false;
  private timer: number | null = null;

  constructor(private accept: DriveCommand[], private onCommand: (c: DriveCommand) => void, maxMs = 5 * 60_000) {
    const w = window as unknown as Record<string, unknown>;
    const Ctor = (w.SpeechRecognition ?? w.webkitSpeechRecognition) as (new () => RecognitionLike) | undefined;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = 'ko-KR';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (!r.isFinal) continue;
        const hit = findDriveCommand(r[0].transcript);
        if (hit.command && hit.onlyCommand && this.accept.includes(hit.command)) {
          this.stop();
          this.onCommand(hit.command);
          return;
        }
      }
    };
    rec.onerror = () => undefined;
    let restarts = 0;
    rec.onend = () => {
      if (this.stopped || restarts >= 60) return;
      restarts += 1;
      try {
        rec.start();
      } catch {
        /* 이미 시작됨 */
      }
    };
    try {
      rec.start();
      this.rec = rec;
    } catch {
      this.rec = null;
    }
    // 오래 멈춰 두면 마이크를 끈다 (거래처에 들어가서도 계속 듣지 않게)
    this.timer = window.setTimeout(() => this.stop(), maxMs);
  }

  stop() {
    this.stopped = true;
    if (this.timer) window.clearTimeout(this.timer);
    try {
      this.rec?.abort();
    } catch {
      /* noop */
    }
    this.rec = null;
  }
}
