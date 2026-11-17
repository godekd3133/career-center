import { analyzeSpeech, filterCarNoise, findDriveCommand, type PauseSpan, type SpeechMetrics, type TimedSegment } from '@cc/core';
import type { RecorderResult } from './recorder.ts';
import { analyzeMorphs, transcribeAnswer, type ServerTranscript } from './voice.ts';

export interface MeasuredAnswer {
  transcript: string;
  rawTranscript: string;
  segments: TimedSegment[];
  pauses: PauseSpan[];
  metrics: SpeechMetrics;
  server: ServerTranscript | null;
}

/**
 * 녹음을 마친 답변을 받아 적고 잰다. 화면마다 같은 순서로 하도록 한 군데에 모았다.
 * 서버 받아쓰기 모델이 있으면 그 결과(말버릇까지 그대로)를 쓰고, 녹음은 바로 버린다.
 * 서버에 형태소 분석기가 있으면 받아 적은 글을 나눠 흐린 말끝과 이어 붙인 문장을 더 정확히 센다.
 */
export async function measureAnswer(r: RecorderResult, timeLimitSec: number, fallbackText = '', opts: { driving?: boolean; lang?: 'ko' | 'en' } = {}): Promise<MeasuredAnswer> {
  const en = opts.lang === 'en';
  const server = await transcribeAnswer(r.audio, en ? 'en' : 'ko');
  // 운전 중이면 네비 안내음과 말 명령("다음 질문")을 답에서 뺀다
  const clean = (t: string) => (opts.driving ? findDriveCommand(filterCarNoise(t).text).answer : t);
  const transcript = clean((server?.text || r.transcript || fallbackText).trim());
  const rawTranscript = clean(server?.text || r.rawTranscript);
  const segments = server?.segments.length ? server.segments : r.segments;
  const pauses = server?.segments.length ? server.pauses : r.pauses;
  // 형태소 분석은 한국어만. 영어 답은 영어 말버릇과 분당 단어로 잰다
  const morphs = en ? null : await analyzeMorphs(transcript);
  const metrics = analyzeSpeech({
    transcript,
    rawTranscript,
    // 운전 중에는 말이 멈춘 뒤 넉넉히 기다려서, 마지막으로 말한 때까지만 잰다
    durationMs: opts.driving && r.speechEndMs > 0 ? Math.min(r.durationMs, r.speechEndMs + 1000) : r.durationMs,
    timeLimitSec,
    driving: opts.driving,
    lang: en ? 'en' : undefined,
    pauses,
    segments,
    verbatim: !!server?.text,
    prosody: r.prosody,
    morphs: morphs ?? undefined,
  });
  return { transcript, rawTranscript, segments, pauses, metrics, server };
}
