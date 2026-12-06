import { join } from 'node:path';
import { z } from 'zod';
import { PROBE_KINDS, ProbeMapAi, localDay, FormQuestions, FormRewriteDraft, TailorReview, CompanyFitPlan, DocReview, LetterImport, MasterPortfolioDraft, PortfolioDraft, type PortfolioConcept } from '@cc/core';
import { cleanFormQuestions, cleanFormRewrite } from '../postprocess.ts';
import { cleanTailor, tailorPrompt } from '../tailor.ts';
import { fixDocTone, ToneRewrite } from '../writingTone.ts';
import { DeckFacts, buildDeck } from '../portfolioDeck.ts';
import { CompanyConcept, cleanConcept, conceptPrompt, conceptQueries, conceptText } from '../portfolioConcept.ts';
import { ProductLook, gatherLook, lookPrompt, withLook } from '../productLook.ts';
import { MasterCaseSchema, asMaster, cleanMasterPortfolio, cleanPortfolio, masterPortfolioPrompt, portfolioPrompt, portfolioSentences, revisePortfolioPrompt, withPortfolioSentences } from '../portfolio.ts';
import { cleanDocReview, docReviewPrompt, SYSTEM_DOC_REVIEW } from '../docReview.ts';
import { cleanProbeMap, probeMapPrompt } from '../probeMap.ts';
import { cleanLetterImport, letterImportPrompt, MAX_IMPORT_CHARS } from '../letterImport.ts';
import { cleanTough, SYSTEM_TOUGH, toughPrompt, ToughQuestions } from '../tough.ts';
import { cleanGapAnswer, GapAnswer, gapPrompt, SYSTEM_GAP } from '../gapAnswer.ts';
import { cleanCompanyFit, companyFitPrompt, SYSTEM_FIT } from '../companyFit.ts';
import { formRewritePrompt, formSplitPrompt, SYSTEM_COACH } from '../prompts.ts';
import type { Express } from 'express';
import { findBrand } from '../brand.ts';
import { CONTINUES, ProviderIdSchema, route, sliceTall, RetroProvider, FormImage } from './shared.ts';

/** 서류 (양식 다시 쓰기, 자소서 고치기, 찌를 곳 지도, 회사 맞추기, 곤란한 질문, 떨어진 서류 돌아보기) */
export function documentsRoutes(app: Express) {
  // ───────── 양식 맞춤 다시 쓰기 ─────────
  const CharUnitSchema = z.enum(['withSpaces', 'withoutSpaces']);

  // 붙여 넣은 양식 글이나 양식 사진에서 문항과 글자 수를 나눈다
  app.post(
    '/api/form-split',
    route(
      z
        .object({ provider: ProviderIdSchema, text: z.string().max(30000).default(''), images: z.array(FormImage).max(4).default([]) })
        .refine((b) => b.text.trim().length >= 5 || b.images.length > 0, '양식 글이나 사진을 넣어 주세요.'),
      async (b, p) => {
        const decoded = b.images.map((u) => {
          const [, mediaType, data] = u.match(/^data:(image\/\w+);base64,(.*)$/)!;
          return { data: Buffer.from(data, 'base64'), mediaType };
        });
        const images = (await Promise.all(decoded.map(sliceTall))).flat().slice(0, 10);
        const r = await p.run({ kind: 'formSplit', system: SYSTEM_COACH, prompt: formSplitPrompt({ text: b.text, hasImages: images.length > 0 }), schema: FormQuestions, images: images.length ? images : undefined, input: { text: b.text } });
        return cleanFormQuestions(r);
      },
    ),
  );

  // 내 이력서, 자소서, 경험 카드로 자소서를 쓴다. mode가 free면 양식 없이 한 편, form이면 양식 문항마다. 자료에 없는 숫자나 성과는 후처리로 거른다
  app.post(
    '/api/form-rewrite',
    route(
      z.object({
        provider: ProviderIdSchema,
        mode: z.enum(['form', 'free']).default('form'),
        company: z.string().max(200).default(''),
        role: z.string().max(200).default(''),
        postingText: z.string().max(40000).default(''),
        traits: z.string().max(4000).default(''),
        profileDigest: z.string().max(60000).default(''),
        pastWriting: z.string().max(40000).default(''),
        extraFacts: z.string().max(6000).default(''),
        questions: z
          .array(z.object({ question: z.string().min(2).max(1000), limit: z.number().int().min(0).max(5000).default(0), unit: CharUnitSchema.default('withSpaces'), min: z.number().int().min(0).max(5000).default(0), limitText: z.string().max(80).default('') }))
          .min(1)
          .max(10),
      }).refine((b) => b.mode === 'form' || b.questions.length === 1, { message: '양식 없이 쓸 때는 글 한 편만 써요.' }),
      async (b, p) => {
        const draft = await p.run({ kind: 'formRewrite', system: SYSTEM_COACH, prompt: formRewritePrompt(b), schema: FormRewriteDraft, input: b });
        // 공고에 적힌 숫자(경력 3년 이상 등)는 지원자의 사실이 아니라서 넣지 않는다
        const source = [b.profileDigest, b.pastWriting, b.extraFacts, ...b.questions.map((q) => q.question)].join('\n');
        // AI 말투가 걸린 문장만 한 번 다시 쓰게 한 뒤, 지어낸 사실과 글자 수를 거른다 (writingTone.ts)
        const rewrite = (prompt: string) => p.run({ kind: 'formRewrite', system: SYSTEM_COACH, prompt, schema: ToneRewrite, input: b });
        const texts = await fixDocTone(draft.items.map((it) => it.text), source, rewrite);
        return cleanFormRewrite({ items: draft.items.map((it, i) => ({ ...it, text: texts[i] })) }, b.questions, source);
      },
    ),
  );

  // 내가 쓴 자소서를 공고와 인재상에 맞춰 고칠 곳을 고른다. 새로 써 주지 않는다 (프롬프트와 다듬기는 tailor.ts)
  app.post(
    '/api/tailor',
    route(
      z.object({
        provider: ProviderIdSchema,
        company: z.string().max(200).default(''),
        role: z.string().max(200).default(''),
        postingText: z.string().max(40000).default(''),
        traits: z.string().max(4000).default(''),
        question: z.string().max(1000).default(''),
        limit: z.number().int().min(0).max(5000).default(0),
        unit: CharUnitSchema.default('withSpaces'),
        text: z.string().min(20, '고칠 글을 조금 더 넣어 주세요.').max(8000),
        cards: z.array(z.object({ title: z.string().min(1).max(200), detail: z.string().max(2000) })).max(40).default([]),
        // resume: 표준 이력서 줄을 이 공고에 맞춰 고친다
        doc: z.enum(['letter', 'resume']).default('letter'),
      }),
      async (b, p) => {
        const review = cleanTailor(await p.run({ kind: 'tailor', system: SYSTEM_COACH, prompt: tailorPrompt(b), schema: TailorReview, input: b }), b);
        // 고친 문장에 AI 말투가 걸리면 그 문장만 한 번 다시 쓰게 한다 (writingTone.ts)
        const source = [b.text, ...b.cards.map((c) => `${c.title} ${c.detail}`)].join('\n');
        const rewrite = (prompt: string) => p.run({ kind: 'tailor', system: SYSTEM_COACH, prompt, schema: ToneRewrite, input: b });
        const revised = await fixDocTone(review.edits.map((e) => e.revised), source, rewrite, b.doc);
        return { ...review, edits: review.edits.map((e, i) => ({ ...e, revised: revised[i] })) };
      },
    ),
  );

  // 면접관이 찌를 곳 지도: 자소서 문장마다 면접관이 파고들 곳과 꼬리질문. 고친 문장은 쓰지 않는다 (프롬프트와 다듬기는 probeMap.ts)
  app.post(
    '/api/probe-map',
    route(
      z.object({
        provider: ProviderIdSchema,
        company: z.string().max(200).default(''),
        role: z.string().max(200).default(''),
        postingText: z.string().max(40000).default(''),
        requirements: z.array(z.string().max(300)).max(20).default([]),
        question: z.string().max(1000).default(''),
        text: z.string().min(20, '자소서를 조금 더 넣어 주세요.').max(8000),
        otherLetters: z.array(z.string().max(8000)).max(8).default([]),
        cards: z.array(z.object({ title: z.string().min(1).max(200), detail: z.string().max(2000) })).max(40).default([]),
        resume: z.string().max(12000).default(''),
        rules: z.array(z.object({ quote: z.string().max(1000), kind: z.enum(PROBE_KINDS) })).max(40).default([]),
      }),
      async (b, p) => cleanProbeMap(await p.run({ kind: 'probeMap', system: SYSTEM_COACH, prompt: probeMapPrompt(b), schema: ProbeMapAi, input: b }), b),
    ),
  );

  // 이 회사에 맞추기: 회사가 바라는 것과 내 스펙을 견주고, 모자란 곳을 채울 할 일을 추천한다 (프롬프트와 다듬기는 companyFit.ts)
  app.post(
    '/api/company-fit',
    route(
      z.object({
        provider: ProviderIdSchema,
        company: z.string().max(200).default(''),
        role: z.string().max(200).default(''),
        postingText: z.string().max(40000).default(''),
        research: z.string().min(10, '회사 알아보기를 먼저 해 주세요.').max(8000),
        cards: z.array(z.object({ title: z.string().min(1).max(200), detail: z.string().max(2000) })).max(40).default([]),
        skills: z.array(z.string().max(80)).max(60).default([]),
        certs: z.array(z.string().max(120)).max(20).default([]),
        profile: z.string().max(1000).default(''),
        portfolio: z.string().max(10000).default(''),
      }),
      async (b, p) => cleanCompanyFit(await p.run({ kind: 'companyFit', system: SYSTEM_FIT, prompt: companyFitPrompt(b), schema: CompanyFitPlan, input: b }), b),
    ),
  );

  // 공고 맞춤 포트폴리오: 마스터(경험 목록)에서 사례를 골라 공고 순서로 (프롬프트와 다듬기는 portfolio.ts)
  app.post(
    '/api/portfolio',
    route(
      z.object({
        provider: ProviderIdSchema,
        company: z.string().max(200).default(''),
        role: z.string().max(200).default(''),
        postingText: z.string().max(40000).default(''),
        research: z.string().max(8000).default(''),
        cards: z.array(z.object({ id: z.string().min(1).max(80), title: z.string().min(1).max(200), detail: z.string().max(2500) })).min(1, '경험을 하나 이상 넣어 주세요.').max(40),
        // 다듬어 둔 마스터 사례. 있으면 사례 칸은 여기서 골라 그대로 옮긴다 (portfolio.ts fromMaster)
        master: z.array(MasterCaseSchema).max(60).optional(),
        // 마스터에 써 둔 왜 직무, 왜 나 (맞춤본이 그대로 옮긴다)
        masterWhy: z.object({ role: z.string().max(1500), me: z.string().max(1500) }).optional(),
      }),
      async (b, p) => {
        // 회사 로고와 홈페이지에서 찾은 색을 AI에게 보여 주고, AI가 회사 브랜드 색을 고른다 (못 찾아도 만들기는 그대로)
        const found = b.company ? ((await Promise.race([findBrand(b.company), new Promise<null>((r) => setTimeout(() => r(null), 12_000))]))?.color ?? '') : '';
        // 1단계: 회사, 주력 상품, 산업을 웹에서 찾아 분석하고 컨셉을 정한다. 못 하면 분석 없이 이어 간다
        let concept: PortfolioConcept | undefined;
        if (b.company) {
          try {
            const raw = await p.run({ kind: 'portfolioConcept', system: SYSTEM_COACH, prompt: conceptPrompt({ ...b, brand: found }), schema: CompanyConcept, web: true, webQueries: conceptQueries(b.company), input: { ...b, target: { company: b.company, role: b.role } } });
            concept = cleanConcept(raw);
          } catch (err) {
            if ((err as Error).name === 'AbortError') throw err;
            console.error('회사 분석 실패', (err as Error).message);
          }
        }
        // 1-2단계: 주력 상품 사이트와 앱 화면을 직접 열어 보고 디자인 코드를 벤치마크한다. 못 가져오면 분석만으로 간다
        if (concept) {
          try {
            const { pages, images } = await gatherLook(concept);
            if (images.length) {
              const look = await p.run({ kind: 'portfolioConcept', system: SYSTEM_COACH, prompt: lookPrompt(concept, pages, b.company), schema: ProductLook, images, input: b });
              concept = withLook(concept, look, pages);
            }
            console.log(`상품 벤치마크 ${b.company}: 사이트 ${pages.length}곳, 그림 ${images.length}장, 화면 ${concept.look ? '봄' : '못 봄'}`);
          } catch (err) {
            if ((err as Error).name === 'AbortError') throw err;
            console.error('상품 벤치마크 실패', (err as Error).message);
          }
        }
        // 2단계: 분석을 보고 마스터를 이 회사와 직무에 맞춰 다시 쓴다
        const draft = cleanPortfolio(await p.run({ kind: 'portfolio', system: SYSTEM_COACH, prompt: portfolioPrompt(b, found, conceptText(concept)), schema: PortfolioDraft, input: b }), b, found);
        // 사례 제목과 문장에 AI 말투가 걸리면 그 문장만 한 번 다시 쓰게 한다 (writingTone.ts)
        const source = [b.postingText, b.research, ...b.cards.map((c) => `${c.title} ${c.detail}`)].join('\n');
        const rewrite = (prompt: string) => p.run({ kind: 'portfolio', system: SYSTEM_COACH, prompt, schema: ToneRewrite, input: b });
        const done = withPortfolioSentences(draft, await fixDocTone(portfolioSentences(draft), source, rewrite));
        return concept ? { ...done, concept } : done;
      },
    ),
  );

  // 마스터 포트폴리오: 공고 없이 경험 전부를 맞춤본과 같은 사례 모양으로 다듬는다
  app.post(
    '/api/portfolio/master',
    route(
      z.object({
        provider: ProviderIdSchema,
        role: z.string().max(200).default(''),
        cards: z.array(z.object({ id: z.string().min(1).max(80), title: z.string().min(1).max(200), detail: z.string().max(2500) })).min(1, '경험을 하나 이상 넣어 주세요.').max(40),
      }),
      async (b, p) => {
        const a = { ...b, company: '', postingText: '', research: '' };
        const draft = cleanMasterPortfolio(await p.run({ kind: 'portfolio', system: SYSTEM_COACH, prompt: masterPortfolioPrompt(a), schema: MasterPortfolioDraft, input: b }), a);
        const source = b.cards.map((c) => `${c.title} ${c.detail}`).join('\n');
        const rewrite = (prompt: string) => p.run({ kind: 'portfolio', system: SYSTEM_COACH, prompt, schema: ToneRewrite, input: b });
        return withPortfolioSentences(draft, await fixDocTone(portfolioSentences(draft), source, rewrite));
      },
    ),
  );

  // 피드백으로 고치기: 맞춤본이나 마스터의 지금 판과 지원자의 말로 고친 판을 다시 만든다. 앱은 새 판으로 쌓는다
  app.post(
    '/api/portfolio/revise',
    route(
      z.object({
        provider: ProviderIdSchema,
        master: z.boolean().default(false),
        feedback: z.string().trim().min(2, '어떻게 고칠지 적어 주세요.').max(2000),
        draft: z.record(z.string(), z.unknown()),
        company: z.string().max(200).default(''),
        role: z.string().max(200).default(''),
        postingText: z.string().max(40000).default(''),
        research: z.string().max(8000).default(''),
        cards: z.array(z.object({ id: z.string().min(1).max(80), title: z.string().min(1).max(200), detail: z.string().max(2500) })).min(1, '경험을 하나 이상 넣어 주세요.').max(40),
      }),
      async (b, p) => {
        const a = { company: b.master ? '' : b.company, role: b.role, postingText: b.master ? '' : b.postingText, research: b.master ? '' : b.research, cards: b.cards };
        // 덱(HTML)은 빼고 내용만 보여 준다. 덱은 앱이 /api/portfolio/deck으로 다시 그린다
        const { deck: _deck, concept: kept, ...content } = b.draft;
        // 처음 만들 때 한 회사 분석은 고칠 때도 그대로 쓴다
        const concept = !b.master && kept && typeof kept === 'object' ? (kept as PortfolioConcept) : undefined;
        const raw = await p.run({ kind: 'portfolio', system: SYSTEM_COACH, prompt: revisePortfolioPrompt(a, content, b.feedback, b.master, conceptText(concept)), schema: PortfolioDraft, input: b });
        const cleaned = cleanPortfolio(raw, a, '', b.master ? 60 : 12);
        const draft = b.master ? asMaster(cleaned) : cleaned;
        const source = [a.postingText, a.research, ...b.cards.map((c) => `${c.title} ${c.detail}`)].join('\n');
        const rewrite = (prompt: string) => p.run({ kind: 'portfolio', system: SYSTEM_COACH, prompt, schema: ToneRewrite, input: b });
        const done = withPortfolioSentences(draft, await fixDocTone(portfolioSentences(draft), source, rewrite));
        return concept ? { ...done, concept } : done;
      },
    ),
  );

  // 회사 컨셉 덱: 다시 짠 맞춤본 내용을 회사 컨셉에 맞춰 장 구성, 배치, 디자인까지 새로 그린다 (portfolioDeck.ts)
  app.post(
    '/api/portfolio/deck',
    route(
      z.object({
        provider: ProviderIdSchema,
        company: z.string().min(1).max(200),
        role: z.string().max(200).default(''),
        postingText: z.string().max(40000).default(''),
        research: z.string().max(8000).default(''),
        // 서버가 만들고 다듬은 맞춤본 내용 (예전 판은 칸이 덜 있을 수 있어 모양만 본다)
        draft: z.record(z.string(), z.unknown()).refine((d) => Array.isArray(d.cases) && Array.isArray(d.profile), '포트폴리오를 먼저 만들어 주세요.'),
        facts: DeckFacts,
        feedback: z.string().max(2000).optional(),
        previous: z.object({ motif: z.string().max(200), css: z.string().max(30000) }).optional(),
      }),
      async (b, p) => {
        const found = (await Promise.race([findBrand(b.company), new Promise<null>((r) => setTimeout(() => r(null), 8_000))]))?.color ?? '';
        const run = <T>(prompt: string, schema: z.ZodType<T>) => p.run({ kind: 'portfolio', system: SYSTEM_COACH, prompt, schema, input: b }) as Promise<T>;
        const deck = await buildDeck({ ...b, draft: b.draft as unknown as PortfolioDraft, brand: found }, run);
        if (!deck) throw new Error('회사 디자인으로 그리지 못했어요. 잠시 뒤 다시 해 주세요.');
        return deck;
      },
    ),
  );

  // 예전에 낸 자소서를 한꺼번에 받아 회사, 문항별 답으로 나누고 경험 카드 초안을 뽑는다 (프롬프트와 다듬기는 letterImport.ts)
  app.post(
    '/api/letter-import',
    route(
      z.object({
        provider: ProviderIdSchema,
        text: z.string().min(50, '자소서를 조금 더 넣어 주세요.').max(MAX_IMPORT_CHARS, '한 번에 6만 자까지 넣을 수 있어요. 나눠서 넣어 주세요.'),
        cards: z.array(z.object({ title: z.string().min(1).max(200), detail: z.string().max(2000) })).max(60).default([]),
      }),
      async (b, p) => cleanLetterImport(await p.run({ kind: 'letterImport', system: SYSTEM_COACH, prompt: letterImportPrompt(b), schema: LetterImport, input: b }), b),
    ),
  );

  // 내 이력에서 나올 곤란한 질문(공백기, 계약 만료, 짧은 근무 등)을 고른다. 새로 시작하는 요청이라 CONTINUES에 넣지 않는다 (프롬프트와 다듬기는 tough.ts)
  app.post(
    '/api/tough-questions',
    route(
      z.object({
        provider: ProviderIdSchema,
        digest: z.string().min(20, '경험 카드나 이력서를 조금 더 채워 주세요.').max(20000),
        company: z.string().max(200).default(''),
        role: z.string().max(200).default(''),
        postingText: z.string().max(40000).default(''),
        /** 기기 날짜. 마지막 일이 끝난 뒤 공백을 셀 때 쓴다 */
        today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }),
      async (b, p) => {
        const args = { ...b, today: b.today ?? localDay() };
        return cleanTough(await p.run({ kind: 'toughQuestions', system: SYSTEM_TOUGH, prompt: toughPrompt(args), schema: ToughQuestions, input: b }), b);
      },
    ),
  );

  // 공백기 첫 질문 30초 답과 이어지는 되물음. 지원자가 말한 상황으로만 초안을 쓴다 (프롬프트와 다듬기는 gapAnswer.ts, 공백 찾기와 길이 재기는 core gapAnswer.ts)
  app.post(
    '/api/gap-answer',
    route(
      z
        .object({
          provider: ProviderIdSchema,
          digest: z.string().max(20000).default(''),
          gapLine: z.string().max(400).default(''),
          question: z.string().max(300).default(''),
          did: z.string().max(1000).default(''),
          prepared: z.string().max(1000).default(''),
          ready: z.string().max(500).default(''),
          company: z.string().max(200).default(''),
          role: z.string().max(200).default(''),
          postingText: z.string().max(40000).default(''),
        })
        .refine((b) => b.did.trim().length >= 2 || b.prepared.trim().length >= 2, '공백 동안 한 일이나 지금 준비한 것을 짧게라도 적어 주세요.'),
      async (b, p) => cleanGapAnswer(await p.run({ kind: 'gapAnswer', system: SYSTEM_GAP, prompt: gapPrompt(b), schema: GapAnswer, input: b }), b),
    ),
  );

  // 떨어진 서류 돌아보기: 낸 자소서와 공고를 비교해 덜 보인 것과 다음에 바꿀 것 하나 (프롬프트와 다듬기는 docReview.ts)
  app.post(
    '/api/doc-review',
    route(
      z.object({
        provider: RetroProvider,
        company: z.string().max(200).default(''),
        role: z.string().max(200).default(''),
        postingText: z.string().max(40000).default(''),
        traits: z.string().max(4000).default(''),
        letters: z
          .array(z.object({ question: z.string().max(1000).default(''), text: z.string().min(20, '낸 자소서를 조금 더 넣어 주세요.').max(8000) }))
          .min(1, '낸 자소서를 넣어 주세요.')
          .max(8),
        noNews: z.boolean().default(false),
      }),
      async (b, p) => cleanDocReview(await p.run({ kind: 'docReview', system: SYSTEM_DOC_REVIEW, prompt: docReviewPrompt(b), schema: DocReview, input: b }), b),
    ),
  );
}
