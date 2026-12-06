import type { Experience, Profile } from './types.ts';
import { withJosa } from './jobs.ts';

/**
 * 대화로 경험 찾기에서 카드를 저절로 만들고 고치는 순수 로직.
 * - 카드를 만들지, 이 대화의 어느 카드를 고칠지는 AI가 정한다 (DiscoveryTurn.cards[].updates)
 * - 여기서는 AI가 준 초안을 지금 카드에 합친다. 사용자가 손으로 고친 칸은 덮어쓰지 않고, 빈 값으로 지우지 않는다
 * - 무엇이 바뀌었는지 한 줄로 알려 준다
 * - 여러 개 고른 보기와 직접 쓴 말을 한 답으로 합친다
 */

export const CARD_TEXT_FIELDS = ['title', 'org', 'period', 'situation', 'action', 'result', 'role', 'criteria', 'collab'] as const;
export const CARD_LIST_FIELDS = ['skills', 'traits'] as const;
export type CardTextField = (typeof CARD_TEXT_FIELDS)[number];
export type CardListField = (typeof CARD_LIST_FIELDS)[number];
export type CardField = CardTextField | CardListField;

/** AI가 채우는 카드 내용 (CardDraft와 같은 모양, role은 없을 수 있다) */
export interface CardContent {
  title: string;
  org: string;
  period: string;
  situation: string;
  action: string;
  result: string;
  skills: string[];
  traits?: string[];
  role?: string;
  criteria?: string;
  collab?: string;
}

export interface CardChange {
  field: CardField;
  before: string;
  after: string;
}

const FIELD_NAME: Record<CardField, string> = {
  title: '경험 이름',
  org: '어디서',
  period: '기간',
  situation: '상황',
  action: '한 일',
  result: '결과',
  role: '내 역할',
  criteria: '세운 기준',
  collab: '함께 한 일',
  skills: '쓴 기술',
  traits: '보여 주는 힘',
};

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const list = (v: unknown) => (Array.isArray(v) ? v.map(text).filter(Boolean) : []);
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** AI가 마지막으로 쓴 내용(snapshot)과 지금 카드를 비교해 사용자가 손으로 고친 칸을 찾는다 */
export function handEditedFields(current: Partial<Experience>, snapshot: CardContent): CardField[] {
  const out: CardField[] = [];
  for (const f of CARD_TEXT_FIELDS) if (text(current[f]) !== text(snapshot[f])) out.push(f);
  for (const f of CARD_LIST_FIELDS) if (!sameList(list(current[f]), list(snapshot[f]))) out.push(f);
  return out;
}

/**
 * AI의 새 초안을 지금 카드에 합친다.
 * - locked(손으로 고친 칸)는 그대로 둔다
 * - 초안이 빈 칸이면 지금 값을 지우지 않는다
 * - 기술과 힘은 합쳐서 겹치는 것만 뺀다
 */
export function mergeCardDraft<T extends Partial<Experience>>(current: T, draft: CardContent, locked: CardField[] = []): { card: T; changes: CardChange[] } {
  const card = { ...current } as T & Record<string, unknown>;
  const changes: CardChange[] = [];
  for (const f of CARD_TEXT_FIELDS) {
    if (locked.includes(f)) continue;
    const before = text(current[f]);
    const after = text(draft[f]);
    if (!after || after === before) continue;
    card[f] = after;
    changes.push({ field: f, before, after });
  }
  for (const f of CARD_LIST_FIELDS) {
    if (locked.includes(f)) continue;
    const before = list(current[f]);
    const seen = new Set(before.map((s) => s.toLowerCase()));
    const added = list(draft[f]).filter((s) => !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
    if (!added.length) continue;
    card[f] = [...before, ...added];
    changes.push({ field: f, before: before.join(', '), after: [...before, ...added].join(', ') });
  }
  return { card, changes };
}

const sentences = (s: string) => (s.match(/[^.!?。\n]+[.!?。]*/g) ?? []).map((x) => x.trim()).filter(Boolean);
const squash = (s: string) => s.replace(/[\s.,!?。~"'“”‘’]/g, '');

/** 고친 칸에서 새로 들어온 말. 뒤에 덧붙였으면 붙인 부분, 아니면 전에 없던 문장 */
export function addedPart(before: string, after: string): string {
  const b = before.trim();
  const a = after.trim();
  if (!b) return a;
  if (a.startsWith(b)) return a.slice(b.length).replace(/^[\s,.]+/, '').trim();
  const old = new Set(sentences(b).map(squash));
  const fresh = sentences(a).filter((s) => !old.has(squash(s)));
  return fresh.join(' ');
}

/** 짧게 보여 줄 말: 숫자가 든 마디(쉼표나 문장 단위)를 먼저, 길면 숫자 둘레만 */
function snippet(s: string, max = 24): string {
  const t = s.replace(/[.!?。]+$/, '').trim();
  if (t.length <= max) return t;
  const clauses = t.split(/[,.!?。]\s*/).map((c) => c.trim()).filter(Boolean);
  // 숫자가 든 마디 중 다 보여 줄 수 있는 가장 긴 것
  const fits = clauses.filter((c) => /\d/.test(c) && c.length <= max + 4).sort((a, b) => b.length - a.length);
  const pick = fits[0] ?? clauses.find((c) => /\d/.test(c)) ?? clauses[0] ?? t;
  if (pick.length <= max + 4) return pick;
  const words = pick.split(/\s+/);
  const at = words.findIndex((w) => /\d/.test(w));
  if (at >= 0) {
    const from = Math.max(0, at - 2);
    let to = at + 1;
    // 뒤따르는 숫자 말까지 (3시간에서 30분)
    while (to < words.length && to - from < 6 && /\d/.test(words.slice(to, to + 2).join(' '))) to++;
    const part = words.slice(from, to).join(' ');
    if (part.length <= max + 6) return part;
  }
  return `${pick.slice(0, max).trim()}…`;
}

/** 조사 붙이기: 숫자로 끝나면 읽는 소리에 맞춘다 (30분처럼 한글로 끝나면 그 받침대로) */
function objectJosa(word: string): string {
  const w = word.trim();
  const last = w.slice(-1);
  if (/\d/.test(last)) return w + ('013678'.includes(last) ? '을' : '를');
  return withJosa(w, '을', '를');
}

/**
 * 카드가 무엇이 바뀌었는지 한 줄: "결과에 '하루 3시간에서 30분'을 더했어요"
 * 바뀐 칸이 여러 개면 중요한 칸 하나를 자세히, 나머지는 이름만 붙인다
 */
export function describeCardChanges(changes: CardChange[]): string {
  if (!changes.length) return '';
  const order: CardField[] = ['result', 'action', 'role', 'period', 'situation', 'org', 'title', 'skills', 'traits'];
  const sorted = [...changes].sort((a, b) => order.indexOf(a.field) - order.indexOf(b.field));
  const [main, ...rest] = sorted as [CardChange, ...CardChange[]];
  const name = FIELD_NAME[main.field];
  let head: string;
  if (main.field === 'skills' || main.field === 'traits') {
    const added = addedPart(main.before, main.after).replace(/^,\s*/, '');
    head = `${name}에 '${snippet(added)}'${objectJosa(snippet(added)).slice(-1)} 더했어요`;
  } else if (!main.before) {
    const s = snippet(main.after);
    head = `${name}에 '${s}'${objectJosa(s).slice(-1)} 넣었어요`;
  } else {
    const added = addedPart(main.before, main.after);
    const s = snippet(added || main.after);
    head = main.after.startsWith(main.before) || added ? `${name}에 '${s}'${objectJosa(s).slice(-1)} 더했어요` : `${name}${withJosa(name, '을', '를').slice(-1)} 고쳤어요`;
  }
  if (!rest.length) return head;
  const names = [...new Set(rest.map((c) => FIELD_NAME[c.field]))].slice(0, 2);
  return `${head}. ${names.join(', ')}도 고쳤어요`;
}

/** 보기 하나를 누르면 고르거나 빼기. 하나만 고르는 질문이면 고른 것만 남긴다 */
export function togglePick(picked: string[], option: string, multi: boolean): string[] {
  if (picked.includes(option)) return picked.filter((p) => p !== option);
  return multi ? [...picked, option] : [option];
}

/** 고른 보기들과 직접 쓴 말을 한 답으로 합친다. 고른 순서대로, 끝맺음이 없으면 마침표를 붙인다 */
export function joinPicks(picked: string[], free = ''): string {
  const parts = [...picked, free].map((s) => s.trim()).filter(Boolean);
  const seen = new Set<string>();
  const uniq = parts.filter((p) => !seen.has(squash(p)) && seen.add(squash(p)));
  if (uniq.length <= 1) return uniq[0] ?? '';
  return uniq.map((p) => (/[.!?。]$/.test(p) ? p : `${p}.`)).join(' ');
}

// ───────── 이력서 초안에 함께 넣기 ─────────

type DraftHolder = Pick<Profile, 'experiences' | 'resumeDraft'>;

/** 이 경험 카드가 이력서에 들어가는지. 경험을 하나도 고르지 않았으면 전부 들어간다 (resumeExperiences와 같은 규칙) */
export function cardInResume(p: DraftHolder, cardId: string): boolean {
  const picked = (p.resumeDraft ?? []).filter((i) => i.kind === 'experience');
  return !picked.length || picked.some((i) => i.sourceId === cardId);
}

/**
 * 경험 카드를 이력서에 넣거나 뺀다.
 * 경험을 하나도 고르지 않은 상태(전부 들어감)에서 하나를 빼면 나머지를 모두 고른 상태로 바꿔서 그것만 빠지게 한다.
 * 넣을 때도 고른 게 없으면 이미 전부 들어가 있으니 그대로 둔다.
 */
export function setCardInResume<T extends DraftHolder>(p: T, cardId: string, on: boolean, now = new Date().toISOString()): T {
  const draft = p.resumeDraft ?? [];
  const picked = draft.filter((i) => i.kind === 'experience');
  const item = (id: string) => ({ id: `experience-${id}`, kind: 'experience' as const, sourceId: id, addedAt: now });
  if (on) {
    if (!picked.length || picked.some((i) => i.sourceId === cardId)) return p;
    return { ...p, resumeDraft: [...draft, item(cardId)] };
  }
  if (!picked.length) {
    const others = p.experiences.filter((e) => e.id !== cardId).map((e) => item(e.id));
    // 남는 카드가 없으면 고른 것 없음(=전부)이 되어 다시 들어가 버리므로 빼지 않는다
    if (!others.length) return p;
    return { ...p, resumeDraft: [...draft, ...others] };
  }
  return { ...p, resumeDraft: draft.filter((i) => !(i.kind === 'experience' && i.sourceId === cardId)) };
}

// ───────── 이력서에서 찾은 경험 채우기 ─────────

export interface ResumeLead {
  title: string;
  /** 이 경험을 담은 카드 id. 아직 없으면 빈 문자열 */
  cardId: string;
}

/** 상황, 한 일, 결과가 모두 있으면 채운 카드 */
export function cardFilled(c: Pick<Experience, 'situation' | 'action' | 'result'> | undefined): boolean {
  return !!c && !!c.situation.trim() && !!c.action.trim() && !!c.result.trim();
}

/** 이력서에서 찾은 경험 몇 개 중 몇 개를 카드로 채웠는지 */
export function leadProgress(leads: ResumeLead[], cards: Pick<Experience, 'id' | 'situation' | 'action' | 'result'>[]): { total: number; filled: number } {
  const seen = new Set<string>();
  const uniq = leads.filter((l) => l.title.trim() && !seen.has(squash(l.title)) && seen.add(squash(l.title)));
  const filled = uniq.filter((l) => cardFilled(cards.find((c) => c.id === l.cardId))).length;
  return { total: uniq.length, filled };
}

/** 대화에 넘길 서류 원문: 이력서, 포트폴리오, 예전 자소서. 없으면 빈 문자열 */
export function discoverySources(p: Pick<Profile, 'resumeText' | 'portfolioText' | 'pastLetters'>, max = 30000): string {
  const parts: string[] = [];
  if (p.resumeText?.trim()) parts.push(`[이력서]\n${p.resumeText.trim().slice(0, 12000)}`);
  if (p.portfolioText?.trim()) parts.push(`[포트폴리오]\n${p.portfolioText.trim().slice(0, 8000)}`);
  const letters = (p.pastLetters ?? []).filter((l) => l.text.trim());
  if (letters.length) parts.push(`[예전 자소서]\n${letters.map((l) => `${l.company ? `${l.company} ` : ''}${l.question}\n${l.text.trim().slice(0, 1500)}`).join('\n\n')}`);
  return parts.join('\n\n').slice(0, max);
}

/** 대화에 넘길 경험 카드 목록 */
export function discoveryCardRefs(cards: Experience[], thisChat: Set<string> = new Set()) {
  return cards.slice(-60).map((c) => ({
    id: c.id,
    title: c.title.slice(0, 200),
    org: (c.org ?? '').slice(0, 200),
    period: (c.period ?? '').slice(0, 100),
    situation: (c.situation ?? '').slice(0, 2000),
    action: (c.action ?? '').slice(0, 2000),
    result: (c.result ?? '').slice(0, 2000),
    role: (c.role ?? '').slice(0, 200),
    thisChat: thisChat.has(c.id),
  }));
}

// ───────── 대화 한 턴의 카드를 저장하기 ─────────

/** 이 대화에서 다룬 카드: AI가 마지막으로 쓴 내용과, 대화 전부터 있던 카드인지 */
export interface SessionCard {
  snapshot: CardContent;
  /** 늘 지키는 칸: 대화 전부터 있던 카드에서 사용자가 이미 쓴 칸 */
  keep: CardField[];
}

export interface CardEvent {
  cardId: string;
  kind: 'made' | 'updated';
  title: string;
  /** 고쳤으면 무엇이 바뀌었는지 한 줄 */
  line: string;
}

export type DiscoveryDraft = CardContent & { updates?: string; link?: string };

const contentOf = (c: Partial<Experience>): CardContent => ({
  title: text(c.title),
  org: text(c.org),
  period: text(c.period),
  situation: text(c.situation),
  action: text(c.action),
  result: text(c.result),
  skills: list(c.skills),
  traits: list(c.traits),
  role: text(c.role),
  criteria: text(c.criteria),
  collab: text(c.collab),
});

/** 대화 전부터 있던 카드는 사용자가 쓴 칸을 건드리지 않고 빈 칸만 채운다 */
function filledFields(c: Partial<Experience>): CardField[] {
  return CARD_TEXT_FIELDS.filter((f) => text(c[f]));
}

/**
 * AI가 준 카드들을 경험 카드에 저장한다.
 * - updates가 지금 있는 카드 id면 그 카드를 고친다. 이 대화에서 만든 카드는 손으로 고친 칸만 지키고,
 *   대화 전부터 있던 카드는 빈 칸만 채운다
 * - 아니면 새 카드로 만들고 이력서 초안에도 넣는다 (고른 경험이 없어서 전부 들어가는 상태면 그대로)
 * - 링크는 카드에 링크가 없을 때만 붙인다
 */
export function applyDiscoveryCards<P extends DraftHolder>(
  p: P,
  drafts: DiscoveryDraft[],
  session: Record<string, SessionCard>,
  opts: { newId: () => string; now?: string; inResume?: boolean },
): { profile: P; session: Record<string, SessionCard>; events: CardEvent[] } {
  const now = opts.now ?? new Date().toISOString();
  let profile = p;
  const nextSession = { ...session };
  const events: CardEvent[] = [];
  for (const d of drafts) {
    const target = d.updates ? profile.experiences.find((e) => e.id === d.updates) : undefined;
    if (target) {
      const known = nextSession[target.id] ?? { snapshot: contentOf(target), keep: filledFields(target) };
      const locked = [...new Set([...known.keep, ...handEditedFields(target, known.snapshot)])];
      const { card, changes } = mergeCardDraft(target, d, locked);
      const link = text(d.link);
      if (link && !target.evidenceUrl) card.evidenceUrl = link;
      const linked = card.evidenceUrl !== target.evidenceUrl;
      if (!changes.length && !linked) continue;
      profile = { ...profile, experiences: profile.experiences.map((e) => (e.id === target.id ? card : e)) };
      // 손으로 고친 칸은 snapshot에 예전 AI 값을 남겨 둬야 다음에도 손으로 고친 칸으로 보인다
      const snapshot = contentOf(card) as unknown as Record<string, unknown>;
      for (const f of locked) snapshot[f] = known.snapshot[f];
      nextSession[target.id] = { snapshot: snapshot as unknown as CardContent, keep: known.keep };
      const line = changes.length ? describeCardChanges(changes) : '결과물 링크를 붙였어요';
      events.push({ cardId: target.id, kind: 'updated', title: card.title, line: linked && changes.length ? `${line}. 링크도 붙였어요` : line });
      continue;
    }
    const id = opts.newId();
    const content = contentOf(d);
    const link = text(d.link);
    const card: Experience = { id, ...content, role: content.role || undefined, criteria: content.criteria || undefined, collab: content.collab || undefined, origin: 'discovery', createdAt: now, ...(link ? { evidenceUrl: link } : {}) };
    profile = { ...profile, experiences: [...profile.experiences, card] };
    if (opts.inResume !== false) profile = setCardInResume(profile, id, true, now);
    nextSession[id] = { snapshot: content, keep: [] };
    events.push({ cardId: id, kind: 'made', title: card.title, line: '' });
  }
  return { profile, session: nextSession, events };
}

/** 만든 카드를 되돌린다: 경험 카드와 이력서 초안에서 뺀다 */
export function removeDiscoveryCard<P extends DraftHolder>(p: P, cardId: string): P {
  return {
    ...p,
    experiences: p.experiences.filter((e) => e.id !== cardId),
    resumeDraft: (p.resumeDraft ?? []).filter((i) => !(i.kind === 'experience' && i.sourceId === cardId)),
  };
}

/** 대화로 경험 찾기의 단계 이름. 화면 위 단계 표시에 쓴다 */
export const DISCOVERY_STAGES: { id: import('./schemas.ts').DiscoveryStage; label: string; hint: string }[] = [
  { id: 'pick', label: '경험 고르기', hint: '어디서 언제 한 일인지' },
  { id: 'situation', label: '상황', hint: '왜 시작했고 무엇이 문제였는지' },
  { id: 'action', label: '한 일', hint: '내가 직접 한 일과 그렇게 한 이유' },
  { id: 'result', label: '결과', hint: '달라진 것과 숫자' },
  { id: 'deepen', label: '더 깊이', hint: '세운 기준, 함께한 사람, 버린 방법' },
];
