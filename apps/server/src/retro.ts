import { quoteInReal, RetroQuestions, RetroReport, type RetroAnswer, type RetroOutcome } from '@cc/core';
import { unescapeDeep } from './postprocess.ts';

/**
 * 지원 돌아보기 생성 로직을 한곳에 모은다: 질문 고르기 프롬프트, 리포트 프롬프트, 응답 다듬기.
 * 판단은 규칙이 아니라 AI가 하고, 여기서는 지어낸 사실만 걸러 낸다. 나중에 Decision AI로 옮길 때 이 파일을 옮긴다.
 */

export const SYSTEM_RETRO = `당신은 취업 준비생 곁에서 함께 준비해 온 햄스터 코치입니다. 한 회사 지원이 끝난 뒤 함께 돌아봅니다.
원칙:
- 앱 기록과 지원자가 대화에서 한 말만 사실로 씁니다. 기록에 없는 질문, 점수, 날짜, 면접관 반응, 경험을 만들어내지 않습니다.
- 점수를 매기거나 평가하는 말투를 쓰지 않습니다. 다음에 무엇을 바꿀지를 짧고 구체적으로 말합니다.
- 모든 출력은 한국어 해요체. 사람이 말하듯 자연스럽게 쓰고, 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거" 같은 딱딱한 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.`;

const OUTCOME_TEXT: Record<RetroOutcome, string> = { pass: '최종 합격', fail: '불합격' };

/** 대화 질문 고르기: 앱 기록을 보고 이 지원에서만 물을 수 있는 질문을 3~5개 */
export function retroQuestionsPrompt(args: { outcome: RetroOutcome; digest: string }): string {
  return `${OUTCOME_TEXT[args.outcome]}으로 끝난 지원을 함께 돌아보려고 해요. 지원자에게 물을 짧은 질문을 3~5개 고르세요.

[앱에 쌓인 기록]
${args.digest}

고르는 법:
- 기록에서 실제로 비어 있거나 궁금한 곳을 물으세요. 기록으로 이미 알 수 있는 것은 묻지 마세요.
- 꼭 넣을 것: 실제 면접에서 받은 질문 중 기억나는 것(복기에 질문이 이미 있으면 그중 아쉬웠던 질문에서 무슨 일이 있었는지), 말이 막혔던 순간, 연습한 것이 그대로 통한 부분.
- 모의면접에서 연습한 질문이나 "다음에 고칠 점"이 기록에 있으면 실제로 써먹었는지 하나는 물어 보세요.
- ${args.outcome === 'fail' ? '떨어진 이유를 캐묻지 말고, 다음에 바꾸고 싶은 것을 묻는 쪽으로.' : '붙은 비결을 다음 지원에도 쓸 수 있게, 무엇이 통했는지를 묻는 쪽으로.'}
- 한 질문에는 하나만 묻고, 40자 안팎으로 짧게.
- about에는 이 질문을 고른 이유가 된 기록을 한 줄로 (예: "1차 면접 복기에서 아쉬웠다고 한 질문").
- suggestions는 기록에 있는 말로만 0~3개. 지어낸 보기를 넣지 마세요.
- id는 r1, r2 ... 순서.`;
}

export function retroReportPrompt(args: { outcome: RetroOutcome; company: string; role: string; digest: string; answers: RetroAnswer[] }): string {
  const talk = args.answers.filter((a) => a.answer.trim()).map((a) => `햄스터: ${a.question}\n지원자: ${a.answer.trim()}`).join('\n\n');
  const tone =
    args.outcome === 'fail'
      ? `떨어진 지원이에요. 잘못을 따지거나 점수를 매기지 말고 "다음엔 이것만 바꿔 보자"는 말투로 쓰세요. takeaways는 다음 공고에서 바로 해 볼 수 있는 작은 행동으로.`
      : `붙은 지원이에요. 무엇이 통했는지 정리해서 다음 지원(다른 회사나 입사 뒤)에도 그대로 가져갈 수 있게 쓰세요.`;
  return `${args.company} ${args.role} 지원이 ${OUTCOME_TEXT[args.outcome]}으로 끝났어요. 돌아보기 리포트를 쓰세요.

[앱에 쌓인 기록]
${args.digest}

[돌아보기 대화]
${talk || '(지원자가 답하지 않았어요. 앱 기록만으로 쓰세요.)'}

${tone}

쓰는 법:
- gaps(연습과 실제의 차이): practiced는 모의면접, 준비 과제, 자소서처럼 기록에 있는 연습만. real은 복기나 대화에서 지원자가 말한 실제 일만. realQuote에는 그 실제 일을 복기나 대화에서 지원자가 쓴 말 그대로 짧게 옮기세요. 옮길 말이 없으면 그 차이는 쓰지 마세요. 1~3개.
- worked: 연습이 통했다고 지원자가 말했거나 기록으로 알 수 있는 것만. 없으면 빈 배열.
- takeaways: 정확히 3개. 이번 지원의 기록과 대화에서 나온 것만.
- nextQuestions: 다음 공고 면접에서 바로 연습할 질문 2~3개. 실제로 받았는데 아쉬웠던 질문, 막혔던 순간과 이어지는 질문을 우선으로. why에 이번 지원의 어떤 일 때문인지.
- 기록에도 대화에도 없는 사실(질문, 면접관 반응, 수치, 날짜)은 쓰지 마세요.
- headline과 closing은 한 문장씩, 짧게.`;
}

/** 이스케이프 찌꺼기와 가운뎃점 묶기를 걷어 낸다 */
const tidy = <T>(v: T): T => {
  const x = unescapeDeep(v);
  if (typeof x === 'string') return x.replace(/\s*·\s*/g, ', ') as T;
  if (Array.isArray(x)) return x.map(tidy) as T;
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, val]) => [k, tidy(val)])) as T;
  return x;
};

export function cleanRetroQuestions(q: RetroQuestions): RetroQuestions {
  const out = tidy(q);
  const seen = new Set<string>();
  const questions = out.questions
    .filter((x) => x.text.trim() && !seen.has(x.text.trim()) && seen.add(x.text.trim()))
    .slice(0, 5)
    .map((x, i) => ({ ...x, id: `r${i + 1}`, suggestions: x.suggestions.filter((s) => s.trim()).slice(0, 3) }));
  return { questions };
}

/**
 * 리포트를 다듬는다.
 * - 연습과 실제의 차이는 실제 일을 지원자 말(복기, 대화)에서 그대로 옮긴 것만 남긴다
 * - 가져갈 것은 3개, 다음 질문은 3개까지
 */
export function cleanRetroReport(r: RetroReport, realText: string): RetroReport {
  const out = tidy(r);
  return {
    ...out,
    gaps: out.gaps.filter((g) => quoteInReal(g.realQuote, realText)).slice(0, 3),
    worked: out.worked.filter((w) => w.trim()).slice(0, 3),
    takeaways: out.takeaways.slice(0, 3),
    nextQuestions: out.nextQuestions.filter((q) => q.question.trim()).slice(0, 3),
  };
}

export { RetroQuestions, RetroReport };
