import { cycleTailSamples, measureCycles, type CycleFrame } from '@cc/core';
import { PitchDetector } from 'pitchy';

/**
 * 목소리 떨림 재기: 0.02초(20ms)마다 높이를 재고, 그 구간의 주기 길이와 크기를 잰다 (계산은 packages/core/src/voiceQuality.ts).
 * 화면 타이머(100ms)로는 떨림(1초에 4~8번)을 볼 수 없어서, 오디오 스레드(AudioWorklet)에서 소리를 그대로 받아 20ms씩 끊는다.
 * AudioWorklet이 없거나 켜지 못하면 아무것도 하지 않고, 녹음기는 지금처럼 100ms 높이만 잰다.
 */

/** 구간 간격(ms) */
export const TREMOR_HOP_MS = 20;
/** 높이를 믿을 만한 선명도와 범위. 녹음기의 100ms 높이와 같다 */
const CLARITY = 0.9;
const MIN_HZ = 70;
const MAX_HZ = 500;

const nextPow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(2, n)));

/**
 * 소리 조각을 받아 20ms 구간마다 CycleFrame을 만든다. 브라우저 없이도 돌아서 테스트에서 합성 소리를 넣어 볼 수 있다.
 * 구간 [0, hop)의 주기를 재려면 뒤로 cycleTailSamples만큼 더 필요해서, 결과는 그만큼(48kHz에서 약 0.05초) 늦게 나온다.
 */
export class TremorMeter {
  readonly hop: number;
  private readonly pitchWin: number;
  private readonly need: number;
  private readonly buf: Float32Array;
  private readonly pitch: PitchDetector<Float32Array>;
  private filled = 0;
  /** buf[0]이 녹음 시작부터 몇 번째 표본인지 */
  private offset = 0;
  private started = false;
  readonly frames: CycleFrame[] = [];

  /** startMs: 첫 조각의 첫 표본이 녹음 시작부터 몇 ms인지 (오디오 시계) */
  constructor(
    private readonly sampleRate: number,
    private readonly startMs = 0,
  ) {
    this.hop = Math.round((sampleRate * TREMOR_HOP_MS) / 1000);
    // 70Hz 목소리도 두 번 넘게 떨림이 들어오게 (48kHz에서 2048)
    this.pitchWin = nextPow2(sampleRate * 0.04);
    this.need = Math.max(this.pitchWin, this.hop + cycleTailSamples(sampleRate));
    this.buf = new Float32Array(this.need + this.hop);
    this.pitch = PitchDetector.forFloat32Array(this.pitchWin);
  }

  /** atSample: 이 조각 첫 표본의 번호 (녹음 시작부터). 모르면 이어 붙인다. 빠진 표본이 있으면 쌓인 것을 버리고 새로 시작한다 */
  push(chunk: Float32Array, atSample?: number) {
    if (atSample !== undefined) {
      if (!this.started) this.offset = atSample;
      else if (atSample !== this.offset + this.filled) {
        this.offset = atSample;
        this.filled = 0;
      }
    }
    this.started = true;
    let i = 0;
    while (i < chunk.length) {
      const n = Math.min(chunk.length - i, this.buf.length - this.filled);
      this.buf.set(chunk.subarray(i, i + n), this.filled);
      this.filled += n;
      i += n;
      while (this.filled >= this.need) this.step();
    }
  }

  private step() {
    const [hz, clarity] = this.pitch.findPitch(this.buf.subarray(0, this.pitchWin), this.sampleRate);
    if (clarity >= CLARITY && hz >= MIN_HZ && hz <= MAX_HZ) {
      const s = measureCycles(this.buf.subarray(0, this.need), this.sampleRate, hz, 0, this.hop);
      if (s.periods > 0) this.frames.push({ atMs: Math.round(this.startMs + ((this.offset + this.hop / 2) / this.sampleRate) * 1000), f0Hz: Math.round(hz), ...s });
    }
    this.buf.copyWithin(0, this.hop, this.filled);
    this.filled -= this.hop;
    this.offset += this.hop;
  }
}

/**
 * 오디오 스레드에서 도는 작은 처리기. 마이크 소리를 hop 표본씩 모아 큰 스레드로 넘기기만 한다 (계산은 TremorMeter).
 * 파일로 따로 싣지 않고 글로 만들어 Blob 주소로 올린다. 빌드 설정이 필요 없고 의존 패키지도 없다.
 * currentFrame은 AudioContext 시계의 표본 번호라, 화면이 바빠 메시지가 늦게 와도 시각이 밀리지 않는다.
 */
const WORKLET = `
class CcTremor extends AudioWorkletProcessor {
  constructor(o) {
    super();
    this.size = o.processorOptions.size;
    this.buf = new Float32Array(this.size);
    this.n = 0;
    this.at = 0;
    this.done = false;
    this.port.onmessage = () => { this.done = true; };
  }
  process(inputs) {
    if (this.done) return false;
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    let i = 0;
    while (i < ch.length) {
      if (this.n === 0) this.at = currentFrame + i;
      const k = Math.min(ch.length - i, this.size - this.n);
      this.buf.set(ch.subarray(i, i + k), this.n);
      this.n += k;
      i += k;
      if (this.n === this.size) {
        this.port.postMessage({ at: this.at, samples: this.buf }, [this.buf.buffer]);
        this.buf = new Float32Array(this.size);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('cc-tremor', CcTremor);
`;

export interface TremorTap {
  frames(): CycleFrame[];
  stop(): void;
}

/**
 * 녹음기의 마이크 소리(src)에 떨림 재기를 붙인다. AudioWorklet이 없거나(오래된 Safari) 켜지 못하면 null.
 * iOS Safari: AudioContext가 사용자 동작 뒤에 이미 resume된 상태로 넘어와야 한다 (녹음기 open이 그렇게 한다). 샘플레이트는 48kHz가 많지만
 * 기기마다 달라서 ctx.sampleRate로 간격을 잡는다.
 * clockStart: 녹음기가 시작 시각으로 잡은 ctx.currentTime (초). 구간 시각을 녹음기의 100ms 칸과 맞춘다.
 */
export async function startTremorTap(ctx: AudioContext, src: AudioNode, clockStart: number): Promise<TremorTap | null> {
  if (typeof AudioWorkletNode === 'undefined' || !ctx.audioWorklet) return null;
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
  try {
    await ctx.audioWorklet.addModule(url);
    if (ctx.state === 'closed') return null;
    const meter = new TremorMeter(ctx.sampleRate, -clockStart * 1000);
    const node = new AudioWorkletNode(ctx, 'cc-tremor', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, processorOptions: { size: meter.hop } });
    // 출력이 어디에도 이어지지 않으면 처리를 건너뛰는 브라우저가 있어 소리 0으로 스피커에 잇는다 (들리지 않는다)
    const mute = ctx.createGain();
    mute.gain.value = 0;
    node.port.onmessage = (e: MessageEvent<{ at: number; samples: Float32Array }>) => meter.push(e.data.samples, e.data.at);
    src.connect(node);
    node.connect(mute);
    mute.connect(ctx.destination);
    return {
      frames: () => meter.frames.filter((f) => f.atMs >= 0),
      stop: () => {
        node.port.postMessage('stop');
        node.port.onmessage = null;
        try {
          src.disconnect(node);
          node.disconnect();
          mute.disconnect();
        } catch {
          /* 이미 끊김 */
        }
      },
    };
  } catch (err) {
    console.warn('떨림 재기를 켜지 못해 건너뜁니다', err);
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
