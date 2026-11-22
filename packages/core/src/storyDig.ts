import { z } from 'zod';
import type { CompanyInsight, InterviewQuestion } from './schemas.ts';
import type { Experience } from './types.ts';

/**
 * 경험을 질문으로 끌어내 1분짜리 말로: "시키는 일이라 자랑거리가 아니"라고 생각해 말하지 않던 일을
 * 짧은 질문 서너 개로 끌어내고, 지원자가 말한 사실만으로 1분 면접 답(자기소개나 어려움을 이겨 낸 경험)을 만든다.
 * 그 답을 소리 내어 몇 번 해 보는 모의면접으로 이어 가고, 고칠 점은 하나만 따라 할 예시와 함께 알려 준다.
 * - 다음에 무엇을 물을지, 1분 답을 어떻게 엮을지는 AI가 정한다. 여기서는 순서, 남은 개수, 모의면접 질문으로 바꾸기, 경험 카드 만들기만 한다
 */

/** 무엇을 만들지: 1분 자기소개, 어려움을 이겨 낸 경험 */
export const StoryGoal = z.enum(['intro', 'hardship']);
export type StoryGoal = z.infer<typeof StoryGoal>;

export const STORY_GOALS: Record<StoryGoal, { label: string; question: string; note: string }> = {
  intro: { label: '1분 자기소개', question: '1분 동안 자기소개 해 주세요.', note: '어디서 무슨 일을 했고, 그 일로 뭘 할 줄 알게 됐는지' },
  hardship: { label: '어려운 일을 해결한 경험', question: '일하면서 어려웠던 일을 어떻게 해결했는지 말해 주세요.', note: '뭐가 힘들었고, 내가 뭘 했고, 그 뒤로 뭐가 달라졌는지' },
};

/** 묻고 답하는 횟수: 첫 질문을 포함해 3번은 묻고, 4번이면 멈춘다 */
export const STORY_MIN_TURNS = 3;
export const STORY_MAX_TURNS = 4;
/** 만든 1분 답을 소리 내어 해 보는 횟수 */
export const STORY_TRIES = 3;

/** 첫 질문은 기다리지 않게 정해 둔다 */
export const STORY_FIRST_QUESTION = '가장 오래 한 일은 어디서 무슨 일이었어요? 아르바이트나 실습도 괜찮아요.';

/** AI 질문을 쓸 수 없을 때 차례로 묻는 기본 질문 */
export const STORY_FALLBACKS = ['거기서 맡은 기계나 일은 뭐였어요?', '그때 뭐가 제일 힘들었어요?', '그래서 어떻게 했어요?', '그 뒤로 뭐가 달라졌어요?'];

export interface StoryTurn {
  question: string;
  answer: string;
}

/** 다음 질문 하나 (AI 응답) */
export const StoryNext = z.object({
  question: z.string().nullable().describe('이어서 물을 짧은 질문 한 문장, 25자 안팎. 1분 답을 만들 만큼 들었으면 null'),
});
export type StoryNext = z.infer<typeof StoryNext>;

/** 1분 답과 경험 카드 (AI 응답) */
export const StoryDraft = z.object({
  answer: z.string().describe('지원자가 말한 사실만으로 만든 1분 면접 답. 말하듯 쓴 4~6문장, 300자 안팎'),
  why: z.string().describe('이 일이 왜 면접에서 말해도 되는 일인지 한 줄. "그거 면접에서 말해도 되는 일이에요"처럼 시작'),
  title: z.string().catch('').describe('경험 카드 제목, 20자 안팎 (예: "체결기 센서 커넥터 먼저 고치기")'),
  org: z.string().catch('').describe('어디서 한 일인지 지원자가 말한 그대로 (예: "자동차 부품 협력업체"). 안 말했으면 빈 문자열'),
  situation: z.string().catch('').describe('어떤 상황이었는지 한두 문장'),
  action: z.string().catch('').describe('내가 한 일 한두 문장'),
  result: z.string().catch('').describe('그 뒤로 달라진 것 한 문장. 안 말했으면 "(채울 것)"'),
});
export type StoryDraft = z.infer<typeof StoryDraft>;

/** 더 물을지. 4번 묻고 답했으면 멈춘다 */
export function storyDone(turns: StoryTurn[]): boolean {
  return turns.length >= STORY_MAX_TURNS;
}

/** 남은 질문 수 (화면에 "2개 남았어요"로 보인다) */
export function storyRemaining(turns: StoryTurn[]): number {
  return Math.max(0, STORY_MAX_TURNS - turns.length);
}

const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’·()\[\]-]/g, '');

/** 아직 묻지 않은 기본 질문. 다 물었으면 마지막 것 */
export function storyFallback(turns: StoryTurn[]): string {
  const asked = new Set(turns.map((t) => squash(t.question)));
  return STORY_FALLBACKS.find((q) => !asked.has(squash(q))) ?? STORY_FALLBACKS[STORY_FALLBACKS.length - 1];
}

// "몰라요", "없어요", "생각이 안 나요"
const BLANK = /^(몰라|모르겠|없어|없는|글쎄|생각(이)?\s*안|기억(이)?\s*안|딱히|패스|넘어갈게)/;

/** 답이 비었거나 "몰라요"뿐인지 */
export function isBlankStoryAnswer(answer: string): boolean {
  const a = answer.trim();
  return a.length < 2 || (a.length < 20 && BLANK.test(a));
}

const STORY_HEAD = '[연습하는 1분 답]';
const FACTS_HEAD = '[지원자가 말한 사실]';

/** 모의면접 꼬리질문과 평가에 붙이는 맥락: 만든 1분 답과, 묻고 답한 것 */
export function storyContext(answer: string, turns: StoryTurn[]): string {
  const facts = turns.filter((t) => !isBlankStoryAnswer(t.answer)).map((t) => `- ${t.question.slice(0, 120)} → ${t.answer.slice(0, 500)}`);
  return `${STORY_HEAD}\n${answer.trim()}\n${FACTS_HEAD}\n${facts.join('\n')}`.slice(0, 6000);
}

/** 맥락에서 1분 답만 꺼낸다 (면접 중 "내 1분 답 보기") */
export function storyAnswerOf(context: string | undefined): string {
  if (!context?.startsWith(STORY_HEAD)) return '';
  const end = context.indexOf(FACTS_HEAD);
  return context.slice(STORY_HEAD.length, end < 0 ? undefined : end).trim();
}

/** 만든 1분 답을 소리 내어 해 보는 모의면접 질문. 같은 질문을 몇 번 */
export function storySessionQuestions(goal: StoryGoal, tries = STORY_TRIES): InterviewQuestion[] {
  const g = STORY_GOALS[goal];
  return Array.from({ length: Math.max(1, tries) }, (_, i) => ({
    id: `story${i + 1}`,
    text: g.question,
    category: goal === 'intro' ? 'intro' : 'experience',
    intent: `내 경험을 1분 안에 말하기: ${g.note}`,
    traitsProbed: [g.label],
    timeLimitSec: 60,
    fromPastQuestion: false,
    basis: i === 0 ? '만든 1분 답을 소리 내어 해 봐요. 처음엔 보면서 해도 괜찮아요.' : `${i + 1}번째예요. 이번엔 안 보고 해 봐요.`,
    askedBy: null,
  }));
}

/** 1분 답 연습의 회사 자리: 회사 인재상 대신 내 경험을 말하는 데서 보는 것 */
export const STORY_INSIGHT: CompanyInsight = {
  companySummary: '내가 한 일을 1분 안에 말하는 연습이에요.',
  talentTraits: [],
  roleExpectations: ['어디서 무슨 일을 했는지 먼저 말하기', '내가 직접 한 일 말하기', '그 뒤로 달라진 것 말하기'],
  pastQuestions: [],
  sources: [],
  caveats: '',
};

/** 1분 답에서 경험 카드를 만든다 (사용자가 "경험 카드로 저장"을 누른 뒤에만) */
export function storyCard(draft: StoryDraft, id: string, now: string): Experience {
  const title = draft.title.trim() || draft.action.trim().slice(0, 24) || '1분 답으로 정리한 경험';
  return {
    id,
    title,
    org: draft.org.trim(),
    period: '',
    situation: draft.situation.trim(),
    action: draft.action.trim(),
    result: draft.result.trim() || '(채울 것)',
    skills: [],
    origin: 'discovery',
    createdAt: now,
  };
}

/** 생산, 설비, 품질, 기능직처럼 현장 일을 준비하는지 (연습 탭에서 1분 답 만들기와 조별 인성면접을 위로 올린다) */
export function isProductionRole(role: string | null | undefined): boolean {
  if (!role) return false;
  return /생산|제조|설비|보전|품질\s*(관리|검사|보증)?|\bQC\b|기능직|기술직|정비|조립|가공|용접|전기\s*(기사|기능|설비|직|공사)|오퍼레이터|operator|공정\s*(관리|기술|엔지니어)?|자동화\s*설비|현장\s*(직|관리|기술)|CNC|PLC|사출|도장|검사원|물류\s*센터|반도체\s*장비|기계\s*(조작|정비|설비)|배관|시설\s*관리|교대\s*근무/i.test(role) && !/공정\s*거래/.test(role);
}
