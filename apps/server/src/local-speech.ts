import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPublic } from './security.ts';

/**
 * 이 서버 안에서 돌리는 음성 엔진. 바깥 서비스로 녹음이나 글을 보내지 않는다.
 * - 받아쓰기: Whisper large-v3-turbo(MIT)가 있으면 그것을, 없으면 sherpa-onnx 한국어 모델(zipformer)을 쓴다.
 *   합성 음성 시험에서 글자 오류율이 Whisper 1.9%, zipformer 21.3%였다 (docs/audits/받아쓰기-엔진-비교-2026-12-01.md 추가 시험).
 *   Whisper는 메모리를 약 1.8GB 써서 기기 안(데스크톱 앱, 개발 서버)에서만 쓴다. 1GB 운영 서버에는 zipformer만 올린다.
 *   Whisper는 낱말 시간을 주지 않아 말소리 구간(VAD) 안에 낱말을 소리 길이대로 나눠 놓는다. zipformer는 말버릇과 단어 시간까지 그대로 적는다
 *   CC_STT_MODEL=sensevoice면 SenseVoice-Small을 쓴다 (시험용. 모델 라이선스가 상업적 이용을 분명히 허락하지 않아 기본은 zipformer.
 *   docs/audits/받아쓰기-엔진-비교-2026-12-01.md). SenseVoice는 감정과 소리 사건 표시를 함께 내서 결과의 tags에 담는다
 * - 형태소 분석: Kiwi. 흐린 말끝, 이어 붙인 문장을 낱말 품사로 센다
 * 모델 파일이 있을 때만 켠다 (npm run models로 받는다). 데스크톱 앱은 서버를 기기 안에서 띄우니 완전히 기기 안에서 돈다.
 * 공개 서버(CC_PUBLIC)는 메모리가 넉넉하지 않아 CC_MODELS_DIR을 직접 정했을 때만 켠다.
 */

const require = createRequire(import.meta.url);

// 서버를 어느 폴더에서 띄워도(npm -w, 데스크톱 앱) 같은 곳을 보도록 저장소 맨 위의 .cache/models를 기본으로 쓴다
const modelsRoot = () => process.env.CC_MODELS_DIR || fileURLToPath(new URL('../../../.cache/models', import.meta.url));
const allowed = () => !isPublic() || !!process.env.CC_MODELS_DIR;

/** 서버 안 받아쓰기 모델. whisper(있으면 기본): 가장 정확하다. zipformer: 한국어 전용, 작고 낱말 시간을 준다. sensevoice: 여러 언어, 감정과 소리 사건 표시 */
export type LocalSttModel = 'whisper' | 'zipformer' | 'sensevoice';

const STT_MODELS: Record<LocalSttModel, { dir: string; files: string[] }> = {
  // npm run models로 받는다 (약 1GB). 기본 묶음에 들어 있다
  whisper: { dir: 'whisper-turbo', files: ['encoder.int8.onnx', 'decoder.int8.onnx', 'tokens.txt'] },
  zipformer: { dir: 'sherpa-ko', files: ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt'] },
  // npm run models -- sensevoice 로 받는다
  sensevoice: { dir: 'sensevoice', files: ['model.int8.onnx', 'tokens.txt'] },
};

/** CC_STT_MODEL로 고른 모델. 정하지 않았거나 모르는 값이면 Whisper 모델이 있을 때 whisper, 없으면 zipformer */
export function localSttModel(): LocalSttModel {
  const want = process.env.CC_STT_MODEL;
  if (want === 'sensevoice' || want === 'zipformer' || want === 'whisper') return want;
  return hasModelFiles('whisper') ? 'whisper' : 'zipformer';
}

const hasModelFiles = (model: LocalSttModel) => STT_MODELS[model].files.every((f) => existsSync(join(sttDir(model), f)));

/**
 * SenseVoice가 숫자를 아라비아 숫자로 바꾸고 문장부호를 붙이는지 (역 텍스트 정규화). 기본은 켠다.
 * 끄면 "3.5배"가 "35 배"처럼 점이 빠진다. CC_SENSEVOICE_ITN=0으로 끈다
 */
const senseVoiceItn = () => process.env.CC_SENSEVOICE_ITN !== '0';

const sttDir = (model: LocalSttModel) => join(modelsRoot(), STT_MODELS[model].dir);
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

export function localSttAvailable(model: LocalSttModel = localSttModel()): boolean {
  return allowed() && hasModelFiles(model) && hasModule('sherpa-onnx-node');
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
  /** SenseVoice만 채운다. "<|ko|>", "<|NEUTRAL|>", "<|Speech|>"처럼 꺾쇠로 감싼 값이고, 다른 모델은 빈 글자 */
  lang?: string;
  emotion?: string;
  event?: string;
}
interface SherpaRecognizer {
  createStream(): { acceptWaveform(w: { samples: Float32Array; sampleRate: number }): void };
  decodeAsync(stream: unknown): Promise<void>;
  getResult(stream: unknown): SherpaResult;
}

export interface LocalSttOptions {
  /** 없으면 CC_STT_MODEL */
  model?: LocalSttModel;
  /** SenseVoice 역 텍스트 정규화. 없으면 CC_SENSEVOICE_ITN (기본 켬) */
  itn?: boolean;
  /** 화면이 끊으면 다음 조각부터 멈춘다 */
  signal?: AbortSignal;
}

// 모델(과 SenseVoice 정규화 여부)마다 하나씩 만들어 둔다. 비교 시험은 한 프로세스에서 둘을 함께 쓴다
const recognizers = new Map<string, SherpaRecognizer>();
function loadRecognizer(model: LocalSttModel, itn = senseVoiceItn()): SherpaRecognizer {
  const key = model === 'sensevoice' ? `${model}:${itn ? 1 : 0}` : model;
  const cached = recognizers.get(key);
  if (cached) return cached;
  const sherpa = require('sherpa-onnx-node');
  const dir = sttDir(model);
  const net =
    model === 'sensevoice'
      ? { senseVoice: { model: join(dir, 'model.int8.onnx'), language: 'ko', useInverseTextNormalization: itn ? 1 : 0 } }
      : model === 'whisper'
        ? { whisper: { encoder: join(dir, 'encoder.int8.onnx'), decoder: join(dir, 'decoder.int8.onnx'), language: 'ko', task: 'transcribe', tailPaddings: -1 } }
        : { transducer: { encoder: join(dir, 'encoder.int8.onnx'), decoder: join(dir, 'decoder.int8.onnx'), joiner: join(dir, 'joiner.int8.onnx') } };
  // Whisper는 무거워서 스레드를 4개까지 쓴다 (30초 답에 약 11초, Apple Silicon). 나머지는 2개로 충분하다
  const numThreads = model === 'whisper' ? Math.max(1, Math.min(4, availableParallelism())) : 2;
  const rec = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { ...net, tokens: join(dir, 'tokens.txt'), numThreads, provider: 'cpu', debug: 0 },
  }) as SherpaRecognizer;
  recognizers.set(key, rec);
  return rec;
}

/** SenseVoice가 조각마다 붙이는 표시. 꺾쇠를 벗긴 값 (예: lang 'ko', emotion 'NEUTRAL', event 'Speech') */
export interface AudioTag {
  /** 조각 시작과 끝 (초) */
  start: number;
  end: number;
  lang: string;
  emotion: string;
  event: string;
}

/** "<|HAPPY|>" → "HAPPY". 비었으면 빈 글자 */
export function stripTag(v: string | undefined): string {
  return (v ?? '').replace(/^<\|/, '').replace(/\|>$/, '').trim();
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
  let gap = false;
  tokens.forEach((tok, i) => {
    const t = timestamps[i] ?? 0;
    const last = words[words.length - 1];
    // 빈칸만 있는 조각(SenseVoice가 낸다)은 다음 조각이 새 낱말이라는 뜻이다 ("1200 명"이 "1200명"으로 붙지 않게)
    if (!tok.trim()) {
      gap = true;
      return;
    }
    // 문장부호는 앞 낱말에 붙인다
    if (last && (/^[.,?!]+$/.test(tok.trim()) || (!tok.startsWith(' ') && !gap))) {
      last.text += tok.trim();
      last.end = t;
      gap = false;
      return;
    }
    gap = false;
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

/** 풀어 쓰는 녹음 길이 상한(초)과 바이트 상한 */
const MAX_DECODE_SEC = 900;
const MAX_DECODE_BYTES = MAX_DECODE_SEC * 32_000 + 1024;

/** 압축 녹음을 16kHz 16비트 모노 WAV로 푼다. 녹음은 디스크에 쓰지 않고 파이프로만 넘긴다 */
export function decodeToWav(audio: Buffer, timeoutMs = 30_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // 파이프 말고 다른 파일이나 주소는 열지 않고(재생목록 형식으로 꾸민 업로드 막기), 15분까지만 푼다
    const proc = spawn(
      ffmpegPath(),
      ['-hide_banner', '-loglevel', 'error', '-nostdin', '-protocol_whitelist', 'pipe', '-i', 'pipe:0', '-t', String(MAX_DECODE_SEC), '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'],
      { stdio: ['pipe', 'pipe', 'ignore'] },
    );
    const out: Buffer[] = [];
    let size = 0;
    const timer = setTimeout(() => proc.kill('SIGKILL'), timeoutMs);
    proc.stdout.on('data', (d: Buffer) => {
      size += d.length;
      // 16kHz 16비트로 15분이면 약 29MB다. 그보다 크면 멈춘다 (작은 파일이 크게 풀리는 경우)
      if (size > MAX_DECODE_BYTES) return proc.kill('SIGKILL');
      out.push(d);
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 || size > MAX_DECODE_BYTES) return reject(new Error(`녹음을 풀지 못했어요 (ffmpeg ${code})`));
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

/**
 * VAD 구간 앞뒤로 더 넣어 받아쓰는 길이(초). Silero가 말 첫소리를 조금 늦게 잡아 조각 첫머리의 "음", "어"가 잘리는 일이 있다.
 * 받아쓰기 비교 시험(docs/audits/받아쓰기-엔진-비교-2026-12-01.md)에서 0.25초를 넣으면 말버릇 재현율이 VAD 없이 받아쓴 것만큼 돌아왔다.
 * 합성 음성으로만 재서 기본값은 아직 0(예전과 같음)이다. CC_VAD_PAD_SEC로 켠다 (0~0.25. 구간 사이 쉼이 0.5초 이상이라 이웃 조각과 겹치지 않는다)
 */
const vadPadSec = () => Math.min(0.25, Math.max(0, Number(process.env.CC_VAD_PAD_SEC) || 0));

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
async function decodePiece(rec: SherpaRecognizer, samples: Float32Array, sampleRate: number, offsetSec: number): Promise<{ text: string; tokens: string[]; timestamps: number[]; tag: AudioTag | null }> {
  const stream = rec.createStream();
  stream.acceptWaveform({ samples, sampleRate });
  await rec.decodeAsync(stream);
  const r = rec.getResult(stream);
  const tag = r.lang || r.emotion || r.event ? { start: round2(offsetSec), end: round2(offsetSec + samples.length / sampleRate), lang: stripTag(r.lang), emotion: stripTag(r.emotion), event: stripTag(r.event) } : null;
  return { text: r.text ?? '', tokens: r.tokens ?? [], timestamps: (r.timestamps ?? []).map((t) => t + offsetSec), tag };
}

/**
 * Whisper가 소리 없는 조각에 지어내는 말(영상 자막에서 배운 꼬리말). 조각 전체가 이것뿐일 때만 버린다.
 * "감사합니다."는 면접 답의 끝인사로 실제로 나오므로 넣지 않는다
 */
const WHISPER_PHANTOM = /^(시청(해)? ?주셔서 감사합니다|구독(과|이랑)? ?좋아요|MBC 뉴스|자막 (제공|by)|다음 영상에서 만나요)/;

/** Whisper 조각 글. 지어낸 꼬리말뿐이면 빈 글자, 끝에 앞말을 되풀이한 꼬리가 붙었으면 뗀다 */
export function cleanWhisperText(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return WHISPER_PHANTOM.test(t) ? '' : dropRepeatedTail(t);
}

/**
 * Whisper는 묶음 끝에서 바로 앞 문장 일부를 한 번 더 적곤 한다 ("…배우는 사람입니다. 음 저는 꾸준히 배").
 * 마지막 문장부호 뒤의 끝나지 않은 꼬리(두 낱말 이상)가 앞 30낱말 안에 그대로(마지막 낱말은 앞부분만) 있으면 뗀다.
 * 문장부호로 끝난 꼬리는 실제로 다시 말한 것일 수 있어 둔다
 */
export function dropRepeatedTail(text: string): string {
  if (/[.?!]$/.test(text)) return text;
  const cut = Math.max(text.lastIndexOf('. '), text.lastIndexOf('? '), text.lastIndexOf('! '));
  if (cut < 0) return text;
  const bare = (w: string) => w.replace(/[.,?!]/g, '');
  const tail = text.slice(cut + 2).split(' ').map(bare).filter(Boolean);
  if (tail.length < 2) return text;
  const head = text.slice(0, cut + 1).split(' ').map(bare).slice(-30);
  for (let i = 0; i + tail.length <= head.length; i++) {
    const same = tail.every((w, k) => (k === tail.length - 1 ? head[i + k].startsWith(w) : head[i + k] === w));
    if (same) return text.slice(0, cut + 1);
  }
  return text;
}

/**
 * 낱말 시간을 주지 않는 모델(Whisper)용. 한 묶음의 글을 낱말로 나눠, 묶음 안 말소리 구간들의 시간을 낱말 소리 길이(문장부호를 뺀 글자 수)대로 나눈다.
 * 말 빠르기가 고르다고 보고 놓으므로, 구간 사이 쉼은 그대로 남고 구간 안에서는 낱말이 빈틈없이 이어진다
 */
export function spreadWords(text: string, spans: SpeechSegment[]): LocalWord[] {
  const parts = text.split(/\s+/).filter(Boolean);
  const live = spans.filter((s) => s.end > s.start);
  if (!parts.length || !live.length) return [];
  const weight = (w: string) => Math.max(1, w.replace(/[.,?!·…"'()\[\]]/g, '').length);
  const total = parts.reduce((a, w) => a + weight(w), 0);
  const speech = live.reduce((a, s) => a + (s.end - s.start), 0);
  // 말한 시간 안의 위치(0~speech)를 녹음 시각으로. 구간 경계에 걸리면 앞 구간 끝으로 둔다
  const toTime = (x: number, atStart: boolean) => {
    let left = x;
    for (const [i, s] of live.entries()) {
      const len = s.end - s.start;
      if (left < len || (!atStart && left <= len) || i === live.length - 1) return s.start + Math.min(left, len);
      left -= len;
    }
    return live[live.length - 1].end;
  };
  let at = 0;
  return parts.map((w) => {
    const from = at;
    at += (speech * weight(w)) / total;
    return { text: w, start: round2(toTime(from, true)), end: round2(toTime(at, false)) };
  });
}

/** Whisper는 한 번에 30초까지만 받는다. 말소리 구간을 이 길이 안에서 묶어 넣는다 (짧게 나눠 넣으면 맥락을 잃고 같은 말을 되풀이해 적는다) */
const WHISPER_WINDOW_SEC = 25;

/**
 * Whisper 묶음 앞뒤로 더 넣는 길이(초). VAD가 첫소리를 늦게 잡아 첫머리 "음", "어"가 잘리는 것을 막는다.
 * 합성 음성 시험에서 0(CER 3.4%, 말버릇 15/27), 0.25(2.8%, 14/27), 0.5(1.9%, 19/27), 1.0(0.5와 같음)이었다
 */
const WHISPER_PAD_SEC = 0.5;

/** 말소리 구간(샘플 위치)을 WHISPER_WINDOW_SEC 안에서 이어 묶는다. 구간 하나가 더 길면 그대로 한 묶음 */
export function groupForWhisper(spans: { from: number; to: number }[], sampleRate: number): { from: number; to: number; parts: { from: number; to: number }[] }[] {
  const max = WHISPER_WINDOW_SEC * sampleRate;
  const out: { from: number; to: number; parts: { from: number; to: number }[] }[] = [];
  for (const sp of spans) {
    const last = out[out.length - 1];
    if (last && sp.to - last.from <= max) {
      last.to = sp.to;
      last.parts.push(sp);
    } else out.push({ from: sp.from, to: sp.to, parts: [sp] });
  }
  return out;
}

/**
 * 여러 분짜리 답변을 한 번에 넣으면 메모리를 많이 쓰고 느려서, 말이 끊긴 곳에서 나눠 조각마다 받아쓴 뒤 잇는다.
 * 조각 사이 쉼은 낱말 시각에 그대로 남는다 (말 사이 간격을 세는 곳이 그대로 쓴다).
 * VAD 모델이 없거나 말소리를 못 찾으면 예전처럼 통째로 받아쓴다.
 */
export async function transcribeLocal(
  wav: Buffer,
  opts: LocalSttOptions = {},
): Promise<{ text: string; words: LocalWord[]; segments: SpeechSegment[]; model: LocalSttModel; tags: AudioTag[] }> {
  const { samples, sampleRate } = readWav(wav);
  const model = opts.model ?? localSttModel();
  const rec = loadRecognizer(model, opts.itn);
  const tags: AudioTag[] = [];
  const vad = createVad(sampleRate);
  const pieces = vad ? splitSpeech(vad, samples) : [];
  const segments = pieces.map((p) => ({ start: round2(p.start / sampleRate), end: round2((p.start + p.samples.length) / sampleRate) }));
  const duration = samples.length / sampleRate;
  if (model === 'whisper') {
    const words: LocalWord[] = [];
    // 말소리 구간을 25초 안에서 묶어 한 번에 받아쓴다 (구간 사이 쉼도 함께 넣는다). VAD가 없으면 25초씩 자른다
    const groups = pieces.length
      ? groupForWhisper(pieces.map((p) => ({ from: p.start, to: p.start + p.samples.length })), sampleRate)
      : Array.from({ length: Math.ceil(samples.length / (WHISPER_WINDOW_SEC * sampleRate)) }, (_, i) => {
          const sp = { from: i * WHISPER_WINDOW_SEC * sampleRate, to: Math.min(samples.length, (i + 1) * WHISPER_WINDOW_SEC * sampleRate) };
          return { ...sp, parts: [sp] };
        });
    const pad = pieces.length ? Math.round(WHISPER_PAD_SEC * sampleRate) : 0;
    for (const [i, g] of groups.entries()) {
      if (opts.signal?.aborted) throw new Error('받아쓰기를 멈췄어요.');
      // zipformer와 같이 앞뒤를 넓히되 이웃 묶음과의 틈 절반까지만
      const prevEnd = groups[i - 1]?.to;
      const nextStart = groups[i + 1]?.from;
      const before = prevEnd == null ? pad : Math.min(pad, Math.max(0, Math.floor((g.from - prevEnd) / 2)));
      const after = nextStart == null ? pad : Math.min(pad, Math.max(0, Math.floor((nextStart - g.to) / 2)));
      const from = Math.max(0, g.from - before);
      const to = Math.min(samples.length, g.to + after);
      const r = await decodePiece(rec, samples.subarray(from, to), sampleRate, from / sampleRate);
      const spans = g.parts.map((p) => ({ start: p.from / sampleRate, end: p.to / sampleRate }));
      words.push(...spreadWords(cleanWhisperText(r.text), spans));
    }
    return { text: words.map((w) => w.text).join(' '), words, segments: segments.length ? segments : spansFromWords(words), model, tags };
  }
  const tokens: string[] = [];
  const timestamps: number[] = [];
  if (pieces.length) {
    const pad = Math.round(vadPadSec() * sampleRate);
    for (const [i, p] of pieces.entries()) {
      if (opts.signal?.aborted) throw new Error('받아쓰기를 멈췄어요.');
      // 앞뒤를 조금 넓혀 받아쓴다 (구간 시각 segments는 VAD 그대로 둔다).
      // 20초 넘게 쉬지 않고 말해 VAD가 강제로 끊은 곳은 이웃 조각과 맞닿아 있어, 넓히면 같은 낱말을 두 번 적는다. 그래서 이웃과의 틈 절반까지만 넓힌다
      const prev = pieces[i - 1];
      const next = pieces[i + 1];
      const end = p.start + p.samples.length;
      const before = prev ? Math.min(pad, Math.max(0, Math.floor((p.start - (prev.start + prev.samples.length)) / 2))) : pad;
      const after = next ? Math.min(pad, Math.max(0, Math.floor((next.start - end) / 2))) : pad;
      const from = Math.max(0, p.start - before);
      const to = Math.min(samples.length, end + after);
      const r = await decodePiece(rec, pad ? samples.subarray(from, to) : p.samples, sampleRate, (pad ? from : p.start) / sampleRate);
      if (r.tag) tags.push(r.tag);
      // 조각마다 첫 조각은 새 낱말로 시작하게 한다 (앞 조각 끝 낱말에 붙지 않게)
      r.tokens.forEach((t, i) => tokens.push(i === 0 && !t.startsWith(' ') ? ` ${t}` : t));
      timestamps.push(...r.timestamps);
    }
  } else {
    const r = await decodePiece(rec, samples, sampleRate, 0);
    if (r.tag) tags.push(r.tag);
    tokens.push(...r.tokens);
    timestamps.push(...r.timestamps);
  }
  const words = groupWords(tokens, timestamps, duration, segments);
  // VAD가 없으면 낱말 시간으로 구간을 대신한다 (0.5초 넘게 비면 끊는다)
  const spans = segments.length ? segments : spansFromWords(words);
  return { text: words.map((w) => w.text).join(' '), words, segments: spans, model, tags };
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
      loadRecognizer(localSttModel());
    } catch (err) {
      console.warn('받아쓰기 모델을 불러오지 못했어요', err);
    }
  }
}
