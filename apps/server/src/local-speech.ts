import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPublic } from './security.ts';

/**
 * 이 서버 안에서 돌리는 음성 엔진. 바깥 서비스로 녹음이나 글을 보내지 않는다.
 * - 받아쓰기: sherpa-onnx 한국어 모델(zipformer). "음", "어" 같은 말버릇과 단어 시간까지 그대로 적는다
 * - 형태소 분석: Kiwi. 흐린 말끝, 이어 붙인 문장을 낱말 품사로 센다
 * 모델 파일이 있을 때만 켠다 (npm run models로 받는다). 데스크톱 앱은 서버를 기기 안에서 띄우니 완전히 기기 안에서 돈다.
 * 공개 서버(CC_PUBLIC)는 메모리가 넉넉하지 않아 CC_MODELS_DIR을 직접 정했을 때만 켠다.
 */

const require = createRequire(import.meta.url);

// 서버를 어느 폴더에서 띄워도(npm -w, 데스크톱 앱) 같은 곳을 보도록 저장소 맨 위의 .cache/models를 기본으로 쓴다
const modelsRoot = () => process.env.CC_MODELS_DIR || fileURLToPath(new URL('../../../.cache/models', import.meta.url));
const allowed = () => !isPublic() || !!process.env.CC_MODELS_DIR;

const STT_FILES = ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt'];
const sttDir = () => join(modelsRoot(), 'sherpa-ko');
/** 말소리 구간 찾기(Silero VAD). 있으면 긴 답변을 말이 끊긴 곳에서 나눠 받아쓴다 (없으면 통째로) */
const vadFile = () => join(modelsRoot(), 'vad', 'silero_vad.onnx');
const kiwiDir = () => join(modelsRoot(), 'kiwi');

/**
 * 기기 안 형태소 분석(웹 Worker)이 받아 가는 Kiwi 모델 파일. 사전(default.dict, multi.dict)과 nounchr.mdl은 빼도
 * 말끝, 연결어미, 접속부사 결과가 같아서 받는 양(104MB → 84MB)과 기기 메모리(752MB → 459MB)를 줄인다.
 * apps/web/src/lib/morph.ts의 KIWI_FILES와 같아야 한다.
 */
export const KIWI_DEVICE_FILES = ['cong.mdl', 'sj.morph', 'extract.mdl', 'combiningRule.txt', 'typo.dict', 'dialect.dict'] as const;

/**
 * 기기에 내줄 Kiwi 모델 폴더. 파일만 읽어 보내고 서버 메모리에는 올리지 않으므로 공개 서버에서도 쓴다.
 * 운영 서버는 CC_DEVICE_MODELS_DIR로 따로 둔다 (CC_MODELS_DIR을 넣으면 서버 안 분석이 켜져 메모리를 많이 쓴다)
 */
export const deviceKiwiDir = () => process.env.CC_DEVICE_MODELS_DIR || kiwiDir();

/** 기기가 받을 모델 파일 크기의 합. 파일이 하나라도 없으면 0 (받기를 권하지 않는다) */
export function deviceKiwiBytes(): number {
  try {
    return KIWI_DEVICE_FILES.reduce((sum, f) => sum + statSync(join(deviceKiwiDir(), f)).size, 0);
  } catch {
    return 0;
  }
}

export function localSttAvailable(): boolean {
  return allowed() && STT_FILES.every((f) => existsSync(join(sttDir(), f))) && hasModule('sherpa-onnx-node');
}

export function morphAvailable(): boolean {
  return allowed() && existsSync(join(kiwiDir(), 'cong.mdl')) && hasModule('kiwi-nlp');
}

function hasModule(name: string): boolean {
  try {
    require.resolve(name);
    return true;
  } catch {
    return false;
  }
}

// ───────── 받아쓰기 ─────────

interface SherpaResult {
  text: string;
  tokens?: string[];
  timestamps?: number[];
}
interface SherpaRecognizer {
  createStream(): { acceptWaveform(w: { samples: Float32Array; sampleRate: number }): void };
  decodeAsync(stream: unknown): Promise<void>;
  getResult(stream: unknown): SherpaResult;
}

let recognizer: SherpaRecognizer | null = null;
function loadRecognizer(): SherpaRecognizer {
  if (recognizer) return recognizer;
  const sherpa = require('sherpa-onnx-node');
  const dir = sttDir();
  recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: join(dir, 'encoder.int8.onnx'), decoder: join(dir, 'decoder.int8.onnx'), joiner: join(dir, 'joiner.int8.onnx') },
      tokens: join(dir, 'tokens.txt'),
      numThreads: 2,
      provider: 'cpu',
      debug: 0,
    },
  }) as SherpaRecognizer;
  return recognizer;
}

/** 16비트 PCM WAV를 -1~1 실수로 읽는다. 여러 채널이면 첫 채널만 쓴다 */
export function readWav(buf: Buffer): { samples: Float32Array; sampleRate: number } {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('WAV가 아니에요');
  let at = 12;
  let sampleRate = 0;
  let channels = 1;
  let bits = 16;
  while (at + 8 <= buf.length) {
    const id = buf.toString('ascii', at, at + 4);
    const size = buf.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === 'fmt ') {
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      bits = buf.readUInt16LE(body + 14);
    } else if (id === 'data') {
      if (bits !== 16 || !sampleRate) throw new Error('16비트 PCM WAV만 읽어요');
      const end = Math.min(buf.length, body + size);
      const frames = Math.floor((end - body) / (2 * channels));
      const samples = new Float32Array(frames);
      for (let i = 0; i < frames; i++) samples[i] = buf.readInt16LE(body + i * 2 * channels) / 32768;
      return { samples, sampleRate };
    }
    at = body + size + (size % 2);
  }
  throw new Error('WAV에 소리가 없어요');
}

export interface LocalWord {
  text: string;
  start: number;
  end: number;
}

/** 말소리 구간 (초) */
export interface SpeechSegment {
  start: number;
  end: number;
}

/** 같은 구간 안 낱말 사이는 이보다 넓게 비우지 않는다. VAD가 0.5초(minSilenceDuration) 넘게 조용하면 구간을 끊으므로 구간 안 쉼은 이보다 짧다 */
const IN_SEGMENT_GAP = 0.4;

/**
 * 낱말 조각(앞에 빈칸이 있으면 새 낱말)과 조각마다의 시작 시각을 낱말과 낱말 시간으로 묶는다.
 * segments(Silero VAD 말소리 구간)를 주면 낱말 끝을 구간에 맞춘다:
 * 구간의 마지막 낱말은 구간 끝까지, 구간 안 낱말은 다음 낱말과 0.4초 넘게 벌어지지 않게. 그래서 낱말 사이 간격이 실제 쉼과 맞는다
 */
export function groupWords(tokens: string[], timestamps: number[], durationSec: number, segments: SpeechSegment[] = []): LocalWord[] {
  const words: LocalWord[] = [];
  tokens.forEach((tok, i) => {
    const t = timestamps[i] ?? 0;
    const last = words[words.length - 1];
    // 문장부호는 앞 낱말에 붙인다
    if (last && (!tok.startsWith(' ') || /^[\s.,?!]+$/.test(tok))) {
      last.text += tok.trim();
      last.end = t;
      return;
    }
    words.push({ text: tok.trim(), start: t, end: t });
  });
  const kept = words.filter((w) => w.text);
  const segOf = (t: number) => segments.findIndex((s) => t >= s.start - 0.05 && t <= s.end + 0.05);
  return kept.map((w, i, all) => {
    const next = all[i + 1];
    const limit = Math.min(next?.start ?? durationSec, durationSec);
    // 조각 시각은 소리가 시작한 때라서, 끝은 마지막 조각 뒤로 조금(0.25초) 잡되 다음 낱말을 넘지 않게 한다
    let end = w.end + 0.25;
    const seg = segOf(w.start);
    if (seg >= 0) {
      const sameSeg = next && segOf(next.start) === seg;
      // 구간 안: 다음 낱말과의 간격을 0.4초 아래로. 구간 끝 낱말: 구간이 끝날 때까지 말했다
      end = sameSeg ? Math.max(end, next.start - IN_SEGMENT_GAP) : segments[seg].end;
      end = Math.max(end, w.end + 0.05);
    }
    return { ...w, start: round2(w.start), end: round2(Math.max(w.start, Math.min(end, limit))) };
  });
}

// ───────── 압축 녹음 풀기 ─────────

const ffmpegPath = () => process.env.CC_FFMPEG || 'ffmpeg';
let ffmpegOk: boolean | null = null;

/** 서버에 ffmpeg가 있어 webm, mp4, ogg, flac 녹음을 WAV로 풀 수 있는지 (처음 한 번만 확인) */
export function canDecodeAudio(): boolean {
  if (ffmpegOk === null) {
    try {
      ffmpegOk = spawnSync(ffmpegPath(), ['-version'], { stdio: 'ignore', timeout: 5000 }).status === 0;
    } catch {
      ffmpegOk = false;
    }
  }
  return ffmpegOk;
}

/** 압축 녹음을 16kHz 16비트 모노 WAV로 푼다. 녹음은 디스크에 쓰지 않고 파이프로만 넘긴다 */
export function decodeToWav(audio: Buffer, timeoutMs = 30_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'], { stdio: ['pipe', 'pipe', 'ignore'] });
    const out: Buffer[] = [];
    const timer = setTimeout(() => proc.kill('SIGKILL'), timeoutMs);
    proc.stdout.on('data', (d: Buffer) => out.push(d));
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`녹음을 풀지 못했어요 (ffmpeg ${code})`));
      const wav = Buffer.concat(out);
      // 파이프로 낸 WAV는 길이 칸이 비어 있어(0xFFFFFFFF) 실제 길이로 채운다
      if (wav.length >= 44 && wav.toString('ascii', 0, 4) === 'RIFF') fixWavSizes(wav);
      resolve(wav);
    });
    proc.stdin.on('error', () => undefined);
    proc.stdin.end(audio);
  });
}

function fixWavSizes(wav: Buffer) {
  wav.writeUInt32LE(wav.length - 8, 4);
  let at = 12;
  while (at + 8 <= wav.length) {
    const id = wav.toString('ascii', at, at + 4);
    if (id === 'data') {
      wav.writeUInt32LE(wav.length - at - 8, at + 4);
      return;
    }
    at += 8 + wav.readUInt32LE(at + 4);
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface SherpaVad {
  acceptWaveform(samples: Float32Array): void;
  isEmpty(): boolean;
  front(enableExternalBuffer?: boolean): { start: number; samples: Float32Array };
  pop(): void;
  flush(): void;
}

/** Silero VAD 창 크기 (16kHz에서 512 샘플) */
const VAD_WINDOW = 512;
/** 한 조각의 최대 길이. 이보다 길면 VAD가 알아서 끊는다 */
const MAX_SEGMENT_SEC = 20;

/** 말소리 구간마다 새로 만든다 (상태를 가지므로 요청끼리 나눠 쓰지 않는다). 모델이 없거나 못 만들면 null */
function createVad(sampleRate: number): SherpaVad | null {
  if (sampleRate !== 16000 || !existsSync(vadFile())) return null;
  try {
    const sherpa = require('sherpa-onnx-node');
    if (typeof sherpa.Vad !== 'function') return null;
    return new sherpa.Vad(
      {
        sileroVad: { model: vadFile(), threshold: 0.5, minSilenceDuration: 0.5, minSpeechDuration: 0.25, windowSize: VAD_WINDOW, maxSpeechDuration: MAX_SEGMENT_SEC },
        sampleRate,
        numThreads: 1,
        provider: 'cpu',
        debug: 0,
      },
      60,
    ) as SherpaVad;
  } catch (err) {
    console.warn('말소리 구간 모델을 불러오지 못해 통째로 받아써요', err);
    return null;
  }
}

/** 녹음을 말소리 구간으로 나눈다. start는 녹음 처음부터의 샘플 위치 */
export function splitSpeech(vad: SherpaVad, samples: Float32Array): { start: number; samples: Float32Array }[] {
  const out: { start: number; samples: Float32Array }[] = [];
  const drain = () => {
    while (!vad.isEmpty()) {
      const seg = vad.front(false);
      out.push({ start: seg.start, samples: Float32Array.from(seg.samples) });
      vad.pop();
    }
  };
  for (let i = 0; i < samples.length; i += VAD_WINDOW) {
    vad.acceptWaveform(samples.subarray(i, Math.min(samples.length, i + VAD_WINDOW)));
    drain();
  }
  vad.flush();
  drain();
  return out;
}

/** 한 조각을 받아쓰고, 낱말 시각은 녹음 처음부터 센 시각으로 옮긴다 */
async function decodePiece(rec: SherpaRecognizer, samples: Float32Array, sampleRate: number, offsetSec: number): Promise<{ tokens: string[]; timestamps: number[] }> {
  const stream = rec.createStream();
  stream.acceptWaveform({ samples, sampleRate });
  await rec.decodeAsync(stream);
  const r = rec.getResult(stream);
  return { tokens: r.tokens ?? [], timestamps: (r.timestamps ?? []).map((t) => t + offsetSec) };
}

/**
 * 여러 분짜리 답변을 한 번에 넣으면 메모리를 많이 쓰고 느려서, 말이 끊긴 곳에서 나눠 조각마다 받아쓴 뒤 잇는다.
 * 조각 사이 쉼은 낱말 시각에 그대로 남는다 (말 사이 간격을 세는 곳이 그대로 쓴다).
 * VAD 모델이 없거나 말소리를 못 찾으면 예전처럼 통째로 받아쓴다.
 */
export async function transcribeLocal(wav: Buffer): Promise<{ text: string; words: LocalWord[]; segments: SpeechSegment[] }> {
  const { samples, sampleRate } = readWav(wav);
  const rec = loadRecognizer();
  const vad = createVad(sampleRate);
  const pieces = vad ? splitSpeech(vad, samples) : [];
  const segments = pieces.map((p) => ({ start: round2(p.start / sampleRate), end: round2((p.start + p.samples.length) / sampleRate) }));
  const tokens: string[] = [];
  const timestamps: number[] = [];
  if (pieces.length) {
    for (const p of pieces) {
      const r = await decodePiece(rec, p.samples, sampleRate, p.start / sampleRate);
      // 조각마다 첫 조각은 새 낱말로 시작하게 한다 (앞 조각 끝 낱말에 붙지 않게)
      r.tokens.forEach((t, i) => tokens.push(i === 0 && !t.startsWith(' ') ? ` ${t}` : t));
      timestamps.push(...r.timestamps);
    }
  } else {
    const r = await decodePiece(rec, samples, sampleRate, 0);
    tokens.push(...r.tokens);
    timestamps.push(...r.timestamps);
  }
  const duration = samples.length / sampleRate;
  const words = groupWords(tokens, timestamps, duration, segments);
  // VAD가 없으면 낱말 시간으로 구간을 대신한다 (0.5초 넘게 비면 끊는다)
  const spans = segments.length ? segments : spansFromWords(words);
  return { text: words.map((w) => w.text).join(' '), words, segments: spans };
}

function spansFromWords(words: LocalWord[]): SpeechSegment[] {
  const out: SpeechSegment[] = [];
  for (const w of words) {
    const last = out[out.length - 1];
    if (last && w.start - last.end <= 0.5) last.end = Math.max(last.end, w.end);
    else out.push({ start: w.start, end: w.end });
  }
  return out;
}

// ───────── 형태소 분석 ─────────

export interface Morph {
  form: string;
  tag: string;
  /** 몇 번째 문장인지 */
  sent: number;
}

interface KiwiToken {
  str: string;
  tag: string;
  sentPosition: number;
}
interface KiwiInstance {
  analyze(text: string): { tokens: KiwiToken[] };
}

let kiwi: Promise<KiwiInstance> | null = null;
function loadKiwi(): Promise<KiwiInstance> {
  kiwi ??= (async () => {
    const { KiwiBuilder } = await import('kiwi-nlp');
    const builder = await KiwiBuilder.create(require.resolve('kiwi-nlp/dist/kiwi-wasm.wasm'));
    const dir = kiwiDir();
    const modelFiles = Object.fromEntries(readdirSync(dir).map((f) => [f, readFileSync(join(dir, f))]));
    return (await builder.build({ modelFiles, modelType: 'cong' } as Parameters<typeof builder.build>[0])) as unknown as KiwiInstance;
  })().catch((err) => {
    kiwi = null;
    throw err;
  });
  return kiwi;
}

export async function analyzeMorphemes(text: string): Promise<Morph[]> {
  const k = await loadKiwi();
  return k.analyze(text).tokens.map((t) => ({ form: t.str, tag: t.tag, sent: t.sentPosition }));
}

/** 처음 쓸 때 기다리지 않게 서버가 켜질 때 미리 불러 둔다 (실패해도 서버는 그대로 돈다) */
export function warmLocalSpeech() {
  if (morphAvailable()) loadKiwi().catch((err) => console.warn('형태소 분석 모델을 불러오지 못했어요', err));
  if (localSttAvailable()) {
    try {
      loadRecognizer();
    } catch (err) {
      console.warn('받아쓰기 모델을 불러오지 못했어요', err);
    }
  }
}
