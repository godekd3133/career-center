import type { PauseSpan, TimedSegment } from '@cc/core';

/**
 * 질문 읽어주기와 답변 받아쓰기.
 * 서버에 음성 API 키가 있으면 최신 모델(ElevenLabs, OpenAI)을 쓰고, 없으면 브라우저 음성으로 돌아간다.
 */

export interface VoiceStatus {
  tts: 'elevenlabs' | 'openai' | 'browser';
  stt: 'elevenlabs' | 'openai' | 'browser';
}

let statusPromise: Promise<VoiceStatus> | null = null;
export function voiceStatus(): Promise<VoiceStatus> {
  statusPromise ??= fetch('/api/voice/status')
    .then((r) => (r.ok ? r.json() : { tts: 'browser', stt: 'browser' }))
    .catch(() => ({ tts: 'browser', stt: 'browser' }));
  return statusPromise;
}

let current: HTMLAudioElement | null = null;

/** 브라우저 음성 중 가장 자연스러운 한국어 목소리 고르기 */
function bestKoreanVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('ko'));
  const score = (v: SpeechSynthesisVoice) =>
    (/premium|enhanced|neural|natural|online/i.test(v.name) ? 4 : 0) + (/google/i.test(v.name) ? 2 : 0) + (/yuna|sora|minsu|heami|injoon|sunhi/i.test(v.name) ? 1 : 0) + (v.localService ? 0 : 1);
  return voices.sort((a, b) => score(b) - score(a))[0];
}

function speakBrowser(text: string, voice = 0): Promise<void> {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve();
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR';
    // 기기 목소리가 하나뿐이어도 사람마다 조금씩 다르게 들리도록 높낮이를 바꾼다
    u.rate = [1, 1.06, 0.96, 1.02][voice % 4];
    u.pitch = [1, 1.25, 0.8, 1.1][voice % 4];
    const voices = window.speechSynthesis.getVoices().filter((x) => x.lang.toLowerCase().startsWith('ko'));
    const v = voice > 0 && voices.length > 1 ? voices[voice % voices.length] : bestKoreanVoice();
    if (v) u.voice = v;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
    window.setTimeout(resolve, Math.max(4000, text.length * 220));
  });
}

export async function speak(text: string, style: 'warm' | 'deep' | 'poker' = 'warm', voice = 0): Promise<void> {
  stopSpeaking();
  const status = await voiceStatus();
  if (status.tts === 'browser') return speakBrowser(text, voice);
  try {
    const res = await fetch('/api/voice/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, style, voice }) });
    if (!res.ok) throw new Error(String(res.status));
    const url = URL.createObjectURL(await res.blob());
    const audio = new Audio(url);
    current = audio;
    await new Promise<void>((resolve) => {
      audio.onended = () => resolve();
      audio.onerror = () => resolve();
      // stopSpeaking()으로 멈추면 끝난 것으로 본다 (건너뛰기)
      audio.onpause = () => resolve();
      audio.play().catch(() => resolve());
    });
    URL.revokeObjectURL(url);
  } catch {
    // 서버 음성이 실패하면 브라우저 음성으로라도 읽는다
    await speakBrowser(text, voice);
  }
}

export function stopSpeaking() {
  current?.pause();
  current = null;
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

export interface ServerTranscript {
  text: string;
  segments: TimedSegment[];
  pauses: PauseSpan[];
  engine: string;
}

/**
 * 녹음 파일을 서버 받아쓰기 모델로 보낸다. 단어 시간 정보가 있으면 단어 사이 간격으로 끊김을 다시 잰다.
 * 받아쓰기 모델이 없거나 실패하면 null (브라우저 결과를 그대로 쓴다).
 */
export async function transcribeAnswer(audio: Blob | null): Promise<ServerTranscript | null> {
  if (!audio || audio.size < 1000) return null;
  const status = await voiceStatus();
  if (status.stt === 'browser') return null;
  try {
    const res = await fetch('/api/voice/stt', { method: 'POST', headers: { 'content-type': audio.type || 'audio/webm' }, body: audio });
    if (!res.ok) return null;
    const data = (await res.json()) as { text: string; words: { text: string; start: number; end: number }[]; engine: string };
    const words = data.words;
    const segments: TimedSegment[] = words.map((w) => ({ text: w.text, startMs: Math.round(w.start * 1000), endMs: Math.round(w.end * 1000) }));
    const pauses: PauseSpan[] = [];
    if (words.length) {
      if (words[0].start > 0.3) pauses.push({ startMs: 0, durationMs: Math.round(words[0].start * 1000) });
      for (let i = 1; i < words.length; i++) {
        const gap = words[i].start - words[i - 1].end;
        if (gap >= 1.2) pauses.push({ startMs: Math.round(words[i - 1].end * 1000), durationMs: Math.round(gap * 1000) });
      }
    }
    return { text: data.text, segments, pauses, engine: data.engine };
  } catch {
    return null;
  }
}
