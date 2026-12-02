import { z } from 'zod';
import { PtQna, PtTopic, ptDefaults, needsCut, factBasis, AnswerFeedback, FollowUp, DebateFeedback, DebateSetup, DebateTurn, CompanyInsight, QuestionSet, SessionSummary, FollowUpProbe, probeToReplace, fitAiQuestions } from '@cc/core';
import { cleanFeedback, cleanInsight, cleanQuestions, cleanSummary, isGenericFix, noDot, rubricKindFor } from '../postprocess.ts';
import { answerProblem, contentSyllables, gateFeedback, GENTLE_PROBE, SHORT_FOLLOW_UP, SHORT_FOLLOW_UP_ANSWER, SHORT_SYLLABLES } from '../answerGate.ts';
import { AVOID_LEN, AVOID_MAX } from '../repeatGuard.ts';
import { polishQuestions, questionsPrefix } from '../questionParts.ts';
import { sharpenTopFixNote, ptQnaPrompt, ptTopicPrompt, debateEvaluatePrompt, debateSetupPrompt, debateTurnPrompt, evaluateParts, followUpPrompt, reverseAnswerPrompt, questionsPrompt, researchPrompt, summaryPrompt, SYSTEM_COACH } from '../prompts.ts';
import { researchFacts, withFactSources, withPerformance } from '../researchFacts.ts';
import { QuestionRewrite } from '../questionStyle.ts';
import { ENGLISH_SUMMARY_NOTE, englishEvaluatePrompt, englishFollowUpPrompt, englishProbeQuestion, englishQuestionsPrompt } from '../english.ts';
import { oneFix } from '../storyDig.ts';
import { cleanFollowUp, isEmptyFollowUp } from '../followUp.ts';
import { settleCollapse, tooLongRetry } from '../techFollowUp.ts';
import { docAnchors, relatedDocLines } from '../docAnchor.ts';
import { docMinimum, ensureMismatchQuestion, inventedNumbers } from '../questionDocs.ts';
import { fixBannedTalk, TalkRewrite } from '../evalTalk.ts';
import type { Express } from 'express';
import { ProviderIdSchema, Target, systemFor, route, QuestionInput, MetricsInput, SegmentsInput, PausesInput, AnswerInput } from './shared.ts';

/** 서류끼리 어긋난 곳 (core MismatchNote). 앱이 많아야 3개를 잘라 보낸다 */
const MismatchInput = z
  .array(z.object({ quote: z.string().max(300), reason: z.string().max(300), question: z.string().max(300) }))
  .max(3)
  .default([]);

const ReverseAnswer = z.object({ answer: z.string().describe('면접관이 지원자의 역질문에 소리 내어 답하는 말. 구어 존댓말 두세 문장') });

/** 모의면접 (회사 조사, 질문, 평가, 꼬리질문, PT, 정리)와 토론 면접 */
export function interviewRoutes(app: Express) {
  app.post(
    '/api/research',
    // company: 공고 화면에서 사용자가 고른 회사(pick)와 근무 지역. 확인된 회사 정보(업종, 규모, 하는 일)를 조사에 넣는다
    route(z.object({ provider: ProviderIdSchema, target: Target, profileDigest: z.string().max(60000).default(''), company: z.object({ pick: z.string().max(60).optional(), location: z.string().max(200).optional() }).default({}) }), async (b, p) => {
      const [status, facts] = await Promise.all([p.status(), researchFacts(b.target.company, b.company)]);
      const insight = await p.run({
        kind: 'research',
        system: SYSTEM_COACH,
        prompt: researchPrompt(b.target, b.profileDigest, status.webResearch, facts?.text ?? ''),
        schema: CompanyInsight,
        web: status.webResearch,
        input: b,
      });
      const clean = cleanInsight(insight, { web: status.webResearch });
      return { ...clean, businessFacts: withPerformance(clean.businessFacts, facts), sources: withFactSources(clean.sources, facts) };
    }),
  );

  app.post(
    '/api/questions',
    route(z.object({ provider: ProviderIdSchema, target: Target, insight: CompanyInsight, profileDigest: z.string().max(60000).default(''), weaknesses: z.array(z.string().max(200)).max(10).default([]), gaps: z.array(z.string().max(300)).max(15).default([]), avoidQuestions: z.array(z.string().max(AVOID_LEN)).max(AVOID_MAX).default([]), mismatches: MismatchInput }), async (b, p) => {
      const en = b.target.language === 'en';
      // 서류끼리 어긋난 곳(core goalMismatches). 서류 요약에 없는 숫자가 든 것은 쓰지 않는다
      const mismatches = b.mismatches.filter((m) => !inventedNumbers(`${m.quote}\n${m.reason}\n${m.question}`, b.profileDigest).length);
      // 회사, 공고, 조사 결과, 서류 요약은 앞머리로 따로 보내 뒤에 다시 묻는 호출들이 캐시를 타게 한다 (questionParts.ts)
      const prefix = en ? undefined : questionsPrefix(b.target, b.insight, b.profileDigest);
      const out = await p.run({
        kind: 'questions',
        system: systemFor(b.target),
        prefix,
        // 영어로 답하기는 자기소개(와 지원 동기)만 짧게
        prompt: en ? englishQuestionsPrompt(b.target, b.insight, b.profileDigest, Math.min(2, b.target.questionCount)) : questionsPrompt(b.target, b.insight, b.profileDigest, b.target.questionCount, b.weaknesses, b.gaps, b.avoidQuestions, { shared: true, mismatches }),
        schema: QuestionSet,
        input: b,
      });
      // id는 서버에서 다시 매겨 중복을 막는다
      // 임원면접은 질문마다 기댄 회사 사실을 한 줄로 붙인다
      const cleaned = cleanQuestions(out.questions, b.insight);
      const questions = (b.target.format === 'exec' ? factBasis(cleaned, out.questions, b.insight.businessFacts) : cleaned).map((q, i) => ({ ...q, id: `q${i + 1}`, timeLimitSec: Math.min(240, Math.max(30, q.timeLimitSec || 90)) }));
      // 말투 다시 쓰기는 한국어 질문 규칙이라 영어 질문에는 쓰지 않는다
      if (en) return { questions: questions.slice(0, Math.min(2, b.target.questionCount)).map((q) => ({ ...q, basis: null, fromPastQuestion: false, docQuote: null })) };
      // AI 면접: 자기소개, 상황 판단, 가치관 고르기 묶음이라 서류 질문과 말투 다시 쓰기(두 가지 묻기 검사)는 건너뛰고 답 시간만 맞춘다
      if (b.target.format === 'ai') return { questions: fitAiQuestions(questions).map((q, i) => ({ ...q, id: `q${i + 1}`, docQuote: null })) };
      // 다시 묻는 호출도 같은 시스템 프롬프트, 같은 앞머리, 같은 모델로 불러야 캐시를 탄다
      const ask = (prompt: string) => p.run({ kind: 'questions', system: systemFor(b.target), prefix, prompt, schema: QuestionSet, input: b });
      // 너무 길거나 두 가지를 묻거나 딱딱한 질문만 한 번 더 다시 쓴다
      const rewrite = (prompt: string) => p.run({ kind: 'questions', system: systemFor(b.target), prefix, prompt, schema: QuestionRewrite, input: b });
      // 겹친 질문 바꾸기, 말투 다시 쓰기, 내 서류(자소서, 이력서, 경험)를 짚는 질문 채우기를 한꺼번에 (questionParts.ts polishQuestions)
      const context = `${b.target.jobPostingText ?? ''}\n${b.target.extraNotes ?? ''}\n${JSON.stringify(b.insight)}`;
      const anchors = docAnchors(b.profileDigest, context);
      const min = docMinimum(questions.length, anchors.lines.length > 0, b.target.format, b.target.focus);
      const polished = await polishQuestions(questions, { avoid: b.avoidQuestions, target: b.target, anchors, min, source: `${b.profileDigest}\n${context}`, ask, rewrite });
      // 서류끼리 어긋난 곳이 있으면 그걸 묻는 질문을 하나 보장한다 (칸을 나누는 면접만. PT와 임원면접은 형식을 따른다)
      const slotted = b.target.format !== 'pt' && b.target.format !== 'exec';
      return { questions: slotted ? ensureMismatchQuestion(polished, mismatches) : polished };
    }),
  );

  app.post(
    '/api/evaluate',
    route(
      z.object({
        provider: ProviderIdSchema,
        target: Target,
        insight: CompanyInsight,
        question: QuestionInput,
        transcript: z.string().max(20000),
        metrics: MetricsInput,
        profileDigest: z.string().max(60000).default(''),
        tone: z.enum(['cheer', 'plain', 'direct']).optional(),
        typed: z.boolean().optional(),
        upcoming: z.array(z.string().max(500)).max(30).default([]),
        // 꼬리질문 답이면 앞 질문과 답, 면접관이 집은 말
        followUpOf: z
          .object({ question: z.string().max(1000), transcript: z.string().max(20000), quote: z.string().max(200).nullable().default(null), probe: FollowUpProbe.nullable().catch(null).default(null) })
          .optional(),
        segments: SegmentsInput,
        pauses: PausesInput,
        // 이 면접의 앞 답들. 여러 답에 똑같이 되풀이된 말을 찾는다
        earlier: z.array(z.object({ transcript: z.string().max(20000), typed: z.boolean().optional() })).max(30).optional(),
      }),
      async (b, p) => {
        // 너무 짧은 답과 한국어 면접에서 영어로 한 답은 AI를 부르지 않고 정해 둔 평가를 준다 (한도를 쓰지 않는다)
        // 꼬리질문 답("네, 직접 했습니다")은 짧아도 답이 될 수 있어 기준을 낮춘다
        const problem = answerProblem(b.transcript, b.target.language === 'en' ? 'en' : 'ko', b.followUpOf ? SHORT_FOLLOW_UP_ANSWER : SHORT_SYLLABLES);
        if (problem) return gateFeedback(problem);
        const en = b.target.language === 'en';
        // 한국어 평가는 한 면접 안에서 같은 회사 정보와 서류 요약을 앞머리로 따로 보내 캐시한다
        const parts = en ? { prefix: undefined, prompt: englishEvaluatePrompt(b) } : evaluateParts(b);
        const kind = rubricKindFor(b.question, !!b.followUpOf);
        const fb = cleanFeedback(
          await p.run({
            kind: 'evaluate',
            system: systemFor(b.target),
            prefix: parts.prefix,
            prompt: parts.prompt,
            schema: AnswerFeedback,
            // 같은 답에 같은 점수가 나오게 낮게 (채점표와 함께 흔들림을 줄인다)
            temperature: 0,
            input: b,
          }),
          b.transcript,
          // 권장 시간을 넘긴 말 답에서만 자를 곳을 남긴다. 다듬은 답은 내 답, 앞 답, 질문, 서류에 있는 사실만
          { over: needsCut(b), question: b.question.text, earlierAnswer: b.followUpOf?.transcript, profileDigest: b.profileDigest, kind },
        );
        // "근거", "증거" 같은 딱딱한 말이 남았으면 그 문장만 한 번 더 고쳐 받는다
        const talked = await fixBannedTalk(fb, (prompt) => p.run({ kind: 'evaluate', system: SYSTEM_COACH, prompt, schema: TalkRewrite, fast: true, input: b }));
        // 1분 답 연습은 고칠 점을 하나만. rubricKind: 어느 채점표로 매겼는지 (화면이 칸 이름을 고를 때)
        return { ...(b.target.storyContext ? oneFix(talked) : talked), rubricKind: kind };
      },
    ),
  );

  // 답변 직후 꼬리질문만 빠르게 (평가 전체는 따로 뒤에서)
  app.post(
    '/api/follow-up',
    route(
      z.object({
        provider: ProviderIdSchema,
        target: Target,
        question: QuestionInput,
        transcript: z.string().max(20000),
        upcoming: z.array(z.string().max(500)).max(30).default([]),
        // 이 면접에서 이미 꼬리질문으로 파고든 말. 같은 말을 두 번 집지 않게
        asked: z.array(z.string().max(200)).max(30).default([]),
        // 두 번째부터의 꼬리질문이면 앞 꼬리질문의 종류. 같은 종류를 다시 묻지 않게
        prevProbe: FollowUpProbe.nullable().optional(),
        // 꼬리질문 사슬에서 지금 자리: 방금 답한 질문의 깊이(원 질문 0)와 붙일 수 있는 꼬리질문 수. 더 내려갈지(continue) 정할 때 쓴다
        chain: z.object({ depth: z.number().int().min(0).max(10), max: z.number().int().min(0).max(10) }).optional(),
        // 내 서류(프로필 요약과 이 회사 자소서). 답에 숫자가 없으면 "자소서엔 ~라고 쓰셨는데"로 잇는다
        profileDigest: z.string().max(60000).default(''),
      }),
      async (b, p) => {
        const en = b.target.language === 'en';
        // AI 면접은 꼬리질문이 없다
        if (b.target.format === 'ai') return { followUpQuestion: null, quote: null, probe: null };
        const tech = !en && b.question.category === 'technical';
        // 기술 질문 답이 무너졌으면(모름) AI를 부르지 않고 쉬운 확인 질문으로 받친다. 쉬운 질문에도 무너졌으면 멈춘다
        if (tech && contentSyllables(b.transcript) < SHORT_FOLLOW_UP) {
          const settled = settleCollapse({ followUpQuestion: null, quote: null, probe: null }, b.transcript, b.prevProbe);
          if (settled.probe === 'basic' || b.prevProbe === 'basic') return settled;
        }
        // 아주 짧은 답은 건너뛰지 않고 AI 없이 장면 하나를 부드럽게 묻는다. 내 코드, 화면, 구조 면접은 짧은 답도 그 자료로 파고들게 AI에게 맡긴다
        if (!en && !tech && !b.target.codeContext && !b.target.screenContext && !b.target.structureContext && contentSyllables(b.transcript) < SHORT_FOLLOW_UP) return GENTLE_PROBE;
        const anchors = en ? null : docAnchors(b.profileDigest, `${b.target.jobPostingText ?? ''}\n${b.target.company}`);
        const related = anchors ? relatedDocLines(`${b.question.text}\n${b.transcript}`, anchors) : [];
        const ask = (retry?: string) =>
          p.run({
            kind: 'followUp',
            system: systemFor(b.target),
            prompt: en ? englishFollowUpPrompt(b) : followUpPrompt({ ...b, docs: related, retry, chain: b.chain, prevProbe: b.prevProbe }),
            schema: FollowUp,
            fast: true,
            input: b,
          });
        let raw = await ask();
        // 답도 서류도 인용하지 않은 되물음("더 구체적으로 말씀해 주세요")이면 한 번만 다시 묻는다
        const docText = anchors ? anchors.lines.map((l) => l.text).join('\n') : '';
        if (!en && b.transcript.trim().length >= 10 && isEmptyFollowUp(raw, b.transcript, docText)) {
          const again = await ask(`앞에서 "${(raw.followUpQuestion ?? '').slice(0, 120)}"라고 물었는데, 방금 한 답이나 서류의 말을 하나도 짚지 않아 어느 지원자에게나 할 질문이 됐어요. 답의 구절이나 숫자, 또는 위 서류 문장을 따옴표로 짚어 다시 물으세요.`).catch(() => null);
          if (again && !isEmptyFollowUp(again, b.transcript, docText)) raw = again;
        }
        // 소리로 듣기에 긴 꼬리질문(짚은 말 빼고 60자 넘게)은 한 번만 짧게 다시 묻는다. 그래도 길면 cleanFollowUp이 기본 질문으로 바꾼다
        const long = en ? null : tooLongRetry(raw.followUpQuestion);
        if (long) {
          const again = await ask(long).catch(() => null);
          if (again?.followUpQuestion && !tooLongRetry(again.followUpQuestion)) raw = { ...again, continue: again.continue ?? raw.continue, continueReason: again.continueReason ?? raw.continueReason };
        }
        const cleaned = cleanFollowUp(raw, b.transcript, b.asked, en ? 'en' : 'ko', anchors ? { lines: anchors.lines, related, question: b.question.text } : undefined);
        // 더 내려갈지는 AI가 답의 질로 정한 값을 그대로 넘긴다 (화면이 최대 깊이 안에서 따른다)
        const decided: FollowUp = { ...cleaned, continue: raw.continue ?? null, continueReason: raw.continueReason ?? null };
        const out = tech ? settleCollapse(decided, b.transcript, b.prevProbe) : decided;
        // 두 번째 꼬리질문이 앞과 같은 종류로 오면 다른 종류의 기본 질문으로 바꾼다
        const swap = en && out.followUpQuestion ? probeToReplace(b.prevProbe, out.probe) : null;
        return swap ? { ...out, probe: swap, followUpQuestion: englishProbeQuestion(swap, out.quote) } : out;
      },
    ),
  );

  // 역질문 차례: 면접 끝에 지원자가 한 질문에 면접관이 답한다
  app.post(
    '/api/reverse-answer',
    route(
      z.object({
        provider: ProviderIdSchema,
        target: Target,
        insight: CompanyInsight.optional(),
        question: z.string().min(1).max(500),
        style: Target.shape.interviewerStyle,
      }),
      async (b, p) => {
        const out = await p.run({ kind: 'reverseAnswer', system: systemFor(b.target), prompt: reverseAnswerPrompt(b), schema: ReverseAnswer, fast: true, input: b });
        return { answer: noDot(out.answer.trim()) };
      },
    ),
  );

  // PT 면접: 발표 주제와 상황 자료 한 묶음
  app.post(
    '/api/pt/topic',
    route(z.object({ provider: ProviderIdSchema, target: Target, insight: CompanyInsight, seed: z.string().max(1000).optional(), prepMin: z.number().int().min(1).max(60).optional() }), async (b, p) => {
      const d = ptDefaults(b.target.company);
      const t = await p.run({ kind: 'ptTopic', system: SYSTEM_COACH, prompt: ptTopicPrompt({ ...b, prepMin: b.prepMin ?? d.prepMin, presentMin: d.presentMin }), schema: PtTopic, input: b });
      return { title: t.title.trim(), situation: t.situation.trim(), materials: t.materials.map((m) => m.replace(/^\s*[(\[]?가상의?\s*자료[)\]]?\s*[:：]?\s*/, '').trim()).filter(Boolean).slice(0, 5), ask: t.ask.trim() };
    }),
  );

  // PT 면접: 발표 전사를 보고 질의응답 질문 (꼬리질문과 따로)
  const PtTopicInput = z.object({ title: z.string().min(1).max(500), situation: z.string().max(2000).default(''), materials: z.array(z.string().max(500)).max(8).default([]), ask: z.string().max(500).default('') });
  app.post(
    '/api/pt/qna',
    route(z.object({ provider: ProviderIdSchema, target: Target, topic: PtTopicInput, transcript: z.string().max(20000), count: z.number().int().min(1).max(6).default(4) }), async (b, p) => {
      const out = await p.run({ kind: 'ptQna', system: SYSTEM_COACH, prompt: ptQnaPrompt(b), schema: PtQna, fast: true, input: b });
      return { questions: out.questions.map((q) => q.trim()).filter(Boolean).slice(0, b.count) };
    }),
  );

  app.post(
    '/api/summary',
    route(z.object({ provider: ProviderIdSchema, target: Target, insight: CompanyInsight, answers: z.array(AnswerInput).max(30), tone: z.enum(['cheer', 'plain', 'direct']).optional() }), async (b, p) => {
      // 영어 면접은 설명은 한국어, 인용과 바꾼 문장은 영어로
      const enNote = b.target.language === 'en' ? ENGLISH_SUMMARY_NOTE : '';
      const ask = (extra = '') => p.run({ kind: 'summary', system: systemFor(b.target), prompt: summaryPrompt(b.target, b.insight, b.answers, b.tone) + enNote + extra, schema: SessionSummary, input: b });
      const first = cleanSummary(await ask(), b.answers);
      // 맨 위 고칠 점이 어느 지원자에게나 할 말이면 한 번만 더 묻는다
      if (!first.topFix || !isGenericFix(first.topFix.problem) || b.answers.length < 2) return first;
      const again = cleanSummary(await ask(sharpenTopFixNote(first.topFix.problem)), b.answers);
      return again.topFix && !isGenericFix(again.topFix.problem) ? again : first;
    }),
  );

  // ───────── 토론 면접 ─────────
  const Setup = z.object({ topic: z.string().max(400), background: z.string().max(1000), participants: z.array(z.object({ name: z.string().max(40), stance: z.string().max(300), personality: z.string().max(200) })).max(4) });
  const History = z.array(z.object({ speaker: z.string().max(40), text: z.string().max(3000) })).max(40);

  app.post(
    '/api/debate/setup',
    route(z.object({ provider: ProviderIdSchema, company: z.string().max(200), role: z.string().max(200), insight: CompanyInsight }), (b, p) =>
      p.run({ kind: 'debateSetup', system: SYSTEM_COACH, prompt: debateSetupPrompt(b), schema: DebateSetup, input: b }),
    ),
  );
  app.post(
    '/api/debate/turn',
    // cutIn: 내 말이 길어져 끼어드는 참가자가 말을 자르는 발언, wrapUp: 사회자가 결론을 재촉한 뒤
    route(z.object({ provider: ProviderIdSchema, setup: Setup, history: History, speaker: z.string().max(40), round: z.number().int().min(0).max(10), cutIn: z.boolean().optional(), wrapUp: z.boolean().optional() }), (b, p) =>
      p.run({ kind: 'debateTurn', system: '당신은 토론 면접에 참가한 한국인 취업 준비생입니다. 자연스러운 구어체로 말합니다.', prompt: debateTurnPrompt(b), schema: DebateTurn, input: b }),
    ),
  );
  app.post(
    '/api/debate/evaluate',
    route(z.object({ provider: ProviderIdSchema, company: z.string().max(200), role: z.string().max(200), setup: Setup, history: History }), (b, p) =>
      p.run({ kind: 'debateEvaluate', system: SYSTEM_COACH, prompt: debateEvaluatePrompt(b), schema: DebateFeedback, input: b }),
    ),
  );
}
