import { z } from 'zod';
import type { Profile } from './types.ts';

/**
 * 연봉 이야기 연습: 경력직 면접 끝에 대표나 인사 담당자가 연봉을 묻거나 제시하면, 지원자가 말로 답하고 2~3번 주고받는다.
 * - 면접관 대사와 결과(고칠 점)는 AI가 만든다. 여기서는 차례 세기, 경력직인지, 찾아볼 곳과 따질 것 같은 고정 안내만 둔다
 * - 비슷한 회사 연봉 수준은 확실한 자료가 없어 보여 주지 않는다. 지원자가 직접 찾아볼 곳만 알려 준다
 */

/** 누가 연봉 이야기를 꺼내는지 */
export const SalaryAsker = z.enum(['ceo', 'hr']);
export type SalaryAsker = z.infer<typeof SalaryAsker>;
export const SALARY_ASKER_LABEL: Record<SalaryAsker, string> = { ceo: '대표', hr: '인사 담당자' };

/** 어떤 장면인지: 희망 연봉을 묻는다, 직함은 올리고 연봉은 낮춰 제안한다 */
export const SalaryScene = z.enum(['ask', 'lower']);
export type SalaryScene = z.infer<typeof SalaryScene>;
export const SALARY_SCENE_LABEL: Record<SalaryScene, string> = { ask: '희망 연봉을 물어요', lower: '이사 직함에 연봉은 낮춰 제안해요' };

/** 내 차례 수. 두 번은 꼭 주고받고, 세 번이면 끝낸다 */
export const SALARY_MIN_TURNS = 2;
export const SALARY_MAX_TURNS = 3;

export interface SalaryLine {
  speaker: 'interviewer' | 'me';
  text: string;
}

/** 면접관 대사 한 번 (AI 응답) */
export const SalaryInterviewerLine = z.object({
  line: z.string().describe('면접관이 지금 할 말. 실제 대표나 인사 담당자처럼 짧게 1~2문장'),
  ended: z.boolean().catch(false).describe('면접관이 연봉 이야기를 마무리했으면 true'),
});
export type SalaryInterviewerLine = z.infer<typeof SalaryInterviewerLine>;

/** 끝나고 보여 줄 고칠 점 (AI 응답) */
export const SalaryReview = z.object({
  headline: z.string().describe('이번 연봉 이야기를 한 문장으로, 해요체'),
  fix: z.object({
    quote: z.string().describe('고칠 점이 드러난 지원자의 말 그대로 (대화에서 복사, 한두 문장)'),
    point: z.string().describe('그 말에서 무엇을 바꾸면 좋을지 한 문장'),
    after: z.string().describe('그 말을 바꾼 예시 한두 문장. 지원자가 말하지 않은 금액은 넣지 않고 "(희망 금액)"처럼 비워 두기'),
  }),
  good: z.string().catch('').describe('실제로 잘한 점 한 줄. 없으면 빈 문자열'),
});
export type SalaryReview = z.infer<typeof SalaryReview>;

/** 다음 차례에 면접관이 연봉 이야기를 마무리할 때인지 */
export function salaryShouldClose(myTurns: number, interviewerEnded: boolean): boolean {
  if (myTurns >= SALARY_MAX_TURNS) return true;
  return interviewerEnded && myTurns >= SALARY_MIN_TURNS;
}

/** 경력직인지 (경력 단계가 1~3년, 4~7년, 8년 이상). 연봉 이야기 연습을 보여 줄지 정한다 */
export function isExperiencedStage(stage: Profile['careerStage'] | null | undefined): boolean {
  return stage === 'junior' || stage === 'mid' || stage === 'senior';
}

/** 비슷한 규모와 지역 회사 연봉을 직접 찾아볼 곳. 우리가 숫자를 대신 보여 주지 않는다 */
export const SALARY_LOOKUPS: { name: string; how: string }[] = [
  { name: '전자공시(DART)', how: '상장사나 외부감사를 받는 회사면 사업보고서의 "직원 등의 현황"에 1인 평균 급여가 나와요. 회사 전체 평균이라 팀장 연봉과는 달라요.' },
  { name: '잡플래닛', how: '다니는 사람이 올린 연봉과 직급 이야기를 볼 수 있어요. 올린 사람이 적으면 많이 틀릴 수 있어요.' },
  { name: '크레딧잡', how: '국민연금 납부액으로 어림한 평균 연봉이에요. 성과급이 빠지고 신입까지 섞인 평균이라 참고로만 보세요.' },
];

/** 이사 직함에 연봉을 낮추는 제안을 받으면 따져 볼 것 (일반적인 항목) */
export const TITLE_OFFER_CHECKS: string[] = [
  '계약 기간: 1년이나 2년처럼 정해진 계약인지, 끝나면 무엇을 보고 다시 정하는지',
  '등기 이사인지, 직함만 이사인지: 등기 이사면 근로계약이 아니라서 퇴직금과 고용보험(실업급여)이 달라질 수 있어요',
  '성과급: 얼마까지, 무엇을 보고, 언제 주는지. 말로만 듣지 말고 계약서에 남는지',
  '퇴직금: 임원 퇴직금 규정이 있는지, 아니면 근로자처럼 쌓이는지',
  '다시 올려 주는 때: "1년 해 보고 올려 드릴게요"라면 언제, 무엇을 보고 정하는지 글로',
];
