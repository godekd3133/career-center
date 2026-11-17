import type { InterviewSession, SessionQuestion } from './types.ts';
import { DRIVE_FOLLOW_UP_WAIT_MS, DRIVE_THINKING_LINE, drivePauseLine, driveResumeNumber, driveWaitMs } from './driving.ts';
import { countSyllables } from './speech.ts';

/**
 * 아이폰 앱에서 화면이 잠겨도 이어 가는 운전 모드.
 * 화면이 꺼지면 웹 화면의 마이크, 음성, 타이머가 멈춘다. 그래서 운전 모드에서는 앱(네이티브)이 진행을 맡는다:
 * 질문 읽기 → 녹음 → 말이 멈추면 다음 질문. 웹은 녹음이 들어오는 대로(화면이 꺼져 있었으면 다시 켰을 때 한꺼번에)
 * 받아쓰고 평가한다. 꼬리질문은 웹이 깨어 있을 때만 붙인다.
 * 여기에는 앱에 넘길 질문 줄, 미리 만들 목소리 목록, 시간 값, 돌아온 녹음을 기록에 넣는 순서만 둔다.
 */

/** 앱이 읽을 질문 하나 */
export interface DriveQueueItem {
  /** 녹음과 짝을 맞추는 이름. 같은 질문을 다시 넣어도 겹치지 않게 질문 id와 순번을 붙인다 */
  id: string;
  questionId: string;
  text: string;
  /** 다대일 면접에서 면접관마다 다른 목소리 번호 */
  voice: number;
  /** 이보다 길게 말하면 녹음을 끝낸다 */
  maxAnswerMs: number;
}

/** 앱이 질문 사이에 읽는 말. 서버 목소리로 미리 만들어 두고, 못 만들면 기기 목소리로 읽는다 */
export const DRIVE_LINES = {
  thinking: DRIVE_THINKING_LINE,
  resume: '이어서 할게요.',
  pause: drivePauseLine('voice'),
  afterCall: '전화가 끝났어요. 이어서 하려면 "이어서 해"라고 말해 주세요.',
  /** 화면이 꺼져 있어 앱이 결과를 정리하지 못할 때 마지막에 읽는 말 */
  finishLater: '마지막 질문까지 끝났어요. 수고했어요. 차를 세운 뒤 앱을 열면 결과를 들려 드릴게요.',
} as const;
export type DriveLineKey = keyof typeof DRIVE_LINES;

/** 앱에 넘기는 시간 값 (웹 운전 모드와 같은 기준) */
export interface DriveNativeTiming {
  /** 말이 멈춘 뒤 답을 끝내기까지. 앱은 음량으로만 재서 웹의 음량 기준과 같게 둔다 */
  silenceEndMs: number;
  /** 질문을 읽은 뒤 한마디도 없으면 이만큼 기다리고 다음 질문으로 */
  noSpeechMs: number;
  /** 답으로 칠 만큼 말한 시간. 이보다 짧으면 한 번 더 듣는다 */
  minSpeechMs: number;
  /** 답을 넘긴 뒤 웹이 "꼬리질문을 만들게요"라고 답하기를 기다리는 시간. 화면이 꺼져 웹이 멈춰 있으면 기다리지 않고 넘어간다 */
  holdWaitMs: number;
  /** 웹이 꼬리질문을 만드는 동안 기다리는 최대 시간 */
  followUpWaitMs: number;
  /** "잠깐 멈춰" 뒤 "이어서 해"를 듣는 시간. 지나면 마이크를 끈다 */
  resumeListenMs: number;
}

export const DRIVE_NATIVE_TIMING: DriveNativeTiming = {
  silenceEndMs: driveWaitMs(false),
  noSpeechMs: 30_000,
  minSpeechMs: 1_500,
  holdWaitMs: 1_500,
  followUpWaitMs: DRIVE_FOLLOW_UP_WAIT_MS,
  resumeListenMs: 5 * 60_000,
};

/** 답 하나를 녹음하는 최대 시간: 제한 시간의 1.5배에 30초를 더하고, 4분은 넘기지 않는다 (서버 받아쓰기에 보낼 수 있는 크기) */
export function driveMaxAnswerMs(q: Pick<SessionQuestion, 'timeLimitSec'>): number {
  return Math.min(Math.round((q.timeLimitSec || 90) * 1500) + 30_000, 240_000);
}

/**
 * 앱에 넘길 질문 줄. 아직 답하지 않은 질문을 from(0부터)부터 차례로.
 * voiceOf는 질문 위치로 면접관 목소리 번호를 준다. seq에 면접 id를 넣으면 다른 면접의 녹음과 섞이지 않는다
 */
export function driveQueue(session: Pick<InterviewSession, 'questions' | 'answers'>, from: number, voiceOf: (index: number) => number = () => 0, seq: string | number = 0): DriveQueueItem[] {
  const answered = new Set(session.answers.map((a) => a.questionId));
  const items: DriveQueueItem[] = [];
  session.questions.forEach((q, i) => {
    if (i < from || answered.has(q.id)) return;
    items.push(queueItem(q, voiceOf(i), seq));
  });
  return items;
}

export function queueItem(q: SessionQuestion, voice = 0, seq: string | number = 0): DriveQueueItem {
  return { id: `${q.id}#${seq}`, questionId: q.id, text: q.text, voice, maxAnswerMs: driveMaxAnswerMs(q) };
}

/** 앱이 이어 할 때 처음 읽을 질문 위치(0부터). 답하지 않은 첫 질문 */
export function driveQueueStart(session: Pick<InterviewSession, 'questions' | 'answers'>): number {
  return driveResumeNumber(session) - 1;
}

export interface SpeechJob {
  key: string;
  text: string;
  voice: number;
}

/** 출발 전에 미리 만들 목소리: 질문들과 질문 사이에 읽는 말. 같은 글은 한 번만 */
export function driveSpeechJobs(items: Pick<DriveQueueItem, 'id' | 'text' | 'voice'>[], lines: readonly DriveLineKey[] = ['thinking', 'resume', 'pause', 'afterCall', 'finishLater']): SpeechJob[] {
  const seen = new Set<string>();
  const out: SpeechJob[] = [];
  const add = (key: string, text: string, voice: number) => {
    const k = `${voice}|${text}`;
    if (!text || seen.has(k)) return;
    seen.add(k);
    out.push({ key, text, voice });
  };
  for (const it of items) add(it.id, it.text, it.voice);
  for (const l of lines) add(`line:${l}`, DRIVE_LINES[l], 0);
  return out;
}

/** 앱이 녹음을 마치고 웹에 넘기는 답 하나 */
export interface NativeDriveAnswer {
  id: string;
  questionId: string;
  durationMs: number;
  /** 소리가 처음과 마지막으로 난 때 (말이 없었으면 -1) */
  speechStartMs: number;
  speechEndMs: number;
  /** 기기 받아쓰기 결과 (서버 받아쓰기를 못 쓸 때 쓴다). 없으면 빈 글 */
  transcript: string;
  /** "다음 질문"으로 넘겼거나 한마디도 없어서 답으로 치지 않는 것 */
  skipped: boolean;
  /** 녹음 파일 (base64). 넘긴 뒤 앱은 지운다 */
  audio?: string;
  mime?: string;
  /** 100ms마다 잰 음량 (0~1) */
  levels?: number[];
}

/**
 * 앱에서 받은 답 중 기록에 넣을 것만 고른다: 넘긴 것, 이미 넣은 것, 없는 질문은 뺀다.
 * 같은 질문에 답이 둘이면(다시 듣기 등) 늦은 것 하나만
 */
export function nativeAnswersToRecord<T extends NativeDriveAnswer>(session: Pick<InterviewSession, 'questions' | 'answers'>, answers: T[], seen: ReadonlySet<string> = new Set()): T[] {
  const answered = new Set(session.answers.map((a) => a.questionId));
  const known = new Set(session.questions.map((q) => q.id));
  const latest = new Map<string, T>();
  for (const a of answers) {
    if (a.skipped || seen.has(a.id) || answered.has(a.questionId) || !known.has(a.questionId)) continue;
    latest.set(a.questionId, a);
  }
  const order = session.questions.map((q) => q.id);
  return [...latest.values()].sort((a, b) => order.indexOf(a.questionId) - order.indexOf(b.questionId));
}

/** 앱 진행 중 꼬리질문을 받아 볼지: 원 질문이고, 전날 30분 연습이 아니고, 답이 꽤 될 때 */
export function wantsDriveFollowUp(session: Pick<InterviewSession, 'rehearsal'>, questionId: string, transcript: string): boolean {
  return !questionId.includes('-f') && !session.rehearsal && countSyllables(transcript) >= 10;
}
