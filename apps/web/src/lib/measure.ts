import { analyzeSpeech, filterCarNoise, findDriveCommand, type AnalyzeInput, type PauseSpan, type SpeechMetrics, type TimedSegment } from '@cc/core';
import type { RecorderResult } from './recorder.ts';
import { clipSpeechEnd, detectFilledPauses, type TimeSpan } from './speechTiming.ts';
import { analyzeMorphs, transcribeAnswer, type ServerTranscript } from './voice.ts';

export interface MeasuredAnswer {
  transcript: string;
  rawTranscript: string;
  segments: TimedSegment[];
  pauses: PauseSpan[];
  metrics: SpeechMetrics;
  server: ServerTranscript | null;
  /**
   * 소리만으로 찾은 "음~", "어~" 같은 머뭇거림 소리 구간. 들린 그대로 받아 적은 글이 없을 때(브라우저 받아쓰기, OpenAI)만 잰다.
   * 들린 그대로 받아 적었으면 글에서 세므로 없다. 영어 답과 운전 중 답에서도 없다
   */
  filledPauses?: TimeSpan[];
}

export interface MeasureOptions {
  driving?: boolean;
  lang?: 'ko' | 'en';
  /** 받아쓰기 서버가 잘 알아듣게 넘길 낱말 (회사 이름, 직무 용어 등). 30개까지 */
  keyterms?: readonly string[];
  /** 말 막힘과 되풀이를 점수와 안내에서 빼기 (답하기 설정, lib/answerPrefs.ts) */
  fluencyExempt?: boolean;
}

/** 다 말한 뒤 이만큼만 남기고 답변 길이를 자른다. 운전 중에는 말이 멈춘 뒤 넉넉히 기다려서 1초를 둔다 */
const TAIL_MS = 300;
const DRIVE_TAIL_MS = 1000;

/** core가 아직 모르는 칸이 있어도 넘길 수 있게 (core가 받기 시작하면 바로 쓰인다) */
type AnalyzeInputNext = AnalyzeInput & { speechStartMs?: number; filledPauses?: number };

/**
 * 녹음을 마친 답변을 받아 적고 잰다. 화면마다 같은 순서로 하도록 한 군데에 모았다.
 * 서버 받아쓰기 모델이 있으면 그 결과를 쓴다. 말버릇 수는 서버가 들린 그대로 받아 적었다고 알려 준(verbatim) 때만 글에서 센다.
 * 서버에 형태소 분석기가 있으면 받아 적은 글을 나눠 흐린 말끝과 이어 붙인 문장을 더 정확히 센다.
 * 녹음 파일은 여기서 저장하지 않는다 (다시 듣기는 answerAudio.ts).
 */
export async function measureAnswer(r: RecorderResult, timeLimitSec: number, fallbackText = '', opts: MeasureOptions = {}): Promise<MeasuredAnswer> {
  const en = opts.lang === 'en';
  const server = await transcribeAnswer(r.audio, en ? 'en' : 'ko', { keyterms: opts.keyterms });
  // 운전 중이면 네비 안내음과 말 명령("다음 질문")을 답에서 뺀다
  const clean = (t: string) => (opts.driving ? findDriveCommand(filterCarNoise(t).text).answer : t);
  const transcript = clean((server?.text || r.transcript || fallbackText).trim());
  const rawTranscript = clean(server?.text || r.rawTranscript);
  const segments = server?.segments.length ? server.segments : r.segments;
  const pauses = server?.segments.length ? server.pauses : r.pauses;
  const verbatim = server?.verbatim === true;
  // 형태소 분석은 한국어만. 영어 답은 영어 말버릇과 분당 단어로 잰다
  const morphs = en ? null : await analyzeMorphs(transcript);
  // 다 말하고 멈춤을 누르기까지 기다린 침묵은 뺀다. 마지막 소리와 서버가 준 마지막 단어 끝 중 늦은 쪽 기준
  const durationMs = clipSpeechEnd(r.durationMs, [r.speechEndMs, server?.segments.at(-1)?.endMs ?? -1], opts.driving ? DRIVE_TAIL_MS : TAIL_MS);
  const filledPauses =
    !verbatim && !en && !opts.driving && !opts.fluencyExempt && r.flux
      ? detectFilledPauses({ intervalMs: r.prosody.intervalMs, pitches: r.prosody.pitches, voiced: r.prosody.voiced, flux: r.flux }).filter((p) => p.startMs < durationMs)
      : undefined;
  const input: AnalyzeInputNext = {
    transcript,
    rawTranscript,
    durationMs,
    timeLimitSec,
    driving: opts.driving,
    ...(opts.fluencyExempt ? { fluencyExempt: true } : {}),
    lang: en ? 'en' : undefined,
    pauses,
    segments,
    verbatim,
    prosody: r.prosody,
    morphs: morphs ?? undefined,
    // 첫마디까지 걸린 시간: 목소리 감지가 잡은 때. core가 받으면 받아쓰기 시각보다 먼저 쓴다
    ...(r.speechStartMs >= 0 ? { speechStartMs: r.speechStartMs } : {}),
    ...(filledPauses ? { filledPauses: filledPauses.length } : {}),
  };
  const metrics = analyzeSpeech(input);
  return { transcript, rawTranscript, segments, pauses, metrics, server, ...(filledPauses ? { filledPauses } : {}) };
}
