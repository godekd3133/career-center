import type { AnswerRecord, InterviewSession } from './types.ts';

/**
 * 기술 평가를 틀리지 않게: AI가 확신하지 못한 기술 판단은 맞다, 틀리다 대신 improvements에 "확인해 볼 것: ..."으로 남긴다.
 * 여기서는 그 줄을 골라내 공부 목록으로 모으고, "이 평가 틀렸어요"를 누른 답변을 가린다.
 * 어떤 판단이 확실한지는 AI 프롬프트가 정한다 (apps/server/src/prompts.ts의 techEvaluateNote)
 */

/** "확인해 볼 것:" 머리말. 띄어쓰기와 쌍점 모양이 조금 달라도 알아본다 */
const CHECK_HEAD = /^\s*[-*]?\s*(?:\[\s*)?확인\s*해\s*볼\s*것\s*(?:\]\s*)?[:：-]?\s*/;

/** improvements 한 줄이 "확인해 볼 것" 줄인지 */
export function isCheckItem(line: string): boolean {
  return CHECK_HEAD.test(line) && line.replace(CHECK_HEAD, '').trim().length >= 2;
}

/** "확인해 볼 것: GC 세대 방식" → "GC 세대 방식" */
export function checkText(line: string): string {
  return line.replace(CHECK_HEAD, '').trim();
}

/** improvements를 고칠 것과 확인해 볼 것으로 나눈다 */
export function splitChecks(improvements: string[]): { fixes: string[]; checks: string[] } {
  const fixes: string[] = [];
  const checks: string[] = [];
  for (const line of improvements) (isCheckItem(line) ? checks.push(checkText(line)) : fixes.push(line));
  return { fixes, checks };
}

/** 질문마다 마지막 시도만 (다시 답했으면 다시 답한 것) */
function latestAttempts(s: InterviewSession): AnswerRecord[] {
  const last = new Map<string, AnswerRecord>();
  for (const a of s.answers) last.set(a.questionId, a);
  return [...last.values()];
}

/** 면접 하나에서 나온 "확인해 볼 것"을 질문과 함께 모은다. 틀렸다고 표시한 평가는 뺀다. 같은 말은 한 번만 */
export function sessionChecks(s: InterviewSession): { question: string; text: string }[] {
  const seen = new Set<string>();
  const out: { question: string; text: string }[] = [];
  for (const a of latestAttempts(s)) {
    if (!a.feedback || a.feedbackDisputed) continue;
    for (const text of splitChecks(a.feedback.improvements).checks) {
      const key = text.replace(/\s+/g, '');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ question: a.question.text, text });
    }
  }
  return out;
}
