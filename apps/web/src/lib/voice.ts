import type { Morph, PauseSpan, TimedSegment } from '@cc/core';
import { ensurePass, PLAN_EVENT } from './plan.ts';
import { encodeKeyterms, wordTimesMs } from './speechTiming.ts';
import { isNativeApp } from './download.ts';
import { analyzeOnDevice, canAutoDownload, deviceEnv, downloadModel, modelReady, pickMorphs, readMorphPref } from './morph.ts';
import { canStreamAudio, streamToAudio, within } from './voiceStream.ts';
import { sttTimeoutFor } from './sttTimeout.ts';

/**
 * 질문 읽어주기와 답변 받아쓰기.
 * 서버에 음성 API 키가 있으면 최신 모델(ElevenLabs, OpenAI, OpenRouter)을 쓰고, 없으면 브라우저 음성으로 돌아간다.
 * 서버에 한국어 받아쓰기 모델이 있으면(local) 녹음을 16kHz WAV로 바꿔 보낸다. 데스크톱 앱은 서버가 기기 안에 있어 녹음이 밖으로 나가지 않는다.
 */

export interface VoiceStatus {
  tts: 'elevenlabs' | 'openai' | 'openrouter' | 'browser';
  stt: 'elevenlabs' | 'openai' | 'local' | 'browser';
  /** 서버에서 형태소 분석을 쓸 수 있는지 (예전 서버는 없다) */
  morph?: boolean;
  /** 기기 안 형태소 분석 모델을 서버에서 받을 수 있으면 그 크기(바이트). 0이나 없으면 받을 곳이 없다 */
  morphDownload?: number;
}

/**
 * 서버 음성도 커리어센터 구독의 주간 한도에서 세므로 이 기기의 이용권을 함께 보낸다.
 * 한도를 넘겨 막히면(402, 403) 안내 창을 띄우지 않고 기기 음성과 기기 받아쓰기로 조용히 이어 간다
 */
export async function voiceHeaders(type: string): Promise<Record<string, string>> {
  const pass = await ensurePass().catch(() => null);
  return { 'content-type': type, ...(pass ? { 'x-cc-pass': pass } : {}) };
}
export const usedVoice = () => window.dispatchEvent(new Event(PLAN_EVENT));

let statusPromise: Promise<VoiceStatus> | null = null;
export function voiceStatus(): Promise<VoiceStatus> {
  const fallback = (): VoiceStatus => {
    // 실패한 결과는 기억하지 않는다. 다음에 다시 물어본다
    statusPromise = null;
    return { tts: 'browser', stt: 'browser' };
  };
  const p = (statusPromise ??= fetch('/api/voice/status')
    .then((r) => (r.ok ? (r.json() as Promise<VoiceStatus>) : fallback()))
    .catch(fallback));
  return p;
}

let current: { audio: HTMLAudioElement; finish: () => void } | null = null;
/** stopSpeaking을 부를 때마다 올린다. 준비하는 사이 멈췄으면 읽지 않는다 */
let generation = 0;

/**
 * 서버 음성을 틀 <audio> 하나를 계속 다시 쓴다.
 * iOS Safari는 사용자가 누른 순간에 한 번 재생한 요소만 나중에 코드로 틀 수 있어서, 매번 new Audio()를 만들면 조용히 막힌다.
 * 첫 탭에서 unlockAudio()를 불러 이 요소를 풀어 둔다.
 */
let player: HTMLAudioElement | null = null;
let unlocked = false;
/** 0.05초 무음 WAV (풀기용) */
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
function getPlayer(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  if (!player) {
    player = new Audio();
    player.preload = 'auto';
    player.setAttribute('playsinline', '');
  }
  return player;
}

/**
 * 버튼을 누른 처리 함수 안에서 (await 전에) 부른다. 읽기용 <audio>를 풀고 브라우저 음성도 깨워 둔다.
 * 여러 번 불러도 된다. 이미 풀렸으면 아무것도 하지 않는다
 */
export function unlockAudio(): void {
  if (unlocked) return;
  const a = getPlayer();
  if (a && !current) {
    a.muted = true;
    a.src = SILENT_WAV;
    const p = a.play();
    const reset = () => {
      a.muted = false;
    };
    if (p && typeof p.then === 'function') {
      p.then(() => {
        unlocked = true;
        if (!current) a.pause();
        reset();
      }, reset);
    } else {
      unlocked = true;
      reset();
    }
  }
  // iOS는 브라우저 음성도 첫 사용이 사용자 동작 안이어야 한다
  if (typeof window !== 'undefined' && 'speechSynthesis' in window && !window.speechSynthesis.speaking) {
    try {
      const u = new SpeechSynthesisUtterance('');
      u.volume = 0;
      window.speechSynthesis.speak(u);
    } catch {
      /* noop */
    }
  }
}

/** 지금 질문을 읽는 중인지 (말을 끊고 들어오기에 쓴다) */
export const isSpeaking = () => !!current || (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking);

/** 브라우저 음성 중 가장 자연스러운 한국어 목소리 고르기 */
function bestKoreanVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('ko'));
  const score = (v: SpeechSynthesisVoice) =>
    (/premium|enhanced|neural|natural|online/i.test(v.name) ? 4 : 0) + (/google/i.test(v.name) ? 2 : 0) + (/yuna|sora|minsu|heami|injoon|sunhi/i.test(v.name) ? 1 : 0) + (v.localService ? 0 : 1);
  return voices.sort((a, b) => score(b) - score(a))[0];
}

/** 브라우저 음성 중 가장 자연스러운 영어 목소리 (영어로 답하기 연습) */
function bestEnglishVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
  const score = (v: SpeechSynthesisVoice) => (/premium|enhanced|neural|natural|online/i.test(v.name) ? 4 : 0) + (/google/i.test(v.name) ? 2 : 0) + (/^en-us/i.test(v.lang) ? 2 : 0) + (/samantha|alex|ava|allison|aria|jenny/i.test(v.name) ? 1 : 0);
  return voices.sort((a, b) => score(b) - score(a))[0];
}

function speakBrowser(text: string, voice = 0, lang: 'ko' | 'en' = 'ko', rate = 1): Promise<void> {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve();
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const en = lang === 'en';
    u.lang = en ? 'en-US' : 'ko-KR';
    // 기기 목소리가 하나뿐이어도 사람마다 조금씩 다르게 들리도록 높낮이를 바꾼다
    u.rate = [1, 1.06, 0.96, 1.02][voice % 4] * rate;
    u.pitch = [1, 1.25, 0.8, 1.1][voice % 4];
    const voices = window.speechSynthesis.getVoices().filter((x) => x.lang.toLowerCase().startsWith(en ? 'en' : 'ko'));
    const v = voice > 0 && voices.length > 1 ? voices[voice % voices.length] : en ? bestEnglishVoice() : bestKoreanVoice();
    if (v) u.voice = v;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
    window.setTimeout(resolve, Math.max(4000, (text.length * 220) / Math.min(1, rate)));
  });
}

/**
 * 다음에 읽을 문장을 미리 만들어 둔다 (서버가 캐시해서 실제로 읽을 때 기다리지 않는다).
 * 구글 목소리는 만드는 데 10초 안팎 걸려서, 지금 질문에 답하는 동안 다음 질문을 준비한다.
 */
const prefetched = new Set<string>();
/**
 * 미리 받아 둔 소리. speak()가 같은 문장을 읽을 때 서버에 다시 묻지 않고 바로 튼다 (받는 중이면 그것을 기다린다).
 * 문장 하나에 100KB 안팎이라 최근 6개만 둔다
 */
const savedAudio = new Map<string, Promise<Blob | null>>();
const SAVED_MAX = 6;
const speechKey = (text: string, style: string, voice: number, lang: string) => `${style}|${voice}|${lang}|${text}`;
function keepAudio(key: string, blob: Promise<Blob | null>) {
  savedAudio.delete(key);
  savedAudio.set(key, blob);
  while (savedAudio.size > SAVED_MAX) savedAudio.delete(savedAudio.keys().next().value!);
}
export async function prefetchSpeech(text: string, style: 'warm' | 'deep' | 'poker' | 'pressure' = 'warm', voice = 0, lang: 'ko' | 'en' = 'ko'): Promise<void> {
  const key = speechKey(text, style, voice, lang);
  if (!text || prefetched.has(key)) return;
  prefetched.add(key);
  const status = await voiceStatus();
  if (status.tts === 'browser') return;
  const headers = await voiceHeaders('application/json');
  const forget = () => {
    prefetched.delete(key);
    savedAudio.delete(key);
    return null;
  };
  keepAudio(
    key,
    fetch('/api/voice/tts', { method: 'POST', headers, body: JSON.stringify({ text, style, voice, ...(lang === 'en' ? { lang } : {}) }) })
      .then((r) => (r.ok ? r.blob().then((b) => (usedVoice(), b)) : forget()))
      .catch(forget),
  );
}

/** 다대일 면접에서 질문한 면접관마다 다른 목소리 번호. 처음 나온 면접관이 0번, 꼬리질문은 앞 질문의 면접관 목소리 */
export function askerVoice(questions: { askedBy: string | null }[], index: number): number {
  const askers: string[] = [];
  for (const q of questions) if (q.askedBy && !askers.includes(q.askedBy)) askers.push(q.askedBy);
  for (let i = index; i >= 0; i--) {
    const who = questions[i]?.askedBy;
    if (who) return askers.indexOf(who);
  }
  return 0;
}

export interface SpeakOptions {
  /**
   * 서버 목소리를 기다리는 시간(ms). 이 안에 소리가 오지 않으면 기기 목소리로 읽는다 (꼬리질문처럼 그때 만든 문장).
   * 주지 않으면 끝까지 기다린다. 늦게 온 서버 목소리는 버리지 않고 두어 다시 듣기에 쓴다
   */
  waitMs?: number;
}

/**
 * lang='en'이면 영어 면접관 목소리로 읽는다 (영어로 답하기 연습).
 * rate는 읽는 빠르기(1이 보통, 0.8이 천천히). 외국인 지원자 질문 연습에서만 1이 아닌 값을 넘긴다.
 * 서버가 소리를 조각으로 흘려 보내면 MediaSource가 되는 브라우저는 첫 조각부터 틀고, 아니면 다 받고 튼다 (voiceStream.ts)
 */
export async function speak(text: string, style: 'warm' | 'deep' | 'poker' | 'pressure' = 'warm', voice = 0, lang: 'ko' | 'en' = 'ko', rate = 1, opts: SpeakOptions = {}): Promise<void> {
  stopSpeaking();
  const mine = generation;
  const stale = () => mine !== generation;
  const status = await voiceStatus();
  if (stale()) return;
  if (status.tts === 'browser') return speakBrowser(text, voice, lang, rate);
  const key = speechKey(text, style, voice, lang);
  type Got = { blob: Blob } | { res: Response };
  const load: Promise<Got> = (async () => {
    // 미리 받아 둔(받는 중인) 소리가 있으면 그것을
    const saved = await (savedAudio.get(key) ?? Promise.resolve(null));
    if (saved) return { blob: saved };
    const res = await fetch('/api/voice/tts', { method: 'POST', headers: await voiceHeaders('application/json'), body: JSON.stringify({ text, style, voice, ...(lang === 'en' ? { lang } : {}) }) });
    if (!res.ok) throw new Error(String(res.status));
    usedVoice();
    return canStreamAudio(res.headers.get('content-type')) ? { res } : { blob: await res.blob() };
  })();
  let got: Got | 'late' | null;
  try {
    got = await within(load, opts.waitMs);
  } catch {
    got = null;
  }
  if (got === 'late' || (got && stale())) {
    // 늦게 온 소리는 끝까지 받아 두었다가 다시 듣기에 쓴다 (서버도 다 받아야 캐시에 넣는다)
    keepAudio(key, load.then((g) => ('blob' in g ? g.blob : g.res.blob())).catch(() => null));
  }
  if (stale()) return;
  if (got === 'late' || !got) {
    // 서버 음성이 실패하거나 늦으면 브라우저 음성으로라도 읽는다
    await speakBrowser(text, voice, lang, rate);
    return;
  }
  let url: string;
  let pumping: Promise<{ failed: boolean }> | null = null;
  if ('blob' in got) {
    keepAudio(key, Promise.resolve(got.blob));
    url = URL.createObjectURL(got.blob);
  } else {
    const s = streamToAudio(got.res, stale);
    url = s.url;
    pumping = s.done;
  }
  const audio = getPlayer() ?? new Audio();
  let rejected = false;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      audio.onended = null;
      audio.onerror = null;
      URL.revokeObjectURL(url);
      if (current?.audio === audio) current = null;
      resolve();
    };
    current = { audio, finish };
    audio.onended = finish;
    audio.onerror = () => {
      rejected = true;
      finish();
    };
    // 조각을 하나도 붙이지 못하고 끝났으면 기기 목소리로
    pumping?.then((r) => {
      if (!r.failed) return;
      rejected = true;
      finish();
    });
    audio.src = url;
    audio.playbackRate = rate;
    audio.muted = false;
    const p = audio.play();
    if (p && typeof p.catch === 'function')
      p.catch(() => {
        // iOS에서 사용자 동작 밖이라 막혔거나 파일을 못 열었다. 조용히 넘어가지 않고 브라우저 음성으로 읽는다
        rejected = true;
        finish();
      });
  });
  if (rejected && !stale()) await speakBrowser(text, voice, lang, rate);
}

/**
 * 읽기를 멈춘다. 기다리던 speak()는 바로 끝난다.
 * 말을 끊고 들어오기: 녹음기에 bargeIn을 켜면 목소리가 들리는 순간 이것을 부른다 (recorder.ts)
 */
export function stopSpeaking() {
  generation += 1;
  const c = current;
  current = null;
  if (c) {
    c.audio.pause();
    c.finish();
  }
  // 이미 끝난 읽기의 onended가 늦게 와도 다음 읽기를 건드리지 않게 비운다
  if (player && !player.paused) player.pause();
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

export interface ServerTranscript {
  text: string;
  segments: TimedSegment[];
  pauses: PauseSpan[];
  engine: string;
  /**
   * 말버릇("음", "어")과 더듬음까지 들린 그대로 받아 적었는지. 서버가 알려 준 값이고, 없으면 false.
   * OpenAI처럼 매끈하게 다듬어 적는 모델은 false라 말버릇 수를 그 글로 세지 않는다
   */
  verbatim: boolean;
}

export { STT_TIMEOUT_MS } from './sttTimeout.ts';

export interface TranscribeOptions {
  /** 잘 알아듣게 넘길 낱말 (회사 이름, 직무 용어, 내 경험에 나온 고유명사). 30개까지만 보낸다 */
  keyterms?: readonly string[];
  signal?: AbortSignal;
}

/** ms가 지나거나 outer가 끊기면 끊기는 신호. 다 쓰면 done()으로 타이머를 치운다 */
function timeoutSignal(ms: number, outer?: AbortSignal): { signal: AbortSignal; done: () => void } {
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  const t = setTimeout(abort, ms);
  if (outer?.aborted) ctrl.abort();
  else outer?.addEventListener('abort', abort, { once: true });
  return {
    signal: ctrl.signal,
    done: () => {
      clearTimeout(t);
      outer?.removeEventListener('abort', abort);
    },
  };
}

/**
 * 녹음 파일을 서버 받아쓰기 모델로 보낸다. 단어 시간 정보가 있으면 단어 사이 간격으로 끊김을 다시 잰다.
 * 받아쓰기 모델이 없거나 실패하거나 기다릴 시간(보통 40초, 서버 안 모델은 녹음 길이에 맞춰) 안에 답이 없으면 null (브라우저 결과를 그대로 쓴다).
 */
export async function transcribeAnswer(audio: Blob | null, lang: 'ko' | 'en' = 'ko', opts: TranscribeOptions = {}): Promise<ServerTranscript | null> {
  if (!audio || audio.size < 1000) return null;
  const status = await voiceStatus();
  if (status.stt === 'browser') return null;
  // 서버 안 받아쓰기 모델은 한국어만 알아서, 영어 답은 기기 받아쓰기(en-US) 결과를 쓴다
  if (lang === 'en' && status.stt === 'local') return null;
  const body = status.stt === 'local' ? await toWav16k(audio).catch(() => null) : audio;
  if (!body) return null;
  // 16kHz 16비트 모노 WAV는 초당 32,000바이트라 크기로 길이를 안다
  const wavSec = status.stt === 'local' && /wav/.test(body.type) ? Math.max(0, body.size - 44) / 32_000 : null;
  const { signal, done } = timeoutSignal(sttTimeoutFor(status.stt, wavSec), opts.signal);
  try {
    const headers = await voiceHeaders(body.type || 'audio/webm');
    const keyterms = encodeKeyterms(opts.keyterms);
    if (keyterms) headers['x-cc-keyterms'] = keyterms;
    const res = await fetch(lang === 'en' ? '/api/voice/stt?lang=en' : '/api/voice/stt', { method: 'POST', headers, body, signal });
    if (!res.ok) return null;
    usedVoice();
    const data = (await res.json()) as {
      text: string;
      words?: { text: string; start?: number | null; end?: number | null; startMs?: number; endMs?: number }[];
      engine?: string;
      verbatim?: boolean;
      unit?: string;
    };
    const words = (data.words ?? []).filter((w) => w && typeof w.text === 'string');
    const times = wordTimesMs(words, data.unit);
    const segments: TimedSegment[] = words.map((w, i) => ({ text: w.text, startMs: times[i].startMs, endMs: times[i].endMs }));
    const pauses: PauseSpan[] = [];
    if (segments.length) {
      if (segments[0].startMs > 300) pauses.push({ startMs: 0, durationMs: segments[0].startMs });
      for (let i = 1; i < segments.length; i++) {
        const gap = segments[i].startMs - segments[i - 1].endMs;
        if (gap >= 1200) pauses.push({ startMs: segments[i - 1].endMs, durationMs: gap });
      }
    }
    return { text: data.text ?? '', segments, pauses, engine: data.engine ?? status.stt, verbatim: data.verbatim === true };
  } catch {
    return null;
  } finally {
    done();
  }
}

/** 녹음(webm, mp4)을 16kHz 한 채널 16비트 WAV로 바꾼다. 서버 안 받아쓰기 모델이 읽는 꼴 */
export async function toWav16k(audio: Blob): Promise<Blob> {
  const ctx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(await audio.arrayBuffer());
  } finally {
    void ctx.close();
  }
  const rate = 16000;
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  const pcm = (await offline.startRendering()).getChannelData(0);
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new Blob([buf], { type: 'audio/wav' });
}

/** 형태소 분석기가 한 번에 받는 글 길이 (서버 /api/speech/morphs와 같다) */
const MORPH_MAX_CHARS = 20000;

/** 휴대폰 앱은 화면과 서버 주소가 달라 서버 주소를 앞에 붙인다 (웹은 같은 곳) */
export const apiBase = () => ((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '');

/**
 * 받아 적은 답변과 자소서 글을 형태소로 나눈다. 서버 분석기가 있으면 서버 것을, 없으면 이 기기에 받아 둔 모델(morph.ts)을 쓴다.
 * 둘 다 없거나 실패하면 null (글자 맞추기로 센다)
 */
export async function analyzeMorphs(text: string): Promise<Morph[] | null> {
  if (!text.trim()) return null;
  const status = await voiceStatus();
  const clipped = text.slice(0, MORPH_MAX_CHARS);
  return pickMorphs({
    server: () => (status.morph ? serverMorphs(clipped) : Promise.resolve(null)),
    device: () => deviceMorphs(clipped, status),
  });
}

async function serverMorphs(text: string): Promise<Morph[] | null> {
  const res = await fetch('/api/speech/morphs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  if (!res.ok) return null;
  return ((await res.json()) as { morphs: Morph[] }).morphs;
}

/** 받아 둔 모델이 있으면 기기에서 나눈다. 아직 없으면 이번에는 규칙으로 세고, 받아도 되는 환경이면 뒤에서 받아 다음 답부터 쓴다 */
async function deviceMorphs(text: string, status: VoiceStatus): Promise<Morph[] | null> {
  const pref = readMorphPref();
  if (pref === 'off') return null;
  if (await modelReady()) return analyzeOnDevice(text);
  if (status.morphDownload && canAutoDownload(pref, deviceEnv(isNativeApp()))) void downloadModel(apiBase(), status.morphDownload);
  return null;
}
