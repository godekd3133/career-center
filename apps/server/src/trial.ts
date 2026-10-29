import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * 체험 모드: 커리어센터 AI를 기기마다 한 달에 정해진 횟수만큼 써 볼 수 있다.
 * - 횟수는 "큰 일" 단위로 센다: 회사 알아보기, 나와 비교하기, 모의면접 시작, 대화로 경험 찾기 시작 같은 것.
 *   이미 시작한 일에 딸린 호출(답변 평가, 결과 정리, 대화 이어 가기)은 세지 않는다.
 * - 다 쓰거나 서버에 커리어센터 AI가 없으면 정해 둔 예시(체험 예시)로 보여 준다.
 * 서버에는 기기 id와 이번 달 쓴 횟수만 저장한다.
 */

export const TRIAL_LIMIT = Number(process.env.TRIAL_LIMIT || 10);
const DIR = join(process.env.CC_DATA_HOME || join(process.cwd(), '.cache'), 'trial');
const FILE = join(DIR, 'usage.json');

type Usage = Record<string, { month: string; used: number }>;
let usage: Usage | null = null;

const month = () => new Date().toISOString().slice(0, 7);

async function load(): Promise<Usage> {
  if (usage) return usage;
  try {
    usage = JSON.parse(await readFile(FILE, 'utf8')) as Usage;
  } catch {
    usage = {};
  }
  return usage;
}

async function save() {
  await mkdir(DIR, { recursive: true });
  await writeFile(FILE, JSON.stringify(usage));
}

/** 이 요청이 체험 횟수를 쓰는 "큰 일"인지 */
export function countsAsUse(path: string, body: unknown): boolean {
  if (['/api/research', '/api/roadmap', '/api/questions', '/api/quest-card', '/api/reverse-questions', '/api/answer-version', '/api/doc-followups', '/api/debate/setup', '/api/posting-image'].includes(path)) return true;
  // 대화로 경험 찾기는 대화를 새로 시작할 때만 센다
  if (path === '/api/discovery') {
    const messages = (body as { messages?: { role: string }[] })?.messages ?? [];
    return !messages.some((m) => m.role === 'user');
  }
  return false;
}

export interface TrialState {
  limit: number;
  used: number;
  left: number;
}

export async function trialState(device: string | undefined): Promise<TrialState> {
  if (!device) return { limit: TRIAL_LIMIT, used: TRIAL_LIMIT, left: 0 };
  const u = (await load())[device];
  const used = u && u.month === month() ? u.used : 0;
  return { limit: TRIAL_LIMIT, used, left: Math.max(0, TRIAL_LIMIT - used) };
}

/**
 * 체험 요청 하나를 커리어센터 AI로 처리해도 되는지 정하고, 큰 일이면 한 번 쓴 것으로 센다.
 * 딸린 호출은 이번 달에 한 번이라도 썼고 횟수 안이면 AI로 처리한다.
 */
export async function useTrial(device: string | undefined, counted: boolean): Promise<{ ai: boolean; state: TrialState }> {
  const state = await trialState(device);
  if (!device) return { ai: false, state };
  if (counted) {
    if (state.left <= 0) return { ai: false, state };
    const s = await load();
    s[device] = { month: month(), used: state.used + 1 };
    await save();
    return { ai: true, state: { ...state, used: state.used + 1, left: state.left - 1 } };
  }
  return { ai: state.used > 0 && state.used <= state.limit, state };
}
