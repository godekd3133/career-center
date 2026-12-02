import { z } from 'zod';
import { AnswerVersion, CardDraft, DocFollowUps, CompanyInsight, DiscoveryTurn, ReverseQuestions, RoadmapPlan } from '@cc/core';
import { cleanRoadmap } from '../postprocess.ts';
import { cleanDiscoveryTurn } from '../discovery.ts';
import { checkEnglishIntro, ENGLISH_SYSTEM_NOTE, englishIntroPrompt } from '../english.ts';
import { answerVersionPrompt, docFollowUpsPrompt, discoveryPrompt, questCardPrompt, reverseQuestionsPrompt, roadmapPrompt, SYSTEM_COACH } from '../prompts.ts';
import type { Express } from 'express';
import { ProviderIdSchema, route } from './shared.ts';

/** 경험 찾기, 로드맵, 퀘스트 카드, 역질문, 답 버전, 서류 꼬리질문 */
export function coachingRoutes(app: Express) {
  app.post(
    '/api/discovery',
    route(
      z.object({
        provider: ProviderIdSchema,
        messages: z.array(z.object({ role: z.enum(['coach', 'user']), text: z.string().max(4000) })).max(60),
        profileDigest: z.string().max(60000).default(''),
        existingTitles: z.array(z.string().max(200)).max(100).default([]),
        goalHint: z.string().max(400).default(''),
        roles: z.array(z.string().max(80)).max(8).default([]),
        sources: z.string().max(40000).default(''),
        cards: z
          .array(
            z.object({
              id: z.string().max(80),
              title: z.string().max(200),
              org: z.string().max(200).default(''),
              period: z.string().max(100).default(''),
              situation: z.string().max(2000).default(''),
              action: z.string().max(2000).default(''),
              result: z.string().max(2000).default(''),
              role: z.string().max(200).default(''),
              thisChat: z.boolean().default(false),
            }),
          )
          .max(60)
          .default([]),
      }),
      async (b, p) => cleanDiscoveryTurn(await p.run({ kind: 'discovery', system: SYSTEM_COACH, prompt: discoveryPrompt(b), schema: DiscoveryTurn, input: b }), b),
    ),
  );

  app.post(
    '/api/roadmap',
    route(
      z.object({
        provider: ProviderIdSchema,
        goal: z.object({ company: z.string().max(200), role: z.string().max(200), postingText: z.string().max(40000) }),
        insight: CompanyInsight,
        cards: z.array(z.object({ title: z.string().max(200), summary: z.string().max(2000) })).max(100),
        weaknesses: z.array(z.string().max(200)).max(10).default([]),
      }),
      async (b, p) => cleanRoadmap(await p.run({ kind: 'roadmap', system: SYSTEM_COACH, prompt: roadmapPrompt(b), schema: RoadmapPlan, input: b }), b.goal.postingText),
    ),
  );

  app.post(
    '/api/quest-card',
    route(
      z.object({
        provider: ProviderIdSchema,
        questTitle: z.string().max(300),
        questWhy: z.string().max(1000),
        target: z.string().max(300),
        result: z.string().min(1).max(6000),
        company: z.string().max(200),
        role: z.string().max(200),
      }),
      (b, p) => p.run({ kind: 'questCard', system: SYSTEM_COACH, prompt: questCardPrompt(b), schema: CardDraft, input: b }),
    ),
  );

  app.post(
    '/api/reverse-questions',
    route(
      z.object({ provider: ProviderIdSchema, company: z.string().max(200), role: z.string().max(200), insight: CompanyInsight, postingText: z.string().max(40000).default('') }),
      (b, p) => p.run({ kind: 'reverse', system: SYSTEM_COACH, prompt: reverseQuestionsPrompt(b), schema: ReverseQuestions, input: b }),
    ),
  );

  app.post(
    '/api/answer-version',
    route(
      z.object({
        provider: ProviderIdSchema,
        company: z.string().max(200),
        role: z.string().max(200),
        kind: z.string().max(40),
        seconds: z.number().int().min(10).max(300),
        question: z.string().max(300),
        insight: CompanyInsight,
        profileDigest: z.string().max(60000).default(''),
        styleSample: z.string().max(6000).default(''),
      }),
      (b, p) => p.run({ kind: 'answerVersion', system: SYSTEM_COACH, prompt: answerVersionPrompt(b), schema: AnswerVersion, input: b }),
    ),
  );

  // 영어 자기소개 초안: 한국어 자기소개 버전과 경험 카드로. 바탕 글에 없는 숫자는 unsure로 돌려줘 사용자가 확인하게 한다 (저장은 화면에서 사용자가)
  app.post(
    '/api/answer-version/en',
    route(
      z.object({
        provider: ProviderIdSchema,
        company: z.string().max(200),
        role: z.string().max(200),
        seconds: z.number().int().min(15).max(120),
        question: z.string().max(300),
        koreanVersion: z.string().max(6000).default(''),
        profileDigest: z.string().max(60000).default(''),
      }),
      async (b, p) =>
        checkEnglishIntro(
          await p.run({ kind: 'answerVersion', system: SYSTEM_COACH + ENGLISH_SYSTEM_NOTE, prompt: englishIntroPrompt(b), schema: AnswerVersion, input: b }),
          `${b.koreanVersion}\n${b.profileDigest}`,
          b.seconds,
        ),
    ),
  );

  app.post(
    '/api/doc-followups',
    route(z.object({ provider: ProviderIdSchema, company: z.string().max(200), role: z.string().max(200), docText: z.string().min(20).max(40000) }), (b, p) =>
      p.run({ kind: 'docFollowUps', system: SYSTEM_COACH, prompt: docFollowUpsPrompt(b), schema: DocFollowUps, input: b }),
    ),
  );
}
