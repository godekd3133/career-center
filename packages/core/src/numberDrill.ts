import { z } from 'zod';
import type { Experience, Profile } from './types.ts';
import { hasFigure, splitSentences } from './resume.ts';

/**
 * 성과 숫자 털기: 이력서나 경험 카드의 숫자 한 줄("담당 채널 매출 전년 대비 12% 성장")이나 숫자 없이 크게 말한 줄("반품률 개선")을 골라,
 * 면접관처럼 줄 하나에 2~4번 파고든다. "시장 대비는요?"부터 물으면 막히니까, 쉬운 것(어떤 품목, 그해 상황, 본인 파트 몫)부터 물어
 * 장면을 떠올리게 하고 숫자(시장 대비, 전년 값)는 마지막에 묻는다.
 * - 회사 자료나 엑셀은 받지 않는다. 사용자가 말로 답한 숫자만 쓴다
 * - 답하지 못한 숫자는 "회사에서 확인할 숫자"로 이 기기에만 남겨, 나중에 숫자만 채운다
 * - 여기에는 줄 고르기, 질문 순서, 확인할 숫자 목록, 카드와 이력서에 넣기 같은 순수한 일만 둔다. 질문 자체는 AI가 만든다
 */

/** 무엇을 파고드는지: 그때 장면(숫자 없이), 이전 값, 시장 대비, 팀 평균 대비, 내 몫, 목표, 어디서 확인되는지, 규모 */
export const NumberAngle = z.enum(['scene', 'baseline', 'market', 'team', 'myPart', 'target', 'source', 'scale']);
export type NumberAngle = z.infer<typeof NumberAngle>;

export const NUMBER_ANGLE_LABEL: Record<NumberAngle, string> = {
  scene: '그때 장면',
  baseline: '전과 비교',
  market: '시장과 비교',
  team: '팀 평균과 비교',
  myPart: '내가 한 몫',
  target: '목표',
  source: '어디서 확인돼요',
  scale: '규모',
};

/** 다음 꼬리질문 하나 (AI 응답) */
export const NumberDrillNext = z.object({
  question: z.string().nullable().describe('면접관이 이어서 물을 질문 한 문장. 더 물을 게 없으면 null'),
  angle: NumberAngle.catch('myPart').describe('scene 그때 장면(어떤 품목, 그해 상황), baseline 전과 비교, market 시장 대비, team 팀 평균 대비, myPart 내 몫, target 목표와 그 이유, source 어디서 확인되는 숫자, scale 절대 규모'),
  need: z.string().catch('').describe('이 질문으로 받으려는 숫자의 이름, 15자 안팎 (예: "작년 담당 채널 매출", "같은 기간 시장 성장률")'),
});
export type NumberDrillNext = z.infer<typeof NumberDrillNext>;

/** 답을 모아 다시 쓴 줄 (AI 응답) */
export const NumberDrillWrap = z.object({
  sentence: z.string().describe('지원자가 말한 숫자와 사실만으로 다시 쓴 이력서 한 줄. 모르는 숫자는 넣지 않는다'),
  template: z.string().catch('').describe('모른다고 한 숫자 자리를 {숫자 이름}으로 비워 둔 한 줄. 모르는 숫자가 없으면 빈 문자열'),
  sayUnsure: z.string().catch('').describe('확인 못 한 숫자를 면접에서 거짓말 없이 말하는 법 한두 문장. 범위로 말해도 되는지, 어디서 본 숫자인지 붙이는 말, 빼야 하는지. 확인 못 한 숫자가 없으면 빈 문자열'),
});
export type NumberDrillWrap = z.infer<typeof NumberDrillWrap>;

/** 한 번 묻고 답한 기록 */
export interface NumberTurn {
  angle: NumberAngle;
  need: string;
  question: string;
  answer: string;
  /** "몰라요", "확인해 봐야 해요"처럼 답하지 못했다 */
  unknown: boolean;
}

/** 줄 하나에 묻는 꼬리질문 수. 장면 질문 하나가 앞에 붙어 많으면 네 번 */
export const MIN_PROBES = 2;
export const MAX_PROBES = 4;

/** 파고들 줄이 어디서 왔는지 */
export type LineSource = { kind: 'card'; cardId: string; field: 'title' | 'situation' | 'action' | 'result' } | { kind: 'resume' };

export interface FigureLine {
  id: string;
  text: string;
  source: LineSource;
  /** 숫자가 있는 줄인지 (없으면 크게 말한 줄) */
  hasNumber: boolean;
  /** 어느 경험인지 (경험 카드 제목, 소속) */
  context: string;
}

// 날짜와 기간은 성과 숫자가 아니다: 2023.03, 2024년 3월, 2023~2024, 3개월간
const DATE = /\d{4}\s*[.\-/년]\s*\d{1,2}\s*월?|\d{4}\s*년|\d{4}\s*[~-]\s*\d{2,4}|\d{1,2}\s*월|\d+\s*(개월|년)\s*(간|동안|차)?/g;
const WORD_NUMBER = /(두|세|네|다섯)\s*배|절반|배\s*이상/;
// 숫자 없이 성과를 크게 말한 낱말
const BIG_CLAIM = /개선|성장|증가|감소|줄였|줄임|줄여|늘렸|늘림|늘려|높였|높임|낮췄|낮춤|확대|달성|향상|절감|단축|끌어올|개척|입점|유치|확보|최초|1위|최고|흑자|회복|상승|하락\s*방어/;

/** 날짜와 기간을 빼고도 성과 숫자가 남는지 (숫자 모양은 이력서 만들기와 같은 resume.ts hasFigure) */
export function hasResultNumber(text: string): boolean {
  const rest = text.replace(DATE, ' ');
  return hasFigure(rest) || WORD_NUMBER.test(rest);
}

/** 숫자는 없는데 성과를 크게 말했는지 ("반품률 개선") */
export function isBigClaim(text: string): boolean {
  return !hasResultNumber(text) && BIG_CLAIM.test(text);
}

const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’·()\[\]-]/g, '');
const NUMBERED = /^\s*(\d{1,2}[.)]|[①-⑳])\s*/;

/** 문단을 줄로 나눈다. 글머리표는 떼고, 너무 짧거나 긴 줄은 버린다 */
function splitLines(text: string): string[] {
  return splitSentences(text ?? '')
    .map((s) => s.replace(NUMBERED, '').trim())
    .filter((s) => s.length >= 6 && s.length <= 160);
}

/**
 * 파고들 만한 줄을 고른다. 경험 카드(결과, 한 일, 제목)와 이력서 원문에서 숫자가 있는 줄을 먼저, 그다음 숫자 없이 크게 말한 줄.
 * 같은 말은 한 번만, 많아야 limit개
 */
export function figureLines(profile: Pick<Profile, 'experiences' | 'resumeText'>, limit = 12): FigureLine[] {
  const out: FigureLine[] = [];
  const seen = new Set<string>();
  const push = (text: string, source: LineSource, context: string, id: string) => {
    const number = hasResultNumber(text);
    if (!number && !isBigClaim(text)) return;
    const key = squash(text);
    if (key.length < 4 || seen.has(key)) return;
    seen.add(key);
    out.push({ id, text, source, hasNumber: number, context });
  };
  for (const c of profile.experiences ?? []) {
    const context = [c.title, c.org].filter((s) => s?.trim()).join(', ');
    for (const field of ['result', 'action', 'title'] as const) {
      splitLines(c[field]).forEach((text, i) => push(text, { kind: 'card', cardId: c.id, field }, field === 'title' ? c.org : context, `card:${c.id}:${field}:${i}`));
    }
  }
  splitLines(profile.resumeText ?? '').forEach((text, i) => push(text, { kind: 'resume' }, '이력서', `resume:${i}`));
  return [...out.filter((l) => l.hasNumber), ...out.filter((l) => !l.hasNumber)].slice(0, limit);
}

/** 경험 카드에 파고들 숫자가 있는지 (경험 카드 화면의 "이 숫자 파고들기") */
export function cardHasFigure(card: Experience): boolean {
  return figureLines({ experiences: [card], resumeText: '' }).some((l) => l.hasNumber);
}

/**
 * 줄 종류마다 파고드는 순서. 쉬운 것부터 묻고 숫자는 마지막에 둔다.
 * 그때 장면(어떤 품목, 그해 상황) → 내 파트 몫 → 그다음 숫자. 시장 대비처럼 바로 막히는 숫자는 뒤로
 */
export function angleOrder(hasNumber: boolean): NumberAngle[] {
  return hasNumber ? ['scene', 'myPart', 'source', 'market', 'baseline', 'target', 'team'] : ['scene', 'myPart', 'scale', 'baseline', 'source', 'target', 'team'];
}

/** 숫자를 받으려는 각도인지 (장면과 내 몫은 숫자 없이도 답할 수 있다) */
export const asksNumber = (angle: NumberAngle) => angle !== 'scene' && angle !== 'myPart';

/** 아직 묻지 않은 다음 각도 */
export function nextAngle(hasNumber: boolean, turns: Pick<NumberTurn, 'angle'>[]): NumberAngle {
  const asked = new Set(turns.map((t) => t.angle));
  return angleOrder(hasNumber).find((a) => !asked.has(a)) ?? 'myPart';
}

/** AI 질문을 쓸 수 없을 때 묻는 기본 질문 */
export function fallbackNumberQuestion(angle: NumberAngle): { question: string; need: string } {
  switch (angle) {
    case 'scene':
      return { question: '그게 어떤 품목이었고, 그해 상황은 어땠어요?', need: '그때 품목과 상황' };
    case 'baseline':
      return { question: '그 전 해에는 얼마였어요? 대충이라도 괜찮아요.', need: '전년 수치' };
    case 'market':
      return { question: '같은 기간에 시장이나 카테고리 전체는 얼마나 컸어요?', need: '같은 기간 시장 성장률' };
    case 'team':
      return { question: '같은 팀 다른 담당자들은 평균 얼마였어요?', need: '팀 평균' };
    case 'myPart':
      return { question: '그중에 본인이 직접 해서 생긴 건 어디까지예요?', need: '내가 만든 몫' };
    case 'target':
      return { question: '처음 목표는 얼마였고, 왜 그 숫자로 잡았어요?', need: '처음 목표' };
    case 'source':
      return { question: '그 숫자는 어디서 확인되는 숫자예요?', need: '숫자가 나온 곳' };
    case 'scale':
      return { question: '그게 숫자로는 얼마나 됐어요? 대충이라도 괜찮아요.', need: '바뀐 정도' };
  }
}

// "몰라요", "기억이 안 나요", "확인해 봐야 해요"
const UNKNOWN = /모르(겠|는|고|죠)|몰라|기억(이|은)?\s*(안|잘\s*안|없)|확인(해|이)?\s*(봐야|필요|못)|정확(히|하게)?\s*(는|은)?\s*(모르|몰|기억)|잘\s*모르|패스|넘어갈게/;

/** 답하지 못한 답인지. 숫자를 말했으면 "정확히는 모르지만 8% 정도"도 답한 것으로 본다 */
export function isUnknownAnswer(answer: string): boolean {
  const a = answer.trim();
  if (!a) return true;
  if (hasResultNumber(a)) return false;
  return UNKNOWN.test(a);
}

/** 더 물을지. 줄 하나에 MAX_PROBES번까지, 두 번 내리 모른다고 하면 멈춘다 */
export function drillDone(turns: NumberTurn[]): boolean {
  if (turns.length >= MAX_PROBES) return true;
  return turns.length >= MIN_PROBES && turns.slice(-2).every((t) => t.unknown);
}

/** 확인 못 한 숫자를 면접에서 말하는 법. AI가 이번 답에 맞춰 쓰지 못했을 때 보여 준다 */
export const UNSURE_NUMBER_TIP = '확인 못 한 숫자는 "약 10억 원대"처럼 범위로 말해도 돼요. 대신 "제 기억으로는", "당시 팀 보고에서 본 숫자로는"처럼 어디서 본 숫자인지 붙이세요. 범위조차 자신 없으면 숫자는 빼고 무엇이 달라졌는지만 말하는 게 나아요.';

// ───────── 회사에서 확인할 숫자 (이 기기에만) ─────────

export interface NumberCheck {
  id: string;
  /** 파고든 줄 */
  line: string;
  /** 확인할 숫자 이름 (예: "같은 기간 시장 성장률") */
  need: string;
  /** 그때 받은 질문 */
  question: string;
  /** 나중에 채운 숫자. 비었으면 아직 확인 중 */
  value: string;
  /** 숫자 자리를 비워 둔 문장. 채우면 완성된다 */
  template?: string;
  source?: LineSource;
  createdAt: string;
  filledAt?: string;
}

const checkKey = (line: string, need: string) => `${squash(line)}|${squash(need)}`;

/** 이번에 답하지 못한 숫자를 목록에 더한다. 같은 줄의 같은 숫자는 한 번만 (template은 새 것으로) */
export function addNumberChecks(list: NumberCheck[], args: { line: string; turns: NumberTurn[]; template?: string; source?: LineSource; now: string; makeId: () => string }): NumberCheck[] {
  const next = [...list];
  // 장면 질문은 숫자가 아니라 확인할 목록에 남기지 않는다
  for (const t of args.turns.filter((x) => x.unknown && x.need.trim() && x.angle !== 'scene')) {
    const key = checkKey(args.line, t.need);
    const at = next.findIndex((c) => checkKey(c.line, c.need) === key);
    const item: NumberCheck = { id: at >= 0 ? next[at].id : args.makeId(), line: args.line, need: t.need.trim(), question: t.question, value: at >= 0 ? next[at].value : '', template: args.template || undefined, source: args.source, createdAt: at >= 0 ? next[at].createdAt : args.now };
    if (at >= 0) next[at] = item;
    else next.push(item);
  }
  return next;
}

/** 확인한 숫자를 채운다. 빈 값이면 다시 확인 중으로 */
export function fillNumberCheck(list: NumberCheck[], id: string, value: string, now: string): NumberCheck[] {
  const v = value.trim().slice(0, 60);
  return list.map((c) => (c.id === id ? { ...c, value: v, filledAt: v ? now : undefined } : c));
}

export const openNumberChecks = (list: NumberCheck[]) => list.filter((c) => !c.value.trim());

const SLOT = /\{([^{}]{1,40})\}/g;

/** 문장에 비워 둔 숫자 이름들 */
export function templateNeeds(template: string): string[] {
  return [...new Set([...(template ?? '').matchAll(SLOT)].map((m) => m[1].trim()))];
}

/** 비워 둔 자리를 채운다. 아직 못 채운 자리가 있으면 null */
export function fillTemplate(template: string, values: Record<string, string>): string | null {
  const byKey = new Map(Object.entries(values).map(([k, v]) => [squash(k), v.trim()]));
  let missing = false;
  const out = template.replace(SLOT, (_, name: string) => {
    const v = byKey.get(squash(name));
    if (!v) missing = true;
    return v ?? '';
  });
  return missing ? null : out.replace(/\s{2,}/g, ' ').trim();
}

/** 같은 줄에서 채운 숫자를 모아 문장을 완성한다 (모두 채웠을 때만) */
export function completedLine(list: NumberCheck[], line: string): string | null {
  const same = list.filter((c) => squash(c.line) === squash(line));
  const template = same.find((c) => c.template)?.template;
  if (!template) return null;
  return fillTemplate(template, Object.fromEntries(same.map((c) => [c.need, c.value])));
}

// ───────── 다시 쓴 줄을 카드나 이력서에 넣기 (사용자가 고른 뒤에만) ─────────

/**
 * 다시 쓴 줄을 원래 자리에 넣는다. 원래 줄이 그대로 있으면 바꾸고, 없으면(그새 고쳤으면) 카드 결과 끝에 붙인다.
 * 이력서 원문에서 원래 줄을 찾지 못하면 바꾸지 않는다
 */
export function applyLine(profile: Profile, source: LineSource, oldText: string, newText: string, now: string): Profile {
  const text = newText.trim();
  if (!text) return profile;
  if (source.kind === 'resume') {
    if (!profile.resumeText.includes(oldText)) return profile;
    return { ...profile, resumeText: profile.resumeText.replace(oldText, text), updatedAt: now };
  }
  const experiences = profile.experiences.map((c) => {
    if (c.id !== source.cardId) return c;
    const field = c[source.field] ?? '';
    // 제목은 짧게 두고, 다시 쓴 문장은 결과에 붙인다
    if (source.field !== 'title' && field.includes(oldText)) return { ...c, [source.field]: field.replace(oldText, text) };
    return { ...c, result: c.result.trim() ? `${c.result.trim()} ${text}` : text };
  });
  return { ...profile, experiences, updatedAt: now };
}
