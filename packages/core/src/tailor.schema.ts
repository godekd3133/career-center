import { z } from 'zod';

export const TailorKind = z.enum(['trait', 'duty', 'required', 'preferred']);
export type TailorKind = z.infer<typeof TailorKind>;
export const TailorReview = z.object({
  targets: z
    .array(
      z.object({
        id: z.string().describe('t1, t2 ... 순서'),
        label: z.string().describe('회사가 보는 것 한 줄. 취준생이 알아듣는 말로 20자 안팎 (예: "고객 반응을 보고 바꿔 본 경험")'),
        kind: TailorKind.describe('trait: 인재상, duty: 하는 일, required: 자격요건, preferred: 우대사항'),
        status: z.enum(['shown', 'weak', 'missing']).describe('shown: 글에 잘 드러남, weak: 드러나지만 흐림, missing: 글에 없음'),
        myQuote: z.string().describe('이것을 보여 주는 내 글의 문장을 그대로 복사. 없으면 빈 문자열'),
        card: z.string().describe('글에 없거나 흐릴 때, 이것을 보여 줄 수 있는 경험 카드 제목(제공된 목록에서 그대로). 없으면 빈 문자열'),
        angle: z.string().describe('그 카드에서 꺼내 쓸 면 한 문장. 카드에 적힌 일만 (예: "손님 반응을 듣고 메뉴 설명 문구를 바꾼 부분"). 없으면 빈 문자열'),
      }),
    )
    .describe('공고와 인재상에서 회사가 중요하게 보는 것 4~8개, 중요한 순서'),
  edits: z
    .array(
      z.object({
        id: z.string().describe('e1, e2 ... 순서'),
        target: z.string().describe('이 고침이 채우는 targets[].id'),
        original: z.string().describe('바꿀 내 글의 문장을 그대로 복사. 새 문장을 넣는 고침이면 빈 문자열'),
        after: z.string().describe('새 문장을 넣을 때 바로 앞에 올 내 글의 문장을 그대로 복사. 바꾸는 고침이거나 글 맨 끝에 넣으면 빈 문자열'),
        revised: z.string().describe('바꾼 문장이나 넣을 문장. 내 말투와 어미를 그대로'),
        why: z.string().describe('왜 이렇게 고치면 이 회사에 더 맞는지 한 문장, 해요체'),
        card: z.string().describe('새로 꺼내 쓴 경험 카드 제목(목록에서 그대로). 없으면 빈 문자열'),
      }),
    )
    .describe('고칠 곳 2~5개, 효과가 큰 순서'),
});
export type TailorReview = z.infer<typeof TailorReview>;
