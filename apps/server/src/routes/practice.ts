import { join } from 'node:path';
import { z } from 'zod';
import { roleplayStats, SALARY_MAX_TURNS, SalaryAsker, SalaryScene, CODE_FILE_MAX, CODE_PICK_MAX, CODE_TOTAL_MAX, CodeQuestions, parseStructure, STRUCTURE_MAX_CHARS, structureContext, StructureQuestions, DebriefReview, SCREEN_MAX, ScreenQuestions, NumberAngle, NumberDrillNext, NumberDrillWrap, GroupReview, GroupSetup, StoryDraft, StoryGoal, StoryNext, STORY_MAX_TURNS } from '@cc/core';
import { LIMITS, rateLimit } from '../security.ts';
import { products } from '../plan.ts';
import { cleanSalaryLine, cleanSalaryReview, salaryReviewPrompt, salaryTurnPrompt, SalaryInterviewerLine, SalaryReview, SYSTEM_SALARY_INTERVIEWER, SYSTEM_SALARY_REVIEW } from '../salaryTalk.ts';
import { cleanNumberNext, cleanNumberWrap, numberNextPrompt, numberWrapPrompt, SYSTEM_NUMBERS } from '../numberDrill.ts';
import { cleanCodeQuestionsOut, cleanStructureQuestionsOut, codeQuestionsPrompt, structureQuestionsPrompt, SYSTEM_CODE } from '../codeAsk.ts';
import { cleanDebriefReviewOut, debriefReviewPrompt, SYSTEM_DEBRIEF } from '../debriefTalk.ts';
import { cleanScreenQuestionsOut, screenQuestionsPrompt, SYSTEM_SCREEN } from '../screenAsk.ts';
import { cleanStoryDraft, cleanStoryNext, storyDraftPrompt, storyNextPrompt, SYSTEM_STORY } from '../storyDig.ts';
import { cleanGroupReview, cleanGroupSetupOut, groupReviewPrompt, groupSetupPrompt, SYSTEM_GROUP } from '../groupInterview.ts';
import { cleanRoleplayReview, cleanRoleplaySetup, roleplayReviewPrompt, roleplaySetupPrompt, runRoleplayTurn, RoleplayReview, RoleplaySetup, SYSTEM_ROLEPLAY_REVIEW, SYSTEM_ROLEPLAY_SETUP } from '../roleplay.ts';
import { cleanRetroQuestions, cleanRetroReport, retroQuestionsPrompt, retroReportPrompt, RetroQuestions, RetroReport, SYSTEM_RETRO } from '../retro.ts';
import type { Express } from 'express';
import { CONTINUES, ProviderIdSchema, route, FormImage, RetroProvider } from './shared.ts';

/** 연습 (연봉, 성과 숫자, 내 코드, 내 화면, 1분 답, 조별, 복기, 지원 돌아보기, 영업 롤플레이) */
export function practiceRoutes(app: Express) {
  // ───────── 성과 숫자 털기 (프롬프트와 다듬기는 numberDrill.ts, 줄 고르기와 확인할 숫자는 core numberDrill.ts) ─────────
  // ───────── 연봉 이야기 연습 (프롬프트와 다듬기는 salaryTalk.ts) ─────────
  app.use('/api/salary', rateLimit('ai', LIMITS.ai));
  const SalaryBody = {
    provider: ProviderIdSchema,
    company: z.string().max(200).default(''),
    role: z.string().max(200).default(''),
    asker: SalaryAsker.catch('ceo'),
    scene: SalaryScene.catch('ask'),
    current: z.string().max(80).default(''),
    offer: z.string().max(80).default(''),
    history: z.array(z.object({ speaker: z.enum(['interviewer', 'me']), text: z.string().max(3000) })).max(8).default([]),
  };
  app.post(
    '/api/salary/turn',
    route(z.object(SalaryBody), async (b, p) => {
      const last = b.history.filter((h) => h.speaker === 'me').length >= SALARY_MAX_TURNS;
      return cleanSalaryLine(await p.run({ kind: 'salaryTurn', system: SYSTEM_SALARY_INTERVIEWER, prompt: salaryTurnPrompt(b, last), schema: SalaryInterviewerLine, fast: true, input: b }), b, last);
    }),
  );
  app.post(
    '/api/salary/review',
    route(z.object({ ...SalaryBody, history: SalaryBody.history.refine((h) => h.some((x) => x.speaker === 'me'), '내 답이 없어요') }), async (b, p) =>
      cleanSalaryReview(await p.run({ kind: 'salaryReview', system: SYSTEM_SALARY_REVIEW, prompt: salaryReviewPrompt(b), schema: SalaryReview, input: b }), b),
    ),
  );

  app.use('/api/number-drill', rateLimit('ai', LIMITS.ai));
  const NumberDrillBody = {
    provider: ProviderIdSchema,
    line: z.string().min(2).max(400),
    context: z.string().max(300).default(''),
    company: z.string().max(200).default(''),
    role: z.string().max(200).default(''),
    turns: z
      .array(z.object({ angle: NumberAngle.catch('myPart'), need: z.string().max(80).default(''), question: z.string().max(400), answer: z.string().max(2000).default(''), unknown: z.boolean().default(false) }))
      .max(6)
      .default([]),
  };
  app.post(
    '/api/number-drill/next',
    route(z.object(NumberDrillBody), async (b, p) => cleanNumberNext(await p.run({ kind: 'numberNext', system: SYSTEM_NUMBERS, prompt: numberNextPrompt(b), schema: NumberDrillNext, fast: true, input: b }), b)),
  );
  app.post(
    '/api/number-drill/wrap',
    route(z.object(NumberDrillBody), async (b, p) => cleanNumberWrap(await p.run({ kind: 'numberWrap', system: SYSTEM_NUMBERS, prompt: numberWrapPrompt(b), schema: NumberDrillWrap, fast: true, input: b }), b)),
  );

  // ───────── 내 코드로 기술면접 (프롬프트와 다듬기는 codeAsk.ts, 주소 읽기와 파일 고르기는 core codeAsk.ts) ─────────
  // 저장소는 앱이 GitHub에서 직접 받고, 서버는 지원자가 고른 파일만 받는다
  app.use('/api/code', rateLimit('ai', LIMITS.ai));
  app.post(
    '/api/code/questions',
    route(
      z
        .object({
          provider: ProviderIdSchema,
          repo: z.string().min(3).max(200),
          role: z.string().max(200).default(''),
          company: z.string().max(200).default(''),
          unity: z.boolean().default(false),
          files: z
            .array(z.object({ path: z.string().min(1).max(400), text: z.string().min(1).max(CODE_FILE_MAX + 200), mine: z.boolean().default(true), note: z.string().max(200).default('') }))
            .min(1, '파일을 하나 이상 골라 주세요.')
            .max(CODE_PICK_MAX, `파일은 ${CODE_PICK_MAX}개까지 고를 수 있어요.`),
        })
        .refine((b) => b.files.reduce((n, f) => n + f.text.length, 0) <= CODE_TOTAL_MAX + 1000, '고른 코드가 너무 길어요. 파일을 줄여 주세요.'),
      async (b, p) => cleanCodeQuestionsOut(await p.run({ kind: 'codeQuestions', system: SYSTEM_CODE, prompt: codeQuestionsPrompt(b), schema: CodeQuestions, input: b }), b.files),
    ),
  );
  // 구조를 글로 적고 묻기: "BattleManager -> EnemySpawner, UIManager" 같은 줄에서 화살표 하나를 집어 묻는다 (core structureAsk.ts)
  app.post(
    '/api/code/structure',
    route(
      z
        .object({
          provider: ProviderIdSchema,
          structure: z.string().min(3).max(STRUCTURE_MAX_CHARS + 500),
          role: z.string().max(200).default(''),
          project: z.string().max(100).default(''),
        })
        .refine((b) => parseStructure(b.structure).length > 0, '"BattleManager -> UIManager"처럼 화살표로 한 줄 이상 적어 주세요.'),
      async (b, p) => {
        const edges = parseStructure(b.structure);
        const prompt = structureQuestionsPrompt({ structure: structureContext(edges), role: b.role, project: b.project });
        return cleanStructureQuestionsOut(await p.run({ kind: 'structureQuestions', system: SYSTEM_CODE, prompt, schema: StructureQuestions, input: b }), edges);
      },
    ),
  );

  // ───────── 내 화면으로 포트폴리오 면접 (프롬프트와 다듬기는 screenAsk.ts, 순서와 답하지 못한 곳은 core screenAsk.ts) ─────────
  // 화면 그림은 질문을 만드는 데만 쓰고 남기지 않는다
  app.use('/api/screens', rateLimit('ai', LIMITS.ai));
  app.post(
    '/api/screens/questions',
    route(
      z.object({
        provider: ProviderIdSchema,
        role: z.string().max(200).default(''),
        company: z.string().max(200).default(''),
        project: z.string().max(300).default(''),
        images: z.array(FormImage).min(1, '화면을 하나 이상 올려 주세요.').max(SCREEN_MAX, `화면은 ${SCREEN_MAX}장까지 올릴 수 있어요.`),
        captions: z.array(z.string().max(200)).max(SCREEN_MAX).default([]),
      }),
      async (b, p) => {
        const images = b.images.map((u) => {
          const [, mediaType, data] = u.match(/^data:(image\/\w+);base64,(.*)$/)!;
          return { data: Buffer.from(data, 'base64'), mediaType };
        });
        const captions = b.images.map((_, i) => b.captions[i] ?? '');
        const out = await p.run({ kind: 'screenQuestions', system: SYSTEM_SCREEN, prompt: screenQuestionsPrompt({ role: b.role, company: b.company, project: b.project, captions }), schema: ScreenQuestions, images, input: { role: b.role, captions } });
        return cleanScreenQuestionsOut(out, images.length);
      },
    ),
  );

  // ───────── 경험을 질문으로 끌어내 1분짜리 말로 (프롬프트와 다듬기는 storyDig.ts, 순서와 남은 개수는 core storyDig.ts) ─────────
  app.use('/api/story', rateLimit('ai', LIMITS.ai));
  const StoryBody = {
    provider: ProviderIdSchema,
    goal: StoryGoal.catch('hardship'),
    role: z.string().max(200).default(''),
    turns: z
      .array(z.object({ question: z.string().max(400), answer: z.string().max(2000).default('') }))
      .min(1)
      .max(STORY_MAX_TURNS),
  };
  app.post(
    '/api/story/next',
    route(z.object(StoryBody), async (b, p) => cleanStoryNext(await p.run({ kind: 'storyNext', system: SYSTEM_STORY, prompt: storyNextPrompt(b), schema: StoryNext, fast: true, input: b }), b)),
  );
  app.post(
    '/api/story/draft',
    route(z.object(StoryBody), async (b, p) => cleanStoryDraft(await p.run({ kind: 'storyDraft', system: SYSTEM_STORY, prompt: storyDraftPrompt(b), schema: StoryDraft, input: b }), b)),
  );

  // ───────── 조별 인성면접 (프롬프트와 다듬기는 groupInterview.ts, 순서와 견주기는 core groupInterview.ts) ─────────
  app.use('/api/group', rateLimit('ai', LIMITS.ai));
  app.post(
    '/api/group/setup',
    route(z.object({ provider: ProviderIdSchema, role: z.string().max(200).default(''), company: z.string().max(200).default('') }), async (b, p) =>
      cleanGroupSetupOut(await p.run({ kind: 'groupSetup', system: SYSTEM_GROUP, prompt: groupSetupPrompt(b), schema: GroupSetup, input: b })),
    ),
  );
  app.post(
    '/api/group/review',
    route(
      z.object({
        provider: ProviderIdSchema,
        role: z.string().max(200).default(''),
        questions: z.array(z.object({ text: z.string().max(400) })).min(1).max(6),
        lines: z.array(z.object({ speaker: z.string().max(40), text: z.string().max(3000), question: z.number().int().min(0).max(6), sec: z.number().finite().min(0).max(600).default(0), typed: z.boolean().optional() })).max(60),
        compare: z.string().max(400).default(''),
      }),
      async (b, p) => cleanGroupReview(await p.run({ kind: 'groupReview', system: SYSTEM_GROUP, prompt: groupReviewPrompt(b), schema: GroupReview, input: b }), b),
    ),
  );

  // ───────── 면접 본 날 말로 털어놓는 복기 (프롬프트와 다듬기는 debriefTalk.ts, 합치기와 되풀이 세기는 core debriefTalk.ts) ─────────
  app.use('/api/debrief', rateLimit('ai', LIMITS.ai));
  app.post(
    '/api/debrief/review',
    route(
      z.object({
        provider: ProviderIdSchema,
        company: z.string().min(1).max(200),
        role: z.string().max(200).default(''),
        round: z.string().max(40).default(''),
        format: z.string().max(40).default(''),
        postingText: z.string().max(40000).default(''),
        traits: z.array(z.string().max(100)).max(12).default([]),
        told: z.string().min(20, '기억나는 질문과 답을 조금 더 말해 주세요.').max(20000),
      }),
      async (b, p) => cleanDebriefReviewOut(await p.run({ kind: 'debriefReview', system: SYSTEM_DEBRIEF, prompt: debriefReviewPrompt(b), schema: DebriefReview, input: b }), b.told),
    ),
  );

  // ───────── 지원 돌아보기 (프롬프트와 다듬기는 retro.ts) ─────────
  const RetroBase = { provider: RetroProvider, outcome: z.enum(['pass', 'fail']), digest: z.string().min(1).max(20000) };

  app.post(
    '/api/retro/questions',
    route(z.object(RetroBase), async (b, p) =>
      cleanRetroQuestions(await p.run({ kind: 'retroQuestions', system: SYSTEM_RETRO, prompt: retroQuestionsPrompt(b), schema: RetroQuestions, input: b })),
    ),
  );
  app.post(
    '/api/retro/report',
    route(
      z.object({
        ...RetroBase,
        company: z.string().max(200),
        role: z.string().max(200),
        answers: z.array(z.object({ question: z.string().max(300), answer: z.string().max(2000) })).max(6),
        /** 실제 전형에서 있었던 일 (복기 질문과 메모). 지어낸 차이를 걸러 낼 때 쓴다 */
        real: z.array(z.string().max(2000)).max(80).default([]),
      }),
      async (b, p) =>
        cleanRetroReport(
          await p.run({ kind: 'retroReport', system: SYSTEM_RETRO, prompt: retroReportPrompt(b), schema: RetroReport, input: b }),
          [...b.real, ...b.answers.map((a) => a.answer)].join('\n'),
        ),
    ),
  );

  // ───────── 영업 롤플레이 (프롬프트와 다듬기는 roleplay.ts) ─────────
  const RoleplayCtx = z
    .object({
      company: z.string().max(200),
      role: z.string().max(200),
      summary: z.string().max(2000).default(''),
      products: z.array(z.string().max(200)).max(12).default([]),
      news: z.array(z.string().max(300)).max(5).default([]),
      posting: z.string().max(4000).default(''),
    })
    .nullable()
    .default(null);
  const RoleplaySetupIn = z.object({
    customerRole: z.string().max(100),
    customerName: z.string().max(60),
    place: z.string().max(300),
    product: z.string().max(300),
    fromCompany: z.boolean(),
    brief: z.string().max(600),
    personality: z.string().max(400),
    hiddenNeed: z.string().max(400),
    needQuestions: z.array(z.string().max(300)).max(4),
    objections: z.array(z.string().max(200)).max(5),
    opening: z.string().max(400),
  });
  const RoleplayHistory = z.array(z.object({ speaker: z.enum(['customer', 'me']), text: z.string().max(3000) })).min(1).max(16);

  // 새로 시작하는 요청이라 상황 만들기는 CONTINUES에 넣지 않는다
  app.post(
    '/api/roleplay/setup',
    route(z.object({ provider: ProviderIdSchema, context: RoleplayCtx, avoid: z.array(z.string().max(200)).max(6).default([]) }), async (b, p) =>
      cleanRoleplaySetup(await p.run({ kind: 'roleplaySetup', system: SYSTEM_ROLEPLAY_SETUP, prompt: roleplaySetupPrompt(b), schema: RoleplaySetup, input: b }), b.context),
    ),
  );
  app.post(
    '/api/roleplay/turn',
    route(z.object({ provider: ProviderIdSchema, setup: RoleplaySetupIn, history: RoleplayHistory, last: z.boolean().default(false), revealed: z.boolean().default(false) }), async (b, p) => {
      const myTurns = b.history.filter((h) => h.speaker === 'me').length;
      const args = { ...b, myTurns };
      // 고객 대사는 짧은 지시와 최근 대화만 보내고 대사와 표정만 받는다 (roleplay.ts roleplayTurnTask)
      return runRoleplayTurn(p, args, b);
    }),
  );
  app.post(
    '/api/roleplay/review',
    route(
      z.object({
        provider: ProviderIdSchema,
        setup: RoleplaySetupIn,
        history: RoleplayHistory,
        revealed: z.boolean().default(false),
        elapsedSec: z.number().min(0).max(3600),
        longTurns: z.number().int().min(0).max(10).default(0),
      }),
      async (b, p) => {
        const stats = { ...roleplayStats(b.history), elapsedSec: Math.round(b.elapsedSec), longTurns: b.longTurns };
        return cleanRoleplayReview(await p.run({ kind: 'roleplayReview', system: SYSTEM_ROLEPLAY_REVIEW, prompt: roleplayReviewPrompt({ ...b, stats }), schema: RoleplayReview, input: b }), b);
      },
    ),
  );
}
