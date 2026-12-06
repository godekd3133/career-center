import { DISCOVERY_INPUTS, DISCOVERY_STAGE_IDS, type DiscoveryTurn, type DiscoveryVisual } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';

/**
 * 대화로 경험 찾기의 응답 다듬기.
 * 카드를 만들지, 어느 카드를 고칠지, 보기를 여러 개 고를 수 있는지는 AI가 정하고,
 * 여기서는 사용자가 말하거나 서류에 적지 않은 숫자와 수상을 걸러 내고, 목록에 없는 카드 id와 링크를 비운다.
 */

export interface DiscoveryCardRef {
  id: string;
  title: string;
  org: string;
  period: string;
  situation: string;
  action: string;
  result: string;
  role: string;
  /** 이 대화에서 만든 카드면 true */
  thisChat: boolean;
}

export interface DiscoveryArgs {
  messages: { role: 'coach' | 'user'; text: string }[];
  profileDigest: string;
  existingTitles: string[];
  goalHint: string;
  /** 이력서, 포트폴리오, 예전 자소서 원문 */
  sources: string;
  /** 지원자의 경험 카드 (이 대화에서 만든 카드 포함) */
  cards: DiscoveryCardRef[];
}

// "세 시간", "두 달"처럼 한글로 말한 수도 숫자로 본다
const KO_NUM: Record<string, string> = { 한: '1', 두: '2', 세: '3', 네: '4', 다섯: '5', 여섯: '6', 일곱: '7', 여덟: '8', 아홉: '9', 열: '10', 스무: '20' };
const UNIT = '시간|명|번|개|달|주|일|배|분|곳|권|살|차례|가지|건|회|팀|년|개월|시|사람';
const KO_NUM_RE = new RegExp(`(스무|다섯|여섯|일곱|여덟|아홉|한|두|세|네|열)\\s?(${UNIT})`, 'g');
export function withDigits(s: string): string {
  return s.replace(KO_NUM_RE, (_m, n: string, u: string) => `${KO_NUM[n]}${u}`);
}

/** 사용자가 한 말과 서류. 카드에 든 숫자는 여기 있어야 한다 */
export function discoverySource(a: DiscoveryArgs): string {
  const said = a.messages.filter((m) => m.role === 'user').map((m) => m.text);
  const cards = a.cards.map((c) => [c.title, c.org, c.period, c.situation, c.action, c.result, c.role].join(' '));
  const all = [...said, a.sources, a.profileDigest, ...cards].join('\n');
  return `${all}\n${withDigits(all)}`;
}

const sentences = (s: string) => (s.match(/[^.!?。\n]+[.!?。]*/g) ?? []).map((x) => x.trim()).filter(Boolean);

function keepSupported(field: string, source: string, dropped: string[]): string {
  return sentences(field)
    .filter((s) => {
      const bad = unsupportedClaims(s, source);
      dropped.push(...bad);
      return !bad.length;
    })
    .join(' ');
}

const NO_VISUAL: DiscoveryVisual = { kind: 'none', title: '', steps: [], compare: { label: '', before: '', after: '' }, items: [], points: [], people: [], draft: { situation: '', action: '', result: '' }, parts: [], picked: { what: '', why: '' }, dropped: [] };

/**
 * 대화 속 그림 다듬기. 지원자가 말하거나 서류에 적지 않은 숫자가 든 칸은 빼고, 남은 게 모자라면 그리지 않는다.
 * - flow: 2~6칸, compare: 전과 후 값이 둘 다 있고 숫자가 들어 있어야, timeline: 2~8개
 */
export function cleanVisual(v: DiscoveryVisual | undefined, source: string): DiscoveryVisual {
  if (!v || v.kind === 'none') return NO_VISUAL;
  const ok = (x: string) => !!x && !unsupportedClaims(x, source).length;
  const short = (x: string | undefined, n: number) => (x ?? '').trim().slice(0, n);
  const title = short(v.title, 30);
  if (v.kind === 'flow') {
    const steps = (v.steps ?? []).map((x) => short(x, 30)).filter(ok).slice(0, 6);
    return steps.length >= 2 ? { ...NO_VISUAL, kind: 'flow', title, steps } : NO_VISUAL;
  }
  if (v.kind === 'compare') {
    const c = { label: short(v.compare?.label, 30), before: short(v.compare?.before, 20), after: short(v.compare?.after, 20) };
    const hasNum = (x: string) => /\d/.test(withDigits(x));
    return c.before && c.after && hasNum(c.before) && hasNum(c.after) && ok(`${c.before} ${c.after}`) && (!c.label || ok(c.label)) ? { ...NO_VISUAL, kind: 'compare', title, compare: c } : NO_VISUAL;
  }
  if (v.kind === 'timeline') {
    const items = (v.items ?? [])
      .map((x) => ({ when: short(x.when, 20), what: short(x.what, 30) }))
      .filter((x) => ok(x.what) && (!x.when || ok(x.when)))
      .slice(0, 8);
    return items.length >= 2 ? { ...NO_VISUAL, kind: 'timeline', title, items } : NO_VISUAL;
  }
  if (v.kind === 'points') {
    const points = (v.points ?? []).map((x) => short(x, 30)).filter(ok).slice(0, 4);
    return points.length >= 1 ? { ...NO_VISUAL, kind: 'points', title, points } : NO_VISUAL;
  }
  if (v.kind === 'people') {
    const people = (v.people ?? [])
      .map((x) => ({ who: short(x.who, 20), did: short(x.did, 30) }))
      .filter((x) => x.who && ok(x.who) && ok(x.did))
      .slice(0, 5);
    return people.length >= 2 ? { ...NO_VISUAL, kind: 'people', title, people } : NO_VISUAL;
  }
  if (v.kind === 'draft') {
    const keep = (x: string | undefined) => {
      const t = short(x, 120);
      return t && ok(t) ? t : '';
    };
    const draft = { situation: keep(v.draft?.situation), action: keep(v.draft?.action), result: keep(v.draft?.result) };
    return draft.situation || draft.action || draft.result ? { ...NO_VISUAL, kind: 'draft', title, draft } : NO_VISUAL;
  }
  if (v.kind === 'share') {
    // 비율은 지원자가 말한 숫자만. 하나라도 지어낸 값이 있으면 그리지 않는다
    const parts = (v.parts ?? []).map((x) => ({ label: short(x.label, 20), pct: short(x.pct, 12) })).slice(0, 4);
    const good = parts.every((x) => x.label && /\d/.test(withDigits(x.pct)) && ok(x.pct) && ok(x.label));
    return parts.length >= 2 && good ? { ...NO_VISUAL, kind: 'share', title, parts } : NO_VISUAL;
  }
  if (v.kind === 'tradeoff') {
    const why = (x: string | undefined) => {
      const t = short(x, 60);
      return t && ok(t) ? t : '';
    };
    const picked = { what: short(v.picked?.what, 30), why: why(v.picked?.why) };
    const dropped = (v.dropped ?? []).map((x) => ({ what: short(x.what, 30), why: why(x.why) })).filter((x) => ok(x.what)).slice(0, 3);
    return ok(picked.what) && dropped.length ? { ...NO_VISUAL, kind: 'tradeoff', title, picked, dropped } : NO_VISUAL;
  }
  return NO_VISUAL;
}

/**
 * 답하는 방법 다듬기. 보기가 모자라거나 순서를 정할 일에 지원자가 말하지 않은 숫자가 있으면 글로 답하게 돌린다
 * - choice: 보기 2~5개, order: 3~6개(지원자가 말한 것만), scale: 양 끝 말이 둘 다 있어야
 */
export function cleanInput(t: Pick<DiscoveryTurn, 'input' | 'inputLabel' | 'options' | 'scale'>, source: string): Pick<DiscoveryTurn, 'input' | 'inputLabel' | 'options' | 'scale'> {
  const text = { input: 'text' as const, inputLabel: '', options: [], scale: { low: '', high: '' } };
  const input = DISCOVERY_INPUTS.includes(t.input) ? t.input : 'text';
  if (input === 'text') return text;
  const inputLabel = (t.inputLabel ?? '').trim().slice(0, 30);
  const seen = new Set<string>();
  const options = (t.options ?? []).map((x) => x.trim().slice(0, 40)).filter((x) => x && !seen.has(x) && seen.add(x));
  if (input === 'choice') return options.length >= 2 ? { ...text, input, inputLabel, options: options.slice(0, 5) } : text;
  if (input === 'order') {
    const real = options.filter((x) => !unsupportedClaims(x, source).length).slice(0, 6);
    return real.length >= 3 ? { ...text, input, inputLabel, options: real } : text;
  }
  if (input === 'scale') {
    const scale = { low: (t.scale?.low ?? '').trim().slice(0, 16), high: (t.scale?.high ?? '').trim().slice(0, 16) };
    return scale.low && scale.high ? { ...text, input, inputLabel, scale } : text;
  }
  return { ...text, input, inputLabel };
}

const URL_RE = /https?:\/\/[^\s)\]"'<>]+/g;

export function cleanDiscoveryTurn(turn: DiscoveryTurn, a: DiscoveryArgs): DiscoveryTurn & { dropped: string[] } {
  const t = unescapeDeep(turn);
  const source = discoverySource(a);
  const ids = new Set(a.cards.map((c) => c.id));
  const links = new Set([...a.messages.filter((m) => m.role === 'user').map((m) => m.text), a.sources].join('\n').match(URL_RE) ?? []);
  const dropped: string[] = [];
  const used = new Set<string>();
  const cards = (t.cards ?? [])
    .map((c, at) => {
      const keep = (s: string) => keepSupported(s ?? '', source, dropped);
      // 짧은 칸(이름, 기간, 장소, 역할)은 자료에 없는 숫자가 있으면 칸을 비운다
      const short = (s: string) => {
        const v = (s ?? '').trim();
        const bad = unsupportedClaims(v, source);
        dropped.push(...bad);
        return bad.length ? '' : v;
      };
      const updates = ids.has((c.updates ?? '').trim()) ? c.updates.trim() : '';
      const link = (c.link ?? '').trim();
      return {
        ...c,
        title: short(c.title) || (c.title ?? '').replace(/\d[\d,.]*\s*\S*/g, '').trim(),
        org: short(c.org),
        period: short(c.period),
        role: short(c.role ?? ''),
        situation: keep(c.situation),
        action: keep(c.action),
        result: keep(c.result),
        skills: (c.skills ?? []).map((s) => s.trim()).filter(Boolean),
        traits: (c.traits ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 3),
        link: links.has(link) ? link : '',
        updates,
        at,
      };
    })
    // 새 카드는 상황과 한 일이 남아야 한다. 고치는 카드는 남은 칸만 합친다
    .filter((c) => c.title && (c.updates || (c.situation && c.action)))
    // 같은 카드를 한 턴에 두 번 고치지 않는다
    .filter((c) => !c.updates || (!used.has(c.updates) && used.add(c.updates)));
  // leads가 이번 턴의 새 카드를 가리키면(new0, new1) 다듬은 뒤의 순서로 다시 적는다
  const renumber = new Map(cards.filter((c) => !c.updates).map((c, k) => [`new${c.at}`, `new${k}`]));
  const seen = new Set<string>();
  const suggestions = (t.suggestions ?? []).map((s) => s.trim()).filter((s) => s && !seen.has(s) && seen.add(s)).slice(0, 4);
  const leads = (t.leads ?? [])
    .map((l) => {
      const id = (l.cardId ?? '').trim();
      return { title: (l.title ?? '').trim(), cardId: ids.has(id) ? id : (renumber.get(id) ?? '') };
    })
    .filter((l) => l.title)
    .slice(0, 8);
  const stage = DISCOVERY_STAGE_IDS.includes(t.stage) ? t.stage : 'pick';
  const topic = (t.topic ?? '').trim().slice(0, 40);
  const visual = cleanVisual(t.visual, source);
  const { input, inputLabel, options, scale } = cleanInput(t, source);
  return { reply: t.reply, stage, topic, visual, input, inputLabel, options, scale, cards: cards.map(({ at: _at, ...c }) => c), suggestions, multi: t.multi ?? true, leads, dropped: [...new Set(dropped)] };
}
