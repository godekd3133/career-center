import { analyzeSpeech, type AnswerFeedback, type AnswerRecord, type InterviewSession, type Morph, type OfflinePending, type SpeechMetrics } from '@cc/core';
import type { ServerTranscript } from './voice.ts';

/**
 * 연결이 끊긴 동안 한 답을 다시 연결되면 되살린다.
 * - 끊긴 곳에서 한 말 답은 서버 받아쓰기를 못 받아 글이 비고, 글 답은 평가를 못 받는다. 그 답에 offlinePending 표시를 남긴다
 * - 다시 연결되면(online 이벤트, 앱을 다시 열 때) 기기에 저장된 녹음으로 받아쓰기, 말하기 측정, 평가를 순서대로 다시 돌린다
 * - 평가 한도를 아끼려고 저절로 다시 하는 건 한 답에 한 번. 그 뒤로는 보고서의 "지금 다시 해 보기"로만 한다
 * - 녹음이 지워졌으면 조용히 그만두고 표시만 바꾼다
 * 이 파일은 브라우저 없이 시험할 수 있게 하는 일만 두고, 실제 저장소와 서버 호출은 pendingResume.ts가 넘겨준다.
 */

/** 끊김 때문에 평가를 못 받았을 때 답에 남기는 말 (보고서에 보인다) */
export const PENDING_EVAL_ERROR = '연결이 끊겨 평가를 아직 받지 못했어요.';
/** 녹음이 지워져 이어서 받지 못한 답에 남기는 말 */
export const AUDIO_GONE_ERROR = '연결이 끊긴 사이 한 답인데, 녹음이 남아 있지 않아 평가하지 못했어요.';

/** 서버에 닿지 못한 실패인지 (api.ts의 연결 실패 문구이거나 기기가 오프라인) */
export function isNetworkFailure(e: unknown, online: boolean, offlineMessage: string): boolean {
  if (!online) return true;
  const err = e as Error | undefined;
  return !!err && err.name !== 'AbortError' && err.message === offlineMessage;
}

/** 아직 이어서 받을 게 남은 답인지 */
export const isPending = (a: Pick<AnswerRecord, 'offlinePending'>): boolean => !!a.offlinePending && !a.offlinePending.gaveUp && (a.offlinePending.stt || a.offlinePending.eval);

/** 표시를 새로 붙인다. 이미 있으면 못 받은 것을 합친다 */
export function withPending(a: AnswerRecord, what: { stt?: boolean; eval?: boolean }, device: string, now = new Date()): AnswerRecord {
  const prev = a.offlinePending;
  const next: OfflinePending = { stt: !!(what.stt || prev?.stt), eval: !!(what.eval || prev?.eval), since: prev?.since ?? now.toISOString(), device: prev?.device ?? device, ...(prev?.autoTried ? { autoTried: true } : {}) };
  return { ...a, offlinePending: next };
}

/** 답을 찾는 열쇠. 받아쓰기가 바뀌면 글이 달라져서 sameAnswer 대신 질문과 답한 시각, 길이로 찾는다 */
export interface AnswerKey {
  questionId: string;
  answeredAt?: string;
  durationMs: number;
}
export const keyOf = (a: AnswerRecord): AnswerKey => ({ questionId: a.questionId, answeredAt: a.answeredAt, durationMs: a.durationMs });
const matches = (a: AnswerRecord, k: AnswerKey) => a.questionId === k.questionId && a.answeredAt === k.answeredAt && a.durationMs === k.durationMs;
export const findAnswer = (s: InterviewSession, k: AnswerKey) => s.answers.find((a) => matches(a, k));
/** 녹음 저장 칸의 몇 번째 답 (Interview.tsx가 저장할 때 쓴 attemptOf와 같다) */
export const attemptIndex = (s: InterviewSession, k: AnswerKey) => s.answers.filter((a) => a.questionId === k.questionId).findIndex((a) => matches(a, k));

/** 이 기기에서 이어서 받을 답 목록. auto면 저절로 한 번 해 본 답은 뺀다 */
export function pendingList(sessions: InterviewSession[], device: string, opts: { auto: boolean }): { sessionId: string; key: AnswerKey }[] {
  const out: { sessionId: string; key: AnswerKey }[] = [];
  for (const s of sessions)
    for (const a of s.answers) {
      const p = a.offlinePending;
      if (!p || !isPending(a)) continue;
      if (p.device && p.device !== device) continue;
      if (opts.auto && p.autoTried) continue;
      out.push({ sessionId: s.id, key: keyOf(a) });
    }
  return out;
}

/**
 * 서버 받아쓰기 결과로 말하기 측정을 다시 한다. 녹음기만 아는 값(목소리 높낮이와 크기, 목소리 데이터)은 처음 잰 값을 그대로 둔다.
 * 길이는 처음 잴 때 말이 끝난 뒤 침묵을 뺀 값을 쓴다
 */
export function remeasure(a: AnswerRecord, t: ServerTranscript, morphs: Morph[] | null): Pick<AnswerRecord, 'transcript' | 'rawTranscript' | 'segments' | 'pauses' | 'metrics'> {
  const old = a.metrics;
  const transcript = t.text.trim();
  const durationMs = old.durationSec > 0 ? Math.round(old.durationSec * 1000) : a.durationMs;
  const latency = old.startLatencySec > 0 ? Math.round(old.startLatencySec * 1000) : -1;
  const metrics: SpeechMetrics = analyzeSpeech({
    transcript,
    rawTranscript: t.text,
    durationMs,
    timeLimitSec: old.timeLimitSec || a.question.timeLimitSec,
    segments: t.segments,
    pauses: t.pauses,
    verbatim: t.verbatim,
    morphs: morphs ?? undefined,
    lang: old.lang === 'en' ? 'en' : undefined,
    // 처음 잴 때 말 막힘과 되풀이를 빼기로 했으면 다시 잴 때도 뺀다
    ...(old.fluencyExempt ? { fluencyExempt: true } : {}),
    ...(latency >= 0 ? { speechStartMs: latency } : {}),
  } as Parameters<typeof analyzeSpeech>[0]);
  return {
    transcript,
    rawTranscript: t.text,
    segments: t.segments,
    pauses: t.pauses,
    metrics: { ...metrics, ...(old.prosody ? { prosody: old.prosody } : {}), ...(old.voice ? { voice: old.voice } : {}) },
  };
}

/** 이어서 받기에 필요한 것. 실제 앱은 pendingResume.ts가 넘긴다 */
export interface ResumeDeps {
  device: string;
  online(): boolean;
  read(sessionId: string): InterviewSession | undefined;
  write(next: InterviewSession): void;
  loadAudio(sessionId: string, questionId: string, attempt: number): Promise<Blob | null>;
  /** 못 받으면 null */
  transcribe(audio: Blob, lang: 'ko' | 'en', s: InterviewSession): Promise<ServerTranscript | null>;
  morphs(text: string): Promise<Morph[] | null>;
  /** 평가 한 번. 다시 해 보기는 하지 않는다 (한도) */
  evaluate(s: InterviewSession, a: AnswerRecord): Promise<AnswerFeedback>;
  /** 면접을 마친 뒤 온 평가를 약점 지도에 넣고 바뀐 기록을 돌려준다 (settleLateWeakness) */
  settle(s: InterviewSession, a: AnswerRecord): InterviewSession;
  offlineMessage: string;
}

/** done: 다 받음, offline: 아직 연결이 없음, gave-up: 녹음이 없어 그만둠, failed: 연결은 됐는데 실패, skipped: 할 게 없음 */
export type ResumeOutcome = 'done' | 'offline' | 'gave-up' | 'failed' | 'skipped';

/** 기록에서 이 답만 바꿔 저장하고 바뀐 기록과 답을 돌려준다 */
function patch(deps: ResumeDeps, sessionId: string, k: AnswerKey, fn: (a: AnswerRecord) => AnswerRecord): { s: InterviewSession; a: AnswerRecord } | null {
  const s = deps.read(sessionId);
  const cur = s && findAnswer(s, k);
  if (!s || !cur) return null;
  const a = fn(cur);
  const next = { ...s, answers: s.answers.map((x) => (x === cur ? a : x)) };
  deps.write(next);
  return { s: next, a };
}

const setPending = (a: AnswerRecord, p: Partial<OfflinePending> | null): AnswerRecord => {
  if (p === null) {
    const { offlinePending: _drop, ...rest } = a;
    return rest;
  }
  return { ...a, offlinePending: { ...a.offlinePending!, ...p } };
};

/**
 * 답 하나를 이어서 받는다: 저장된 녹음으로 받아쓰기 → 말하기 측정 → 평가.
 * 단계마다 저장해서 중간에 끊겨도 받은 단계는 다시 하지 않는다.
 * mode가 auto면 저절로 한 번만 한다 (시작 전에 autoTried를 남긴다). 연결이 없어 서버에 닿지도 못했으면 그 표시를 되돌려 다음 연결 때 다시 한다
 */
export async function resumeAnswer(deps: ResumeDeps, sessionId: string, key: AnswerKey, mode: 'auto' | 'manual'): Promise<ResumeOutcome> {
  const s0 = deps.read(sessionId);
  const a0 = s0 && findAnswer(s0, key);
  if (!s0 || !a0 || !isPending(a0)) return 'skipped';
  const p0 = a0.offlinePending!;
  if (p0.device && p0.device !== deps.device) return 'skipped';
  if (mode === 'auto' && p0.autoTried) return 'skipped';
  if (!deps.online()) return 'offline';
  if (mode === 'auto') patch(deps, sessionId, key, (a) => setPending(a, { autoTried: true }));
  // 서버에 닿지 못했으면 한 번 쓴 것으로 치지 않는다
  const untry = () => {
    if (mode === 'auto') patch(deps, sessionId, key, (a) => (a.offlinePending ? setPending(a, { autoTried: false }) : a));
  };

  if (p0.stt) {
    const attempt = attemptIndex(s0, key);
    const audio = attempt >= 0 ? await deps.loadAudio(sessionId, key.questionId, attempt).catch(() => null) : null;
    if (!audio) {
      // 녹음이 지워졌으면 조용히 그만두고, 평가 없이 약점 지도에 한 번 넣는다
      const r = patch(deps, sessionId, key, (a) => ({ ...setPending(a, { gaveUp: 'audio-gone' }), feedbackError: AUDIO_GONE_ERROR }));
      if (r) deps.write(deps.settle(r.s, r.a));
      return 'gave-up';
    }
    const cur = deps.read(sessionId)!;
    const t = await deps.transcribe(audio, a0.metrics.lang === 'en' ? 'en' : 'ko', cur).catch(() => null);
    if (t) {
      const morphs = a0.metrics.lang === 'en' ? null : await deps.morphs(t.text).catch(() => null);
      patch(deps, sessionId, key, (a) => setPending({ ...a, ...remeasure(a, t, morphs) }, { stt: false, eval: true }));
    } else {
      if (!deps.online()) {
        untry();
        return 'offline';
      }
      // 연결은 됐는데 서버가 받아 적지 않으면(영어 답, 서버 받아쓰기가 없는 환경, 서버 오류) 연결이 있을 때 한 답처럼 기기 받아쓰기 글로 평가한다.
      // 기기 글도 없으면 평가할 수 없어 다음 시도를 기다린다
      if (!a0.transcript.trim()) return 'failed';
      patch(deps, sessionId, key, (a) => setPending(a, { stt: false, eval: true }));
    }
  }

  const s1 = deps.read(sessionId);
  const a1 = s1 && findAnswer(s1, key);
  if (!s1 || !a1) return 'skipped';
  try {
    const fb = await deps.evaluate(s1, a1);
    const r = patch(deps, sessionId, key, (a) => ({ ...setPending(a, null), feedback: fb, feedbackError: undefined }));
    if (r) deps.write(deps.settle(r.s, r.a));
    return 'done';
  } catch (e) {
    const offline = isNetworkFailure(e, deps.online(), deps.offlineMessage);
    patch(deps, sessionId, key, (a) => ({ ...setPending(a, { eval: true }), feedbackError: offline ? PENDING_EVAL_ERROR : (e as Error).message }));
    if (offline) {
      untry();
      return 'offline';
    }
    return 'failed';
  }
}
