import { daysUntil, localDay } from './date.ts';
import type { Goal } from './journey.ts';
import type { InterviewQuestion } from './schemas.ts';
import type { InterviewTarget } from './types.ts';

/**
 * 다음 모의면접 질문 미리 만들기 (화면 쪽은 apps/web/src/lib/mockPrefetch.ts).
 * 질문 만들기는 AI를 여러 번 불러 1분 가까이 걸린다. 회사 조사나 나와 비교하기가 막 끝났을 때, 면접 날짜가 잡힌 목표를 열었을 때
 * 다음 모의면접 질문 한 벌을 뒤에서 만들어 목표에 둔다. 시작할 때 설정이 같고 7일 안이면 기다리지 않고 바로 쓴다.
 * - AI 사용 한도를 쓰는 일이라 한 목표에 하루 한 번만 해 본다 (실패해도 그날은 다시 하지 않는다)
 * - AI 없이 쓰기나 한도를 다 쓴 때는 하지 않는다
 * - 쓴 질문은 지운다 (같은 질문으로 두 번 연습하지 않게)
 */

export interface MockPrefetch {
  /** 만든 시각 (ISO) */
  at: string;
  /** 어떤 설정으로 만들었는지 (mockPrefetchKey) */
  key: string;
  /** 사람이 읽는 설정 (형식, 면접관, 질문 종류와 수) */
  settings: { format: string; style: string; type: string; count: number };
  questions: InterviewQuestion[];
}

/** 목표에 남기는 미리 만들기 기록 */
export interface MockPrefetchState {
  /** 마지막으로 해 본 날 (YYYY-MM-DD). 하루 한 번 */
  triedOn?: string;
  ready?: MockPrefetch;
}

/** 미리 만든 질문을 쓰는 기간 */
export const MOCK_PREFETCH_DAYS = 7;

/** 짧은 해시 (FNV-1a 32비트). 같은 글이면 같은 값 */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * 설정 열쇠. 형식, 면접관, 질문 종류와 수, 말(한국어, 영어)에 더해 질문을 만든 재료(공고, 회사 조사, 내 서류)가 같아야 같다.
 * 회사를 다시 알아보거나 서류를 고치면 열쇠가 바뀌어 새로 만든다
 */
export function mockPrefetchKey(target: Pick<InterviewTarget, 'format' | 'interviewerStyle' | 'interviewType' | 'questionCount' | 'language' | 'company' | 'role' | 'jobPostingText' | 'focus'>, material: { insight: unknown; profileDigest: string }): string {
  const settings = [target.format ?? 'one', target.interviewerStyle ?? '', target.interviewType, target.questionCount, target.language ?? 'ko', ...(target.focus ? [target.focus] : [])].join('|');
  return `${settings}|${hash(`${target.company}\n${target.role}\n${target.jobPostingText ?? ''}\n${JSON.stringify(material.insight)}\n${material.profileDigest}`)}`;
}

/** 시작할 때 쓸 수 있는 미리 만든 질문. 설정이 다르거나 7일이 지났으면 null */
export function usablePrefetch(state: MockPrefetchState | undefined, key: string, now: Date = new Date()): MockPrefetch | null {
  const r = state?.ready;
  if (!r || r.key !== key || !r.questions.length) return null;
  const age = now.getTime() - Date.parse(r.at);
  return Number.isFinite(age) && age >= 0 && age < MOCK_PREFETCH_DAYS * 86400000 ? r : null;
}

export type PrefetchWhy = 'prepared' | 'interview';

/**
 * 지금 미리 만들어도 되는지.
 * - prepared: 회사 조사나 나와 비교하기가 막 끝났다
 * - interview: 앱을 열었고 이 목표에 앞으로 있을 면접 날짜가 있다
 * AI 없이 쓰기, 보관한 목표, 회사 조사가 없는 목표, 오늘 이미 해 본 목표, 지금 설정으로 쓸 질문이 이미 있는 목표는 하지 않는다
 */
export function shouldPrefetchMock(
  goal: Pick<Goal, 'research' | 'archivedAt' | 'interviewDate'> & { mockPrefetch?: MockPrefetchState },
  ctx: { why: PrefetchWhy; aiOn: boolean; key: string; now?: Date },
): boolean {
  const now = ctx.now ?? new Date();
  if (!ctx.aiOn || goal.archivedAt || !goal.research) return false;
  if (goal.mockPrefetch?.triedOn === localDay(now)) return false;
  if (usablePrefetch(goal.mockPrefetch, ctx.key, now)) return false;
  if (ctx.why === 'interview') return !!goal.interviewDate && daysUntil(goal.interviewDate, now) >= 0;
  return true;
}

/** 남은 몫으로 미리 만들어도 되는지. 모의면접 한 번 값이 남아 있어야 한다 (미리 만들다 한도에 막혀 안내 창이 뜨지 않게) */
export function roomForPrefetch(plan: { limitTokens: number; leftTokens: number; leftInterviews?: number } | null): boolean {
  if (!plan) return false;
  if (typeof plan.leftInterviews === 'number') return plan.leftInterviews >= 1;
  return plan.limitTokens > 0 && plan.leftTokens >= plan.limitTokens * 0.2;
}

/**
 * 질문 만들기 대기 문구. 미리 만든 질문이 없을 때 실제로 걸리는 시간.
 * 2026-12-01에 커리어센터 AI(OpenRouter, DeepSeek)로 질문 6개를 재 보니 9~18초였다 (처음 만들기 9~14초, 고쳐 묻기 2~7초).
 * 이 컴퓨터의 Claude, ChatGPT 구독은 프로그램을 띄우는 시간까지 더해 더 걸린다
 */
export function questionsWaitText(provider: string): string {
  return provider === 'anthropic-api' ? '20초쯤 걸려요' : '1분쯤 걸려요';
}
