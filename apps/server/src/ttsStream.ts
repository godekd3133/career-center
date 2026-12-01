import { createWriteStream, type WriteStream } from 'node:fs';
import { once } from 'node:events';
import { unlink } from 'node:fs/promises';
import type { Response } from 'express';
import { ProviderError } from './providers/types.ts';
import { addMicros, ttsMicros } from './plan.ts';
import { ELEVEN_SETTINGS, elevenMeter, synthesize, ttsCache, ttsCacheKey, ttsEngine, ttsStyle, ttsVoiceOf, type BeforePaid, type TtsStyle } from './voice.ts';

/**
 * 읽어주기 스트리밍 (2026-12-01). 꼬리질문처럼 그때 만든 문장을 빨리 들려주려고, 음성 회사가 보내는 소리를 받는 대로 화면에 흘려 보낸다.
 * - ElevenLabs: /stream 주소와 낮은 지연 모델(기본 eleven_flash_v2_5, ELEVENLABS_TTS_MODEL로 바꾼다). mp3
 * - OpenAI: /v1/audio/speech는 받는 대로 조각(chunked)으로 보낸다. mp3
 * - OpenRouter(구글 목소리)는 소리 형식이 pcm뿐이라 예전처럼 다 받은 뒤 WAV로 보낸다
 * 메모리: 조각을 모아 두지 않는다. 화면이 늦게 받으면(write가 false) 음성 회사에서 읽기를 멈추고 기다린다.
 *   캐시는 조각을 캐시 폴더의 임시 파일에 쓰다가 다 받으면 이름을 바꿔 넣는다 (지금 캐시 열쇠 그대로)
 * 값: 음성 회사는 글자 수로 받으므로 소리가 오기 시작할 때(응답 머리) 글자 수로 센다. 중간에 끊겨도 이미 나간 값이다.
 *   캐시에서 꺼낸 소리는 0이다. 한도 확인(beforePaid)은 음성 회사를 부르기 바로 전에 한다
 */

export type SpeechSource = { type: string; data: Buffer } | { type: string; key: string; body: ReadableStream<Uint8Array>; stop: AbortController };

/** 음성 회사 응답 머리를 기다리는 시간. 머리가 온 뒤로는 소리가 다 올 때까지 이만큼 더 기다린다 */
const HEAD_TIMEOUT_MS = 20_000;
const BODY_TIMEOUT_MS = 60_000;
const FAIL = '목소리를 만들지 못했어요. 잠시 후 다시 해 주세요.';

const typeOf = (audio: Buffer) => (audio.subarray(0, 4).toString() === 'RIFF' ? 'audio/wav' : 'audio/mpeg');

/** 지금 엔진으로 소리를 연다. 캐시에 있으면 그것을, 스트리밍이 되는 엔진이면 흘려 받을 몸통을 돌려준다 */
export async function openSpeech(text: string, style: TtsStyle, voice: number, lang: 'ko' | 'en', beforePaid?: BeforePaid, signal?: AbortSignal): Promise<SpeechSource> {
  const engine = ttsEngine();
  if (engine === 'browser') throw new ProviderError('지금은 사람 같은 목소리를 쓸 수 없어요. 기기 기본 목소리로 들려 드릴게요.', 400);
  if (engine === 'openrouter') {
    const data = await synthesize(text, style, voice, lang, beforePaid);
    return { type: typeOf(data), data };
  }
  const { model, voiceId } = ttsVoiceOf(engine, style, voice);
  const key = ttsCacheKey({ provider: engine, model, voiceId, style, lang, voice, text });
  const cached = await ttsCache.get(key);
  if (cached) return { type: typeOf(cached), data: cached };
  await beforePaid?.();

  const stop = new AbortController();
  const onAbort = () => stop.abort();
  if (signal?.aborted) stop.abort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  const head = setTimeout(() => stop.abort(), HEAD_TIMEOUT_MS);
  let res: globalThis.Response;
  try {
    res = engine === 'elevenlabs' ? await elevenStream(text, style, lang, model, voiceId, stop.signal) : await openaiStream(text, style, voice, lang, model, voiceId, stop.signal);
  } catch (err) {
    signal?.removeEventListener('abort', onAbort);
    if (err instanceof ProviderError) throw err;
    throw new ProviderError(FAIL);
  } finally {
    clearTimeout(head);
  }
  if (!res.ok || !res.body) {
    signal?.removeEventListener('abort', onAbort);
    await res.body?.cancel().catch(() => undefined);
    throw new ProviderError(FAIL);
  }
  // 글자 수로 받는 값이라 소리가 오기 시작할 때 센다
  addMicros(engine === 'elevenlabs' ? ttsMicros(elevenMeter(model), text.length) : ttsMicros('openai', text.length));
  const body = setTimeout(() => stop.abort(), BODY_TIMEOUT_MS);
  stop.signal.addEventListener('abort', () => clearTimeout(body), { once: true });
  return { type: 'audio/mpeg', key, body: res.body, stop };
}

function elevenStream(text: string, style: TtsStyle, lang: 'ko' | 'en', model: string, voiceId: string, signal: AbortSignal) {
  const set = ELEVEN_SETTINGS[style] ?? ELEVEN_SETTINGS.warm;
  return fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY!, 'content-type': 'application/json' },
    body: JSON.stringify({
      text,
      model_id: model,
      // 읽을 말을 정해 둔다 (Flash v2.5와 Turbo v2.5만 받는 값이라 그 모델에만). 짧은 한국어 문장을 다른 말로 읽는 일을 막는다
      ...(/flash|turbo/i.test(model) ? { language_code: lang } : {}),
      voice_settings: { stability: set.stability, similarity_boost: 0.75, style: set.style, speed: set.speed },
    }),
    signal,
  });
}

function openaiStream(text: string, style: TtsStyle, index: number, lang: 'ko' | 'en', model: string, voiceId: string, signal: AbortSignal) {
  return fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
    signal,
    body: JSON.stringify({
      model,
      voice: voiceId,
      input: text,
      instructions: index === 0 ? ttsStyle(style, lang) : '토론 면접에 참가한 한국인 취업 준비생. 자연스러운 구어체, 약간 긴장했지만 자신 있게.',
      response_format: 'mp3',
    }),
  });
}

/** 캐시 파일 하나에 쓰는 최대 크기. 넘으면 캐시에 넣지 않고 화면에만 보낸다 */
const CACHE_PART_MAX = 8 * 1024 * 1024;

/** 쓰고, 받는 쪽이 밀려 있으면 비워질 때까지 기다린다. 그사이 닫히면 기다림을 끝낸다 */
async function write(stream: NodeJS.WritableStream, chunk: Uint8Array) {
  if (stream.write(chunk)) return;
  const ac = new AbortController();
  await Promise.race([once(stream, 'drain', { signal: ac.signal }), once(stream, 'close', { signal: ac.signal })]).catch(() => undefined);
  ac.abort();
}

/**
 * 소리를 화면에 보낸다. 몸통이면 받는 대로 흘려 보내고, 다 받으면 캐시에 넣는다.
 * 화면이 연결을 끊으면 음성 회사 요청도 멈추고, 반쯤 받은 캐시 파일은 지운다
 */
export async function sendSpeech(res: Response, src: SpeechSource): Promise<void> {
  res.set('content-type', src.type).set('cache-control', 'private, max-age=86400');
  if ('data' in src) {
    res.send(src.data);
    return;
  }
  // 브라우저와 사이 프록시가 모아 두지 않게
  res.set('x-accel-buffering', 'no');
  res.flushHeaders();
  const closed = () => {
    if (!res.writableFinished) src.stop.abort();
  };
  res.on('close', closed);
  let file: WriteStream | null = null;
  let tmp = '';
  let size = 0;
  try {
    tmp = await ttsCache.tempFile(src.key);
    file = createWriteStream(tmp);
    file.on('error', () => undefined);
  } catch {
    file = null;
  }
  const reader = src.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.length) continue;
      size += value.length;
      if (file && size > CACHE_PART_MAX) {
        file.destroy();
        file = null;
        await unlink(tmp).catch(() => undefined);
      }
      if (file) await write(file, value);
      if (res.destroyed) throw new Error('closed');
      await write(res, value);
    }
    res.end();
    if (file) {
      const f = file;
      file = null;
      f.end();
      await once(f, 'close');
      if (size > 1000) await ttsCache.adopt(src.key, tmp, size).catch(() => unlink(tmp).catch(() => undefined));
      else await unlink(tmp).catch(() => undefined);
    }
  } catch {
    src.stop.abort();
    await reader.cancel().catch(() => undefined);
    // 머리는 이미 보냈으니 연결을 끊어 화면이 실패로 알게 한다 (화면은 기기 목소리로 읽는다)
    res.destroy();
  } finally {
    src.stop.abort();
    res.off('close', closed);
    if (file) {
      file.destroy();
      await unlink(tmp).catch(() => undefined);
    }
  }
}
