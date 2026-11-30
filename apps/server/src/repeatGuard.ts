import { askedSimilarity, SIMILAR_AT, type InterviewQuestion } from '@cc/core';

/**
 * 최근 연습에서 이미 물은 질문(avoidQuestions)을 다시 묻지 않게 한다.
 * 프롬프트에 목록을 넣고, 받은 질문 중 그 목록과 거의 같은 것(core askedSimilarity가 SIMILAR_AT 이상)은 새 질문으로 바꾼다.
 * 자기소개와 마무리는 매번 묻는 고정 칸이라 따지지 않는다
 */

/** 받는 목록의 상한 (화면과 맞춘 계약: 많아야 60개, 하나에 300자) */
export const AVOID_MAX = 60;
export const AVOID_LEN = 300;

const FIXED = (q: Pick<InterviewQuestion, 'category' | 'text'>) => q.category === 'intro' || /마지막(으로)?\s*(한\s*마디|하고\s*싶은)/.test(q.text);

/** 최근에 물은 질문과 거의 같은 질문의 자리 */
export function repeatedAt(questions: Pick<InterviewQuestion, 'category' | 'text'>[], avoid: string[], at = SIMILAR_AT): number[] {
  if (!avoid.length) return [];
  return questions.map((q, i) => (!FIXED(q) && avoid.some((a) => askedSimilarity(q.text, a) >= at) ? i : -1)).filter((i) => i >= 0);
}

/** 질문 프롬프트에 붙이는 목록 */
export function avoidRule(avoid: string[]): string {
  if (!avoid.length) return '';
  return `\n[최근 연습에서 이미 물은 질문 - 같은 것을 묻는 질문은 만들지 마세요. 자기소개와 마무리만 예외예요]\n${avoid
    .slice(0, AVOID_MAX)
    .map((a) => `- ${a.slice(0, AVOID_LEN).replace(/\s+/g, ' ')}`)
    .join('\n')}\n`;
}

/** 겹친 질문을 대신할 질문을 묻는 프롬프트 */
export function replaceRepeatsPrompt(args: { company: string; role: string; replace: InterviewQuestion[]; keep: string[]; avoid: string[] }): string {
  return `${args.company} ${args.role} 면접관이에요. 아래 질문들이 지원자가 최근 연습에서 이미 받은 질문과 겹쳐요. 같은 자리에 쓸 새 질문을 하나씩, 모두 ${args.replace.length}개 만드세요.

[바꿀 질문 - 종류(category)와 의도는 살리고 묻는 내용은 바꾸세요]
${args.replace.map((q, i) => `R${i + 1}. (${q.category}) ${q.text} / 의도: ${q.intent}`).join('\n')}

[이번 면접에 이미 있는 질문 - 겹치지 않게]
${args.keep.map((k) => `- ${k}`).join('\n')}
${avoidRule(args.avoid)}
규칙:
- 한 질문에 하나만, 40~60자 안팎의 구어 존댓말. "근거", "증거", "추정", 가운뎃점(·)은 쓰지 마세요.
- 지원자가 말하지 않은 숫자나 일을 넣지 마세요.
- 순서는 R1, R2 순서 그대로, id는 r1, r2 순서.`;
}

/**
 * 겹친 질문을 바꾼다. ask가 준 새 질문도 목록과 겹치면 쓰지 않는다.
 * 바꿀 새 질문이 없으면 그 질문은 뺀다 (모두 빠지면 원래 질문을 둔다)
 */
export async function avoidRepeats<Q extends InterviewQuestion>(
  questions: Q[],
  avoid: string[],
  opts: { company: string; role: string; ask?: (prompt: string) => Promise<{ questions: InterviewQuestion[] }> },
): Promise<Q[]> {
  const at = repeatedAt(questions, avoid);
  if (!at.length) return questions;
  const replace = at.map((i) => questions[i]);
  const keep = questions.filter((_, i) => !at.includes(i)).map((q) => q.text);
  const got = opts.ask ? await opts.ask(replaceRepeatsPrompt({ company: opts.company, role: opts.role, replace, keep, avoid })).catch(() => null) : null;
  const fresh = (got?.questions ?? []).filter((q) => q?.text?.trim() && !repeatedAt([q], avoid).length && !keep.some((k) => askedSimilarity(k, q.text) >= SIMILAR_AT));
  const out: Q[] = [];
  let k = 0;
  questions.forEach((q, i) => {
    if (!at.includes(i)) return out.push(q);
    const f = fresh[k++];
    if (f) out.push({ ...q, text: f.text.trim(), intent: f.intent || q.intent, traitsProbed: f.traitsProbed?.length ? f.traitsProbed : q.traitsProbed, fromPastQuestion: false, basis: null });
  });
  return out.length ? out : questions;
}
