import type { InterviewSession } from '@cc/core';
import { api, OFFLINE } from './api.ts';
import { getAnswerAudioBlob } from './answerAudio.ts';
import { evaluateArgs, settleLateWeakness } from './answerEval.ts';
import { answerKeyterms } from './keyterms.ts';
import { deviceId } from './notify.ts';
import { isPending, pendingList, resumeAnswer, type AnswerKey, type ResumeDeps, type ResumeOutcome } from './pendingAnswers.ts';
import { getSession, readProfile, readSessions, readSettings, saveSession } from './store.ts';
import { runSummary } from './summaryJob.ts';
import { analyzeMorphs, transcribeAnswer } from './voice.ts';

/**
 * 연결이 끊긴 동안 한 답 이어서 받기를 앱에 붙인다 (일 순서는 pendingAnswers.ts).
 * - 앱을 열 때, 다시 연결될 때(online), 화면으로 돌아올 때 한 번씩 돈다
 * - 한 번에 하나만 돈다. 탭을 여러 개 열어도 Web Locks로 한 탭만 돈다
 * - 면접 화면이 열려 있으면 그 화면이 들고 있는 기록을 고친다 (화면이 옛 기록으로 덮어쓰지 않게)
 */

type Owner = { read: () => InterviewSession; write: (s: InterviewSession) => void };
const owners = new Map<string, Owner>();

/** 면접 화면이 열려 있는 동안 그 기록을 화면을 거쳐 고치게 한다. 돌려준 함수로 푼다 */
export function ownSession(id: string, owner: Owner): () => void {
  owners.set(id, owner);
  return () => {
    if (owners.get(id) === owner) owners.delete(id);
  };
}

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

const deps: ResumeDeps = {
  device: deviceId(),
  online,
  read: (id) => owners.get(id)?.read() ?? getSession(id),
  write: (s) => {
    const o = owners.get(s.id);
    if (o) o.write(s);
    else saveSession(s);
  },
  loadAudio: getAnswerAudioBlob,
  transcribe: (audio, lang, s) => transcribeAnswer(audio, lang, { keyterms: answerKeyterms(s.target, readProfile()) }),
  morphs: analyzeMorphs,
  evaluate: (s, a) => api.evaluate(evaluateArgs(s, a, { profile: readProfile(), tone: readSettings().coachTone })),
  settle: settleLateWeakness,
  offlineMessage: OFFLINE,
};

/** 이 기기의 기기 표시 (답에 남긴다) */
export const pendingDevice = () => deps.device;

/**
 * 녹음을 마쳤는데 서버 받아쓰기를 못 받은 게 연결이 끊겨서인지.
 * 서버에 받아쓰기 모델이 없어서 기기 받아쓰기를 쓴 경우와 가르려고, 기기가 온라인이라고 하면 서버에 한 번 물어본다
 */
export async function sttMissedOffline(audio: Blob | null, serverTranscript: unknown): Promise<boolean> {
  if (serverTranscript || !audio || audio.size < 1000) return false;
  if (!online()) return true;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch('/api/voice/status', { signal: ctrl.signal, cache: 'no-store' });
    return r.status >= 502;
  } catch {
    return true;
  } finally {
    clearTimeout(t);
  }
}

/** 평가 실패가 연결이 끊겨서인지 */
export const evalFailedOffline = (e: unknown) => !online() || (e as Error)?.message === OFFLINE;

let queue: Promise<unknown> = Promise.resolve();
/** 한 번에 하나만 (이 탭 안) */
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn, fn);
  queue = p.catch(() => undefined);
  return p;
}
/** 여러 탭 가운데 하나만. Web Locks가 없으면 이 탭 안에서만 막는다 */
async function acrossTabs(fn: () => Promise<void>): Promise<void> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) return fn();
  await locks.request('cc-pending-answers', { ifAvailable: true }, async (lock) => {
    if (lock) await fn();
  });
}

/** 기록 하나에 이어서 받을 게 다 끝났고 전체 정리가 없으면 정리를 받는다 (끊긴 채 마친 면접은 정리도 못 받았다) */
function afterSession(sessionId: string) {
  const s = deps.read(sessionId);
  if (!s || s.status !== 'completed' || s.summary || s.single || s.provider === 'demo') return;
  if (s.answers.some(isPending)) return;
  void runSummary(sessionId);
}

let autoRun: Promise<void> | null = null;
/** 이 기기에서 기다리는 답을 저절로 한 번씩 이어서 받는다. 이미 돌고 있으면 그 일을 돌려준다 */
export function resumePending(): Promise<void> {
  if (autoRun) return autoRun;
  if (!online()) return Promise.resolve();
  const sessions = () => readSessions().map((s) => owners.get(s.id)?.read() ?? s);
  if (!pendingList(sessions(), deps.device, { auto: true }).length) return Promise.resolve();
  autoRun = exclusive(() =>
    acrossTabs(async () => {
      for (const { sessionId, key } of pendingList(sessions(), deps.device, { auto: true })) {
        const out = await resumeAnswer(deps, sessionId, key, 'auto');
        if (out === 'offline') break;
        afterSession(sessionId);
      }
    }),
  ).finally(() => {
    autoRun = null;
  });
  return autoRun;
}

/** 보고서의 "지금 다시 해 보기": 저절로 한 번 해 본 뒤에도 사용자가 누르면 한 번 더 한다 */
export function retryPendingNow(sessionId: string, key: AnswerKey): Promise<ResumeOutcome> {
  return exclusive(async () => {
    const out = await resumeAnswer(deps, sessionId, key, 'manual');
    afterSession(sessionId);
    return out;
  });
}

let started = false;
/** main.tsx가 기록을 연 뒤 한 번 부른다 */
export function startPendingResume() {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('online', () => void resumePending());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void resumePending();
  });
  void resumePending();
}
