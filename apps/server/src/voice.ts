import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { errorSummary, ProviderError } from './providers/types.ts';
import { localSttAvailable, morphAvailable, transcribeLocal } from './local-speech.ts';
import { addMicros, sttMicros, ttsMicros } from './plan.ts';
import { ttsProvider } from './providers/openrouter-api.ts';

/**
 * 음성: 질문 읽어주기(TTS)와 답변 받아쓰기(STT).
 * - 받아쓰기: ElevenLabs Scribe v2(말버릇을 지우지 않는 verbatim, 단어 시간 정보) → OpenAI GPT-Transcribe → 서버 안 한국어 모델(local-speech.ts) 순으로 사용
 *   CC_STT_PREFER=local이면 서버 안 모델을 먼저 쓴다 (녹음이 바깥으로 나가지 않는다)
 * - 읽어주기: ElevenLabs 다국어 음성 → OpenAI gpt-4o-mini-tts → OpenRouter 순으로 사용 (TTS_ENGINE으로 고를 수 있음)
 *   OpenRouter는 기본으로 구글 Gemini TTS를 쓴다 (질문 하나에 약 $0.015, 만드는 데 10초 안팎). 커리어센터 AI 키만 있어도 된다.
 *   OPENROUTER_TTS_MODEL을 openai/gpt-audio-mini로 바꾸면 더 싸고 빠르지만 덜 자연스럽다 (채팅 응답의 소리로 받는다)
 * 키가 없으면 브라우저 음성으로 돌아간다. 녹음 파일은 저장하지 않고, 읽어주기 결과만 같은 문장 재사용을 위해 캐시한다.
 * 돈이 드는 엔진을 쓰면 그 값을 커리어센터 구독의 주간 사용량에 더한다 (plan.ts addMicros). 캐시에서 꺼낸 소리와 서버 안 받아쓰기는 0이다.
 * beforePaid는 돈이 드는 엔진을 부르기 바로 전에 부른다. 한도를 넘었으면 여기서 막는다 (index.ts)
 */

/** 돈이 드는 엔진을 부르기 직전에 부르는 확인 (한도를 넘었으면 오류를 던진다) */
export type BeforePaid = () => Promise<void>;

const EL_KEY = () => process.env.ELEVENLABS_API_KEY;
const OA_KEY = () => process.env.OPENAI_API_KEY;
const OR_KEY = () => process.env.OPENROUTER_API_KEY;
// 다른 저장소와 같은 곳(CC_DATA_HOME)에 둔다
const cacheDir = () => join(process.env.CC_DATA_HOME || join(process.cwd(), '.cache'), 'tts');
const cacheLimit = () => Math.max(1, Number(process.env.TTS_CACHE_MB || 200)) * 1024 * 1024;

type TtsEngine = 'elevenlabs' | 'openai' | 'openrouter';

export interface VoiceStatus {
  tts: TtsEngine | 'browser';
  /** local: 이 서버 안의 한국어 모델. 16kHz WAV로 보내야 한다 */
  stt: 'elevenlabs' | 'openai' | 'local' | 'browser';
  /** 형태소 분석(/api/speech/morphs)을 쓸 수 있는지 */
  morph: boolean;
}

export function voiceStatus(): VoiceStatus {
  const local = localSttAvailable();
  const cloud = EL_KEY() ? 'elevenlabs' : OA_KEY() ? 'openai' : null;
  return {
    tts: ttsEngine(),
    stt: local && (process.env.CC_STT_PREFER === 'local' || !cloud) ? 'local' : (cloud ?? 'browser'),
    morph: morphAvailable(),
  };
}

// ───────── 읽어주기 ─────────

const HAS_KEY: Record<TtsEngine, () => string | undefined> = { elevenlabs: EL_KEY, openai: OA_KEY, openrouter: OR_KEY };

/** TTS_ENGINE이 있고 그 키도 있으면 그것을, 아니면 키가 있는 것 중 앞에서부터 */
function ttsEngine(): TtsEngine | 'browser' {
  const want = process.env.TTS_ENGINE as TtsEngine | 'browser' | undefined;
  if (want === 'browser') return 'browser';
  if (want && want in HAS_KEY && HAS_KEY[want]()) return want;
  return (['elevenlabs', 'openai', 'openrouter'] as const).find((e) => HAS_KEY[e]()) ?? 'browser';
}

/** lang='en'이면 영어 면접관 목소리로 읽는다 (영어로 답하기 연습) */
export async function synthesize(text: string, style: 'warm' | 'deep' | 'poker' = 'warm', voice = 0, lang: 'ko' | 'en' = 'ko', beforePaid?: BeforePaid): Promise<Buffer> {
  const status = voiceStatus();
  if (status.tts === 'browser') throw new ProviderError('지금은 사람 같은 목소리를 쓸 수 없어요. 기기 기본 목소리로 들려 드릴게요.', 400);
  // 기본 목소리를 바꾸면 예전 소리를 다시 쓰지 않도록, 실제로 쓸 모델과 목소리 이름까지 열쇠에 넣는다
  const model = status.tts === 'openrouter' ? `${OR_TTS_MODEL()}|${OR_TTS_MODEL().startsWith('openai/') ? process.env.OPENROUTER_TTS_VOICE || '' : geminiVoice(style, voice)}` : '';
  const key = createHash('sha1').update(`${status.tts}|${model}|${style}|${voice}|${lang === 'en' ? 'en|' : ''}${text}`).digest('hex');
  const cached = await ttsCache.get(key);
  if (cached) return cached;

  await beforePaid?.();
  const audio = status.tts === 'elevenlabs' ? await elevenTts(text, style, voice) : status.tts === 'openai' ? await openaiTts(text, style, voice, lang) : await openrouterTts(text, style, voice, lang);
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
  addMicros(ttsMicros('elevenlabs', text.length));
  return Buffer.from(await res.arrayBuffer());
}

const TTS_STYLE = {
  warm: '편안하고 따뜻한 한국인 면접관. 표준어 억양으로 자연스럽게, 문장 끝을 부드럽게.',
  deep: '차분하지만 날카로운 한국인 면접관. 또박또박, 조금 빠르게.',
  poker: '감정 표현이 거의 없는 한국인 면접관. 건조하고 일정한 톤.',
} as const;

/** 영어로 답하기 연습의 면접관 말투 */
const TTS_STYLE_EN = {
  warm: 'A friendly interviewer at a global company, speaking clear, natural American English at a moderate pace.',
  deep: 'A calm but sharp interviewer at a global company. Clear, natural English, slightly brisk.',
  poker: 'A neutral, matter-of-fact interviewer at a global company. Clear English, even tone.',
} as const;
const ttsStyle = (style: keyof typeof TTS_STYLE, lang: 'ko' | 'en') => (lang === 'en' ? TTS_STYLE_EN[style] ?? TTS_STYLE_EN.warm : TTS_STYLE[style] ?? TTS_STYLE.warm);

const OPENAI_VOICES = ['coral', 'ash', 'sage', 'verse'];

async function openaiTts(text: string, style: keyof typeof TTS_STYLE, index = 0, lang: 'ko' | 'en' = 'ko'): Promise<Buffer> {
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { authorization: `Bearer ${OA_KEY()}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts',
      voice: index === 0 ? process.env.OPENAI_TTS_VOICE || 'coral' : OPENAI_VOICES[index % OPENAI_VOICES.length],
      input: text,
      instructions: index === 0 ? ttsStyle(style, lang) : '토론 면접에 참가한 한국인 취업 준비생. 자연스러운 구어체, 약간 긴장했지만 자신 있게.',
      response_format: 'mp3',
    }),
  });
  if (!res.ok) throw new ProviderError('목소리를 만들지 못했어요. 잠시 후 다시 해 주세요.');
  addMicros(ttsMicros('openai', text.length));
  return Buffer.from(await res.arrayBuffer());
}

const OR_SAMPLE_RATE = 24000;
const OR_TTS_MODEL = () => process.env.OPENROUTER_TTS_MODEL || 'google/gemini-3.1-flash-tts-preview';

/**
 * 면접관마다 다른 구글 목소리. 0번은 면접관 스타일로 고르고, 1번부터는 다대일 면접의 다른 면접관과 토론 참가자.
 * 바꾸고 싶으면 OPENROUTER_TTS_VOICES(쉼표로, 다정한, 꼬리를 무는, 무표정, 그다음 다른 사람들 순서)로 덮어쓴다.
 */
// 밝은 목소리는 면접장 같지 않아서 낮고 차분한 쪽으로 골랐다 (평균 높이 약 150Hz). 말투 지시(instructions)는 구글 쪽에서 거의 반영하지 않는다
const GEMINI_STYLE_VOICE: Record<keyof typeof TTS_STYLE, string> = { warm: 'Gacrux', deep: 'Alnilam', poker: 'Schedar' };
const GEMINI_OTHER_VOICES = ['Iapetus', 'Algieba', 'Umbriel', 'Charon'];

export function geminiVoice(style: keyof typeof TTS_STYLE, index: number): string {
  const custom = (process.env.OPENROUTER_TTS_VOICES || '').split(',').map((v) => v.trim()).filter(Boolean);
  const byStyle = { warm: custom[0], deep: custom[1], poker: custom[2] };
  const others = custom.length > 3 ? custom.slice(3) : GEMINI_OTHER_VOICES;
  if (index === 0) return byStyle[style] || GEMINI_STYLE_VOICE[style] || GEMINI_STYLE_VOICE.warm;
  return others[(index - 1) % others.length];
}

/** OpenRouter 읽어주기 주소로 구글 목소리를 받는다. 형식은 pcm(24kHz, 16비트, 모노)뿐이라 WAV 머리를 붙인다 */
async function geminiTts(text: string, style: keyof typeof TTS_STYLE, index: number, lang: 'ko' | 'en' = 'ko'): Promise<Buffer> {
  const base = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
  const res = await fetch(`${base}/audio/speech`, {
    method: 'POST',
    headers: { authorization: `Bearer ${OR_KEY()}`, 'content-type': 'application/json', 'x-title': 'Career Center' },
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({
      model: OR_TTS_MODEL(),
      input: text,
      voice: geminiVoice(style, index),
      response_format: 'pcm',
      // 채팅과 같은 개인정보 설정 (데이터를 모으는 곳, 막아 둔 호스트는 쓰지 않는다)
      provider: ttsProvider(),
      instructions: index === 0 ? ttsStyle(style, lang) : '한국인 면접관이나 면접 참가자. 표준어 억양으로 자연스럽게.',
    }),
  });
  if (!res.ok) throw new ProviderError('목소리를 만들지 못했어요. 잠시 후 다시 해 주세요.');
  // 소리만 오는 주소라 실제 청구액을 받지 못해 가격표로 센다. 받은 소리가 짧아 버려도 값은 이미 나갔다
  addMicros(ttsMicros('openrouter', text.length));
  const pcm = Buffer.from(await res.arrayBuffer());
  if (pcm.length < 4800) throw new ProviderError('목소리를 만들지 못했어요. 잠시 후 다시 해 주세요.');
  return wav(pcm, OR_SAMPLE_RATE);
}

/**
 * OpenRouter로 읽어주기. 채팅 모델이 소리로 답하게 하고, 함께 오는 받아쓴 글이 원문과 다르면(문장을 바꿔 읽거나 질문에 답해 버리면) 한 번 더 시키고, 그래도 다르면 실패로 돌린다.
 * 스트리밍일 때만 소리를 주고 형식은 pcm16뿐이라, 받은 소리에 WAV 머리를 붙여 보낸다.
 */
async function openrouterTts(text: string, style: keyof typeof TTS_STYLE, index = 0, lang: 'ko' | 'en' = 'ko'): Promise<Buffer> {
  if (!OR_TTS_MODEL().startsWith('openai/')) return geminiTts(text, style, index, lang);
  for (let attempt = 0; attempt < 2; attempt++) {
    const { pcm, transcript } = await openrouterSpeak(text, style, index, lang);
    if (pcm.length > 4800 && sameWords(text, transcript)) return wav(pcm, OR_SAMPLE_RATE);
  }
  throw new ProviderError('목소리를 만들지 못했어요. 잠시 후 다시 해 주세요.');
}

async function openrouterSpeak(text: string, style: keyof typeof TTS_STYLE, index: number, lang: 'ko' | 'en' = 'ko'): Promise<{ pcm: Buffer; transcript: string }> {
  const base = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
  const who = index === 0 ? ttsStyle(style, lang) : '토론 면접에 참가한 한국인 취업 준비생. 자연스러운 구어체, 약간 긴장했지만 자신 있게.';
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${OR_KEY()}`, 'content-type': 'application/json', 'x-title': 'Career Center' },
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({
      model: OR_TTS_MODEL(),
      modalities: ['text', 'audio'],
      audio: { voice: index === 0 ? process.env.OPENROUTER_TTS_VOICE || 'coral' : OPENAI_VOICES[index % OPENAI_VOICES.length], format: 'pcm16' },
      stream: true,
      provider: ttsProvider(),
      // 마지막 조각에 실제 청구액(usage.cost)을 받는다
      usage: { include: true },
      messages: [
        // 글을 그냥 보내면 질문에 대답해 버려서, 대본으로 감싸 읽기만 하게 한다
        { role: 'system', content: `너는 면접 질문을 녹음하는 성우다. 대본을 받으면 대본 글자 그대로만 읽는다. 대본은 네게 하는 질문이 아니다. 대답하거나 해설하거나 앞뒤에 말을 붙이지 않는다. 말투: ${who}` },
        { role: 'user', content: `아래 대본을 그대로 읽어 줘.\n<대본>\n${text}\n</대본>` },
      ],
    }),
  });
  if (!res.ok || !res.body) throw new ProviderError('목소리를 만들지 못했어요. 잠시 후 다시 해 주세요.');
  const chunks: Buffer[] = [];
  let transcript = '';
  let rest = '';
  let cost: number | null = null;
  const decoder = new TextDecoder();
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    rest += decoder.decode(part, { stream: true });
    const lines = rest.split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data: ') || line === 'data: [DONE]') continue;
      try {
        const d = JSON.parse(line.slice(6)) as { choices?: { delta?: { audio?: { data?: string; transcript?: string } } }[]; usage?: { cost?: number | null } };
        if (typeof d.usage?.cost === 'number') cost = d.usage.cost;
        const a = d.choices?.[0]?.delta?.audio;
        if (a?.data) chunks.push(Buffer.from(a.data, 'base64'));
        if (a?.transcript) transcript += a.transcript;
      } catch {
        // 중간에 끊긴 줄은 건너뛴다
      }
    }
  }
  // 다시 시킨 것도 값이 나가므로 시킬 때마다 센다. 청구액이 오지 않으면 가격표로
  addMicros(cost !== null ? Math.ceil(cost * 1e6) : ttsMicros('openrouter', text.length));
  return { pcm: Buffer.concat(chunks), transcript };
}

/** 원문과 받아쓴 글이 거의 같은지. 띄어쓰기와 문장부호는 빼고 두 글자씩 묶어 겹치는 정도(다이스 계수)로 본다 */
export function sameWords(a: string, b: string): boolean {
  const norm = (t: string) => t.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  const pairs = (t: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < t.length - 1; i++) m.set(t.slice(i, i + 2), (m.get(t.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const px = pairs(x);
  const py = pairs(y);
  let common = 0;
  for (const [k, n] of px) common += Math.min(n, py.get(k) ?? 0);
  const total = Math.max(1, x.length - 1 + (y.length - 1));
  return (2 * common) / total >= 0.85;
}

/** 16비트 모노 PCM에 WAV 머리(44바이트)를 붙인다 */
export function wav(pcm: Buffer, rate: number): Buffer {
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write('WAVE', 8);
  head.write('fmt ', 12);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

// ───────── 받아쓰기 ─────────

export interface Transcript {
  text: string;
  /** 초 단위 단어 시간. 제공하지 않는 모델이면 빈 배열 */
  words: { text: string; start: number; end: number }[];
  engine: 'elevenlabs' | 'openai' | 'local';
}

/** lang='en'이면 영어로 받아 적는다. 서버 안 모델은 한국어만 알아서 영어는 받지 않는다 (화면이 기기 받아쓰기로 돌아간다) */
export async function transcribe(audio: Buffer, mime: string, lang: 'ko' | 'en' = 'ko', beforePaid?: BeforePaid): Promise<Transcript> {
  const status = voiceStatus();
  if (status.stt === 'browser') throw new ProviderError('지금은 꼼꼼한 받아쓰기를 쓸 수 없어요. 기기 기본 받아쓰기를 써 주세요.', 400);
  if (status.stt === 'local' && lang === 'en') throw new ProviderError('영어는 기기 기본 받아쓰기로 받아 적어요.', 400);
  if (status.stt === 'local') {
    if (!mime.includes('wav')) throw new ProviderError('녹음을 WAV로 보내 주세요.', 400);
    try {
      return { ...(await transcribeLocal(audio)), engine: 'local' };
    } catch (err) {
      console.warn('기기 안 받아쓰기 실패', errorSummary(err));
      throw new ProviderError('받아 적지 못했어요. 한 번 더 답해 주세요.');
    }
  }
  await beforePaid?.();
  const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
  const blob = new Blob([new Uint8Array(audio)], { type: mime || 'audio/webm' });
  const out = status.stt === 'elevenlabs' ? await elevenStt(blob, ext, lang) : await openaiStt(blob, ext, lang);
  addMicros(sttMicros(out.engine, Math.max(out.seconds ?? 0, recordedSeconds(audio.length, mime))));
  return { text: out.text, words: out.words, engine: out.engine };
}

/**
 * 녹음 크기로 어림한 길이(초). 받아쓰기 쪽이 길이를 알려 주지 않을 때 쓴다.
 * 브라우저 녹음(webm opus, mp4 aac)은 기본 약 128kbps(초당 16KB)라 그 값으로 나눈다. 더 낮게 녹음했으면 적게 세지만, 받은 길이가 있으면 큰 쪽을 쓴다
 */
export function recordedSeconds(bytes: number, mime: string): number {
  return bytes / (mime.includes('wav') ? 32_000 : 16_000);
}

/** 받아 쓴 결과와, 받아쓰기 쪽이 알려 준 녹음 길이(초) */
type Billed = Transcript & { seconds?: number };

async function elevenStt(blob: Blob, ext: string, lang: 'ko' | 'en' = 'ko'): Promise<Billed> {
  const form = new FormData();
  form.set('file', blob, `answer.${ext}`);
  form.set('model_id', process.env.ELEVENLABS_STT_MODEL || 'scribe_v2');
  form.set('language_code', lang);
  form.set('timestamps_granularity', 'word');
  form.set('tag_audio_events', 'false');
  // 말버릇·말 고침을 지우지 않아야 발화 분석이 정확하다
  form.set('no_verbatim', 'false');
  const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': EL_KEY()! }, body: form });
  if (!res.ok) throw new ProviderError('받아 적지 못했어요. 한 번 더 답해 주세요.');
  const data = (await res.json()) as { text: string; words?: { text: string; type: string; start: number | null; end: number | null }[] };
  const words = (data.words ?? []).filter((w) => w.type === 'word' && w.start !== null && w.end !== null).map((w) => ({ text: w.text, start: w.start!, end: w.end! }));
  // 마지막 단어가 끝난 때까지는 들었다 (끝의 조용한 부분은 녹음 크기로 어림한 쪽이 덮는다)
  return { text: data.text.trim(), words, engine: 'elevenlabs', seconds: words.length ? words[words.length - 1].end : undefined };
}

async function openaiStt(blob: Blob, ext: string, lang: 'ko' | 'en' = 'ko'): Promise<Billed> {
  const form = new FormData();
  form.set('file', blob, `answer.${ext}`);
  form.set('model', process.env.OPENAI_STT_MODEL || 'gpt-transcribe');
  form.set('language', lang);
  form.set(
    'prompt',
    lang === 'en'
      ? 'An English job interview answer by a Korean speaker. Transcribe exactly as spoken, keeping fillers like "um", "uh", "like", "you know", repeated words, and self-corrections. Do not fix grammar.'
      : '면접 답변입니다. "음", "어", "그" 같은 말버릇과 머뭇거림, 고쳐 말한 부분도 지우지 말고 들린 그대로 받아 적어 주세요.',
  );
  form.set('response_format', 'json');
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { authorization: `Bearer ${OA_KEY()}` }, body: form });
  if (!res.ok) throw new ProviderError('받아 적지 못했어요. 한 번 더 답해 주세요.');
  const data = (await res.json()) as { text: string; usage?: { type?: string; seconds?: number } };
  return { text: data.text.trim(), words: [], engine: 'openai', seconds: data.usage?.type === 'duration' ? data.usage.seconds : undefined };
}
