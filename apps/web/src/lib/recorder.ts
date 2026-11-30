import { detectPauses, type PauseSpan, type ProsodyTrack, type TimedSegment } from '@cc/core';
import { PitchDetector } from 'pitchy';
import { startVoiceDetector, type VoiceDetector } from './vad.ts';

/**
 * 음성 답변 녹음기.
 * - 음성 인식: 브라우저 Web Speech API(ko-KR). 최종 결과와 중간 결과를 모두 보관한다.
 *   (최종 결과에서 "음", "어" 같은 필러가 지워지는 경우가 많아 중간 결과의 가장 긴 버전을 rawTranscript로 쓴다)
 * - 침묵 감지: 목소리 감지 모델(Silero VAD)로 100ms마다 말하는 중인지 기록한다. 소음이 커도 사람 목소리만 말로 친다.
 *   모델이 준비되기 전이나 불러오지 못하면 음량(RMS)을 초반 배경소음과 비교해 판단한다.
 * - 목소리 높이: 같은 100ms마다 pitchy로 높이(Hz)를 잡아 말투(높낮이, 말끝 흐림) 분석에 넘긴다.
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
  /** 목소리 감지 모델로 재는 중인지 (아니면 음량 기준) */
  vad: boolean;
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
  prosody: ProsodyTrack;
  audio: Blob | null;
}

const SAMPLE_MS = 100;

/** 핸즈프리에서 말이 멈춘 뒤 답변을 끝내기까지 기다리는 시간. 음량으로만 재면 숨소리, 소음에 흔들려 넉넉히 둔다 */
export const handsFreeWaitMs = (vad: boolean) => (vad ? 3000 : 5000);
/**
 * 말소리 확률이 이 값을 넘으면 말하기 시작, 말하는 중에는 VAD_OFF 아래로 내려가야 멈춘 것으로 본다.
 * vad-web 0.0.31의 기본값(0.3, 0.25)보다 일부러 높게 둔 Silero 원래 권장값이다. 낮추면 숨소리와 잡음도 말로 잡힌다.
 * 녹음기는 확률만 받아 직접 판정해서 라이브러리 값을 쓰지 않는다 (라이브러리는 녹음을 시작한 뒤에 따로 불러온다)
 */
const VAD_ON = 0.5;
const VAD_OFF = 0.35;
/** 사람 목소리 높이로 볼 범위와, 높이를 믿을 만한 선명도 */
const PITCH_MIN_HZ = 70;
const PITCH_MAX_HZ = 500;
const PITCH_CLARITY = 0.9;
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
  private vad: VoiceDetector | null = null;
  private vadReady = false;
  /** 이번 100ms 동안 나온 말소리 확률 중 가장 큰 값 */
  private tickProb = 0;
  private speaking = false;
  /** levels와 같은 간격. 목소리 감지 결과(모델이 준비되기 전은 null) */
  private voiced: (boolean | null)[] = [];
  private pitches: (number | null)[] = [];
  /** 받아쓰기 언어. 영어로 답하기 연습이면 'en' (start 전에 정한다) */
  language: 'ko' | 'en' = 'ko';

  /** onInterrupt: 전화나 다른 앱이 마이크를 가져가 녹음이 끊기면 부른다 */
  constructor(private onUpdate: (u: RecorderUpdate) => void, private onError: (msg: string) => void, private onInterrupt?: () => void) {}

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
    this.stream.getAudioTracks().forEach((t) => t.addEventListener('ended', () => !this.stopped && this.onInterrupt?.()));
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
    // iOS는 전화가 오면 오디오를 'interrupted'로 바꾼다
    this.audioCtx.addEventListener('statechange', () => {
      if (!this.stopped && (this.audioCtx?.state as string) === 'interrupted') this.onInterrupt?.();
    });
    const src = this.audioCtx.createMediaStreamSource(this.stream);
    const analyser = this.audioCtx.createAnalyser();
    // 낮은 목소리(70Hz)도 두 번 이상 떨림이 들어오게 2048칸(48kHz에서 약 43ms)으로 잡는다
    analyser.fftSize = 2048;
    src.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const pitch = PitchDetector.forFloat32Array(analyser.fftSize);
    const sampleRate = this.audioCtx.sampleRate;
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
      let voiced: boolean | null = null;
      if (this.vadReady) {
        this.speaking = this.speaking ? this.tickProb > VAD_OFF : this.tickProb >= VAD_ON;
        this.tickProb = 0;
        voiced = this.speaking;
      }
      this.voiced.push(voiced);
      const [hz, clarity] = pitch.findPitch(buf, sampleRate);
      this.pitches.push(clarity >= PITCH_CLARITY && hz >= PITCH_MIN_HZ && hz <= PITCH_MAX_HZ ? Math.round(hz) : null);
      if (voiced ?? rms > this.threshold()) this.lastSoundAt = performance.now();
      this.emit(rms);
    }, SAMPLE_MS);

    // 모델을 받는 동안에도 녹음은 바로 시작한다. 준비되면 그때부터 목소리로 잰다
    void startVoiceDetector(this.stream, this.audioCtx, (p) => {
      if (this.stopped) return;
      this.vadReady = true;
      this.tickProb = Math.max(this.tickProb, p);
    }).then((d) => {
      if (this.stopped) void d?.destroy();
      else this.vad = d;
    });

    const Ctor = getRecognitionCtor();
    if (Ctor) {
      const rec = new Ctor();
      rec.lang = this.language === 'en' ? 'en-US' : 'ko-KR';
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
      vad: this.vadReady,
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
    await this.vad?.destroy();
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
    // 목소리 감지 결과가 있는 구간은 그것을, 없는 구간(모델 준비 전)은 음량을 쓴다
    const speech = this.levels.map((l, i) => this.voiced[i] ?? l > this.threshold());
    const sure = this.levels.map((l, i) => this.voiced[i] ?? l > this.threshold() * 1.5);
    const pauses = detectPauses(speech.map(Number), SAMPLE_MS, 0.5);
    const firstLoud = sure.indexOf(true);
    const lastLoud = sure.lastIndexOf(true);
    // 녹음 시작 직후부터 말하기 전까지의 침묵은 startMs=0 구간으로 표시
    const firstSound = speech.indexOf(true);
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
      prosody: { intervalMs: SAMPLE_MS, levels: this.levels, pitches: this.pitches, voiced: speech },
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
    void this.vad?.destroy();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.audioCtx?.close().catch(() => undefined);
  }
}

export { speak, stopSpeaking } from './voice.ts';
