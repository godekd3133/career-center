import type { Experience } from './types.ts';
import type { Goal } from './journey.ts';
import { postingSectionOf } from './journey.ts';
import { hasFigure } from './resume.ts';
import { withJosa } from './jobs.ts';

/**
 * 회사 맞춤 순서 제안: 공고의 자격요건과 우대사항에 가까운 경험 카드를 위로 올린다.
 * AI 없이 이미 있는 연결만 쓴다.
 * - 나와 비교하기(goal.roadmap)에서 요건에 이어 둔 카드
 * - 카드의 기술이 자격요건, 우대사항, 공고 기술 목록에 나오는지
 * - 카드에 적은 말이 자격요건, 우대사항 문장에 나오는지
 * 판단을 AI(Decision AI)로 옮길 때는 이 파일의 suggestExperienceOrder만 바꾸면 된다 (화면은 OrderHint만 본다).
 */

export interface OrderHint {
  id: string;
  score: number;
  /** 왜 위로 올렸는지 짧은 말, 중요한 것부터 */
  reasons: string[];
}

type PostingGoal = Pick<Goal, 'postingText' | 'roadmap' | 'posting'>;

/** 공고 원문에서 자격요건과 우대사항 줄. 머리글이 없는 공고면 둘 다 비어 있다 */
export function postingKeyLines(posting: string): { required: string[]; preferred: string[] } {
  const required: string[] = [];
  const preferred: string[] = [];
  for (const raw of posting.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length < 6) continue;
    const s = postingSectionOf(line, posting);
    if (s === 'required') required.push(line);
    if (s === 'preferred') preferred.push(line);
  }
  return { required, preferred };
}

// 어디에나 나오는 말은 이어진 것으로 보지 않는다
const STOP = new Set(
  '경험 업무 관련 이상 보유 가능 능력 역량 우대 필수 자격 요건 사항 경우 통해 위한 대한 있는 있으신 분 하는 해본 경력 이해 지원 담당 진행 수행 활용 기반 다양한 함께 위해 등 및 또는 년 이상의 기타 사용 같은 그리고 했습니다 했어요 했다 하였다'.split(' '),
);
const JOSA = /(으로|에서|에게|까지|부터|하고|하여|해서|했고|했던|하는|이나|이며|이고|과의|와의|을|를|이|가|은|는|에|의|로|와|과|도|만|한|된|적)$/;

/** 글에서 비교할 낱말. 조사를 떼고 두 글자 이상만 */
export function keywordsOf(text: string): string[] {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^0-9a-z가-힣+#]+/)) {
    const w = raw.replace(JOSA, '');
    if (w.length < 2 || /^\d+$/.test(w) || STOP.has(w)) continue;
    out.add(w);
  }
  return [...out];
}

const short = (s: string, n = 16) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** 카드 하나가 이 공고와 얼마나 가까운지 */
function scoreCard(c: Experience, goal: PostingGoal, lines: { required: string[]; preferred: string[] }): OrderHint {
  let score = 0;
  const reasons: string[] = [];
  // 1. 나와 비교하기에서 요건에 이어 둔 카드
  for (const g of goal.roadmap?.gaps ?? []) {
    if (!g.cardIds.includes(c.id)) continue;
    const req = g.tier === 'required';
    score += req ? 3 : 2;
    reasons.push(`${g.kind === 'trait' ? '인재상' : req ? '자격요건' : '우대사항'} "${short(g.target)}"에 이어 둔 경험이에요`);
  }
  // 2. 카드의 기술이 공고에 나오는지
  const reqText = lines.required.join(' ').toLowerCase();
  const prefText = lines.preferred.join(' ').toLowerCase();
  const all = `${goal.postingText} ${(goal.posting?.skills ?? []).join(' ')}`.toLowerCase();
  const noHeads = !lines.required.length && !lines.preferred.length;
  for (const k of c.skills ?? []) {
    const key = k.trim().toLowerCase();
    if (key.length < 2) continue;
    if (reqText.includes(key)) {
      score += 2;
      reasons.push(`자격요건에 나온 ${withJosa(k.trim(), '을', '를')} 썼어요`);
    } else if (prefText.includes(key)) {
      score += 1.5;
      reasons.push(`우대사항에 나온 ${withJosa(k.trim(), '을', '를')} 썼어요`);
    } else if (all.includes(key)) {
      score += noHeads ? 1.5 : 1;
      reasons.push(`공고에 나온 ${withJosa(k.trim(), '을', '를')} 썼어요`);
    }
  }
  // 3. 카드에 적은 말이 요건 문장에 나오는지 (기술로 이미 센 말은 빼고)
  const hay = keywordsOf(noHeads ? goal.postingText : `${lines.required.join(' ')} ${lines.preferred.join(' ')}`);
  const skillSet = new Set((c.skills ?? []).map((k) => k.trim().toLowerCase()));
  const mine = keywordsOf([c.title, c.situation, c.action, c.result].join(' ')).filter((w) => !skillSet.has(w));
  const hits = mine.filter((w) => hay.some((h) => h === w || (w.length >= 3 && h.startsWith(w)) || (h.length >= 3 && w.startsWith(h))));
  if (hits.length) {
    score += Math.min(3, hits.length) * 0.5;
    reasons.push(`공고에 나온 말: ${hits.slice(0, 3).join(', ')}`);
  }
  // 같은 점수면 성과 숫자가 있는 카드를 위로
  if (score > 0 && hasFigure(c.result ?? '')) score += 0.25;
  return { id: c.id, score, reasons };
}

/**
 * 경험 카드를 이 공고에 가까운 순서로. 점수가 같으면 지금 순서를 지킨다.
 * cards는 지금 순서대로 준다. 공고가 비어 있으면 점수가 모두 0이다.
 */
export function suggestExperienceOrder(cards: Experience[], goal: PostingGoal): OrderHint[] {
  const lines = postingKeyLines(goal.postingText ?? '');
  return cards
    .map((c, i) => ({ hint: scoreCard(c, goal, lines), i }))
    .sort((a, b) => b.hint.score - a.hint.score || a.i - b.i)
    .map((x) => x.hint);
}

/** 제안 순서가 지금 순서와 다른지 */
export function orderChanged(current: string[], hints: OrderHint[]): boolean {
  return hints.some((h, i) => h.id !== current[i]);
}
