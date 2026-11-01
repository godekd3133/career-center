import { detectPauses, type PauseSpan, type TimedSegment } from '@cc/core';

/**
 * 음성 답변 녹음기.
 * - 음성 인식: 브라우저 Web Speech API(ko-KR). 최종 결과와 중간 결과를 모두 보관한다.
 *   (최종 결과에서 "음", "어" 같은 필러가 지워지는 경우가 많아 중간 결과의 가장 긴 버전을 rawTranscript로 쓴다)
 * - 침묵 감지: Web Audio로 100ms마다 음량(RMS)을 기록, 초반 배경소음 기준으로 침묵 구간을 계산한다.
 * - 오디오 자체는 저장하지 않는다.
 */

interface SRAlternative { transcript: string }
interface SRResult { isFinal: boolean; 0: SRAlternative; length: number }
interface SREvent { resultIndex: number; results: { length: number; [i: number]: SRResult } }
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SREvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function getRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null;
}

export const speechRecognitionSupported = () => !!getRecognitionCtor();

export interface RecorderUpdate {
  transcript: string;
  interim: string;
  elapsedMs: number;
  level: number;
  silentMs: number;
}

export interface RecorderResult {
  transcript: string;
  rawTranscript: string;
  segments: TimedSegment[];
  pauses: PauseSpan[];
  durationMs: number;
  levels: number[];
  /** 소리가 처음과 마지막으로 난 때 (말이 없었으면 둘 다 -1). 다 말한 뒤 멈추기까지 걸린 시간을 빼고 재는 데 쓴다 */
  speechStartMs: number;
  speechEndMs: number;
  audio: Blob | null;
}

const SAMPLE_MS = 100;
/** 한 번 녹음하는 동안 음성 인식을 다시 시작하는 최대 횟수 */
const MAX_RESTARTS = 30;
/** 이 오류 뒤에는 다시 시작해도 같은 오류가 나므로 멈춘다 */
const FATAL_RECOGNITION: Record<string, string> = {
  'not-allowed': '음성 인식 권한이 꺼져 있어요. 브라우저 설정에서 마이크를 허용해 주세요.',
  'service-not-allowed': '음성 인식을 쓸 수 없어요. iPhone이면 설정에서 받아쓰기를 켜 주세요.',
  network: '인터넷이 끊겨서 음성 인식을 멈췄어요. 연결을 확인하고 다시 답해 주세요.',
  'audio-capture': '마이크 소리가 들어오지 않아 음성 인식을 멈췄어요. 마이크 연결을 확인해 주세요.',
};

/** 마이크를 켜지 못한 이유를 사용자에게 보여 줄 말로 바꾼다 */
export function micErrorMessage(err: unknown): string {
  const name = (err as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return '마이크 권한이 꺼져 있어요. 주소창 옆 설정에서 마이크를 허용하고 다시 눌러 주세요.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return '마이크를 찾지 못했어요. 이어폰이나 마이크를 연결하고 다시 눌러 주세요.';
  if (name === 'NotReadableError') return '다른 앱이 마이크를 쓰고 있어요. 통화나 녹음 앱을 끄고 다시 눌러 주세요.';
  if (name === 'NoMediaDevices') return '이 브라우저에서는 마이크를 쓸 수 없어요. 글로 답해 주세요.';
  return '마이크를 켜지 못했어요. 잠시 후 다시 눌러 주세요.';
}

function named(name: string, message = name): Error {
  const e = new Error(message);
  e.name = name;
  return e;
}

export class AnswerRecorder {
  private recognition: SpeechRecognitionLike | null = null;
  private stream: MediaStream | null = null;
  private media: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private audioCtx: AudioContext | null = null;
  private timer: number | null = null;
  private startedAt = 0;
  private levels: number[] = [];
  private finals: { text: string; raw: string; startMs: number; endMs: number }[] = [];
  private currentInterim = '';
  private longestInterim = '';
  private interimStartMs = -1;
  private stopped = false;
  private lastSoundAt = 0;
  private noiseFloor = 0.01;

  constructor(private onUpdate: (u: RecorderUpdate) => void, private onError: (msg: string) => void) {}

  /** 실패하면 켠 것을 모두 끄고 다시 던진다. 오류 문구는 micErrorMessage로 만든다 */
  async start(): Promise<void> {
    try {
      await this.open();
    } catch (err) {
      this.cancel();
      throw err;
    }
  }

  private async open(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw named('NoMediaDevices');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    // 권한을 묻는 동안 화면을 떠났으면 여기서 멈춘다
    if (this.stopped) throw named('AbortError', '녹음을 멈췄어요.');
    // 받아쓰기 모델로 보낼 녹음 (분석 후 바로 버린다)
    if (typeof MediaRecorder !== 'undefined') {
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
      this.media = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
      this.media.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
      this.media.start(1000);
    }
    this.audioCtx = new AudioContext();
    // iOS Safari는 사용자 동작 밖에서 만든 AudioContext를 멈춘 채로 시작할 수 있다
    await this.audioCtx.resume().catch(() => undefined);
    if (this.stopped) throw named('AbortError', '녹음을 멈췄어요.');
    const src = this.audioCtx.createMediaStreamSource(this.stream);
    const analyser = this.audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    src.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    this.startedAt = performance.now();
    this.lastSoundAt = this.startedAt;

    this.timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      this.levels.push(rms);
      // 처음 0.6초로 배경소음 추정
      if (this.levels.length === 6) this.noiseFloor = Math.max(0.006, (this.levels.reduce((a, b) => a + b, 0) / 6) * 1.8);
      const now = performance.now();
      if (rms > this.threshold()) this.lastSoundAt = now;
      this.emit(rms);
    }, SAMPLE_MS);

    const Ctor = getRecognitionCtor();
    if (Ctor) {
      const rec = new Ctor();
      rec.lang = 'ko-KR';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (e) => this.handleResult(e);
      let restarts = 0;
      let fatal = false;
      rec.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        fatal = e.error in FATAL_RECOGNITION;
        // 녹음과 침묵 측정은 계속한다. 받아쓰기는 서버 모델이 있으면 그쪽 결과를 쓴다
        this.onError(FATAL_RECOGNITION[e.error] ?? '음성 인식이 잠깐 멈췄어요. 계속 말하면 다시 받아 적어요.');
      };
      // 브라우저가 일정 시간 뒤 인식을 끊으면 다시 시작 (치명적 오류 뒤나 상한을 넘으면 멈춘다)
      rec.onend = () => {
        if (this.stopped || fatal || restarts >= MAX_RESTARTS) return;
        restarts += 1;
        try {
          rec.start();
        } catch {
          /* 이미 시작됨 */
        }
      };
      rec.start();
      this.recognition = rec;
    }
  }

  private threshold() {
    return this.noiseFloor;
  }

  private elapsed() {
    return performance.now() - this.startedAt;
  }

  private handleResult(e: SREvent) {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      const text = r[0].transcript.trim();
      if (r.isFinal) {
        const endMs = this.elapsed();
        const startMs = this.interimStartMs >= 0 ? this.interimStartMs : Math.max(0, endMs - 1500);
        const raw = this.longestInterim.length > text.length ? this.longestInterim : text;
        if (text) this.finals.push({ text, raw, startMs, endMs });
        this.longestInterim = '';
        this.interimStartMs = -1;
      } else {
        interim += `${text} `;
      }
    }
    interim = interim.trim();
    if (interim) {
      if (this.interimStartMs < 0) this.interimStartMs = this.elapsed();
      if (interim.length > this.longestInterim.length) this.longestInterim = interim;
    }
    this.currentInterim = interim;
    this.emit(this.levels[this.levels.length - 1] ?? 0);
  }

  private emit(level: number) {
    this.onUpdate({
      transcript: this.finals.map((f) => f.text).join(' '),
      interim: this.currentInterim,
      elapsedMs: this.elapsed(),
      level,
      silentMs: performance.now() - this.lastSoundAt,
    });
  }

  async stop(): Promise<RecorderResult> {
    this.stopped = true;
    const durationMs = this.elapsed();
    if (this.timer) window.clearInterval(this.timer);
    if (this.recognition) {
      // 마지막 결과가 확정될 시간을 잠깐 준다
      await new Promise<void>((resolve) => {
        const rec = this.recognition!;
        const done = () => resolve();
        rec.onend = done;
        try {
          rec.stop();
        } catch {
          done();
        }
        window.setTimeout(done, 1200);
      });
    }
    const audio = await new Promise<Blob | null>((resolve) => {
      const m = this.media;
      if (!m || m.state === 'inactive') return resolve(this.chunks.length ? new Blob(this.chunks, { type: this.chunks[0].type }) : null);
      m.onstop = () => resolve(this.chunks.length ? new Blob(this.chunks, { type: m.mimeType }) : null);
      m.stop();
    });
    this.stream?.getTracks().forEach((t) => t.stop());
    await this.audioCtx?.close().catch(() => undefined);

    // 확정되지 못한 중간 결과도 답변에 포함
    if (this.currentInterim) {
      this.finals.push({ text: this.currentInterim, raw: this.longestInterim || this.currentInterim, startMs: Math.max(0, this.interimStartMs), endMs: durationMs });
    }
    // 처음 0.6초에 바로 말하기 시작했으면 배경소음을 너무 높게 잡는다. 녹음 전체에서 조용한 쪽(하위 10%)으로 다시 잡는다
    if (this.levels.length >= 20) {
      const sorted = [...this.levels].sort((a, b) => a - b);
      const quiet = sorted[Math.floor(sorted.length * 0.1)] * 2.2;
      this.noiseFloor = Math.max(0.006, Math.min(this.noiseFloor, quiet));
    }
    const pauses = detectPauses(this.levels, SAMPLE_MS, this.threshold());
    const loud = (l: number) => l > this.threshold() * 1.5;
    const firstLoud = this.levels.findIndex(loud);
    const lastLoud = this.levels.length - 1 - [...this.levels].reverse().findIndex(loud);
    // 녹음 시작 직후부터 말하기 전까지의 침묵은 startMs=0 구간으로 표시
    const firstSound = this.levels.findIndex((l) => l > this.threshold());
    if (firstSound > 0 && (pauses[0]?.startMs ?? 1) !== 0) pauses.unshift({ startMs: 0, durationMs: firstSound * SAMPLE_MS });

    return {
      transcript: this.finals.map((f) => f.text).join(' '),
      rawTranscript: this.finals.map((f) => f.raw).join(' '),
      segments: this.finals.map((f) => ({ text: f.text, startMs: Math.round(f.startMs), endMs: Math.round(f.endMs) })),
      pauses,
      durationMs: Math.round(durationMs),
      levels: this.levels,
      speechStartMs: firstLoud >= 0 ? firstLoud * SAMPLE_MS : -1,
      speechEndMs: firstLoud >= 0 ? (lastLoud + 1) * SAMPLE_MS : -1,
      audio,
    };
  }

  cancel() {
    this.stopped = true;
    if (this.timer) window.clearInterval(this.timer);
    try {
      if (this.media && this.media.state !== 'inactive') this.media.stop();
    } catch {
      /* noop */
    }
    try {
      this.recognition?.abort();
    } catch {
      /* noop */
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.audioCtx?.close().catch(() => undefined);
  }
}

export { speak, stopSpeaking } from './voice.ts';
