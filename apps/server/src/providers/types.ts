import type { z } from 'zod';
import type { ProviderId, ProviderStatus } from '@cc/core';

export interface StructuredTask<S extends z.ZodType> {
  /** 데모 제공자가 어떤 고정 응답을 줄지 고르는 키 */
  kind: 'research' | 'questions' | 'evaluate' | 'followUp' | 'summary' | 'discovery' | 'roadmap' | 'questCard' | 'reverse' | 'reverseAnswer' | 'answerVersion' | 'docFollowUps' | 'debateSetup' | 'debateTurn' | 'debateEvaluate' | 'postingImage' | 'formSplit' | 'formRewrite' | 'tailor' | 'probeMap' | 'letterImport' | 'retroQuestions' | 'retroReport' | 'docReview' | 'companyReport' | 'ptTopic' | 'ptQna' | 'toughQuestions' | 'roleplaySetup' | 'roleplayTurn' | 'roleplayReview' | 'numberNext' | 'numberWrap' | 'codeQuestions' | 'debriefReview' | 'screenQuestions' | 'companyFit' | 'portfolio' | 'portfolioConcept' | 'salaryTurn' | 'salaryReview' | 'storyNext' | 'storyDraft' | 'groupSetup' | 'groupReview' | 'gapAnswer' | 'structureQuestions';
  system: string;
  /**
   * 프롬프트 앞에 놓는, 여러 요청에 걸쳐 같은 덩어리 (한 면접의 회사 정보와 서류 요약).
   * Claude API는 따로 캐시하고(cache_control), 나머지 제공자는 프롬프트 맨 앞에 붙여 앞부분 자동 캐시가 걸리게 한다
   */
  prefix?: string;
  prompt: string;
  schema: S;
  /** 웹 검색 허용 (회사 조사) */
  web?: boolean;
  /** 웹 검색어를 직접 정할 때 (회사 상품과 산업 조사). 검색어를 스스로 고르는 제공자는 프롬프트를 보고 찾는다 */
  webQueries?: string[];
  /** 짧고 빨리 끝나야 하는 일 (꼬리질문). 제공자가 더 빠른 모델을 쓴다 */
  fast?: boolean;
  /** 같은 입력에 같은 판정이 나와야 하는 일(답 평가 점수)은 낮게. 주지 않으면 제공자 기본값. 받지 못하는 제공자는 무시한다 */
  temperature?: number;
  /** 함께 볼 그림 (채용공고 그림 등). 제공자마다 그림을 넘기는 방법이 다르다 */
  images?: { data: Buffer; mediaType: string }[];
  /** 데모 제공자용 원본 입력 */
  input?: unknown;
  /** 요청한 화면이 연결을 끊으면 멈춘다 (routes/shared.ts route가 붙인다) */
  signal?: AbortSignal;
}

export interface AIProvider {
  id: ProviderId;
  status(): Promise<ProviderStatus>;
  run<S extends z.ZodType>(task: StructuredTask<S>): Promise<z.infer<S>>;
}

/** 앞머리(prefix)와 프롬프트를 한 글로. 앞머리를 따로 캐시하지 않는 제공자가 쓴다 */
export const fullPrompt = (t: { prefix?: string; prompt: string }) => (t.prefix ? `${t.prefix}\n\n${t.prompt}` : t.prompt);

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status = 502,
    /** 화면이 따로 다루는 오류 (need-plan: 구독 필요, tired: 주간 한도 다 씀) */
    readonly code?: 'need-plan' | 'tired',
  ) {
    super(message);
  }
}

/** 화면이 연결을 끊어 그만둔 요청. 응답을 보낼 곳이 없어 화면에는 나가지 않는다 */
export const abortedError = () => new ProviderError('요청을 그만뒀어요.', 499);
export const tooSlowError = () => new ProviderError('AI가 너무 오래 걸려요. 다시 해 주세요.', 504);

/** 정한 시간이 지나거나 화면이 끊으면 멈추는 신호 */
export function deadline(ms: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([timeout, signal]) : timeout;
}

/** CLI 출력에서 JSON 객체를 꺼낸다 (코드펜스나 앞뒤 설명이 붙는 경우 대비) */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) return JSON.parse(fenced[1]);
    // 첫 번째로 균형이 맞는 {...} 블록 (CLI가 같은 JSON을 두 번 출력하는 경우가 있음)
    const start = trimmed.indexOf('{');
    let depth = 0;
    let inString = false;
    for (let i = start; start >= 0 && i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (inString) {
        if (ch === '\\') i++;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) return JSON.parse(trimmed.slice(start, i + 1));
    }
    throw new ProviderError('AI 답을 읽지 못했어요. 다시 해 주세요.');
  }
}

/**
 * 로그에 남길 오류 요약. 요청 본문(err.body), 프롬프트, AI 답이 로그에 남지 않게 종류와 짧은 설명만 꺼낸다.
 * JSON 읽기 오류(SyntaxError)는 설명에 읽던 글 조각이 들어 있어 설명을 뺀다
 */
export function errorSummary(err: unknown): { type?: string; name?: string; message?: string; status?: number; code?: string } {
  const e = (err ?? {}) as { type?: unknown; name?: unknown; message?: unknown; status?: unknown; statusCode?: unknown; code?: unknown };
  const pick = (v: unknown, n = 200) => (typeof v === 'string' ? v.slice(0, n) : undefined);
  const name = pick(e.name, 60);
  const status = typeof e.status === 'number' ? e.status : typeof e.statusCode === 'number' ? e.statusCode : undefined;
  return { type: pick(e.type, 60), name, message: name === 'SyntaxError' ? undefined : pick(e.message), status, code: pick(e.code, 60) };
}
