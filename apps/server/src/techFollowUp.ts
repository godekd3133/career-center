import { answerCollapsed, followUpTooLong, FOLLOW_UP_MAX_CHARS, type FollowUp, type FollowUpProbe } from '@cc/core';
import { BASIC_PROBE } from './followUp.ts';

/**
 * 기술 면접 꼬리질문. 실제 기술 면접관은 답의 한 마디를 붙잡고 왜 그 방법인지, 다른 선택지와 비교하면 어떤지,
 * 안에서 어떻게 움직이는지, 규모가 커지거나 장애가 나면 어떻게 되는지로 한 단계씩 내려간다.
 * 답이 무너지면(모름, 틀림) 한 단계 쉬운 확인 질문으로 받쳐 준다.
 */

/** 꼬리질문 사슬에서 지금 자리. depth는 방금 답한 질문의 깊이(원 질문 0), max는 붙일 수 있는 꼬리질문 수 */
export interface FollowUpChainPos {
  depth: number;
  max: number;
}

/** 기술 질문 꼬리질문 만드는 법 (경험 질문의 didIt, myPart 대신) */
export function techProbeStep(): string {
  return `3. 이 질문은 기술 질문이에요. 그 구절에 대해 아래 중 하나만 묻고 probe에 적으세요.
   - why: 왜 그 방법(기술, 구조, 설정)을 골랐는지. 예: "아까 'Redis로 캐시했다'고 하셨는데, 왜 Redis였어요?"
   - alternative: 다른 선택지와 견주면 어떤지. 예: "그 자리에 메시지 큐 대신 DB 폴링을 썼다면 뭐가 달랐을까요?"
   - principle: 그 기술이 안에서 어떻게 움직이는지 원리. 예: "인덱스를 걸면 조회가 왜 빨라지는 거예요?"
   - scale: 사용자나 데이터가 열 배, 백 배로 커지면 무엇이 먼저 버거워지는지
   - failure: 그 부분이 죽거나 느려지면 어떻게 되고 어떻게 알아채는지
   한 사슬 안에서 같은 종류를 두 번 묻지 말고, 앞 꼬리질문보다 한 단계 깊게 내려가세요(why → principle → scale처럼).
   지원자가 말한 기술 낱말을 그대로 짚고, 답에 없는 기술을 썼다고 가정하지 마세요.`;
}

/** 답이 무너졌을 때와 더 내려갈지 정하는 규칙 */
export function depthRule(args: { technical: boolean; chain?: FollowUpChainPos; prevProbe?: FollowUpProbe | null; style?: string }): string {
  const { technical, chain, prevProbe } = args;
  const next = (chain?.depth ?? 0) + 1;
  const max = chain?.max ?? 1;
  const lines = [
    `\n[꼬리질문 깊이] 지금 정할 꼬리질문은 원 질문에서 ${next}번째예요(이 질문에서 많아야 ${max}번).${prevProbe ? ` 바로 앞 꼬리질문은 "${prevProbe}" 종류였어요. 같은 종류를 다시 묻지 마세요.` : ''}`,
    `- continue: 방금 답이 한 단계 더 파고들 만하면 true. 답이 탄탄하고 구체적이어서 더 깊이 확인할 거리가 있을 때예요. 이미 충분히 확인했거나, 더 파도 같은 말만 나올 것 같으면 false로 두고 continueReason에 한 줄로 이유를 쓰세요. false여도 followUpQuestion은 채워 두세요.`,
  ];
  if (technical)
    lines.push(
      `- 답이 무너졌으면("모르겠습니다", 개념을 틀리게 말함, 질문과 다른 기술 이야기) 더 깊게 묻지 말고 probe=basic으로 같은 주제의 한 단계 쉬운 확인 질문을 하세요. 예: "그럼 인덱스가 무엇인지부터 아시는 만큼 말씀해 주시겠어요?" 이때 continue=true.${prevProbe === 'basic' ? ' 바로 앞이 이미 쉬운 확인 질문이었으니, 이번에도 무너졌으면 followUpQuestion을 null로 두세요.' : ''}`,
    );
  lines.push(`- followUpQuestion은 따옴표로 짚은 말을 빼고 ${FOLLOW_UP_MAX_CHARS}자 안쪽이에요.`);
  return `${lines.join('\n')}\n`;
}

/**
 * 기술 질문 답이 무너졌는데 AI가 더 깊게 물으면 쉬운 확인 질문으로 바꾼다.
 * 앞이 이미 쉬운 확인 질문이었는데 또 무너졌으면 더 묻지 않는다 (null)
 */
export function settleCollapse(fu: FollowUp, transcript: string, prevProbe?: FollowUpProbe | null): FollowUp {
  if (!answerCollapsed(transcript)) return fu;
  if (prevProbe === 'basic') return { followUpQuestion: null, quote: null, probe: null, continue: false, continueReason: '쉬운 확인 질문에도 답이 어려웠어요' };
  if (fu.probe === 'basic' && fu.followUpQuestion) return { ...fu, continue: true };
  return { followUpQuestion: BASIC_PROBE, quote: null, probe: 'basic', continue: true, continueReason: '답이 무너져서 쉬운 확인 질문으로 받쳐 줘요' };
}

/** 꼬리질문이 길면 다시 물을 말 */
export function tooLongRetry(text: string | null | undefined): string | null {
  if (!followUpTooLong(text)) return null;
  return `앞에서 "${(text ?? '').slice(0, 120)}"라고 물었는데 소리로 듣기에 길어요. 짚은 말은 그대로 두고, 묻는 말은 ${FOLLOW_UP_MAX_CHARS}자 안쪽 한 문장으로 하나만 다시 물으세요.`;
}
