import { trustedFeedback, type InterviewSession, type SessionQuestion } from './types.ts';
import { countSyllables } from './speech.ts';
import { topFixOf } from './rehearsal.ts';

/**
 * 차 안에서 하는 핸즈프리 모의면접.
 * 시작 전에 모든 걸 정하고 시작하면 화면을 보지 않고 끝까지 간다: 질문을 읽어 주고, 말이 멈추면 다음으로,
 * "다음 질문", "다시 질문해 줘", "잠깐 멈춰", "이어서 해"로 조작하고, 끝나면 결과를 짧게 읽어 준다.
 * 여기에는 말 명령 찾기, 분량 맞추기, 멈춤과 이어 하기 단계, 네비 소리 거르기만 둔다 (화면과 녹음은 앱 쪽).
 */

// ───────── 말 명령 ─────────

export type DriveCommand = 'next' | 'repeat' | 'pause' | 'resume';

interface CommandRule {
  command: DriveCommand;
  /** 띄어쓰기를 지운 말 전체와 맞춰 본다 */
  pattern: RegExp;
  /**
   * 답 끝에 붙어도 명령으로 볼지. "다시", "그만"처럼 짧은 말은 답 속에서도 흔해서 그 말만 했을 때만 명령으로 본다
   */
  edge: boolean;
}

/** 오인식을 줄이려고 짧게 둔 명령 목록. 길고 분명한 말만 답 앞뒤에서 찾는다 */
const COMMANDS: CommandRule[] = [
  { command: 'next', pattern: /^(그럼)?다음질문(으로)?(이요|요|주세요|해주세요|해줘|넘어가주세요|넘어갈게요|으로넘어가주세요)?$/, edge: true },
  { command: 'next', pattern: /^(다음|패스|넘어갈게요|넘어가주세요|다음으로넘어가주세요)$/, edge: false },
  { command: 'repeat', pattern: /^(질문)?다시(한번)?(질문해|말해|읽어|들려)(줘|주세요|줄래요?|주실래요)$/, edge: true },
  { command: 'repeat', pattern: /^질문(을)?다시(한번)?(해줘|해주세요|들려줘|들려주세요|읽어줘|읽어주세요)?$/, edge: true },
  { command: 'repeat', pattern: /^(다시|다시요|한번더|뭐라고요)$/, edge: false },
  { command: 'pause', pattern: /^(잠깐|잠시)(만)?멈춰(줘|주세요)?$/, edge: true },
  { command: 'pause', pattern: /^(멈춰|멈춰줘|멈춰주세요|그만|그만할게요|그만하자|그만해|그만해줘|여기까지할게요)$/, edge: false },
  { command: 'resume', pattern: /^(이어서|다시시작)(해|해줘|해주세요|할게요|하자|하기)$/, edge: true },
  { command: 'resume', pattern: /^계속(해|해줘|해주세요|할게요|하자)$/, edge: false },
  { command: 'resume', pattern: /^(이어서|계속|이어서요|계속요|다시시작|다시시작할게요)$/, edge: false },
];

/** 명령 앞뒤에 흔히 붙는 군말. 명령만 말했는지 볼 때 뺀다 */
const LEAD = new Set(['음', '어', '아', '네', '예', '자', '저기', '그럼', '오케이', '좋아요', '좋아']);

const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’()·-]/g, '');

function tokens(text: string): string[] {
  return text.replace(/[.,!?…~"“”‘’]/g, ' ').split(/\s+/).filter(Boolean);
}

function matchRule(joined: string, edgeOnly: boolean): DriveCommand | null {
  for (const r of COMMANDS) if ((!edgeOnly || r.edge) && r.pattern.test(joined)) return r.command;
  return null;
}

export interface CommandHit {
  command: DriveCommand | null;
  /** 명령을 뺀 답 */
  answer: string;
  /** 명령만 말하고 답은 없었는지 */
  onlyCommand: boolean;
}

/** 명령 하나가 들어갈 만한 낱말 수. 이보다 길게 붙은 말은 명령으로 보지 않는다 */
const MAX_COMMAND_WORDS = 5;

export interface DriveCommandTable {
  rules: { command: DriveCommand; pattern: string; edge: boolean }[];
  lead: string[];
  maxWords: number;
}

/**
 * 아이폰 앱이 화면이 꺼진 동안 기기 받아쓰기에서 말 명령을 찾을 때 쓰는 표.
 * 명령 목록을 앱에 따로 적지 않고 여기 것을 넘겨서 같은 말을 같은 명령으로 읽게 한다
 */
export function driveCommandTable(): DriveCommandTable {
  return { rules: COMMANDS.map((r) => ({ command: r.command, pattern: r.pattern.source, edge: r.edge })), lead: [...LEAD], maxWords: MAX_COMMAND_WORDS };
}

/**
 * 받아쓰기 처음이나 끝 몇 낱말에서 말 명령을 찾는다. 찾으면 그 말은 답에서 뺀다.
 * 짧고 흔한 말("다시", "그만")은 그 말만 했을 때만 명령으로 본다 ("한 번 더 해 보자고 다시"를 명령으로 읽지 않게)
 */
export function findDriveCommand(transcript: string): CommandHit {
  const ws = tokens(transcript);
  const stripLead = (arr: string[]) => {
    let i = 0;
    while (i < arr.length && LEAD.has(arr[i])) i++;
    let j = arr.length;
    while (j > i && LEAD.has(arr[j - 1])) j--;
    return arr.slice(i, j);
  };
  const core = stripLead(ws);
  if (!core.length) return { command: null, answer: transcript.trim(), onlyCommand: false };
  // 1) 명령만 말했는지 (짧은 말 포함)
  if (core.length <= MAX_COMMAND_WORDS) {
    const c = matchRule(squash(core.join('')), false);
    if (c) return { command: c, answer: '', onlyCommand: true };
  }
  // 2) 답 끝에 붙은 분명한 명령
  for (let k = Math.min(MAX_COMMAND_WORDS, core.length - 1); k >= 1; k--) {
    const c = matchRule(squash(core.slice(core.length - k).join('')), true);
    if (c) return { command: c, answer: core.slice(0, core.length - k).join(' '), onlyCommand: false };
  }
  // 3) 답 앞에 붙은 분명한 명령 (말하자마자 "다음 질문"이라고 한 경우)
  for (let k = Math.min(MAX_COMMAND_WORDS, core.length - 1); k >= 1; k--) {
    const c = matchRule(squash(core.slice(0, k).join('')), true);
    if (c) return { command: c, answer: core.slice(k).join(' '), onlyCommand: false };
  }
  return { command: null, answer: transcript.trim(), onlyCommand: false };
}

/** 명령을 뺀 답이 답으로 칠 만큼 되는지 (점수를 매길 만큼 말했는지와 같은 선) */
export function hasAnswerContent(answer: string): boolean {
  return countSyllables(answer) >= 10;
}

// ───────── 네비 안내음과 받아쓰기 헛소리 거르기 ─────────

const NUM = '(?:\\d[\\d,.]*|[일이삼사오육칠팔구십백천]+)';
const DIST = `${NUM}\\s?(?:미터|m|킬로미터|킬로|km)`;
/** 내비게이션이 자주 하는 말. 답에 "우회전"이 나올 일은 드물지만 거리나 안내 말끝이 함께 있을 때만 거른다 */
const NAV_PATTERNS: RegExp[] = [
  new RegExp(`(?:약\\s?)?${DIST}\\s?(?:앞|전방|이후|후)(?:에서|에)?\\s?(?:[가-힣]{1,8}\\s?){0,3}?(?:좌회전|우회전|유턴|직진|진출|진입|합류|출구|방향|좌측|우측)(?:\\s?(?:입니다|하세요|하십시오|이에요|해\\s?주세요|방향입니다|차로입니다))?`, 'g'),
  /(?:잠시\s?후|전방에?)\s?(?:좌회전|우회전|유턴|직진)(?:\s?(?:입니다|하세요|하십시오))?/g,
  /(?:전방에?\s?)?(?:과속|신호|구간)\s?단속\s?(?:카메라|구간)(?:가|이|이\s?있습니다|가\s?있습니다|입니다|시작입니다|종료입니다|시작|종료)?(?:\s?(?:있습니다|입니다))?/g,
  /경로를?\s?(?:재탐색|다시\s?탐색|안내)(?:\s?(?:합니다|하겠습니다|합니다|을\s?시작합니다|를\s?시작합니다))/g,
  /(?:목적지|경유지)(?:에|에\s?곧|\s?부근에)?\s?도착(?:했습니다|합니다|하였습니다|입니다)/g,
  /(?:어린이|노인)\s?보호\s?구역(?:입니다|이\s?시작됩니다|을\s?지나고\s?있습니다|이에요)?/g,
  new RegExp(`제한\\s?속도는?\\s?${NUM}\\s?(?:킬로미터|킬로|km)?\\s?(?:입니다)?`, 'g'),
  // 받아쓰기 모델이 소음만 있을 때 지어내는 말
  /시청해\s?주셔서\s?감사합니다/g,
  /구독과\s?좋아요(?:\s?부탁드립니다)?/g,
];

export interface NoiseFiltered {
  text: string;
  /** 거른 말 */
  removed: string[];
}

/** 받아쓰기에 섞인 네비 안내음과 소음 헛소리를 뺀다 */
export function filterCarNoise(text: string): NoiseFiltered {
  const removed: string[] = [];
  let out = text;
  for (const p of NAV_PATTERNS) {
    out = out.replace(p, (m) => {
      removed.push(m.trim());
      return ' ';
    });
  }
  out = out.replace(/\s+([.,!?])/g, '$1').replace(/\s{2,}/g, ' ').replace(/^[\s.,]+/, '').trim();
  return { text: removed.length ? out : text, removed };
}

// ───────── 분량 ─────────

/** 운전 한 번(30분)에 끝나게 잡는 시간 */
export const DRIVE_BUDGET_MIN = 25;
export const DRIVE_MAX_QUESTIONS = 8;
export const DRIVE_MIN_QUESTIONS = 3;
/** 질문 하나에 답 말고 드는 시간: 읽어 주기, 말 멈춤 기다리기, 넘어가기 */
const OVERHEAD_SEC = 30;
/** 꼬리질문 하나에 드는 시간 (읽기, 60초 답, 기다리기). 반쯤은 붙는다고 본다 */
const FOLLOW_UP_SEC = 100;
const FOLLOW_UP_SHARE = 0.5;
/** 끝나고 결과를 읽어 주는 시간 */
const WRAP_SEC = 60;

const questionSec = (q: Pick<SessionQuestion, 'timeLimitSec'>) => (q.timeLimitSec || 90) + OVERHEAD_SEC + FOLLOW_UP_SEC * FOLLOW_UP_SHARE;

/** 질문들을 차 안에서 하면 몇 분쯤 걸리는지 */
export function estimateDriveMinutes(questions: Pick<SessionQuestion, 'timeLimitSec'>[]): number {
  return Math.round((questions.reduce((s, q) => s + questionSec(q), 0) + WRAP_SEC) / 60);
}

/** 화면에 보일 "약 N분" (5분 단위로) */
export function driveMinutesLabel(questions: Pick<SessionQuestion, 'timeLimitSec'>[]): string {
  return `약 ${Math.max(5, Math.round(estimateDriveMinutes(questions) / 5) * 5)}분`;
}

/**
 * 25분 안에 끝나는 만큼만 질문을 남긴다 (앞에서부터, 3~8개). 질문이 그보다 적으면 그대로.
 * 이미 답한 질문은 지우지 않는다
 */
export function fitDriveQuestions<T extends Pick<SessionQuestion, 'timeLimitSec'>>(questions: T[], answered = 0, budgetMin = DRIVE_BUDGET_MIN): T[] {
  const budget = budgetMin * 60 - WRAP_SEC;
  let used = 0;
  let n = 0;
  for (const q of questions) {
    if (n >= DRIVE_MAX_QUESTIONS) break;
    if (n >= DRIVE_MIN_QUESTIONS && used + questionSec(q) > budget) break;
    used += questionSec(q);
    n += 1;
  }
  return questions.slice(0, Math.max(n, answered));
}

/** 꼬리질문을 기다리는 최대 시간. 운전 중에는 말없이 오래 기다리지 않게 짧게 둔다 */
export const DRIVE_FOLLOW_UP_WAIT_MS = 25_000;
/** 기다리는 동안 짧게 알려 주는 말 */
export const DRIVE_THINKING_LINE = '면접관이 생각하고 있어요.';

/**
 * 말이 멈춘 뒤 답을 끝내기까지 기다리는 시간. 운전 중에는 신호나 끼어들기로 말이 끊기기 쉬워 넉넉히 둔다.
 * 목소리 감지로 잴 때 5초, 음량으로만 잴 때 7초
 */
export const driveWaitMs = (vad: boolean) => (vad ? 5000 : 7000);

// ───────── 멈춤과 이어 하기 ─────────

export type DrivePauseReason = 'voice' | 'background' | 'audio';

export interface DriveState {
  step: 'driving' | 'paused';
  startedAt: string;
  pausedAt?: string;
  reason?: DrivePauseReason;
}

/** 전날 30분 연습과 같이 사흘이 지나면 이어 하지 않는다 */
export const DRIVE_RESUME_DAYS = 3;

export function startDrive(now = new Date()): DriveState {
  return { step: 'driving', startedAt: now.toISOString() };
}

export function pauseDrive(state: DriveState, reason: DrivePauseReason, now = new Date()): DriveState {
  if (state.step === 'paused') return state;
  return { ...state, step: 'paused', pausedAt: now.toISOString(), reason };
}

export function resumeDrive(state: DriveState): DriveState {
  const { pausedAt: _p, reason: _r, ...rest } = state;
  return { ...rest, step: 'driving' };
}

/** 몇 번째 질문(1부터)부터 이어 하는지. 답한 질문 수 다음 */
export function driveResumeNumber(session: Pick<InterviewSession, 'answers' | 'questions'>): number {
  const answered = new Set(session.answers.map((a) => a.questionId));
  const i = session.questions.findIndex((q) => !answered.has(q.id));
  return (i < 0 ? session.questions.length : i) + 1;
}

/** 멈춘 운전 연습을 이어 할 수 있는지: 아직 끝나지 않았고, 남은 질문이 있고, 사흘 안에 멈춘 것 */
export function canResumeDrive(session: InterviewSession, now = new Date()): boolean {
  const d = session.driving;
  if (!d || session.status !== 'in-progress') return false;
  if (driveResumeNumber(session) > session.questions.length) return false;
  const at = new Date(d.pausedAt ?? d.startedAt).getTime();
  return now.getTime() - at <= DRIVE_RESUME_DAYS * 86_400_000;
}

/** 이어 할 운전 연습 중 가장 최근 것 */
export function latestDrive(sessions: InterviewSession[], goalId?: string, now = new Date()): InterviewSession | null {
  return (
    sessions
      .filter((s) => (!goalId || s.goalId === goalId) && s.driving?.step === 'paused' && canResumeDrive(s, now))
      .sort((a, b) => (b.driving!.pausedAt ?? '').localeCompare(a.driving!.pausedAt ?? ''))[0] ?? null
  );
}

export function driveResumeQuestion(session: Pick<InterviewSession, 'answers' | 'questions'>): string {
  return `${driveResumeNumber(session)}번 질문부터 이어서 할까요?`;
}

/** 멈출 때 읽어 주는 말 */
export function drivePauseLine(reason: DrivePauseReason): string {
  if (reason === 'voice') return '여기서 멈출게요. "이어서 해"라고 말하면 이 질문부터 다시 해요.';
  return '연습을 멈췄어요. 다시 열면 이 질문부터 이어서 해요.';
}

// ───────── 끝나고 읽어 주는 결과 ─────────

/** 30초 안에 읽을 만큼 (한국어 1초에 5음절쯤) */
const SPOKEN_MAX_SYLLABLES = 140;

function clip(text: string, maxSyllables: number): string {
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?요다])\s+/);
  let out = '';
  for (const s of sentences) {
    if (countSyllables(out + s) > maxSyllables) break;
    out = out ? `${out} ${s}` : s;
  }
  if (out) return out;
  // 첫 문장부터 길면 낱말 단위로 자른다
  const ws = sentences[0]?.split(' ') ?? [];
  let cut = '';
  for (const w of ws) {
    if (countSyllables(`${cut} ${w}`) > maxSyllables) break;
    cut = cut ? `${cut} ${w}` : w;
  }
  return cut;
}

const scoreOf = (s: InterviewSession): number | null => {
  if (s.summary) return Math.round(s.summary.overallScore);
  const fb = s.answers.map(trustedFeedback).filter((f) => !!f);
  if (!fb.length) return null;
  return Math.round(fb.reduce((sum, f) => sum + (f!.contentScore + f!.fitScore) / 2, 0) / fb.length);
};

/**
 * 끝나고 읽어 줄 짧은 결과: 답한 수, 점수, 고칠 점 하나. 30초 안에 끝나게 자른다. 자세한 건 나중에 보고서에서.
 */
export function driveResultSpeech(session: InterviewSession): string {
  const answered = new Set(session.answers.map((a) => a.questionId)).size;
  const parts = [`수고했어요. 질문 ${answered}개에 답했어요.`];
  const score = scoreOf(session);
  if (score !== null) parts.push(`점수는 ${score}점이에요.`);
  const fix = topFixOf(session);
  const head = parts.join(' ');
  const tail = '자세한 건 나중에 보고서에서 볼 수 있어요.';
  if (fix?.problem) {
    const room = SPOKEN_MAX_SYLLABLES - countSyllables(head) - countSyllables(tail) - 10;
    const where = fix.n > 0 ? `${fix.n}번 답에서 ` : '';
    const body = clip(`${where}${fix.problem}`, Math.max(30, room));
    if (body) return `${head} 고칠 점 하나만 말할게요. ${body} ${tail}`;
  }
  return `${head} ${tail}`;
}
