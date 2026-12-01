import { detectPauses, type PauseSpan, type ProsodyTrack, type TimedSegment } from '@cc/core';
import { PitchDetector } from 'pitchy';
import { speechOnsetMs, spectralFlux, toGrid, vadFrameTimes, voicedFromProbs } from './speechTiming.ts';
import { loadMeyda, timbreOf, type Meyda, type TimbreFrame } from './timbre.ts';
import { startTremorTap, type TremorTap } from './tremor.ts';
import { startVoiceDetector, VAD_FRAME_MS, type VoiceDetector } from './vad.ts';
import { stopSpeaking } from './voice.ts';

/**
 * 음성 답변 녹음기.
 * - 음성 인식: 브라우저 Web Speech API(ko-KR). 최종 결과와 중간 결과를 모두 보관한다.
 *   (최종 결과에서 "음", "어" 같은 필러가 지워지는 경우가 많아 중간 결과의 가장 긴 버전을 rawTranscript로 쓴다)
 * - 침묵 감지: 목소리 감지 모델(Silero VAD)로 100ms마다 말하는 중인지 기록한다. 소음이 커도 사람 목소리만 말로 친다.
 *   모델이 준비되기 전이나 불러오지 못하면 음량(RMS)을 초반 배경소음과 비교해 판단한다.
 * - 목소리 높이: 같은 100ms마다 pitchy로 높이(Hz)를 잡아 말투(높낮이, 말끝 흐림) 분석에 넘긴다.
 * - 음색: 말하는 칸에서만 같은 100ms 표본으로 Meyda를 돌려 밝기, 숨소리 섞임을 잰다 (timbre.ts). Meyda는 녹음을 시작할 때 불러온다.
 * - 떨림: AudioWorklet으로 소리를 그대로 받아 20ms마다 주기 길이와 크기를 잰다 (tremor.ts). AudioWorklet이 없으면 건너뛴다.
 * - 시각: 표본마다 AudioContext 시계로 시각을 찍고, 목소리 감지는 프레임 번호로 시각을 잡는다. 화면이 뒤로 가 타이머가 늦게 돌아도
 *   끊김과 첫마디 시간이 밀리지 않는다 (100ms 칸에 다시 담는 계산은 speechTiming.ts).
 * - 녹음기는 오디오를 저장하지 않는다. 다시 듣기로 남기려면 부르는 쪽이 result.audio를 answerAudio.ts에 넘긴다.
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
  /**
   * 목소리가 처음 들린 때(녹음 시작부터 ms). 아직 안 들렸으면 -1.
   * 핸즈프리 자동 멈춤은 받아쓰기 글 대신 이것과 silentMs로 정한다 (shouldAutoStop). 브라우저 받아쓰기가 없어도 된다
   */
  speechStartMs: number;
}

export interface RecorderOptions {
  /** 이 길이(ms)가 되면 스스로 멈추고 onLimit에 결과를 넘긴다 */
  maxMs?: number;
  onLimit?: (result: Promise<RecorderResult>) => void;
  /** 이 길이(ms)가 되면 한 번 부른다 (예: 끝나기 30초 전 안내) */
  warnAtMs?: number;
  onWarn?: (elapsedMs: number) => void;
  /** 목소리가 처음 들렸을 때 한 번 부른다 (목소리 감지 모델이 준비된 뒤에만. 음량으로는 부르지 않는다) */
  onSpeechStart?: (atMs: number) => void;
  /** 켜면 목소리가 들리는 순간 질문 읽기를 멈춘다(stopSpeaking). 말을 끊고 들어와 답하기 */
  bargeIn?: boolean;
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
  /** prosody와 같은 칸. 스펙트럼 변화량(머뭇거림 소리 찾기에 쓴다). 잴 수 없던 칸은 null */
  flux?: (number | null)[];
  audio: Blob | null;
}

const SAMPLE_MS = 100;
/** 목소리 감지 프레임이 이만큼(약 0.2초) 이어져야 말하기 시작으로 친다 */
const ONSET_FRAMES = Math.ceil(200 / VAD_FRAME_MS);
/** 스펙트럼 변화량은 표본 사이가 이보다 벌어지면 (타이머가 늦게 돌았으면) 재지 않는다 */
const FLUX_MAX_GAP_MS = 160;
/** 스펙트럼 변화량을 볼 주파수 범위 (말소리 대역) */
const FLUX_LOW_HZ = 100;
const FLUX_HIGH_HZ = 4000;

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
  /** 표본마다: 녹음 시작부터의 시각(오디오 시계, ms)과 음량(levels), 높이, 스펙트럼 변화량 */
  private sampleTimes: number[] = [];
  private pitches: (number | null)[] = [];
  private fluxes: (number | null)[] = [];
  /** 표본마다 음색 (말하지 않았거나 Meyda가 아직 없으면 null) */
  private timbres: (TimbreFrame | null)[] = [];
  private meyda: Meyda | null = null;
  private tremor: TremorTap | null = null;
  /** 목소리 감지 프레임마다: 알림이 온 시각(오디오 시계, ms)과 말소리 확률 */
  private vadArrivals: number[] = [];
  private vadProbs: number[] = [];
  /** 지금 말하는 중인지 (화면 표시와 자동 멈춤용. 결과는 stop에서 프레임 시각으로 다시 계산한다) */
  private liveSpeaking = false;
  private liveRun = 0;
  private liveRunStart = 0;
  private loudRun = 0;
  private speechStartMs = -1;
  private clockStart = 0;
  private warned = false;
  private stopping: Promise<RecorderResult> | null = null;
  /** 받아쓰기 언어. 영어로 답하기 연습이면 'en' (start 전에 정한다) */
  language: 'ko' | 'en' = 'ko';

  /** onInterrupt: 전화나 다른 앱이 마이크를 가져가 녹음이 끊기면 부른다 */
  constructor(
    private onUpdate: (u: RecorderUpdate) => void,
    private onError: (msg: string) => void,
    private onInterrupt?: () => void,
    private opts: RecorderOptions = {},
  ) {}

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
    // - echoCancellation: 질문을 스피커로 읽는 동안에도 녹음하므로(말 끊고 들어오기) 켠다
    // - autoGainControl: 끈다. 켜 두면 조용할 때 소리를 키우고 말할 때 줄여서, 음량으로 재는 말끝 흐림과 침묵 판정이 흔들린다
    // - noiseSuppression: 시끄러운 곳(카페, 차 안)에서 목소리 감지가 버티게 켜 둔다. 다만 작게 끄는 "음~"이나 말끝을 깎을 수 있어
    //   머뭇거림 소리 찾기는 문턱을 빡빡하게 잡았다 (speechTiming.ts)
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } });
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
    const spec = new Float32Array(analyser.frequencyBinCount);
    const binHz = sampleRate / analyser.fftSize;
    const lo = Math.max(1, Math.floor(FLUX_LOW_HZ / binHz));
    const hi = Math.min(spec.length, Math.ceil(FLUX_HIGH_HZ / binHz));
    // 음색 분석(Meyda)은 여기서 처음 받는다. 오는 동안의 칸은 음색 없이 둔다
    void loadMeyda().then((m) => {
      if (!this.stopped) this.meyda = m;
    });
    let prevMag: Float32Array | null = null;
    let prevAt = -Infinity;
    this.startedAt = performance.now();
    this.clockStart = this.audioCtx.currentTime;
    this.lastSoundAt = this.startedAt;
    // 떨림 재기. 켜는 동안에도 녹음은 이어 간다
    void startTremorTap(this.audioCtx, src, this.clockStart).then((t) => {
      if (this.stopped) t?.stop();
      else this.tremor = t;
    });

    // 화면용 100ms 간격. 표본마다 오디오 시계로 시각을 찍어서, 타이머가 늦게 돌아도 계산은 제자리에 놓인다
    this.timer = window.setInterval(() => {
      const at = this.clock();
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      this.levels.push(rms);
      this.sampleTimes.push(at);
      // 처음 0.6초로 배경소음 추정
      if (this.levels.length === 6) this.noiseFloor = Math.max(0.006, (this.levels.reduce((a, b) => a + b, 0) / 6) * 1.8);
      const [hz, clarity] = pitch.findPitch(buf, sampleRate);
      this.pitches.push(clarity >= PITCH_CLARITY && hz >= PITCH_MIN_HZ && hz <= PITCH_MAX_HZ ? Math.round(hz) : null);
      analyser.getFloatFrequencyData(spec);
      const mag = new Float32Array(Math.max(0, hi - lo));
      for (let i = lo; i < hi; i++) mag[i - lo] = Number.isFinite(spec[i]) ? 10 ** (spec[i] / 20) : 0;
      this.fluxes.push(at - prevAt <= FLUX_MAX_GAP_MS ? spectralFlux(prevMag, mag) : null);
      prevMag = mag;
      prevAt = at;
      // 음색은 말하는 칸에서만 잰다 (조용한 칸의 평탄도는 잡음이라 섞이면 숨소리로 잘못 읽힌다)
      const talking = this.vadReady ? this.liveSpeaking : rms > this.threshold();
      this.timbres.push(talking && this.meyda ? timbreOf(this.meyda, buf, sampleRate) : null);
      // 목소리 감지 모델이 준비되기 전에는 음량으로 판단한다 (준비된 뒤에는 모델 알림에서 바로 갱신한다)
      if (!this.vadReady) {
        if (rms > this.threshold()) this.lastSoundAt = performance.now();
        this.loudRun = rms > this.threshold() * 1.5 ? this.loudRun + 1 : 0;
        if (this.loudRun >= 2 && this.speechStartMs < 0) this.speechStartMs = Math.max(0, Math.round(this.elapsed() - SAMPLE_MS * 2));
      }
      this.checkLimits();
      this.emit(rms);
    }, SAMPLE_MS);

    // 모델을 받는 동안에도 녹음은 바로 시작한다. 준비되면 그때부터 목소리로 잰다
    void startVoiceDetector(this.stream, this.audioCtx, (p) => {
      if (this.stopped) return;
      this.vadReady = true;
      this.onVadFrame(p);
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

  /** 녹음 시작부터 오디오 시계로 잰 시간(ms). 오디오가 멈춰 있으면(iOS 전화 등) 벽시계로 잰다 */
  private clock() {
    const ctx = this.audioCtx;
    if (ctx && ctx.state === 'running') return (ctx.currentTime - this.clockStart) * 1000;
    return this.elapsed();
  }

  /** 목소리 감지 프레임 하나(약 32ms)를 받는다. 화면 타이머가 아니라 오디오 처리 쪽에서 와서, 늦게 몰려 와도 빠지는 프레임이 없다 */
  private onVadFrame(p: number) {
    this.vadArrivals.push(this.clock());
    this.vadProbs.push(p);
    this.liveSpeaking = this.liveSpeaking ? p > VAD_OFF : p >= VAD_ON;
    if (!this.liveSpeaking) {
      this.liveRun = 0;
      return;
    }
    this.lastSoundAt = performance.now();
    if (this.liveRun === 0) this.liveRunStart = this.elapsed();
    this.liveRun += 1;
    if (this.liveRun === ONSET_FRAMES && this.speechStartMs < 0) {
      this.speechStartMs = Math.max(0, Math.round(this.liveRunStart - VAD_FRAME_MS));
      if (this.opts.bargeIn) stopSpeaking();
      this.opts.onSpeechStart?.(this.speechStartMs);
    }
  }

  private checkLimits() {
    const ms = this.elapsed();
    if (this.opts.warnAtMs && !this.warned && ms >= this.opts.warnAtMs) {
      this.warned = true;
      this.opts.onWarn?.(ms);
    }
    if (this.opts.maxMs && ms >= this.opts.maxMs && !this.stopping) this.opts.onLimit?.(this.stop());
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
      speechStartMs: this.speechStartMs,
    });
  }

  /** 여러 번 불러도 된다 (maxMs로 스스로 멈췄어도 같은 결과를 돌려준다) */
  stop(): Promise<RecorderResult> {
    return (this.stopping ??= this.finish());
  }

  private async finish(): Promise<RecorderResult> {
    this.stopped = true;
    const durationMs = this.elapsed();
    const clockMs = this.clock();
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
    const cycles = this.tremor?.frames() ?? [];
    this.tremor?.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    await this.audioCtx?.close().catch(() => undefined);

    // 확정되지 못한 중간 결과도 답변에 포함
    if (this.currentInterim) {
      this.finals.push({ text: this.currentInterim, raw: this.longestInterim || this.currentInterim, startMs: Math.max(0, this.interimStartMs), endMs: durationMs });
    }
    // 표본마다 찍은 시각으로 100ms 칸에 다시 담는다 (타이머가 늦게 돈 칸은 음량만 앞 값을 이어 쓰고, 높이와 변화량은 비워 둔다)
    const bins = Math.max(1, Math.ceil(Math.max(durationMs, clockMs) / SAMPLE_MS));
    const levels = toGrid(this.sampleTimes, this.levels, SAMPLE_MS, bins, { empty: 0, carry: true, merge: Math.max });
    const pitches = toGrid<number | null>(this.sampleTimes, this.pitches, SAMPLE_MS, bins, { empty: null });
    const flux = toGrid<number | null>(this.sampleTimes, this.fluxes, SAMPLE_MS, bins, { empty: null });
    const probs = toGrid(vadFrameTimes(this.vadArrivals, VAD_FRAME_MS), this.vadProbs, SAMPLE_MS, bins, { empty: -1, merge: Math.max });
    const voiced = voicedFromProbs(probs, VAD_ON, VAD_OFF);
    const timbreCol = (pick: (t: TimbreFrame) => number) =>
      toGrid<number | null>(this.sampleTimes, this.timbres.map((t) => (t ? pick(t) : null)), SAMPLE_MS, bins, { empty: null });

    // 처음 0.6초에 바로 말하기 시작했으면 배경소음을 너무 높게 잡는다. 녹음 전체에서 조용한 쪽(하위 10%)으로 다시 잡는다
    if (this.levels.length >= 20) {
      const sorted = [...this.levels].sort((a, b) => a - b);
      const quiet = sorted[Math.floor(sorted.length * 0.1)] * 2.2;
      this.noiseFloor = Math.max(0.006, Math.min(this.noiseFloor, quiet));
    }
    // 목소리 감지 결과가 있는 구간은 그것을, 없는 구간(모델 준비 전)은 음량을 쓴다
    const speech = levels.map((l, i) => voiced[i] ?? l > this.threshold());
    const sure = levels.map((l, i) => voiced[i] ?? l > this.threshold() * 1.5);
    const pauses = detectPauses(speech.map(Number), SAMPLE_MS, 0.5);
    // 음색은 마지막에 말한 칸으로 다시 거른다. 한 칸도 못 쟀으면 (Meyda를 불러오지 못함) 칸을 붙이지 않는다
    const onlySpoken = (xs: (number | null)[]) => xs.map((x, i) => (speech[i] ? x : null));
    const timbre = this.timbres.some(Boolean)
      ? {
          centroidHz: onlySpoken(timbreCol((t) => t.centroidHz)),
          flatness: onlySpoken(timbreCol((t) => t.flatness)),
          zcr: onlySpoken(timbreCol((t) => t.zcr)),
          loudness: onlySpoken(timbreCol((t) => t.loudness)),
        }
      : undefined;
    // 첫마디는 0.2초 넘게 이어진 소리부터 (딸깍 소리 하나는 치지 않는다). 그런 구간이 없으면 한 칸짜리라도 쓴다
    const onset = speechOnsetMs(sure, SAMPLE_MS);
    const firstLoud = onset >= 0 ? onset / SAMPLE_MS : sure.indexOf(true);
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
      levels,
      speechStartMs: firstLoud >= 0 ? firstLoud * SAMPLE_MS : -1,
      speechEndMs: firstLoud >= 0 ? (lastLoud + 1) * SAMPLE_MS : -1,
      prosody: { intervalMs: SAMPLE_MS, levels, pitches, voiced: speech, ...(timbre ? { timbre } : {}), ...(cycles.length ? { cycles } : {}) },
      flux,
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
    this.tremor?.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.audioCtx?.close().catch(() => undefined);
  }
}

export { speak, stopSpeaking, unlockAudio } from './voice.ts';
export { shouldAutoStop } from './speechTiming.ts';
