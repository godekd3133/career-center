import { z } from 'zod';

export const RoleplaySetup = z.object({
  customerRole: z.string().describe('고객 역할 (예: "편의점 점주", "대형마트 과자 MD", "병원 구매 담당자")'),
  customerName: z.string().describe('화면에 보일 호칭 (예: "김 사장님", "박 MD님", "이 과장님")'),
  place: z.string().describe('만나는 곳 한 줄 (예: "오후 3시, 손님이 뜸한 편의점 계산대 앞")'),
  product: z.string().describe('지원자가 파는 것. 회사 정보에 있는 실제 제품이면 그 이름 그대로'),
  fromCompany: z.boolean().describe('회사 정보에 나온 실제 제품이나 사업으로 만든 상황이면 true, 기본 상황(볼펜 등)이면 false'),
  brief: z.string().describe('지원자에게 보여 줄 상황 한두 문장, 해요체 (예: "신제품 ○○를 동네 편의점 점주에게 입점시켜 보세요.")'),
  personality: z.string().describe('고객 성격과 말투 한 줄 (지원자에게는 안 보임)'),
  hiddenNeed: z.string().describe('고객이 먼저 말하지 않는 진짜 사정 한 문장 (예: "음료 냉장고 칸이 꽉 차서 새 제품을 넣으려면 하나를 빼야 해요")'),
  needQuestions: z.array(z.string()).describe('이 사정을 알아낼 수 있는 질문 예시 2개 (끝나고 보여 줌)'),
  objections: z.array(z.string()).describe('고객이 쓸 반박 2~3개 (예: "비슷한 거 이미 있어요", "비싸네요")'),
  opening: z.string().describe('고객의 첫마디. 짧고 시큰둥하게, 한두 문장'),
});
export type RoleplaySetup = z.infer<typeof RoleplaySetup>;
export const RoleplayMood = z.enum(['cold', 'curious', 'open']);
export type RoleplayMood = z.infer<typeof RoleplayMood>;
export const RoleplayTurn = z.object({
  reply: z.string().describe('고객이 지금 할 말. 실제 점주나 담당자처럼 짧게, 1~3문장'),
  mood: RoleplayMood.catch('cold').describe('cold 시큰둥, curious 관심이 조금 생김, open 마음이 풀림'),
  needRevealed: z.boolean().catch(false).describe('이번 대답에서 고객이 숨은 사정을 털어놓았으면 true'),
  ended: z.boolean().catch(false).describe('고객이 대화를 끝냈으면 true (계약, 거절, 다음에 오라는 말)'),
});
export type RoleplayTurn = z.infer<typeof RoleplayTurn>;
export const RoleplayReview = z.object({
  headline: z.string().describe('이번 대화를 한 문장으로, 해요체'),
  listening: z.object({
    level: z.enum(['good', 'some', 'none']).catch('some').describe('good 고객 말을 거의 받아서 답함, some 가끔, none 거의 안 받음'),
    comment: z.string().describe('고객 말을 받아서 답했는지 한두 문장, 해요체'),
    moments: z
      .array(
        z.object({
          customer: z.string().describe('고객이 한 말 그대로 (대화에서 복사)'),
          mine: z.string().describe('그 바로 뒤 지원자가 한 말 그대로 (대화에서 복사, 한 문장)'),
          took: z.boolean().describe('지원자가 그 고객 말을 받아서 답했으면 true, 흘려 넘겼으면 false'),
          comment: z.string().describe('한 줄, 해요체'),
        }),
      )
      .describe('짚어 줄 순간 1~3개'),
  }),
  needFound: z.boolean().describe('지원자가 질문으로 고객의 숨은 사정을 알아냈으면 true'),
  needComment: z.string().describe('숨은 사정을 찾았는지, 어떤 질문이 통했거나 무엇을 물었으면 좋았을지 한두 문장'),
  fix: z.object({
    point: z.string().describe('다음에 고칠 점 딱 하나, 한 문장'),
    before: z.string().describe('고칠 점이 드러난 지원자의 말 그대로 (대화에서 복사)'),
    after: z.string().describe('그 말을 바꾼 예시. 지원자가 말하지 않은 제품 사실이나 숫자는 넣지 않기'),
  }),
  good: z.string().catch('').describe('잘한 점 한 줄. 없으면 빈 문자열'),
});
export type RoleplayReview = z.infer<typeof RoleplayReview>;
