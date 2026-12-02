import type { InterviewQuestion, InterviewTarget, MismatchNote } from '@cc/core';
import { citedDoc, docLabel, docPhrase, numbersOf, quoteTail, type DocAnchors, type DocLine } from './docAnchor.ts';
import { questionIssues } from './questionStyle.ts';

/**
 * 모의면접 질문 수(N)에 맞춘 칸 나누기와 "내 서류를 짚는 질문" 보장.
 * AI 점검(2026-11-07)에서 질문 5개 중 내 서류를 짚는 질문이 0~1개였다. 자기소개, 마무리, 기출 2개, 약점, 빈 요건 같은
 * 고정 칸만으로 5칸이 넘쳐 개인화가 밀렸다. 그래서 칸을 N에 비례해 나누고, 후처리에서 서류를 짚는 질문을 세어 모자라면 채운다.
 */

export interface QuestionSlots {
  intro: number;
  docs: number;
  past: number;
  gap: number;
  weak: number;
  closing: number;
  /** 인성 질문 (가치관과 그걸 보여 준 장면) */
  culture: number;
  /** 서류끼리 어긋난 곳(같은 것을 센 숫자가 서류마다 다른 곳)을 묻는 질문. 서류 질문 칸 하나를 이것으로 쓴다 */
  mismatch: number;
  free: number;
}

/**
 * 이 면접에서 서류를 짚는 질문이 최소 몇 개여야 하는지. PT와 임원면접은 형식이 따로 있어 세지 않는다.
 * 질문 3개부터 자기소개와 마무리가 고정 칸이라, 4개까지는 한 개면 된다
 */
export function docMinimum(n: number, hasDocs: boolean, format?: InterviewTarget['format'], focus?: InterviewTarget['focus']): number {
  if (!hasDocs || n <= 0 || format === 'pt' || format === 'exec' || format === 'ai') return 0;
  // 내 서류 중심이면 자기소개와 마무리 말고는 서류 질문으로 채운다
  if (focus === 'resume') return Math.max(1, n >= 3 ? n - 2 : n);
  if (n <= 4) return 1;
  if (n <= 6) return 2;
  return Math.round(n * 0.35);
}

/**
 * 질문 N개를 칸으로 나눈다.
 * - 3개부터 자기소개(첫 질문)와 마무리(마지막 질문)는 고정 칸. 2개 이하면 둘 다 빼고 내용 질문만
 * - 4개부터 인성 질문 1칸
 * - 서류끼리 어긋난 곳이 있으면 1칸 (서류 질문 칸 하나를 쓴다. 면접관이 서류를 함께 보면 가장 먼저 묻는 곳이라)
 * - 넘치면 약점, 빈 요건, 기출 칸부터 서류 질문 안으로 접는다
 */
export function questionSlots(n: number, ctx: { hasDocs: boolean; pastCount: number; hasGaps: boolean; hasWeak: boolean; hasMismatch?: boolean; format?: InterviewTarget['format']; focus?: InterviewTarget['focus'] }): QuestionSlots {
  const mismatch = ctx.hasMismatch && n >= 1 ? 1 : 0;
  // 내 서류 중심: 자기소개와 마무리 말고는 모두 서류를 짚는다 (어긋난 곳이 있으면 그것도 서류 질문)
  if (ctx.focus === 'resume' && ctx.hasDocs && n > 0) {
    const intro = n >= 3 ? 1 : 0;
    const closing = n >= 3 ? 1 : 0;
    return { intro, docs: Math.max(0, n - intro - closing - mismatch), past: 0, gap: 0, weak: 0, closing, culture: 0, mismatch, free: 0 };
  }
  let docs = docMinimum(n, ctx.hasDocs, ctx.format);
  if (mismatch && docs) docs--;
  const intro = n >= 3 ? 1 : 0;
  const closing = n >= 3 ? 1 : 0;
  const culture = n >= 4 ? 1 : 0;
  let past = ctx.pastCount && n >= 3 ? Math.min(ctx.pastCount, n >= 8 ? 2 : 1) : 0;
  let gap = ctx.hasGaps ? (n >= 6 ? 1 : 0) + (n >= 9 ? 1 : 0) : 0;
  let weak = ctx.hasWeak && n >= 7 ? 1 : 0;
  let used = docs + intro + closing + culture + past + gap + weak + mismatch;
  while (used > n && weak) (weak--, used--);
  while (used > n && gap) (gap--, used--);
  while (used > n && past) (past--, used--);
  return { intro, docs, past, gap, weak, closing, culture, mismatch, free: Math.max(0, n - used) };
}

/** 칸 나누기를 프롬프트 규칙으로 쓴다 (일반 면접과 다대일 면접) */
export function slotRules(n: number, s: QuestionSlots, opts: { hasGaps: boolean; hasWeak: boolean }): string {
  const lines: string[] = [`- 질문 ${n}개를 이렇게 나누세요. 칸 수를 지키세요.`];
  if (s.intro) lines.push('  - 자기소개 1개: 첫 질문 (category=intro, timeLimitSec 60~90).');
  else lines.push('  - 질문 수가 적어 자기소개는 넣지 마세요.');
  if (s.docs)
    lines.push(
      `  - 내 서류를 짚는 질문 ${s.docs}개 이상 (category=experience): [지원자 정보]의 경험이나 자기소개서에서 문장 하나를 골라, 그 문장의 숫자나 그 사람만의 말(가게나 프로젝트 이름, 한 일)을 질문에 그대로 넣으세요. docQuote에 짚은 서류 구절을 서류에 적힌 그대로 옮기세요.
    숫자가 있는 문장이면 그 숫자를 어떻게 쟀는지, 그중 지원자 몫은 얼마인지, 무엇과 견준 숫자인지 중 하나를 물으세요. 모양 예시(가상의 지원자): "동네 서점 블로그 방문자를 두 배로 늘렸다고 쓰셨는데, 무엇과 견준 두 배였어요?"
    서류에 없는 숫자나 일을 질문에 넣지 마세요. 서로 다른 경험을 짚으세요.`,
    );
  if (s.mismatch)
    lines.push(
      '  - 서류끼리 어긋난 곳 1개 (category=experience): 아래 [서류끼리 어긋난 곳]에서 하나를 골라, 지원자가 쓴 숫자와 다른 서류에 적힌 숫자를 둘 다 그대로 넣어 어느 쪽이 맞는지 물으세요. 따지는 말투 말고 확인하는 말투로. docQuote에 지원자가 쓴 문장을 서류에 적힌 그대로 옮기세요.',
    );
  if (s.past) lines.push(`  - 기출 ${s.past}개: [조사 결과]의 기출 질문을 바탕으로 하고 fromPastQuestion=true. 다른 직무 면접의 기출은 쓰지 마세요.${s.docs ? ' 기출도 지원자 경험과 이어 물으면 더 좋아요.' : ''}`);
  if (s.gap) lines.push(`  - 빈 요건 확인 ${s.gap}개: 아래 [공고 요건 중 비어 있거나 약한 곳]을 묻기 (경험이 없으면 어떻게 준비했는지, 비슷한 경험은 무엇인지).`);
  else if (opts.hasGaps) lines.push('  - 빈 요건은 따로 칸이 없어요. 서류를 짚는 질문 하나가 그 요건을 겨누게 하세요.');
  if (s.weak) lines.push('  - 지난 약점 확인 1개.');
  else if (opts.hasWeak) lines.push('  - 지난 약점은 따로 칸이 없어요. 서류를 짚는 질문으로 그 약점이 다시 나오는지 보세요(예: 결과를 말하지 않았으면 결과를 묻기).');
  if (s.culture) lines.push('  - 인성 1개 (category=culture): 일할 때 중요하게 여기는 것이나 갈등, 실수를 대하는 태도를 묻고, 그걸 보여 준 실제 장면 하나를 말하게 하는 질문.');
  if (s.free) lines.push(`  - 나머지 ${s.free}개: 인재상이나 직무를 확인하는 질문. 되도록 지원자 경험과 이어 물으세요.`);
  if (s.closing) lines.push('  - 마무리 1개: 마지막 질문은 지원 동기나 마지막 한마디.');
  return lines.join('\n') + '\n';
}

/** 프롬프트에 넣을 서류끼리 어긋난 곳 */
export function mismatchBlock(list: MismatchNote[]): string {
  if (!list.length) return '';
  return `\n[서류끼리 어긋난 곳 - 같은 것을 센 숫자가 서류마다 달라요]\n${list.map((m) => `- "${m.quote}" (${m.reason})`).join('\n')}\n`;
}

// ───────── 후처리 ─────────

export type DocQuestion = InterviewQuestion & { docQuote?: string | null };

/** 질문마다 짚은 서류 문장을 내부 표시(docQuote)로 단다. 서류를 짚지 않았으면 null. AI가 준 docQuote는 믿지 않고 다시 잰다 */
export function markDocQuotes(questions: InterviewQuestion[], a: DocAnchors): DocQuestion[] {
  return questions.map((q) => {
    const cite = citedDoc(q.text, a);
    return { ...q, docQuote: cite ? cite.line.text.slice(0, 200) : null };
  });
}

export const countDocQuestions = (qs: DocQuestion[]) => qs.filter((q) => q.docQuote).length;

/** 질문에 서류와 공고, 회사 조사에 없는 숫자가 있는지 */
export function inventedNumbers(text: string, source: string): string[] {
  const known = new Set(numbersOf(source));
  return numbersOf(text).filter((n) => !known.has(n));
}

/**
 * 서류 질문으로 바꿔도 되는 자리. 자기소개(첫 질문), 마무리(마지막), 첫 기출은 지킨다.
 * 서류를 짚지 않은 일반 질문 → 두 번째 기출부터 순서로 고른다
 */
export function replaceableSlots(qs: DocQuestion[]): number[] {
  const last = qs.length - 1;
  // 인성 칸(첫 culture 질문)도 지킨다 (질문 4개부터 1칸)
  const culture = qs.length >= 4 ? qs.findIndex((q) => q.category === 'culture') : -1;
  const keep = (q: DocQuestion, i: number) => q.docQuote || i === culture || (i === 0 && q.category === 'intro') || (i === last && qs.length >= 3 && (q.category === 'motivation' || /마지막|마무리|지원\s*동기/.test(q.text)));
  const pastIdx = qs.map((q, i) => (q.fromPastQuestion ? i : -1)).filter((i) => i >= 0);
  const plain = qs.map((q, i) => i).filter((i) => !keep(qs[i], i) && !qs[i].fromPastQuestion);
  const extraPast = pastIdx.slice(1).filter((i) => !keep(qs[i], i));
  return [...plain.reverse(), ...extraPast.reverse()];
}

/** 아직 질문이 짚지 않은 서류 문장. 숫자가 있는 문장 먼저, 같은 경험은 한 번만 */
export function unusedDocLines(qs: DocQuestion[], a: DocAnchors): DocLine[] {
  const used = new Set(qs.map((q) => q.docQuote).filter(Boolean));
  const usedTitles = new Set(a.lines.filter((l) => used.has(l.text.slice(0, 200))).map((l) => l.title ?? l.text));
  const seen = new Set<string>();
  return a.lines
    .filter((l) => !used.has(l.text.slice(0, 200)) && !usedTitles.has(l.title ?? l.text))
    .sort((x, y) => Number(numbersOf(y.text).length > 0) - Number(numbersOf(x.text).length > 0))
    .filter((l) => {
      const key = l.title ?? l.text;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** 서류 문장으로 만드는 질문 (AI가 끝내 못 채웠을 때). 서류의 말만 옮기고 묻는 말은 정해 둔다 */
export function docFallbackQuestion(line: DocLine, id: string): DocQuestion {
  const phrase = docPhrase(line.text);
  const hasNum = numbersOf(phrase).length > 0;
  const ask = hasNum ? '그 숫자는 어떻게 재셨어요?' : '그때 직접 하신 일은 뭐였어요?';
  return {
    id,
    text: `${docLabel(line.from)}에 '${phrase}'${quoteTail(phrase)} 쓰셨는데, ${ask}`,
    category: 'experience',
    intent: hasNum ? '서류에 쓴 숫자를 직접 확인했는지, 어떻게 쟀는지' : '서류에 쓴 일을 실제로 했는지, 내가 맡은 몫',
    traitsProbed: [],
    timeLimitSec: 90,
    fromPastQuestion: false,
    basis: null,
    askedBy: null,
    docQuote: line.text.slice(0, 200),
  };
}

/** 서류 질문을 더 만들어 달라는 프롬프트 */
export function docQuestionsPrompt(target: InterviewTarget, lines: DocLine[], k: number, existing: string[]): string {
  return `${target.company} ${target.role} 면접관이에요. 지원자 서류의 문장을 짚는 면접 질문 ${k}개를 만드세요.

[지원자 서류 문장]
${lines.map((l, i) => `D${i + 1}. (${docLabel(l.from)}${l.title ? `, ${l.title}` : ''}) ${l.text}`).join('\n')}

[이미 정한 질문 - 겹치지 않게]
${existing.map((e) => `- ${e}`).join('\n')}

규칙:
- 질문마다 서로 다른 D 문장 하나를 골라, 그 문장의 숫자나 그 사람만의 말(가게나 프로젝트 이름, 한 일)을 질문에 그대로 넣으세요. docQuote에는 그 D 문장의 구절을 글자 그대로 옮기세요.
- 숫자가 있으면 그 숫자를 어떻게 쟀는지, 그중 지원자 몫은 얼마인지, 무엇과 견준 숫자인지 중 하나를 물으세요.
- 문장에 없는 숫자나 일을 넣지 마세요.
- 한 질문에 하나만, 40~60자 안팎의 구어 존댓말. "근거", "증거", "추정", 가운뎃점(·)은 쓰지 마세요.
- category=experience, fromPastQuestion=false, basis=null, askedBy=null, timeLimitSec=90, id는 d1, d2 순서.`;
}

/** AI가 새로 만든 서류 질문을 받을지: 서류를 짚고, 말투 문제(두 가지 묻기, 금지어)가 없고, 지어낸 숫자가 없어야 한다 */
export function acceptDocQuestion(q: InterviewQuestion, a: DocAnchors, source: string): DocQuestion | null {
  const text = q.text.trim();
  if (!text || text.length > 80) return null;
  const issues = questionIssues(text);
  if (issues.includes('twoAsks') || issues.includes('word') || issues.includes('stiff')) return null;
  if (inventedNumbers(text, source).length) return null;
  const cite = citedDoc(text, a);
  if (!cite) return null;
  return { ...q, text, category: 'experience', fromPastQuestion: false, basis: null, docQuote: cite.line.text.slice(0, 200) };
}

/**
 * 서류를 짚는 질문이 min개가 되게 채운다.
 * 1) 모자라면 AI에게 서류 문장으로 질문을 한 번 더 묻고(ask), 받을 만한 것만 바꿔 넣는다
 * 2) 그래도 모자라면 서류 문장으로 정해 둔 모양의 질문을 만든다
 * 자기소개, 마무리, 첫 기출 자리는 건드리지 않는다
 */
export async function ensureDocQuestions(
  questions: InterviewQuestion[],
  opts: { anchors: DocAnchors; min: number; source: string; target: InterviewTarget; ask?: (prompt: string) => Promise<{ questions: InterviewQuestion[] }> },
): Promise<DocQuestion[]> {
  const { anchors: a, min, source, target } = opts;
  let qs = markDocQuotes(questions, a);
  if (countDocQuestions(qs) >= min || !a.lines.length) return qs;
  let need = min - countDocQuestions(qs);
  let slots = replaceableSlots(qs).slice(0, need);
  if (!slots.length) return qs;
  need = slots.length;
  const pool = unusedDocLines(qs, a).slice(0, Math.max(4, need * 2));
  if (opts.ask && pool.length) {
    const got = await opts.ask(docQuestionsPrompt(target, pool, need, qs.map((q) => q.text))).catch((err) => {
      console.warn('[questions] doc retry', (err as Error).message);
      return null;
    });
    const fresh = (got?.questions ?? []).map((q) => acceptDocQuestion(q, a, source)).filter((q): q is DocQuestion => !!q);
    const usedLines = new Set(qs.map((q) => q.docQuote));
    for (const f of fresh) {
      if (!slots.length) break;
      if (usedLines.has(f.docQuote)) continue;
      const at = slots.shift()!;
      qs[at] = { ...f, id: qs[at].id, traitsProbed: qs[at].traitsProbed.length ? qs[at].traitsProbed : f.traitsProbed };
      usedLines.add(f.docQuote);
    }
  }
  // 대비책: 서류 문장으로 바로 만든다
  for (const line of unusedDocLines(qs, a)) {
    if (!slots.length) break;
    const at = slots.shift()!;
    qs[at] = { ...docFallbackQuestion(line, qs[at].id), traitsProbed: qs[at].traitsProbed };
  }
  qs = qs.map((q) => ({ ...q }));
  return qs;
}

// ───────── 서류끼리 어긋난 곳 ─────────

const flatText = (s: string) => s.replace(/[\s.,!?…~"'“”‘’]/g, '');

/** 이 질문이 어긋난 곳을 묻는지: 정해 둔 질문 그대로이거나, 다른 서류에 적힌 숫자(내 문장에 없는 숫자)를 짚는다 */
export function asksMismatch(text: string, m: MismatchNote): boolean {
  if (flatText(m.question).length >= 8 && flatText(text).includes(flatText(m.question))) return true;
  const mine = new Set(numbersOf(m.quote));
  const theirs = numbersOf(m.reason).filter((n) => !mine.has(n));
  const asked = new Set(numbersOf(text));
  return theirs.some((n) => asked.has(n));
}

/** 어긋난 곳을 묻는 질문 (AI가 넣지 않았을 때). 찌를 곳 지도의 질문을 그대로 쓴다 */
export function mismatchQuestion(m: MismatchNote, id: string): DocQuestion {
  return {
    id,
    text: m.question,
    category: 'experience',
    intent: '서류마다 다르게 적힌 숫자 중 어느 쪽이 맞는지, 그 숫자를 직접 확인했는지',
    traitsProbed: [],
    timeLimitSec: 90,
    fromPastQuestion: false,
    basis: null,
    askedBy: null,
    docQuote: m.quote.slice(0, 200),
  };
}

/**
 * 서류끼리 어긋난 곳이 있으면 그걸 묻는 질문이 꼭 하나 있게 한다.
 * 없으면 서류를 짚지 않은 일반 질문 자리(replaceableSlots)에, 그런 자리가 없으면 자기소개와 마무리를 뺀 마지막 서류 질문 자리에 넣는다
 */
export function ensureMismatchQuestion(qs: DocQuestion[], list: MismatchNote[]): DocQuestion[] {
  const m = list.find((x) => x.question.trim());
  if (!m || !qs.length || qs.some((q) => list.some((x) => asksMismatch(q.text, x)))) return qs;
  const last = qs.length - 1;
  const docAt = qs
    .map((_, i) => i)
    .filter((i) => qs[i].docQuote && !(i === 0 && qs[i].category === 'intro') && !(i === last && qs.length >= 3))
    .reverse();
  const at = replaceableSlots(qs)[0] ?? docAt[0];
  if (at === undefined) return qs;
  return qs.map((q, i) => (i === at ? { ...mismatchQuestion(m, q.id), traitsProbed: q.traitsProbed } : q));
}
