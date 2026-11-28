import { z } from 'zod';
import type { InterviewQuestion } from '@cc/core';
import { noDot } from './postprocess.ts';

/**
 * 면접 질문 말투 확인. 실제 면접관이 소리 내어 묻는 길이와 말투(한두 문장, 40~60자 안팎, 하나만 묻는 구어 존댓말)에서
 * 크게 벗어난 질문을 골라 AI에게 다시 쓰게 한다. 규칙으로 고쳐 쓰지는 않고, 다시 쓰기가 실패했을 때만 두 번째 물음을 떼어 낸다.
 */

/** 이보다 길면 다시 쓴다 (공백 포함). 목표는 40~60자 */
export const QUESTION_MAX_CHARS = 60;

// 글로 쓴 딱딱한 말투 ("~있습니까?", "~말씀해 주십시오")
const STIFF = /습니까\s*\??\s*$|십시오\s*\.?\s*$|하시오\s*\.?\s*$/;
// 한 질문에 두 가지를 묻는 이음 ("~했나요? 그리고 ~는요?", "~있나요, 또 ~")
const TWO_ASKS = /(나요|까요|세요|어요|가요|니까|죠)\s*[,?]?\s*(그리고|또한?|아울러|그렇다면|그럼|덧붙여)\s/;
// 화면에 내보내지 않는 딱딱한 말과 가운뎃점 (ui-copy-style). AI 점검(2026-11-07)에서 "~본 근거는 무엇이었어요?"가 그대로 나갔다
const STIFF_WORD = /근거|증거|추정|·/;

export type QuestionIssue = 'long' | 'twoAsks' | 'stiff' | 'word';

export function questionIssues(text: string): QuestionIssue[] {
  const t = text.trim();
  const issues: QuestionIssue[] = [];
  if (t.length > QUESTION_MAX_CHARS) issues.push('long');
  if ((t.match(/\?/g) ?? []).length >= 2 || TWO_ASKS.test(t)) issues.push('twoAsks');
  if (STIFF.test(t)) issues.push('stiff');
  if (STIFF_WORD.test(t)) issues.push('word');
  return issues;
}

export const QuestionRewrite = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      text: z.string().describe('다시 쓴 질문. 한두 문장, 40~60자 안팎, 하나만 묻는 구어 존댓말'),
    }),
  ),
});
export type QuestionRewrite = z.infer<typeof QuestionRewrite>;

const ISSUE_TEXT: Record<QuestionIssue, string> = {
  long: '너무 길어요',
  twoAsks: '두 가지를 한꺼번에 물어요',
  stiff: '글로 쓴 것처럼 딱딱해요',
  word: '"근거", "증거", "추정" 같은 딱딱한 말이나 가운뎃점(·)이 있어요',
};

export function questionRewritePrompt(items: { q: InterviewQuestion; issues: QuestionIssue[] }[], company: string, role: string): string {
  return `${company} ${role} 면접 질문 중 실제 면접관이 소리 내어 묻기에 어색한 것을 다시 써 주세요.

${items.map(({ q, issues }) => `- id=${q.id}\n  질문: ${q.text}\n  확인하려는 것: ${q.intent}\n  고칠 점: ${issues.map((i) => ISSUE_TEXT[i]).join(', ')}`).join('\n')}

쓰는 법:
- 면접관이 지원자 앞에서 말하듯 한두 문장, 40~60자 안팎으로 쓰세요.
- "~한 적 있으세요?", "~말씀해 주시겠어요?", "~어떻게 하셨어요?"처럼 자연스러운 구어 존댓말로 쓰세요. "~습니까", "~십시오"는 쓰지 마세요.
- 한 번에 하나만 물으세요. 두 가지를 묻고 있으면 확인하려는 것에 더 가까운 하나만 남기세요. 나머지는 꼬리질문으로 나올 테니 버려도 괜찮아요.
- "설문이나 리뷰, 판매 자료를 직접 모아서 정리하고, 그래서 무엇을 해야 한다는 결론까지 끌어낸 경험이 있습니까?"는 "자료를 직접 모아서 결론까지 내 본 경험이 있으세요?"처럼 줄이세요.
- 지원자 경험 이름(프로젝트, 회사)처럼 질문을 구체적으로 만드는 말은 살리고, 설명하는 말을 덜어 내세요.
- "근거", "증거", "추정" 같은 말은 "이유", "어떻게 아셨어요"처럼 쉬운 말로 바꾸고, 가운뎃점(·)은 쓰지 마세요.
- 받은 id 그대로, 받은 질문 모두를 돌려주세요.`;
}

/** 다시 쓰기가 실패하거나 아직 두 가지를 물으면, 첫 물음만 남긴다 (첫 물음이 너무 짧으면 그대로 둔다) */
export function firstAsk(text: string): string {
  const t = text.trim();
  const m = /^[^?]*\?/.exec(t);
  if (m && m[0].trim().length >= 12 && m[0].length < t.length) return m[0].trim();
  return t;
}

/** 다시 쓴 질문을 반영한다. 다시 쓴 것이 비었거나 더 나빠졌으면 원래 질문에서 첫 물음만 남긴다 */
export function applyQuestionRewrite(questions: InterviewQuestion[], rewrite: QuestionRewrite | null, targets: Set<string>): InterviewQuestion[] {
  const byId = new Map((rewrite?.items ?? []).map((r) => [r.id, r.text.trim()]));
  return questions.map((q) => {
    if (!targets.has(q.id)) return q;
    const next = byId.get(q.id);
    const left = next ? questionIssues(next) : [];
    const better = next && next.length <= Math.max(QUESTION_MAX_CHARS, q.text.length) && !left.includes('twoAsks') && !left.includes('word');
    return { ...q, text: better ? next : noDot(firstAsk(q.text)) };
  });
}

/**
 * 말투가 어색한 질문만 골라 한 번 더 AI에게 다시 쓰게 한다. 고칠 것이 없으면 AI를 부르지 않는다.
 * PT 면접의 발표 주제(첫 질문)는 길어도 둔다. 다시 쓰기가 실패해도 질문은 그대로 돌려준다.
 */
export async function fixQuestionTalk(
  questions: InterviewQuestion[],
  rewrite: (prompt: string) => Promise<QuestionRewrite>,
  opts: { company: string; role: string; format?: string },
): Promise<InterviewQuestion[]> {
  const items = questions
    .map((q, i) => ({ q, issues: opts.format === 'pt' && i === 0 ? [] : questionIssues(q.text) }))
    .filter((x) => x.issues.length);
  if (!items.length) return questions;
  const out = await rewrite(questionRewritePrompt(items, opts.company, opts.role)).catch((err) => {
    console.warn('[questions] rewrite', (err as Error).message);
    return null;
  });
  return applyQuestionRewrite(questions, out, new Set(items.map((x) => x.q.id)));
}
