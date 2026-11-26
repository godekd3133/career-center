import type { z } from 'zod';
import type { ProviderId, ProviderStatus } from '@cc/core';

export interface StructuredTask<S extends z.ZodType> {
  /** 데모 제공자가 어떤 고정 응답을 줄지 고르는 키 */
  kind: 'research' | 'questions' | 'evaluate' | 'followUp' | 'summary' | 'discovery' | 'roadmap' | 'questCard' | 'reverse' | 'answerVersion' | 'docFollowUps' | 'debateSetup' | 'debateTurn' | 'debateEvaluate' | 'postingImage' | 'formSplit' | 'formRewrite' | 'tailor' | 'probeMap' | 'letterImport' | 'retroQuestions' | 'retroReport' | 'docReview' | 'companyReport' | 'ptTopic' | 'ptQna' | 'toughQuestions' | 'roleplaySetup' | 'roleplayTurn' | 'roleplayReview' | 'numberNext' | 'numberWrap' | 'codeQuestions' | 'debriefReview' | 'screenQuestions' | 'companyFit' | 'salaryTurn' | 'salaryReview' | 'storyNext' | 'storyDraft' | 'groupSetup' | 'groupReview' | 'gapAnswer' | 'structureQuestions';
  system: string;
  prompt: string;
  schema: S;
  /** 웹 검색 허용 (회사 조사) */
  web?: boolean;
  /** 짧고 빨리 끝나야 하는 일 (꼬리질문). 제공자가 더 빠른 모델을 쓴다 */
  fast?: boolean;
  /** 함께 볼 그림 (채용공고 그림 등). 제공자마다 그림을 넘기는 방법이 다르다 */
  images?: { data: Buffer; mediaType: string }[];
  /** 데모 제공자용 원본 입력 */
  input?: unknown;
}

export interface AIProvider {
  id: ProviderId;
  status(): Promise<ProviderStatus>;
  run<S extends z.ZodType>(task: StructuredTask<S>): Promise<z.infer<S>>;
}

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
