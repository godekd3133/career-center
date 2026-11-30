import type { AnswerFeedback, FollowUp } from '@cc/core';

/**
 * AI에 보내기 전에 걸러 내는 답. 너무 짧거나 말버릇뿐인 답, 한국어 면접에서 영어로 한 답은
 * AI가 봐도 쓸 말이 없어 정해 둔 평가를 바로 돌려준다 (AI를 부르지 않으니 주간 한도도 쓰지 않는다)
 */

// 말버릇과 맞장구만 있는 낱말
const FILLER = /^(음+|으+음*|어+|아+|에+|으+|흠+|그+|저+|네+|예|뭐|그러니까|그니까|약간|이제|좀|막|그냥|그게|저기|what|um+|uh+|er+|ah+|hmm+|so|like|well)$/i;

/** 말버릇을 뺀 알맹이 낱말 */
function contentWords(text: string): string[] {
  return text
    .replace(/[.,!?…~"'“”‘’()[\]]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !FILLER.test(w));
}

/** 알맹이 낱말의 한글 음절 수 (숫자는 한 자씩 센다) */
export function contentSyllables(text: string): number {
  return contentWords(text).join('').replace(/[^가-힣0-9]/g, '').length;
}

export type AnswerProblem = 'short' | 'english';

/** 짧은 답의 기준: 알맹이 8음절 아래 */
export const SHORT_SYLLABLES = 8;
/** 꼬리질문에 한 답의 짧은 기준. "직접 했습니다"처럼 짧아도 답이 된다 */
export const SHORT_FOLLOW_UP_ANSWER = 4;

/**
 * 살펴볼 수 없는 답인지.
 * - 한국어 면접: 라틴 글자가 한글보다 훨씬 많고 영어 낱말이 셋 넘으면 english, 알맹이가 8음절 아래면 short
 * - 영어 면접: 알맹이 낱말이 셋 아래면 short
 */
export function answerProblem(transcript: string, lang: 'ko' | 'en' = 'ko', min = SHORT_SYLLABLES): AnswerProblem | null {
  const words = contentWords(transcript);
  if (lang === 'en') return words.filter((w) => /[a-z]/i.test(w)).length < 3 && contentSyllables(transcript) < min ? 'short' : null;
  const latin = (transcript.match(/[a-z]/gi) ?? []).length;
  const hangul = (transcript.match(/[가-힣]/g) ?? []).length;
  const enWords = words.filter((w) => /^[a-z][a-z'-]*$/i.test(w)).length;
  // 한글 한 음절은 라틴 글자 두세 개 몫이라 2배로 견준다
  if (enWords >= 3 && latin > hangul * 2 * 1.5) return 'english';
  if (contentSyllables(transcript) < min) return 'short';
  return null;
}

export const GATE_MESSAGE: Record<AnswerProblem, string> = {
  short: '답이 너무 짧아서 살펴볼 수 없었어요. 한 번 더 말해 볼까요?',
  english: '한국어 면접이에요. 한국어로 다시 답해 볼까요?',
};

/** 살펴볼 수 없는 답에 돌려주는 정해 둔 평가. skipped로 화면이 다시 답하기를 권할 수 있다 */
export function gateFeedback(problem: AnswerProblem): AnswerFeedback & { skipped: AnswerProblem } {
  const msg = GATE_MESSAGE[problem];
  return {
    contentScore: 10,
    deliveryScore: 10,
    fitScore: 10,
    summary: msg,
    structure: { hasSituation: false, hasAction: false, hasResult: false, comment: '' },
    traitFit: [],
    awkwardExpressions: [],
    consistencyIssues: [],
    spokenStyle: { soundsMemorized: false, comment: '' },
    strengths: [],
    improvements: [msg],
    improvedAnswer: '',
    interviewerNote: { impression: '', liked: '', concern: '' },
    followUpQuestion: null,
    cut: [],
    skipped: problem,
  };
}

/** 짧은 답의 기준 (꼬리질문): 알맹이 10음절 아래 */
export const SHORT_FOLLOW_UP = 10;

/** 짧은 답에 AI 없이 바로 묻는 부드러운 꼬리질문. 건너뛰지 않고 장면 하나를 끌어낸다 */
export const GENTLE_PROBE: FollowUp = {
  followUpQuestion: '천천히 하셔도 괜찮아요. 그때 있었던 일 하나만 예로 들어 말씀해 주시겠어요?',
  quote: null,
  probe: 'example',
};
