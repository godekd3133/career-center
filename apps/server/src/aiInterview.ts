import { aiInterviewMix, aiQuestionKind, AI_ANSWER_MAX_SEC, AI_ANSWER_MIN_SEC, AI_PREP_SEC, type InterviewQuestion } from '@cc/core';

/**
 * AI 면접 형식의 프롬프트 조각. 화면 속 AI가 정해진 질문 묶음을 묻고 지원자는 준비 30초 뒤 정해진 시간 안에 답한다.
 * 꼬리질문은 없다. 특정 회사 상표 대신 일반 이름 "AI 면접"으로 부른다.
 */

/** 질문 만들기 규칙: 자기소개, 상황 판단, 가치관 고르기, 성격 질문을 정해진 수만큼 */
export function aiFormatRule(count: number): string {
  const m = aiInterviewMix(count);
  return `- AI 면접: 사람 면접관 대신 화면 속 AI가 정해진 질문을 차례로 묻고, 지원자는 준비 시간 ${AI_PREP_SEC}초 뒤 ${AI_ANSWER_MIN_SEC}~${AI_ANSWER_MAX_SEC}초 안에 답해요. 꼬리질문은 없어요. 아래 수에 맞춰 이 순서로 만드세요.
  - 자기소개 ${m.intro}개 (category=intro, timeLimitSec 60): "1분 동안 자기소개를 해 주세요"처럼.
  - 상황 판단 ${m.situation}개 (category=situation, timeLimitSec 90): 이 직무에서 실제로 생길 법한 곤란한 장면 하나를 주고 어떻게 하겠는지 물어요. 예: "마감 하루 전에 팀원이 맡은 일을 못 끝냈다고 알려 왔어요. 어떻게 하시겠어요?" 정답이 하나로 정해지지 않는 장면으로.
  - 가치관 고르기 ${m.values}개 (category=culture, timeLimitSec 60): 둘 다 그럴듯한 두 가치 중 하나를 고르고 이유를 말하게 해요. choices에 두 선택지를 20자 안쪽으로 넣고, text는 "둘 중 더 중요하다고 보는 쪽을 고르고 이유를 말씀해 주세요"처럼 물어요. 예: choices ["빠르게 내놓고 고치기", "늦더라도 완성도 높이기"].
${m.personality ? `  - 성격 질문 ${m.personality}개 (category=culture, timeLimitSec 60, choices=null): 짧게 답하는 성격 질문. 예: "주변 사람들은 당신을 어떤 사람이라고 말하나요?"\n` : ''}  - 가치관 고르기가 아닌 질문은 choices=null. askedBy는 null. 지원자 서류의 경험을 짚는 질문은 넣지 않아도 돼요.
`;
}

/** 답 평가 규칙: AI 면접은 답 시간 안에 결론과 이유를 말했는지, 칸마다 보는 것이 다르다 */
export function aiEvaluateNote(question: Pick<InterviewQuestion, 'category' | 'choices'>): string {
  const kind = aiQuestionKind(question);
  const focus =
    kind === 'values'
      ? `가치관 고르기 질문이에요(선택지: ${(question.choices ?? []).join(' / ')}). 하나를 분명히 골랐는지, 고른 이유를 내 경험이나 일하는 방식으로 댔는지, 다른 쪽도 존중하는 균형이 있는지를 보세요. 둘 다 좋다며 고르지 않았으면 improvements 첫 줄에서 짚으세요.`
      : kind === 'situation'
        ? '상황 판단 질문이에요. 무엇을 먼저 할지, 누구와 어떻게 이야기할지, 왜 그 순서인지가 답에 있는지 보세요. 정답 맞히기보다 판단한 이유가 들리는지가 중요해요.'
        : kind === 'intro'
          ? '자기소개예요. 정해진 시간 안에 지원 직무와 이어지는 강점 하나를 결론부터 말했는지 보세요.'
          : '짧은 성격 질문이에요. 솔직하고 앞 답들과 어긋나지 않는지, 예 하나로 받쳤는지 보세요.';
  return `
[AI 면접] 사람 면접관 대신 화면 속 AI가 묻고, 답 시간이 끝나면 그 자리에서 끊겨요. 다시 답할 수 없어요.
- ${focus}
- 답 시간 안에 결론까지 말하지 못하고 끊겼으면 improvements에서 첫 문장에 결론을 두라고 짚으세요.
- AI 면접은 꼬리질문이 없으니 followUpQuestion은 null로 두세요.
`;
}

/** 정리 규칙: AI 면접 전체를 보는 눈 */
export function aiSummaryNote(): string {
  return `- 이번 면접은 AI 면접이에요(준비 ${AI_PREP_SEC}초, 답 ${AI_ANSWER_MIN_SEC}~${AI_ANSWER_MAX_SEC}초, 다시 답하기와 꼬리질문 없음). 가치관 고르기 답들이 서로 어긋나지 않는지, 상황 판단에서 판단한 이유가 들렸는지, 답 시간 안에 결론을 말했는지를 함께 보세요.
`;
}
