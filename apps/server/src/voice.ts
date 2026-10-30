import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ProviderError } from './providers/types.ts';

/**
 * 음성: 질문 읽어주기(TTS)와 답변 받아쓰기(STT).
 * - 받아쓰기: ElevenLabs Scribe v2(말버릇을 지우지 않는 verbatim, 단어 시간 정보) → OpenAI GPT-Transcribe 순으로 사용
 * - 읽어주기: ElevenLabs 다국어 음성 → OpenAI gpt-4o-mini-tts 순으로 사용
 * 키가 없으면 브라우저 음성으로 돌아간다. 녹음 파일은 저장하지 않고, 읽어주기 결과만 같은 문장 재사용을 위해 캐시한다.
 */

const EL_KEY = () => process.env.ELEVENLABS_API_KEY;
const OA_KEY = () => process.env.OPENAI_API_KEY;
// 다른 저장소와 같은 곳(CC_DATA_HOME)에 둔다
const cacheDir = () => join(process.env.CC_DATA_HOME || join(process.cwd(), '.cache'), 'tts');
const cacheLimit = () => Math.max(1, Number(process.env.TTS_CACHE_MB || 200)) * 1024 * 1024;

export interface VoiceStatus {
  tts: 'elevenlabs' | 'openai' | 'browser';
  stt: 'elevenlabs' | 'openai' | 'browser';
}

export function voiceStatus(): VoiceStatus {
  return {
    tts: EL_KEY() ? 'elevenlabs' : OA_KEY() ? 'openai' : 'browser',
    stt: EL_KEY() ? 'elevenlabs' : OA_KEY() ? 'openai' : 'browser',
  };
}

// ───────── 읽어주기 ─────────

export async function synthesize(text: string, style: 'warm' | 'deep' | 'poker' = 'warm', voice = 0): Promise<Buffer> {
  const status = voiceStatus();
  if (status.tts === 'browser') throw new ProviderError('지금은 사람 같은 목소리를 쓸 수 없어요. 기기 기본 목소리로 들려 드릴게요.', 400);
  const key = createHash('sha1').update(`${status.tts}|${style}|${voice}|${text}`).digest('hex');
  const cached = await ttsCache.get(key);
  if (cached) return cached;

  const audio = status.tts === 'elevenlabs' ? await elevenTts(text, style, voice) : await openaiTts(text, style, voice);
  await ttsCache.put(key, audio).catch(() => undefined);
  return audio;
}

/**
 * 읽어주기 캐시. 전체 크기 상한(TTS_CACHE_MB, 기본 200MB)을 넘으면 가장 오래 안 쓴 파일부터 지운다.
 * 순서는 파일 수정 시각으로 기억해서 서버를 다시 켜도 이어진다 (쓸 때마다 수정 시각을 지금으로 바꾼다).
 */
export class TtsCache {
  private index: Map<string, number> | null = null;
  private loading: Promise<Map<string, number>> | null = null;
  private total = 0;

  constructor(
    private readonly dir: () => string,
    private readonly limit: () => number,
  ) {}

  private file(key: string) {
    return join(this.dir(), `${key}.mp3`);
  }

  private load(): Promise<Map<string, number>> {
    if (this.index) return Promise.resolve(this.index);
    this.loading ??= (async () => {
      const found: { key: string; size: number; at: number }[] = [];
      for (const name of await readdir(this.dir()).catch(() => [] as string[])) {
        if (!name.endsWith('.mp3')) continue;
        const st = await stat(join(this.dir(), name)).catch(() => null);
        if (st?.isFile()) found.push({ key: name.slice(0, -4), size: st.size, at: st.mtimeMs });
      }
      // 오래 안 쓴 것이 앞에 오게 (Map은 넣은 순서를 지킨다)
      found.sort((a, b) => a.at - b.at);
      const map = new Map<string, number>();
      this.total = 0;
      for (const f of found) {
        map.set(f.key, f.size);
        this.total += f.size;
      }
      this.index = map;
      await this.evict();
      return map;
    })();
    return this.loading;
  }

  async get(key: string): Promise<Buffer | null> {
    const index = await this.load();
    const size = index.get(key);
    if (size === undefined) return null;
    const data = await readFile(this.file(key)).catch(() => null);
    if (!data) {
      index.delete(key);
      this.total -= size;
      return null;
    }
    // 최근에 쓴 것으로 옮긴다
    index.delete(key);
    index.set(key, size);
    const now = new Date();
    await utimes(this.file(key), now, now).catch(() => undefined);
    return data;
  }

  async put(key: string, data: Buffer): Promise<void> {
    if (data.length > this.limit()) return;
    const index = await this.load();
    await mkdir(this.dir(), { recursive: true });
    const tmp = `${this.file(key)}.${process.pid}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, this.file(key));
    const old = index.get(key);
    if (old !== undefined) {
      index.delete(key);
      this.total -= old;
    }
    index.set(key, data.length);
    this.total += data.length;
    await this.evict();
  }

  private async evict() {
    const index = this.index;
    if (!index) return;
    for (const [key, size] of index) {
      if (this.total <= this.limit()) break;
      index.delete(key);
      this.total -= size;
      await unlink(this.file(key)).catch(() => undefined);
    }
  }

  /** 테스트용 */
  get bytes() {
    return this.total;
  }
}

const ttsCache = new TtsCache(cacheDir, cacheLimit);

// 토론 참가자처럼 여러 사람이 말할 때 쓰는 목소리 목록. 0번은 면접관
function elevenVoice(index: number): string {
  const list = (process.env.ELEVENLABS_VOICE_IDS || '').split(',').map((v) => v.trim()).filter(Boolean);
  const base = process.env.ELEVENLABS_VOICE_ID || '21m00Tcm4TlvDq8ikWAM';
  const fallback = [base, 'AZnzlk1XvdvUeBnXmlld', 'EXAVITQu4vr4xnSDxMaL', 'ErXwobaYiN019PkySvjV'];
  return (list.length ? list : fallback)[index % (list.length || fallback.length)];
}

async function elevenTts(text: string, style: string, index = 0): Promise<Buffer> {
  const voice = elevenVoice(index);
  const model = process.env.ELEVENLABS_TTS_MODEL || 'eleven_multilingual_v2';
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': EL_KEY()!, 'content-type': 'application/json' },
    body: JSON.stringify({
      text,
      model_id: model,
      voice_settings: { stability: style === 'poker' ? 0.75 : 0.5, similarity_boost: 0.75, style: style === 'warm' ? 0.25 : 0, speed: style === 'deep' ? 1.05 : 0.97 },
    }),
  });
  if (!res.ok) throw new ProviderError('목소리를 만들지 못했어요. 잠시 후 다시 해 주세요.');
  return Buffer.from(await res.arrayBuffer());
}

const TTS_STYLE = {
  warm: '편안하고 따뜻한 한국인 면접관. 표준어 억양으로 자연스럽게, 문장 끝을 부드럽게.',
  deep: '차분하지만 날카로운 한국인 면접관. 또박또박, 조금 빠르게.',
  poker: '감정 표현이 거의 없는 한국인 면접관. 건조하고 일정한 톤.',
} as const;

const OPENAI_VOICES = ['coral', 'ash', 'sage', 'verse'];

async function openaiTts(text: string, style: keyof typeof TTS_STYLE, index = 0): Promise<Buffer> {
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { authorization: `Bearer ${OA_KEY()}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts',
      voice: index === 0 ? process.env.OPENAI_TTS_VOICE || 'coral' : OPENAI_VOICES[index % OPENAI_VOICES.length],
      input: text,
      instructions: index === 0 ? (TTS_STYLE[style] ?? TTS_STYLE.warm) : '토론 면접에 참가한 한국인 취업 준비생. 자연스러운 구어체, 약간 긴장했지만 자신 있게.',
      response_format: 'mp3',
    }),
  });
  if (!res.ok) throw new ProviderError('목소리를 만들지 못했어요. 잠시 후 다시 해 주세요.');
  return Buffer.from(await res.arrayBuffer());
}

// ───────── 받아쓰기 ─────────

export interface Transcript {
  text: string;
  /** 초 단위 단어 시간. 제공하지 않는 모델이면 빈 배열 */
  words: { text: string; start: number; end: number }[];
  engine: 'elevenlabs' | 'openai';
}

export async function transcribe(audio: Buffer, mime: string): Promise<Transcript> {
  const status = voiceStatus();
  if (status.stt === 'browser') throw new ProviderError('지금은 꼼꼼한 받아쓰기를 쓸 수 없어요. 기기 기본 받아쓰기를 써 주세요.', 400);
  const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
  const blob = new Blob([new Uint8Array(audio)], { type: mime || 'audio/webm' });
  return status.stt === 'elevenlabs' ? elevenStt(blob, ext) : openaiStt(blob, ext);
}

async function elevenStt(blob: Blob, ext: string): Promise<Transcript> {
  const form = new FormData();
  form.set('file', blob, `answer.${ext}`);
  form.set('model_id', process.env.ELEVENLABS_STT_MODEL || 'scribe_v2');
  form.set('language_code', 'ko');
  form.set('timestamps_granularity', 'word');
  form.set('tag_audio_events', 'false');
  // 말버릇·말 고침을 지우지 않아야 발화 분석이 정확하다
  form.set('no_verbatim', 'false');
  const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': EL_KEY()! }, body: form });
  if (!res.ok) throw new ProviderError('받아 적지 못했어요. 한 번 더 답해 주세요.');
  const data = (await res.json()) as { text: string; words?: { text: string; type: string; start: number | null; end: number | null }[] };
  const words = (data.words ?? []).filter((w) => w.type === 'word' && w.start !== null && w.end !== null).map((w) => ({ text: w.text, start: w.start!, end: w.end! }));
  return { text: data.text.trim(), words, engine: 'elevenlabs' };
}

async function openaiStt(blob: Blob, ext: string): Promise<Transcript> {
  const form = new FormData();
  form.set('file', blob, `answer.${ext}`);
  form.set('model', process.env.OPENAI_STT_MODEL || 'gpt-transcribe');
  form.set('language', 'ko');
  form.set('prompt', '면접 답변입니다. "음", "어", "그" 같은 말버릇과 머뭇거림, 고쳐 말한 부분도 지우지 말고 들린 그대로 받아 적어 주세요.');
  form.set('response_format', 'json');
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { authorization: `Bearer ${OA_KEY()}` }, body: form });
  if (!res.ok) throw new ProviderError('받아 적지 못했어요. 한 번 더 답해 주세요.');
  const data = (await res.json()) as { text: string };
  return { text: data.text.trim(), words: [], engine: 'openai' };
}
