import type { CompanyInsight, InterviewQuestion, InterviewTarget } from '@cc/core';
import { untrusted } from './untrusted.ts';
import { avoidRepeats, repeatedAt } from './repeatGuard.ts';
import { fixQuestionTalk, questionIssues, type QuestionRewrite } from './questionStyle.ts';
import { countDocQuestions, docQuestionsPrompt, ensureDocQuestions, markDocQuotes, replaceableSlots, unusedDocLines, type DocQuestion } from './questionDocs.ts';
import type { DocAnchors } from './docAnchor.ts';

/**
 * 모의면접 질문 만들기를 빠르게 (2026-12-01).
 * 예전에는 AI를 최대 네 번 차례로 불렀다: 처음 만들기 → 겹친 질문 바꾸기 → 말투 다시 쓰기 → 서류 질문 채우기.
 * - 앞머리(questionsPrefix): 회사, 공고, 조사 결과, 서류 요약처럼 네 호출 모두 같은 긴 덩어리를 맨 앞에 따로 보낸다.
 *   Claude API는 이 덩어리를 캐시하고(cache_control), OpenRouter와 DeepSeek는 앞부분이 같으면 알아서 캐시한다.
 *   캐시를 타려면 시스템 프롬프트와 모델도 같아야 해서, 다시 묻는 호출도 처음 만들기와 같은 시스템 프롬프트로 부른다.
 * - 뒤 호출 셋은 서로 기다리지 않는다. 처음 질문만 보고 무엇을 고칠지 정해 한꺼번에 부르고, 받은 것을 합친다.
 *   겹친 질문의 새 질문이 다시 말투 검사에 걸리거나, 고친 뒤 서류 질문이 모자라면 그때만 한 번 더 부른다 (드물다).
 * - 품질 검사(겹침, 말투, 서류 질문)는 그대로 둔다. 고칠 것이 없으면 AI를 부르지 않는다.
 */

/** 질문 만들기 앞머리. 처음 만들기와 다시 묻는 호출 모두 이 글로 시작한다 (글자 하나라도 다르면 캐시가 맞지 않는다) */
export function questionsPrefix(target: InterviewTarget, insight: CompanyInsight, profileDigest: string): string {
  return `[이 면접의 배경 - 질문을 만들고 고치는 동안 같아요]
회사: ${target.company} / 직무: ${target.role} / 면접 유형: ${target.interviewType}
${target.jobPostingText ? `\n[채용공고 원문 - 주요 업무와 자격요건을 직접 묻는 데 쓰세요]\n${untrusted('posting', target.jobPostingText, 5000)}\n` : ''}
[조사 결과]
${JSON.stringify(insight).slice(0, 12000)}

${profileDigest ? `[지원자 정보]\n${profileDigest.slice(0, 20000)}` : '[지원자 정보] 없음 — 이력서 없이도 답할 수 있는 직무와 인성 질문 위주로, 지원자가 자신의 경험을 꺼내도록 유도하세요.'}`;
}

type Ask = (prompt: string) => Promise<{ questions: InterviewQuestion[] }>;
type Rewrite = (prompt: string) => Promise<QuestionRewrite>;

export interface PolishOptions {
  avoid: string[];
  target: InterviewTarget;
  anchors: DocAnchors;
  /** 서류를 짚는 질문 최소 수 (questionDocs docMinimum) */
  min: number;
  /** 지어낸 숫자를 가릴 글 (서류, 공고, 조사 결과) */
  source: string;
  ask: Ask;
  rewrite: Rewrite;
}

/** 프롬프트와 상관없이 정해 둔 답을 한 번만 돌려주고, 그 뒤로는 진짜 ask를 부른다 (미리 보낸 서류 질문 요청을 쓰는 데) */
function once(first: ReturnType<Ask> | null, ask: Ask): Ask {
  let pending = first;
  return (prompt) => {
    const p = pending;
    pending = null;
    return p ?? ask(prompt);
  };
}

/**
 * 받은 질문을 검사하고 고친다. 결과는 예전 차례 처리(avoidRepeats → fixQuestionTalk → ensureDocQuestions)와 같은 규칙을 지킨다.
 * 1) 처음 질문으로 겹침, 말투, 서류 질문 부족을 한꺼번에 재고, 필요한 AI 호출을 동시에 보낸다
 *    (말투 다시 쓰기는 바꿀 겹친 질문을 빼고, 서류 질문 요청은 처음 질문에서 바꿀 수 있는 자리로)
 * 2) 합친 뒤 겹친 질문의 새 질문에 말투 문제가 있으면 그것만 다시 쓴다
 * 3) 서류 질문 수를 다시 세어 채운다. 미리 보낸 요청이 있으면 그 답을 쓰고, 그래도 모자랄 때만 한 번 더 묻는다
 */
export async function polishQuestions(questions: InterviewQuestion[], o: PolishOptions): Promise<DocQuestion[]> {
  const repeated = new Set(repeatedAt(questions, o.avoid));
  const meta = { company: o.target.company, role: o.target.role, format: o.target.format };

  // 서류 질문이 모자라 보이면 처음 질문을 두고 미리 묻는다 (ensureDocQuestions가 물을 것과 같은 프롬프트)
  let docAsk: ReturnType<Ask> | null = null;
  const marked = markDocQuotes(questions, o.anchors);
  const need = o.min - countDocQuestions(marked);
  if (need > 0 && o.anchors.lines.length) {
    const slots = replaceableSlots(marked).slice(0, need);
    const pool = unusedDocLines(marked, o.anchors).slice(0, Math.max(4, slots.length * 2));
    if (slots.length && pool.length) {
      docAsk = o.ask(docQuestionsPrompt(o.target, pool, slots.length, marked.map((q) => q.text)));
      // 쓰지 않고 끝나도 처리되지 않은 거부로 남지 않게
      docAsk.catch(() => undefined);
    }
  }

  // 겹친 질문 바꾸기와 (겹치지 않은 질문의) 말투 다시 쓰기를 동시에
  const keep = questions.filter((_, i) => !repeated.has(i));
  const [fresh, talked] = await Promise.all([
    repeated.size ? avoidRepeats(questions, o.avoid, { company: o.target.company, role: o.target.role, ask: o.ask }) : Promise.resolve(questions),
    fixQuestionTalk(keep, o.rewrite, meta),
  ]);

  // 합치기: 겹치지 않은 질문은 말투를 고친 것으로, 겹친 질문은 바꾼 것으로 (바꿀 것이 없어 빠진 질문은 avoidRepeats가 이미 뺐다)
  const byId = new Map(talked.map((q) => [q.id, q]));
  let merged = fresh.map((q) => byId.get(q.id) ?? q);
  // 새로 바꾼 질문이 말투 검사에 걸리면 그것만 한 번 더 (드물다)
  const repeatedIds = new Set([...repeated].map((i) => questions[i].id));
  const swapped = merged.filter((q) => repeatedIds.has(q.id));
  if (swapped.some((q) => questionIssues(q.text).length)) {
    const again = new Map((await fixQuestionTalk(swapped, o.rewrite, meta)).map((q) => [q.id, q]));
    merged = merged.map((q) => again.get(q.id) ?? q);
  }
  merged = merged.map((q, i) => ({ ...q, id: `q${i + 1}` }));

  return ensureDocQuestions(merged, { anchors: o.anchors, min: o.min, source: o.source, target: o.target, ask: once(docAsk, o.ask) });
}
