import { z } from 'zod';
import type { Goal } from './journey.ts';

/**
 * 떨어진 서류 돌아보기: 이 목표에 낸 자소서와 공고(자격요건, 우대사항, 인재상)를 나란히 놓고
 * 내 글에서 덜 보였을 것 1~3개와 다음 지원에서 바꿀 것 하나를 고른다.
 * 떨어진 이유는 회사만 안다. 화면과 AI 모두 이유를 단정하지 않고 "공고와 비교하면 덜 보인 것"으로만 말한다.
 * 판단은 AI가 하고, 서버(apps/server/src/docReview.ts)는 지어낸 인용과 숫자만 걸러 낸다.
 */

// ───────── AI 응답 스키마 ─────────

export const DocReviewKind = z.enum(['required', 'preferred', 'trait', 'duty']);
export type DocReviewKind = z.infer<typeof DocReviewKind>;

export const DocReview = z.object({
  lessShown: z
    .array(
      z.object({
        point: z.string().describe('회사가 보려 한 것 한 줄. 취준생이 알아듣는 말로 25자 안팎 (예: "숫자로 성과를 확인해 본 경험")'),
        kind: DocReviewKind.describe('required: 자격요건, preferred: 우대사항, trait: 인재상, duty: 하는 일'),
        postingQuote: z.string().describe('이것이 적힌 공고나 인재상 문장을 그대로 복사'),
        myQuote: z.string().describe('내 글에서 이것과 가장 가까운 문장을 그대로 복사. 전혀 없으면 빈 문자열'),
        note: z.string().describe('내 글에서 어떻게 덜 보였는지 한두 문장. 해요체, 탓하지 않는 말투'),
      }),
    )
    .describe('공고와 비교해 내 글에서 덜 보였을 것 1~3개, 중요한 순서'),
  wellShown: z.array(z.string()).describe('내 글에 잘 드러난 것 0~2개. 짧은 한 줄씩, 내 글에 실제로 있는 것만'),
  nextChange: z.object({
    title: z.string().describe('다음 지원에서 바꿀 것 하나. 행동이 드러나는 짧은 문장 (예: "경험마다 결과를 한 줄씩 붙이기")'),
    how: z.string().describe('어떻게 바꿀지 한두 문장. 내 글에 있는 경험으로만'),
    needsExperience: z.boolean().describe('글을 고쳐서는 안 되고 꺼낼 경험부터 찾아야 하면 true'),
  }),
});
export type DocReview = z.infer<typeof DocReview>;
export type DocReviewPoint = DocReview['lessShown'][number];

// ───────── 앱에 저장하는 기록 ─────────

export interface DocReviewLetter {
  question: string;
  text: string;
}

export interface DocReviewState {
  /** 돌아보기를 권할 날 (YYYY-MM-DD). 떨어졌다고 알려 주면 다음 날로 둔다 */
  remindOn?: string;
  /** "괜찮아요"를 눌렀다 */
  skipped?: boolean;
  review?: DocReview;
  /** 돌아보기에 쓴 글 (다시 할 때 그대로 쓴다) */
  letters?: DocReviewLetter[];
  createdAt?: string;
}

export const DOC_REVIEW_KIND_TEXT: Record<DocReviewKind, string> = { required: '자격요건', preferred: '우대사항', trait: '인재상', duty: '하는 일' };

/** 이 목표에 낸 자소서. 양식에 맞춰 쓴 답이 먼저, 그다음 공고에 맞춰 고친 글. 같은 글은 한 번만 */
export function submittedLetters(goal: Pick<Goal, 'formRewrite' | 'tailored'>): DocReviewLetter[] {
  const out: DocReviewLetter[] = [];
  const seen = new Set<string>();
  const add = (question: string, text: string) => {
    const t = text.trim();
    const key = t.replace(/\s+/g, '').slice(0, 80);
    if (t.length < 20 || seen.has(key)) return;
    seen.add(key);
    out.push({ question: question.trim(), text: t });
  };
  for (const it of goal.formRewrite?.items ?? []) add(it.question, it.text);
  for (const t of goal.tailored ?? []) add(t.question, t.text);
  return out.slice(0, 8);
}

/** 회사가 찾는 모습 (회사 조사의 인재상과 직무 기대역량) */
export function goalTraitsText(goal: Pick<Goal, 'research'>): string {
  const r = goal.research;
  if (!r) return '';
  const traits = r.talentTraits.map((t) => `- ${t.trait}: ${t.description}`);
  const role = r.roleExpectations.map((x) => `- ${x}`);
  return [...(traits.length ? ['인재상', ...traits] : []), ...(role.length ? ['직무에서 기대하는 것', ...role] : [])].join('\n');
}

/** 다음 공고에서 고쳐 보기: 아직 내지 않은 다른 목표가 있으면 그 목표의 공고에 맞춰 고치기, 없으면 목표 목록 */
export function nextTailorHref(goals: Goal[], current: string): string {
  const next = goals.find((g) => g.id !== current && !g.archivedAt && !g.application);
  return next ? `#/goal/${next.id}/tailor` : '#/goals';
}
