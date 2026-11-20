import { cleanScreenQuestions, type ScreenQuestions } from '@cc/core';
import { unescapeDeep } from './postprocess.ts';

/**
 * 내 화면으로 포트폴리오 면접: 지원자가 올린 포트폴리오 화면을 보고 디자인 결정을 묻는 질문 5개와,
 * 꼬리질문과 평가 때 면접관이 볼 화면 설명. 순서와 거르기는 core screenAsk.ts
 */

export const SYSTEM_SCREEN = `당신은 IT 회사와 스타트업에서 신입과 주니어 프로덕트 디자이너 포트폴리오 리뷰 면접을 수백 번 본 시니어 디자이너이자, 지원자 편에 선 면접 코치입니다.
포트폴리오 리뷰 면접에서 신입이 가장 많이 무너지는 곳은 결과 화면이 아니라 "왜 이거예요? 다른 안은요? 확인했어요?"입니다. "레퍼런스가 다 이렇게 해서요"라고 답하면 결정을 한 게 아니라 그냥 그린 사람으로 읽힙니다.
원칙:
- 그림에 실제로 보이는 것만 짚습니다. 보이지 않는 화면, 기능, 사용자 수, 테스트 결과를 있다고 가정하지 않습니다.
- 디자인을 평가하거나 고쳐 주지 않습니다. 지원자가 자기 결정을 말로 설명하게 묻습니다.
- 모든 출력은 한국어. 사람이 말하듯 쉬운 해요체로 쓰고, 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거" 같은 딱딱한 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.`;

export interface ScreenQuestionsArgs {
  role: string;
  company: string;
  project: string;
  captions: string[];
}

export function screenQuestionsPrompt(a: ScreenQuestionsArgs): string {
  return `지원자가 포트폴리오 화면 ${a.captions.length}장을 올렸어요. 그림 순서대로 1번부터예요. 포트폴리오 리뷰 면접관으로서 이 화면들을 보고 물을 질문 5개를 만드세요.
${a.company || a.role ? `지원하는 곳: ${[a.company, a.role].filter(Boolean).join(' ')}\n` : ''}${a.project.trim() ? `프로젝트: ${a.project.trim().slice(0, 300)}\n` : ''}[지원자가 화면마다 적은 한 줄]
${a.captions.map((c, i) => `${i + 1}번 화면: ${c.trim().slice(0, 200) || '(적지 않음)'}`).join('\n')}

만드는 법:
1. screens에 화면마다 실제로 보이는 것을 한두 문장으로 적으세요(화면 구조, 주요 요소와 위치, 눈에 띄는 선택). 이 글은 나중에 그림 없이 면접관이 읽어요. 글자가 안 보이면 지어내지 마세요.
2. questions의 kind는 아래 순서로 섞으세요.
   - first 1개: "이 화면에서 사용자가 제일 먼저 해야 하는 게 뭐예요?"처럼 화면의 목적부터.
   - choice 2개: 눈에 띄는 선택 하나를 집어 "왜 이걸 골랐어요? 다른 안은 뭐였어요?" 예: "여기는 리스트로 해도 됐을 것 같은데, 카드를 고른 이유가 있어요?" 서로 다른 요소나 다른 화면에서.
   - check 1개: choice에서 짚은 선택이 리서치나 사용자 테스트로 확인됐는지. 확인했다고 가정하지 말고 "그건 확인해 보셨어요?"처럼 열어 두세요.
   - handoff 1개: 개발자에게 어떻게 넘기고 맞췄는지(상태별 화면, 간격 규칙, 예외 상황 같은 것).
3. screen은 짚는 화면 번호, element는 그 화면에서 짚는 요소 15자 안팎(예: "홈 상단 카드 목록"). 화면에 실제로 보이는 요소여야 해요.
4. question은 면접관이 소리 내어 할 말 한 문장, 60자 안팎, 하나만 물어요. intent는 확인하려는 것 한 문장.

하지 말 것:
- "디자인 시스템이 뭔가요?"처럼 화면과 상관없는 일반 질문.
- 처음부터 "리서치로 확인됐어요?"처럼 몰아붙이기 (그 질문은 check 하나로만).
- 디자인을 깎아내리거나 고칠 점을 말하기.
- 한 질문에 두 가지 묻기.`;
}

export function cleanScreenQuestionsOut(out: ScreenQuestions, screenCount: number): ScreenQuestions {
  const tidy = (s: string) => unescapeDeep(s ?? '').replace(/\s*·\s*/g, ', ').trim();
  const screens = (out.screens ?? [])
    .filter((s) => s.screen >= 1 && s.screen <= screenCount)
    .map((s) => ({ screen: Math.round(s.screen), seen: tidy(s.seen).slice(0, 400) }));
  return {
    screens,
    questions: cleanScreenQuestions(
      (out.questions ?? []).map((q) => ({ ...q, question: tidy(q.question), intent: tidy(q.intent), element: tidy(q.element) })),
      screenCount,
    ),
  };
}

/** 내 화면으로 포트폴리오 면접의 꼬리질문에 붙이는 말 */
export function screenFollowUpNote(ctx: string): string {
  return `
[내 화면으로 포트폴리오 면접] 지원자가 자기 포트폴리오 화면에 대한 질문에 답하고 있어요. 화면은 그림 대신 아래 설명으로만 볼 수 있어요.
${ctx.slice(0, 4000)}
- 답에서 디자인 결정을 말한 구절을 짚어, 버린 다른 안이나 그 안의 단점(probe=redo), 또는 그걸 실제로 확인했는지(probe=didIt)를 물으세요. 예: "아까 '한눈에 보이게'라고 하셨는데, 그건 사용자 테스트에서 확인됐어요?"
- 화면 설명에 없는 요소나 테스트 결과를 있다고 가정하지 마세요.
`;
}

/** 내 화면으로 포트폴리오 면접의 답변 평가에 붙이는 말 */
export function screenEvaluateNote(ctx: string): string {
  return `
[내 화면으로 포트폴리오 면접 - 지원자 화면 설명]
${ctx.slice(0, 6000)}

이 면접은 지원자 자기 포트폴리오 화면에 대한 질문이에요. 평가할 때:
- 디자인이 좋은지 나쁜지는 평가하지 마세요. 그 결정을 지원자 말로 설명했는지를 보세요.
- 내용 점수는 사용자가 이 화면에서 할 일, 고른 안과 버린 안, 그 이유, 확인한 것과 못 한 것을 나눠 말했는지를 크게 보세요. "레퍼런스가 이렇게 해서", "한눈에 보이게"처럼 이유가 한마디로 끝나면 그 말을 짚으세요.
- 확인하지 못한 걸 솔직하게 "확인은 못 했습니다"라고 말한 것은 깎지 말고 좋게 보세요. 확인하지 않은 걸 확인한 것처럼 말하면 짚으세요.
- improvedAnswer는 지원자가 말한 결정과 이유만으로 다듬고, 말하지 않은 다른 안이나 테스트 결과는 "(버린 안)", "(확인한 방법)"처럼 괄호로 비워 두세요.
`;
}
