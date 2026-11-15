import { z } from 'zod';
import type { CharUnit } from './form.ts';
import type { Goal } from './journey.ts';
import type { PastLetter } from './letterImport.ts';

/**
 * 공고에 맞춰 고치기: 내가 이미 쓴 자소서를 지원하는 회사의 인재상, 하는 일, 자격요건, 우대사항에 맞게 고친다.
 * 새로 써 주지 않고, 내 문장을 최대한 살린 채 고칠 곳만 고른다. 고칠 곳마다 사용자가 넣을지 고른다.
 * - 회사가 보는 것마다 내 글에 드러나는지 보고, 안 드러나면 내 경험 카드 중 보여 줄 수 있는 것을 찾는다
 * - 같은 경험도 회사가 보는 것에 맞는 면을 꺼내 쓴다 (경험 카드에 적힌 일만)
 * 판단은 AI가 하고, 서버(apps/server/src/tailor.ts)는 지어낸 인용, 카드, 숫자만 걸러 낸다.
 */

// ───────── AI 응답 스키마 ─────────

export const TailorKind = z.enum(['trait', 'duty', 'required', 'preferred']);
export type TailorKind = z.infer<typeof TailorKind>;

export const TailorReview = z.object({
  targets: z
    .array(
      z.object({
        id: z.string().describe('t1, t2 ... 순서'),
        label: z.string().describe('회사가 보는 것 한 줄. 취준생이 알아듣는 말로 20자 안팎 (예: "고객 반응을 보고 바꿔 본 경험")'),
        kind: TailorKind.describe('trait: 인재상, duty: 하는 일, required: 자격요건, preferred: 우대사항'),
        status: z.enum(['shown', 'weak', 'missing']).describe('shown: 글에 잘 드러남, weak: 드러나지만 흐림, missing: 글에 없음'),
        myQuote: z.string().describe('이것을 보여 주는 내 글의 문장을 그대로 복사. 없으면 빈 문자열'),
        card: z.string().describe('글에 없거나 흐릴 때, 이것을 보여 줄 수 있는 경험 카드 제목(제공된 목록에서 그대로). 없으면 빈 문자열'),
        angle: z.string().describe('그 카드에서 꺼내 쓸 면 한 문장. 카드에 적힌 일만 (예: "손님 반응을 듣고 메뉴 설명 문구를 바꾼 부분"). 없으면 빈 문자열'),
      }),
    )
    .describe('공고와 인재상에서 회사가 중요하게 보는 것 4~8개, 중요한 순서'),
  edits: z
    .array(
      z.object({
        id: z.string().describe('e1, e2 ... 순서'),
        target: z.string().describe('이 고침이 채우는 targets[].id'),
        original: z.string().describe('바꿀 내 글의 문장을 그대로 복사. 새 문장을 넣는 고침이면 빈 문자열'),
        after: z.string().describe('새 문장을 넣을 때 바로 앞에 올 내 글의 문장을 그대로 복사. 바꾸는 고침이거나 글 맨 끝에 넣으면 빈 문자열'),
        revised: z.string().describe('바꾼 문장이나 넣을 문장. 내 말투와 어미를 그대로'),
        why: z.string().describe('왜 이렇게 고치면 이 회사에 더 맞는지 한 문장, 해요체'),
        card: z.string().describe('새로 꺼내 쓴 경험 카드 제목(목록에서 그대로). 없으면 빈 문자열'),
      }),
    )
    .describe('고칠 곳 2~5개, 효과가 큰 순서'),
});
export type TailorReview = z.infer<typeof TailorReview>;
export type TailorTarget = TailorReview['targets'][number];
export type TailorEdit = TailorReview['edits'][number];

/** 이 목표에서 공고에 맞춰 고친 글 */
export interface TailoredLetter {
  id: string;
  question: string;
  limit: number;
  unit: CharUnit;
  /** 고치기 전 내 글 */
  original: string;
  /** 고친 글 (사용자가 직접 다듬은 것까지) */
  text: string;
  review: TailorReview;
  /** 넣기로 고른 고침 id */
  accepted: string[];
  /** 양식에 맞춰 쓰기의 문항에서 가져왔으면 그 문항 id */
  formItemId?: string;
  updatedAt: string;
}

export const TAILOR_KIND_TEXT: Record<TailorKind, string> = { trait: '인재상', duty: '하는 일', required: '자격요건', preferred: '우대사항' };

// ───────── 고침 넣기 ─────────

/** 띄어쓰기와 문장부호를 뺀 글. 인용을 찾을 때 쓴다 */
const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’]/g, '');

/** 글에서 인용을 찾아 원래 글자 위치를 돌려준다. 띄어쓰기와 문장부호 차이는 무시한다. 못 찾으면 null */
export function locateQuote(text: string, quote: string): { start: number; end: number } | null {
  const q = squash(quote);
  if (q.length < 4) return null;
  // 원문에서 문장부호를 뺀 글자마다 원래 위치를 기억해 둔다
  const keep: number[] = [];
  let flat = '';
  for (let i = 0; i < text.length; i++) {
    if (squash(text[i]).length) {
      keep.push(i);
      flat += text[i];
    }
  }
  const at = flat.indexOf(q);
  if (at < 0) return null;
  let start = keep[at];
  let end = keep[at + q.length - 1] + 1;
  // 인용 끝의 문장부호까지 함께 바꾼다
  while (end < text.length && /[.!?…~"'”’]/.test(text[end])) end++;
  while (start > 0 && /["'“‘]/.test(text[start - 1])) start--;
  return { start, end };
}

/**
 * 고른 고침을 글에 넣는다. 바꾸는 고침은 원래 문장 자리에, 새 문장은 앞 문장 뒤(없으면 글 끝)에 넣는다.
 * 원래 문장을 찾지 못한 고침은 건너뛴다 (사용자가 그 사이 글을 고쳤을 수 있다).
 */
export function applyTailorEdits(text: string, edits: TailorEdit[], accepted: string[]): { text: string; skipped: string[] } {
  const skipped: string[] = [];
  let out = text;
  for (const e of edits) {
    if (!accepted.includes(e.id)) continue;
    const revised = e.revised.trim();
    if (!revised) continue;
    if (e.original.trim()) {
      const at = locateQuote(out, e.original);
      if (!at) {
        skipped.push(e.id);
        continue;
      }
      out = out.slice(0, at.start) + revised + out.slice(at.end);
      continue;
    }
    const at = e.after.trim() ? locateQuote(out, e.after) : null;
    if (e.after.trim() && !at) {
      skipped.push(e.id);
      continue;
    }
    if (at) out = `${out.slice(0, at.end)} ${revised}${out.slice(at.end)}`;
    else out = `${out.trimEnd()} ${revised}`;
  }
  return { text: out.replace(/[ \t]{2,}/g, ' '), skipped };
}

// ───────── 예전에 쓴 답 찾기 ─────────

export interface PastAnswer {
  /** 목표에서 쓴 답이면 그 목표 id. 예전 자소서로 넣은 답이면 빈 문자열 */
  goalId: string;
  /** 예전 자소서로 넣은 답이면 그 답 id */
  letterId?: string;
  company: string;
  question: string;
  text: string;
  /** 양식에 맞춰 쓰기 문항 id (이 목표의 문항일 때만 쓴다) */
  formItemId?: string;
  /** 문항이 얼마나 비슷한지 0~1 */
  score: number;
}

/** 두 글자씩 끊어 문항이 얼마나 비슷한지 잰다 (지원 동기와 지원하게 된 동기를 같게 본다) */
function bigrams(s: string): Set<string> {
  const t = s.replace(/[^가-힣a-zA-Z0-9]/g, '').toLowerCase();
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}
export function questionSimilarity(a: string, b: string): number {
  const x = bigrams(a);
  const y = bigrams(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const g of x) if (y.has(g)) both++;
  return (2 * both) / (x.size + y.size);
}

/**
 * 여러 목표에 흩어진 내 답을 모아, 지금 문항과 비슷한 순서로 돌려준다.
 * 양식에 맞춰 쓴 답, 공고에 맞춰 고친 글, 예전 자소서로 넣은 답(프로필 pastLetters)을 함께 본다. 문항이 비어 있으면 최근 글부터.
 */
export function findPastAnswers(goals: Pick<Goal, 'id' | 'company' | 'formRewrite' | 'tailored'>[], question: string, limit = 6, pastLetters: PastLetter[] = []): PastAnswer[] {
  const all: (PastAnswer & { at: string })[] = [];
  for (const l of pastLetters) {
    if (l.text.trim()) all.push({ goalId: '', letterId: l.id, company: l.company, question: l.question, text: l.text.trim(), score: 0, at: l.importedAt });
  }
  for (const g of goals) {
    for (const it of g.formRewrite?.items ?? []) {
      if (it.text.trim()) all.push({ goalId: g.id, company: g.company, question: it.question, text: it.text.trim(), formItemId: it.id, score: 0, at: g.formRewrite?.updatedAt ?? '' });
    }
    for (const t of g.tailored ?? []) {
      if (t.text.trim()) all.push({ goalId: g.id, company: g.company, question: t.question, text: t.text.trim(), score: 0, at: t.updatedAt });
    }
  }
  const q = question.trim();
  const seen = new Set<string>();
  return all
    .map((a) => ({ ...a, score: q ? questionSimilarity(q, a.question) : 0 }))
    .sort((a, b) => b.score - a.score || b.at.localeCompare(a.at))
    .filter((a) => {
      const key = squash(a.text).slice(0, 80);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit)
    .map(({ at: _at, ...a }) => a);
}
