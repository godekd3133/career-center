import { z } from 'zod';

/** 이 회사에 맞추기: 회사가 바라는 것과 내 스펙 견주기, 모자란 곳을 채울 할 일 추천 (AI가 내는 값) */
export const CompanyFitPlan = z.object({
  needs: z
    .array(
      z.object({
        need: z.string().describe('회사가 이 직무에게 바라는 것 하나. 20자 안팎의 짧은 말. 예: "데이터로 화면 고치기", "SQL로 직접 분석"'),
        from: z.enum(['posting', 'trait', 'role']).describe('posting: 공고의 자격요건이나 우대사항, trait: 회사 인재상, role: 이 직무에 바라는 것(회사 알아보기)'),
        quote: z.string().describe('공고나 회사 알아보기 결과에 적힌 말 그대로, 40자 안쪽. 없으면 빈 문자열'),
        status: z.enum(['match', 'partial', 'gap']).describe('match: 내 자료에 맞는 것이 분명히 있음, partial: 비슷한 것은 있지만 모자람, gap: 내 자료에 없음'),
        mine: z.string().describe('맞는 점 한 문장, 해요체. 내 자료에 적힌 일만. gap이면 빈 문자열'),
        mineRef: z.object({
          kind: z.enum(['card', 'skill', 'cert', 'portfolio', 'none']).describe('card: 경험 카드, skill: 기술, cert: 자격증, portfolio: 포트폴리오 원문의 프로젝트, none: 없음'),
          name: z.string().describe('경험 카드 제목, 기술 이름, 자격증 이름, 포트폴리오 프로젝트 이름을 자료에 적힌 그대로. none이면 빈 문자열'),
        }),
        missing: z.string().describe('모자란 점 한 문장, 해요체. match면 빈 문자열'),
      }),
    )
    .describe('회사가 바라는 것 4~7개. 중요한 것부터'),
  todos: z
    .array(
      z.object({
        title: z.string().describe('할 일 제목, 25자 안팎. "~하기"로 끝냄. 예: "SQLD 따기", "앱 리뉴얼 카드에 결과 적기"'),
        why: z.string().describe('왜 이게 도움이 되는지 한 문장, 해요체'),
        category: z.enum(['cert', 'study', 'portfolio', 'practice', 'experience']).describe('cert: 자격증, study: 공부, portfolio: 포트폴리오 보강, practice: 면접 연습, experience: 경험 정리나 쌓기'),
        need: z.string().describe('이 할 일이 채우는 needs의 need를 그대로'),
        doneWhen: z.string().describe('무엇을 하면 끝인지 한 문장'),
        effort: z.string().describe('걸리는 시간. 예: "30분", "하루", "2주"'),
        round: z.enum(['서류', '인적성', '면접']).describe('가장 도움이 되는 전형'),
        certName: z.string().describe('cert면 자격증 이름. 공고나 회사 자료에 이름이 적힌 자격증만. 아니면 빈 문자열'),
      }),
    )
    .describe('모자란 곳을 채울 할 일 3~6개. 빨리 할 수 있고 효과가 큰 것부터'),
});
export type CompanyFitPlan = z.infer<typeof CompanyFitPlan>;
export type FitNeed = CompanyFitPlan['needs'][number];
export type FitTodo = CompanyFitPlan['todos'][number];

/** 예전 흐름(회사 세 줄, 내 이야기 하나, 첫 문단 직접 쓰기)의 결과. 저장된 기록을 읽기만 한다 */
export interface CompanyFitLegacy {
  lines: { kind: 'makes' | 'wants' | 'note'; text: string }[];
  pick: { source: 'card' | 'portfolio' | 'none'; title: string; why: string };
  opening: string;
  others: { source: 'card' | 'portfolio'; title: string; why: string }[];
}
