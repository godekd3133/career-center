import type { Experience, InterviewSession, Profile } from './types.ts';
import type { Goal, Quest } from './journey.ts';
import { activeGoals, postingSectionOf } from './journey.ts';
import { withJosa } from './jobs.ts';

/**
 * 회사별 경험 카드 배분: 목표가 둘 이상일 때 회사마다 어떤 경험을 앞세울지.
 * AI 없이 규칙으로만 나눈다. 재료는 이미 있는 계산을 그대로 쓴다.
 * 1. ② 나와 비교하기 결과(goal.roadmap.gaps). 공고 요건마다 이어 둔 카드와 공고 원문 문장
 * 2. 비교를 아직 안 한 목표는 공고 목록의 "○○ 경험을 살릴 수 있어요"(jobs.ts experienceFor)처럼
 *    카드의 기술이 공고 줄에 나오는지 보고, 그 줄이 자격요건이나 우대사항일 때만 쓴다
 * 3. 회사 알아보기에서 확인된 인재상(verified)이 카드의 강점이나 내용에 나오면 잇는다
 * 이유 문장은 늘 공고나 인재상에 실제로 적힌 말을 짚는다. 지어낸 문장은 만들지 않는다.
 */

export type SplitSource = 'required' | 'preferred' | 'trait' | 'posting';

export interface SplitLink {
  cardId: string;
  /** 공고나 인재상에 적힌 말 그대로 (길면 줄임) */
  quote: string;
  source: SplitSource;
  /** 나와 비교하기에서 풀어 쓴 "이 요건이 실제로 원하는 것". 없으면 빈 문자열 */
  meaning: string;
  /** 카드와 공고가 겹친 기술 (규칙으로 이은 경우) */
  skills: string[];
  score: number;
}

export interface SplitLead {
  goalId: string;
  company: string;
  role: string;
  /** 앞세울 카드. 이어지는 카드가 없으면 null */
  card: { id: string; title: string } | null;
  link: SplitLink | null;
  /** 이 회사에도 쓸 수 있는 다른 카드 (점수 순, 두 장까지) */
  others: { id: string; title: string }[];
  /** 나와 비교하기를 이미 했는지. 안 했으면 빈칸을 알 수 없다 */
  compared: boolean;
}

export interface SplitShared {
  cardId: string;
  title: string;
  /** 회사마다 이 카드에서 꺼낼 쪽 */
  angles: { goalId: string; company: string; link: SplitLink }[];
}

export interface SplitBlank {
  goalId: string;
  company: string;
  /** 요건 이름 (나와 비교하기의 target) */
  target: string;
  meaning: string;
  quote: string | null;
  required: boolean;
  /** 이 요건을 채우는 과제가 이미 제안됐거나 담겼으면 그 과제 */
  quest: { id: string; title: string; status: Quest['status'] } | null;
}

export interface StorySplit {
  leads: SplitLead[];
  shared: SplitShared[];
  /** 어느 회사에도 이어지지 않은 카드 */
  unused: { id: string; title: string }[];
  blanks: SplitBlank[];
}

const norm = (s: string) => s.replace(/[\s·•\-–—*()[\]"'“”‘’.,:;!?/]+/g, '').toLowerCase();

/** 공고 문장을 한 줄에 들어가게 줄인다 */
export function shortQuote(text: string, max = 60): string {
  const t = text.replace(/^[\s\-•·ㆍ∘◦▪*]+/, '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

const SOURCE_SCORE: Record<SplitSource, number> = { required: 3, preferred: 2, trait: 2, posting: 1 };

function cardText(c: Experience): string {
  return [c.title, c.situation, c.action, c.result, c.role ?? '', ...(c.traits ?? []), ...(c.skills ?? [])].join(' ');
}

/** 나와 비교하기 결과에서 나온 연결 */
function roadmapLinks(goal: Goal, cards: Experience[]): SplitLink[] {
  const ids = new Set(cards.map((c) => c.id));
  const out: SplitLink[] = [];
  for (const g of goal.roadmap?.gaps ?? []) {
    if (g.coverage === 'none') continue;
    const section = g.sourceQuote ? postingSectionOf(g.sourceQuote, goal.postingText) : null;
    const source: SplitSource = g.kind === 'trait' ? 'trait' : g.tier === 'required' ? 'required' : section === 'preferred' ? 'preferred' : 'posting';
    const quote = shortQuote(g.sourceQuote || g.target);
    for (const cardId of g.cardIds) {
      if (!ids.has(cardId)) continue;
      out.push({ cardId, quote, source, meaning: g.meaning ?? '', skills: [], score: SOURCE_SCORE[source] + (g.coverage === 'covered' ? 1 : 0) });
    }
  }
  return out;
}

/** 비교 전에도 쓰는 규칙 연결: 카드의 기술이 공고의 자격요건이나 우대사항 줄에 나오는지, 확인된 인재상이 카드에 나오는지 */
function ruleLinks(goal: Goal, cards: Experience[]): SplitLink[] {
  const out: SplitLink[] = [];
  const lines = goal.postingText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 6 && l.length <= 200);
  const sectionOf = new Map(lines.map((l) => [l, postingSectionOf(l, goal.postingText)]));
  for (const c of cards) {
    const skills = (c.skills ?? []).filter((k) => k.trim().length >= 2);
    let best: SplitLink | null = null;
    for (const line of lines) {
      const sec = sectionOf.get(line);
      if (sec === 'other') continue;
      const low = line.toLowerCase();
      const hits = skills.filter((k) => low.includes(k.trim().toLowerCase()));
      if (!hits.length) continue;
      const source: SplitSource = sec === 'required' ? 'required' : sec === 'preferred' ? 'preferred' : 'posting';
      const score = SOURCE_SCORE[source] + Math.min(hits.length, 3) * 0.5;
      if (!best || score > best.score) best = { cardId: c.id, quote: shortQuote(line), source, meaning: '', skills: hits, score };
    }
    if (best) out.push(best);
    const text = norm(cardText(c));
    for (const t of goal.research?.talentTraits ?? []) {
      if (!t.verified) continue;
      const key = norm(t.trait.replace(/[(（][^)）]*[)）]/g, ''));
      if (key.length < 2 || !text.includes(key)) continue;
      out.push({ cardId: c.id, quote: shortQuote(t.trait, 30), source: 'trait', meaning: t.description ?? '', skills: [], score: SOURCE_SCORE.trait });
    }
  }
  return out;
}

/** 목표 하나에서 카드마다 가장 센 연결 하나 */
export function goalLinks(goal: Goal, cards: Experience[]): Map<string, SplitLink> {
  const fromRoadmap = roadmapLinks(goal, cards);
  // 비교를 했으면 그 결과를 먼저 믿고, 비교에서 빠진 카드만 규칙으로 보탠다
  const linked = new Set(fromRoadmap.map((l) => l.cardId));
  const all = [...fromRoadmap, ...ruleLinks(goal, cards).filter((l) => !linked.has(l.cardId))];
  const best = new Map<string, SplitLink>();
  for (const l of all) {
    const prev = best.get(l.cardId);
    // 같은 카드가 여러 요건에 이어지면 점수를 조금 더한다
    if (!prev) best.set(l.cardId, { ...l });
    else best.set(l.cardId, l.score > prev.score ? { ...l, score: l.score + 0.5 } : { ...prev, score: prev.score + 0.5 });
  }
  return best;
}

/**
 * 회사별 배분. 회사마다 점수가 가장 높은 카드를 앞세우되, 다른 회사가 이미 앞세운 카드는 1점 깎아서
 * 비슷하면 회사마다 다른 경험을 보여 주게 한다. 이어지는 카드가 적은 회사부터 고른다.
 */
export function storySplit(goals: Goal[], cards: Experience[], quests: Quest[] = []): StorySplit {
  const live = activeGoals(goals);
  const links = new Map(live.map((g) => [g.id, goalLinks(g, cards)]));
  const title = (id: string) => cards.find((c) => c.id === id)?.title ?? '';
  const order = [...live].sort((a, b) => links.get(a.id)!.size - links.get(b.id)!.size);
  const used = new Map<string, number>();
  const picked = new Map<string, string>();
  for (const g of order) {
    const ranked = [...links.get(g.id)!.values()].sort((a, b) => b.score - (used.get(b.cardId) ?? 0) - (a.score - (used.get(a.cardId) ?? 0)) || a.cardId.localeCompare(b.cardId));
    const top = ranked[0];
    if (!top) continue;
    picked.set(g.id, top.cardId);
    used.set(top.cardId, (used.get(top.cardId) ?? 0) + 1);
  }
  const leads: SplitLead[] = live.map((g) => {
    const map = links.get(g.id)!;
    const id = picked.get(g.id);
    const others = [...map.values()]
      .filter((l) => l.cardId !== id)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map((l) => ({ id: l.cardId, title: title(l.cardId) }));
    return { goalId: g.id, company: g.company, role: g.role, card: id ? { id, title: title(id) } : null, link: id ? map.get(id)! : null, others, compared: !!g.roadmap };
  });
  const shared: SplitShared[] = [];
  const unused: { id: string; title: string }[] = [];
  for (const c of cards) {
    const angles = live.flatMap((g) => {
      const link = links.get(g.id)!.get(c.id);
      return link ? [{ goalId: g.id, company: g.company, link }] : [];
    });
    if (angles.length >= 2) shared.push({ cardId: c.id, title: c.title, angles });
    if (!angles.length) unused.push({ id: c.id, title: c.title });
  }
  const blanks: SplitBlank[] = live.flatMap((g) =>
    (g.roadmap?.gaps ?? [])
      .filter((x) => x.coverage === 'none' || x.cardIds.length === 0)
      .map((x) => {
        const q = quests.find((q) => q.goalId === g.id && q.target === x.target && q.status !== 'dropped');
        return {
          goalId: g.id,
          company: g.company,
          target: x.target,
          meaning: x.meaning ?? '',
          quote: x.sourceQuote ? shortQuote(x.sourceQuote) : null,
          required: x.tier === 'required',
          quest: q ? { id: q.id, title: q.title, status: q.status } : null,
        };
      })
      // 필수 요건부터
      .sort((a, b) => Number(b.required) - Number(a.required)),
  );
  return { leads, shared, unused, blanks };
}

/** 앞세울 경험 한 줄: "토스는 \"재고 정리\" 경험으로 가요" */
export function leadLine(company: string, cardTitle: string): string {
  return `${withJosa(company, '은', '는')} "${shortQuote(cardTitle, 24)}" 경험으로 가요`;
}

/** 이유 한 줄. 공고나 인재상에 적힌 말을 그대로 짚는다 */
export function linkReason(link: Pick<SplitLink, 'quote' | 'source'>): string {
  const q = `"${link.quote}"`;
  if (link.source === 'trait') return `인재상에 ${q}${josaAfter(link.quote, '이', '가')} 있어요`;
  if (link.source === 'required') return `자격요건에 ${q}라고 적혀 있어요`;
  if (link.source === 'preferred') return `우대사항에 ${q}라고 적혀 있어요`;
  return `공고에 ${q}라고 적혀 있어요`;
}

/** 같은 카드를 이 회사에서 꺼낼 쪽 한 줄 */
export function angleLine(link: SplitLink): string {
  if (link.meaning) return link.meaning;
  if (link.skills.length) return `${withJosa(link.skills.slice(0, 2).join(', '), '을', '를')} 쓴 부분을 앞에 꺼내요`;
  return linkReason(link);
}

function josaAfter(word: string, batchim: string, none: string): string {
  return withJosa(word, batchim, none).slice(word.trim().length);
}

/** 카드가 글에 나왔는지. 제목이 통째로 나오거나, 제목의 낱말이 절반 넘게(두 개 이상) 나오면 본다 */
export function mentionsCard(text: string, card: Pick<Experience, 'title'>): boolean {
  if (!text) return false;
  const hay = norm(text);
  const whole = norm(card.title);
  if (whole.length >= 4 && hay.includes(whole)) return true;
  const words = card.title
    .split(/\s+/)
    .map((w) => norm(w).replace(/(으로|에서|하기|을|를|이|가|은|는|의|에|로|와|과)$/, ''))
    .filter((w) => w.length >= 2);
  if (words.length < 2) return false;
  const hits = words.filter((w) => hay.includes(w)).length;
  return hits >= 2 && hits * 2 > words.length;
}

export interface CardUsage {
  /** 표준 이력서 초안에 넣었는지 */
  resume: boolean;
  /** 자소서나 이 회사에 맞추기에 쓴 회사 */
  letters: { goalId: string; company: string }[];
  /** 모의면접 답에서 이 경험을 말한 횟수 */
  answers: number;
  /** 실제 면접 복기에 나온 횟수 */
  debriefs: number;
}

/** 경험 카드 하나가 어디서 쓰였는지 */
export function cardUsage(card: Pick<Experience, 'id' | 'title'>, data: { profile: Pick<Profile, 'resumeDraft'>; goals: Goal[]; sessions: InterviewSession[] }): CardUsage {
  const resume = (data.profile.resumeDraft ?? []).some((r) => r.kind === 'experience' && r.sourceId === card.id);
  const t = norm(card.title);
  const letters = data.goals
    .filter((g) => {
      const facts = (g.formRewrite?.items ?? []).flatMap((i) => i.usedFacts);
      if (facts.some((f) => norm(f) === t || (t.length >= 4 && norm(f).includes(t)))) return true;
      if (g.fit?.chosen && norm(g.fit.chosen) === t) return true;
      return (g.tailored ?? []).some((l) => mentionsCard(l.text, card));
    })
    .map((g) => ({ goalId: g.id, company: g.company }));
  const answers = data.sessions.reduce((n, s) => n + s.answers.filter((a) => mentionsCard(a.transcript, card)).length, 0);
  const debriefs = data.goals.reduce(
    (n, g) => n + (g.debriefs ?? []).filter((d) => mentionsCard([d.note, d.told?.transcript ?? '', ...d.questions.map((q) => q.text)].join('\n'), card)).length,
    0,
  );
  return { resume, letters, answers, debriefs };
}
