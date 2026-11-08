import { analyzeSpeech, type PauseSpan, type SpeechMetrics, type TimedSegment } from '@cc/core';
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
export async function measureAnswer(r: RecorderResult, timeLimitSec: number, fallbackText = ''): Promise<MeasuredAnswer> {
  const server = await transcribeAnswer(r.audio);
  const transcript = (server?.text || r.transcript || fallbackText).trim();
  const rawTranscript = server?.text || r.rawTranscript;
  const segments = server?.segments.length ? server.segments : r.segments;
  const pauses = server?.segments.length ? server.pauses : r.pauses;
  const morphs = await analyzeMorphs(transcript);
  const metrics = analyzeSpeech({
    transcript,
    rawTranscript,
    durationMs: r.durationMs,
    timeLimitSec,
    pauses,
    segments,
    verbatim: !!server?.text,
    prosody: r.prosody,
    morphs: morphs ?? undefined,
  });
  return { transcript, rawTranscript, segments, pauses, metrics, server };
}
