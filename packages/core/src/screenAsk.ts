import { z } from 'zod';
import type { CompanyInsight, InterviewQuestion } from './schemas.ts';
import type { InterviewSession } from './types.ts';

/**
 * 내 화면으로 포트폴리오 면접: 포트폴리오 화면을 올리면 면접관처럼 "이 화면에서 사용자가 제일 먼저 할 일은요?",
 * "왜 이 레이아웃이에요? 다른 안은요?", "확인했어요?", "개발자한테 어떻게 넘겼어요?" 순서로 묻는다.
 * 끝나면 화면마다 답하지 못한 곳("카드 목록: 이유 없음")을 보여 준다.
 * - 화면 그림은 질문을 만들 때만 서버로 가고 남지 않는다. 기기에는 면접 중에 보여 줄 작은 그림만 둔다
 * - 꼬리질문과 평가는 그림 대신, 질문을 만들 때 AI가 본 화면 설명(글)을 면접관 맥락으로 쓴다
 * - 어떤 질문을 할지는 AI가 정한다. 여기서는 순서, 거르기, 모의면접 질문으로 바꾸기, 답하지 못한 곳 세기만 한다
 */

/** 한 번에 올릴 수 있는 화면 수 */
export const SCREEN_MAX = 4;
export const SCREEN_QUESTION_COUNT = 5;

/** 질문 종류: 사용자가 먼저 할 일, 고른 이유와 다른 안, 확인했는지, 개발자에게 넘기기 */
export const ScreenQuestionKind = z.enum(['first', 'choice', 'check', 'handoff']);
export type ScreenQuestionKind = z.infer<typeof ScreenQuestionKind>;

export const SCREEN_KIND_LABEL: Record<ScreenQuestionKind, string> = {
  first: '사용자가 먼저 할 일',
  choice: '고른 이유와 다른 안',
  check: '확인했는지',
  handoff: '개발자에게 넘기기',
};

export const ScreenQuestions = z.object({
  screens: z.array(
    z.object({
      screen: z.number().describe('화면 번호 (1부터)'),
      seen: z.string().describe('그 화면에 실제로 보이는 것 한두 문장: 화면 구조, 주요 요소와 위치, 눈에 띄는 선택. 보이지 않는 것은 쓰지 않음'),
    }),
  ),
  questions: z.array(
    z.object({
      screen: z.number().describe('질문이 짚는 화면 번호 (1부터)'),
      element: z.string().describe('그 화면에서 짚는 요소, 15자 안팎 (예: "홈 상단 카드 목록", "하단 기록 버튼")'),
      kind: ScreenQuestionKind,
      question: z.string().describe('면접관이 소리 내어 묻는 말. 하나만 묻는 구어 존댓말, 60자 안팎'),
      intent: z.string().describe('이 질문으로 확인하려는 것 한 문장'),
    }),
  ),
});
export type ScreenQuestions = z.infer<typeof ScreenQuestions>;
export type ScreenQuestion = ScreenQuestions['questions'][number];

const KIND_ORDER: Record<ScreenQuestionKind, number> = { first: 0, choice: 1, check: 2, handoff: 3 };
const squash = (s: string) => s.replace(/\s+/g, '');

/**
 * AI가 만든 화면 질문을 다듬는다.
 * - 없는 화면을 짚은 질문, 같은 화면의 같은 요소를 같은 종류로 두 번 묻는 질문은 버린다
 * - 처음부터 "확인했어요?"로 시작하면 막혀서 그만두므로, 먼저 할 일 → 고른 이유 → 확인 → 넘기기 순서로 둔다
 * - 개발자에게 넘기기는 한 번만 묻는다
 */
export function cleanScreenQuestions(list: ScreenQuestion[], screenCount: number, count = SCREEN_QUESTION_COUNT): ScreenQuestion[] {
  const seen = new Set<string>();
  const out: ScreenQuestion[] = [];
  for (const q of list) {
    const screen = Math.round(q.screen);
    const question = q.question.replace(/\s+/g, ' ').trim();
    const element = q.element.replace(/\s+/g, ' ').trim().slice(0, 30);
    if (screen < 1 || screen > screenCount || !question || question.length > 160) continue;
    const key = q.kind === 'handoff' ? 'handoff' : `${screen}:${q.kind}:${squash(element)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...q, screen, element, question, intent: q.intent.trim() });
  }
  return out
    .map((q, i) => ({ q, i }))
    .sort((a, b) => KIND_ORDER[a.q.kind] - KIND_ORDER[b.q.kind] || a.i - b.i)
    .map((x) => x.q)
    .slice(0, count);
}

/** 꼬리질문과 평가 때 면접관이 볼 화면 설명. 지원자가 적은 한 줄과 AI가 본 것을 화면마다 */
export function screenContext(screens: { caption: string; seen: string }[], project: string): string {
  const lines = screens.map((s, i) => `${i + 1}번 화면: ${s.caption.trim() || '설명 없음'}${s.seen.trim() ? `\n  보이는 것: ${s.seen.trim()}` : ''}`);
  return `${project.trim() ? `프로젝트: ${project.trim()}\n` : ''}${lines.join('\n')}`.slice(0, 6000);
}

/** 질문 아이디에 화면 번호를 담는다 (꼬리질문 "-f"가 붙어도 읽힌다) */
export function screenOfQuestion(id: string): number | null {
  const m = id.match(/^scr\d+_(\d+)/);
  return m ? Number(m[1]) : null;
}

/** 화면 질문을 모의면접 질문으로. 확인하려는 역량 자리에 질문 종류와 짚은 요소를 둔다 */
export function screenSessionQuestions(list: ScreenQuestion[]): InterviewQuestion[] {
  return list.map((q, i) => ({
    id: `scr${i + 1}_${q.screen}`,
    text: q.question,
    category: 'technical',
    intent: q.intent,
    traitsProbed: [SCREEN_KIND_LABEL[q.kind], q.element],
    timeLimitSec: q.kind === 'handoff' ? 60 : 90,
    fromPastQuestion: false,
    basis: `${q.screen}번 화면의 ${q.element}`,
    askedBy: null,
  }));
}

export interface ScreenGap {
  element: string;
  kind: string;
  /** 이유나 확인을 내 말로 답했는지 (평가 내용 점수로 본다) */
  answered: boolean;
}

/** 답을 이 정도 내용 점수부터 "답했다"로 본다 */
export const SCREEN_ANSWERED_SCORE = 65;

/**
 * 화면마다 답한 곳과 답하지 못한 곳. 같은 질문에 꼬리질문까지 답했으면 둘 중 나은 점수로 본다.
 * 평가를 아직 못 받은 답은 세지 않는다
 */
export function screenGaps(session: Pick<InterviewSession, 'questions' | 'answers'>): Record<number, ScreenGap[]> {
  const best = new Map<string, number>();
  for (const a of session.answers) {
    const base = a.question.id.replace(/-f$/, '');
    const score = a.feedback?.contentScore;
    if (score === undefined || screenOfQuestion(base) === null) continue;
    best.set(base, Math.max(best.get(base) ?? 0, score));
  }
  const out: Record<number, ScreenGap[]> = {};
  for (const q of session.questions) {
    const screen = screenOfQuestion(q.id);
    if (screen === null || q.id.endsWith('-f') || !best.has(q.id)) continue;
    (out[screen] ??= []).push({ kind: q.traitsProbed[0] ?? '', element: q.traitsProbed[1] ?? '', answered: (best.get(q.id) ?? 0) >= SCREEN_ANSWERED_SCORE });
  }
  return out;
}

/** 내 화면으로 포트폴리오 면접의 회사 자리: 회사 인재상 대신 포트폴리오 리뷰에서 보는 것 */
export const SCREEN_INSIGHT: CompanyInsight = {
  companySummary: '내 포트폴리오 화면을 보고 디자인 결정을 묻는 면접 연습이에요.',
  talentTraits: [],
  roleExpectations: ['사용자가 이 화면에서 할 일을 먼저 말하기', '고른 안과 버린 안, 그 이유 말하기', '리서치나 테스트로 확인한 것과 못 한 것 나눠 말하기', '개발자와 넘기고 맞춘 방법 말하기'],
  pastQuestions: [],
  sources: [],
  caveats: '',
};

/** 내 화면으로 연습할 만한 직무인지 (UX, UI, 프로덕트, BX, 그래픽, 모션 디자인) */
export function isDesignRole(role: string | null | undefined): boolean {
  if (!role) return false;
  return /디자인|디자이너|designer|\bUX\b|\bUI\b|\bBX\b|\bGUI\b|웹\s*퍼블|그래픽|모션|일러스트|원화|3D\s*아티스트/i.test(role);
}
