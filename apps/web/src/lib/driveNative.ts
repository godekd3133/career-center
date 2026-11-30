import { DRIVE_LINES, DRIVE_NATIVE_TIMING, driveCommandTable, driveSpeechJobs, type DriveQueueItem, type NativeDriveAnswer } from '@cc/core';
import { bridge } from './drive.ts';
import type { RecorderResult } from './recorder.ts';
import { usedVoice, voiceHeaders, voiceStatus } from './voice.ts';

/**
 * 아이폰 앱에서 화면이 잠겨도 이어 가는 운전 모드 (앱 쪽은 MainViewController.swift의 DriveRunner).
 * 앱이 질문 읽기 → 녹음 → 말 멈춤 → 다음 질문을 돌리고, 웹은 녹음을 받아 가서 받아쓰고 평가한다.
 * 예전 앱, 안드로이드, 브라우저는 이 길을 쓰지 않는다 (driveInfo가 없으면 웹이 그대로 진행)
 */

let supported: Promise<boolean> | null = null;
/** 이 기기에서 앱이 운전 모드를 진행할 수 있는지 */
export function nativeDriveSupported(): Promise<boolean> {
  const b = bridge();
  if (!b) return Promise.resolve(false);
  return (supported ??= b
    .nativePromise!('DriveMode', 'driveInfo')
    .then((r) => !!(r as { queue?: boolean } | undefined)?.queue)
    .catch(() => false));
}

const call = <T = unknown>(method: string, options?: unknown) => {
  const b = bridge();
  return b ? (b.nativePromise!('DriveMode', method, options) as Promise<T>) : Promise.reject(new Error('no bridge'));
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** 서버 목소리 하나를 받아 base64로. 서버 목소리를 쓸 수 없으면 null (앱이 기기 목소리로 읽는다) */
export async function speechAudio(text: string, style: 'warm' | 'deep' | 'poker' | 'pressure', voice: number, lang: 'ko' | 'en'): Promise<string | null> {
  const status = await voiceStatus();
  if (status.tts === 'browser') return null;
  try {
    const res = await fetch('/api/voice/tts', { method: 'POST', headers: await voiceHeaders('application/json'), body: JSON.stringify({ text, style, voice, ...(lang === 'en' ? { lang } : {}) }) });
    if (!res.ok) return null;
    const audio = await blobToBase64(await res.blob());
    usedVoice();
    return audio;
  } catch {
    return null;
  }
}

/**
 * 출발 전에 질문과 사이 말 목소리를 미리 받는다. waitMs까지 온 것만 바로 넘기고, 늦게 온 건 받는 대로 앱에 더 넘긴다
 * (그 사이 화면이 꺼지면 늦은 질문은 기기 목소리로 읽는다)
 */
async function prepareSpeech(items: DriveQueueItem[], style: 'warm' | 'deep' | 'poker' | 'pressure', lang: 'ko' | 'en', waitMs: number): Promise<Record<string, string>> {
  const got: Record<string, string> = {};
  let started = false;
  const jobs = driveSpeechJobs(items).map(async (j) => {
    const audio = await speechAudio(j.text, style, j.voice, lang);
    if (!audio) return;
    if (started) void call('driveUpdate', { audio: { [j.key]: audio } }).catch(() => undefined);
    else got[j.key] = audio;
  });
  await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, waitMs))]);
  started = true;
  return { ...got };
}

export interface NativeDriveStart {
  items: DriveQueueItem[];
  style: 'warm' | 'deep' | 'poker' | 'pressure';
  lang: 'ko' | 'en';
  /** 이어 할 때는 "이어서 할게요"를 먼저 읽는다 */
  intro?: 'resume';
  /** 목소리를 미리 받는 최대 시간 */
  waitMs?: number;
  /** 이게 끝난 뒤에 앱이 읽기 시작한다 (웹이 읽고 있는 "준비하고 있어요"와 겹치지 않게) */
  after?: Promise<unknown>;
}

/** 앱에 운전 모드 진행을 넘긴다. 기기 받아쓰기로 말 명령을 들을 수 있으면 commands가 true */
export async function startNativeDrive(o: NativeDriveStart): Promise<{ commands: boolean }> {
  const audio = await prepareSpeech(o.items, o.style, o.lang, o.waitMs ?? 20_000);
  await o.after;
  const r = await call<{ commands?: boolean }>('driveStart', { items: o.items, audio, lines: DRIVE_LINES, timing: DRIVE_NATIVE_TIMING, commands: driveCommandTable(), lang: o.lang, intro: o.intro });
  return { commands: !!r?.commands };
}

export interface NativeDriveState {
  phase: 'idle' | 'asking' | 'recording' | 'holding' | 'thinking' | 'paused' | 'done';
  questionId: string;
  itemId: string;
  reason: string;
  pending: number;
  active: boolean;
}

export const nativeDrive = {
  pause: (reason: 'voice' | 'route' = 'voice') => call('drivePause', { reason }).catch(() => undefined),
  /** items를 주면 그 줄로 바꿔 이어 간다. 앱이 이미 꺼졌으면 false (그때는 다시 시작한다) */
  resume: (items?: DriveQueueItem[]) => call<{ ok?: boolean }>('driveResume', items ? { items } : {}).then((r) => !!r?.ok).catch(() => false),
  stop: () => call('driveStop').catch(() => undefined),
  /** 화면의 "답변 끝내기" 버튼 */
  endAnswer: () => call('driveEndAnswer').catch(() => undefined),
  hold: (id: string) => call<{ ok?: boolean }>('driveHold', { id }).then((r) => !!r?.ok).catch(() => false),
  insert: (afterId: string, item: DriveQueueItem & { audio?: string }) => call<{ ok?: boolean }>('driveInsert', { afterId, item }).then((r) => !!r?.ok).catch(() => false),
  release: (id: string) => call('driveRelease', { id }).catch(() => undefined),
  take: () => call<{ answers?: NativeDriveAnswer[]; state?: NativeDriveState }>('driveTake').catch(() => ({ answers: [] as NativeDriveAnswer[], state: undefined })),
  ack: (ids: string[]) => (ids.length ? call('driveAck', { ids }).catch(() => undefined) : Promise.resolve()),
};

/** 앱이 알려 주는 일: 진행 단계(driveState), 녹음 하나 끝(driveAnswer), 마지막 질문 끝(driveDone) */
export function onNativeDrive(event: 'driveState' | 'driveAnswer' | 'driveDone', fn: (data: Record<string, unknown>) => void): () => void {
  const b = bridge();
  const handle = b?.addListener?.('DriveMode', event, (d) => fn((d ?? {}) as Record<string, unknown>)) as { remove?: () => Promise<void> } | undefined;
  return () => void handle?.remove?.();
}

/** 앱이 넘긴 녹음을 웹 녹음기 결과 꼴로 바꾼다 (받아쓰기와 재기는 웹과 같은 길로) */
export function nativeAnswerToResult(a: NativeDriveAnswer): RecorderResult {
  let audio: Blob | null = null;
  if (a.audio) {
    const bin = atob(a.audio);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    audio = new Blob([bytes], { type: a.mime || 'audio/mp4' });
  }
  const levels = a.levels ?? [];
  return {
    transcript: a.transcript,
    rawTranscript: a.transcript,
    segments: [],
    pauses: [],
    durationMs: Math.round(a.durationMs),
    levels,
    speechStartMs: Math.round(a.speechStartMs),
    speechEndMs: Math.round(a.speechEndMs),
    prosody: { intervalMs: 100, levels, pitches: levels.map(() => null), voiced: levels.map(() => false) },
    audio,
  };
}
