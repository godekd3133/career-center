import { z } from 'zod';

/** 무엇을 파고드는지: 그때 장면(숫자 없이), 이전 값, 시장 대비, 팀 평균 대비, 내 몫, 목표, 어디서 확인되는지, 규모 */
export const NumberAngle = z.enum(['scene', 'baseline', 'market', 'team', 'myPart', 'target', 'source', 'scale']);
export type NumberAngle = z.infer<typeof NumberAngle>;
/** 다음 꼬리질문 하나 (AI 응답) */
export const NumberDrillNext = z.object({
  question: z.string().nullable().describe('면접관이 이어서 물을 질문 한 문장. 더 물을 게 없으면 null'),
  angle: NumberAngle.catch('myPart').describe('scene 그때 장면(어떤 품목, 그해 상황), baseline 전과 비교, market 시장 대비, team 팀 평균 대비, myPart 내 몫, target 목표와 그 이유, source 어디서 확인되는 숫자, scale 절대 규모'),
  need: z.string().catch('').describe('이 질문으로 받으려는 숫자의 이름, 15자 안팎 (예: "작년 담당 채널 매출", "같은 기간 시장 성장률")'),
});
export type NumberDrillNext = z.infer<typeof NumberDrillNext>;
/** 답을 모아 다시 쓴 줄 (AI 응답) */
export const NumberDrillWrap = z.object({
  sentence: z.string().describe('지원자가 말한 숫자와 사실만으로 다시 쓴 이력서 한 줄. 모르는 숫자는 넣지 않는다'),
  template: z.string().catch('').describe('모른다고 한 숫자 자리를 {숫자 이름}으로 비워 둔 한 줄. 모르는 숫자가 없으면 빈 문자열'),
  sayUnsure: z.string().catch('').describe('기억이 흐린 숫자를 면접에서 거짓말 없이 말하는 법 한두 문장. 범위로 말해도 되는지, 어디서 본 숫자인지 붙이는 말, 빼야 하는지. 정확히 모르는 숫자가 없으면 빈 문자열'),
});
export type NumberDrillWrap = z.infer<typeof NumberDrillWrap>;
