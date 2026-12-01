import { citedDoc, docAnchors, relatedDocLines } from './docAnchor.ts';
import { containsLoose, foldForMatch, normalizeNumbers, numberValues } from './numberNorm.ts';
import { CUT_MAX, probeKeywords, cleanBusinessFacts, cleanCompanySummary, cleanProducts, cleanRecentNews, cleanYear, fitToLimit, hasRealSource, isUserPastQuestion, matchPastQuestion, pastQuestionNote, quoteInPosting, type FormQuestionInput, type FormQuestions, type FormRewriteDraft, type AnswerFeedback, type ContentRubric, type RubricKind, type CompanyInsight, type InterviewQuestion, type RoadmapPlan, type SessionSummary } from '@cc/core';

/**
 * AI 응답을 사용자에게 보이기 전에 다듬는다.
 * - 모든 글에서 이스케이프된 따옴표(\") 같은 찌꺼기를 지운다
 * - "어색한 표현 고치기"는 답변에 실제로 있는 말만, 서류와 다른 곳으로 이미 짚은 말은 빼고 남긴다
 */

/** 문자열 안의 \" \n 같은 이스케이프가 그대로 보이지 않게 */
export function unescapeDeep<T>(v: T): T {
  if (typeof v === 'string') return v.replace(/\\(["'])/g, '$1').replace(/\\n/g, '\n') as T;
  if (Array.isArray(v)) return v.map(unescapeDeep) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unescapeDeep(x)])) as T;
  return v;
}

// 영어 답변의 인용은 대소문자를 가리지 않는다
const squash = (s: string) => s.toLowerCase().replace(/[\s.,!?…~"'“”‘’]/g, '');

/** 짧은 구절이 긴 글에 들어 있는지 (띄어쓰기와 문장부호는 무시) */
function contains(text: string, part: string): boolean {
  const p = squash(part);
  return p.length >= 2 && squash(text).includes(p);
}

// 실제로 한 말을 짚지 않고 태도만 말하는 막연한 조언. 이것만 있는 항목은 보여 주지 않는다
const VAGUE = /자신감\s*(있게|을\s*가지)|구체적으로\s*(말|설명|답|해)|명확하게\s*(말|전달|답)|논리적으로\s*(말|답)|열정을\s*(보여|드러)|진정성\s*있게|더\s*노력/;
// 따옴표로 답변 속 말을 짚었는지
const QUOTED = /["“”'‘’「」]/;

/** 막연한 조언만 있는 항목인지 (답변 속 말을 따옴표로 짚었으면 막연하지 않다) */
export function isVagueAdvice(line: string): boolean {
  return VAGUE.test(line) && !QUOTED.test(line);
}

/** 막연한 조언을 뺀다. 다 빠지면 원래대로 둔다 (아무것도 안 보이는 것보다 낫다) */
function dropVague(lines: string[]): string[] {
  const kept = lines.filter((l) => !isVagueAdvice(l));
  return kept.length ? kept : lines;
}

/**
 * 자를 곳을 확인한다. 권장 시간을 넘긴 답(over)일 때만 남기고,
 * 인용이 답에 실제로 있는 말인 것만, 너무 짧거나 답 대부분을 덮는 인용은 빼고, 같은 곳은 한 번만, 많아야 CUT_MAX개
 */
export function cleanCuts(cut: AnswerFeedback['cut'], transcript: string, over: boolean): NonNullable<AnswerFeedback['cut']> {
  if (!over || !Array.isArray(cut)) return [];
  const total = squash(transcript).length;
  const seen: string[] = [];
  const out: NonNullable<AnswerFeedback['cut']> = [];
  for (const c of cut) {
    const quote = stripQuote(c?.quote ?? '');
    const key = squash(quote);
    if (key.length < 6 || !contains(transcript, quote)) continue; // 답에 없는 말은 자르라고 하지 않는다
    if (key.length > total * 0.6) continue; // 답 대부분을 자르라는 건 자를 곳이 아니다
    if (seen.some((k) => k.includes(key) || key.includes(k))) continue;
    seen.push(key);
    const why = (c?.why ?? '').trim();
    out.push({ quote, why: isVagueAdvice(why) ? '' : why });
    if (out.length >= CUT_MAX) break;
  }
  return out;
}

/** 가운뎃점으로 묶은 말을 쉼표로 푼다 ("팔로워·쿠폰 수" → "팔로워, 쿠폰 수"). 화면 문구에 가운뎃점을 쓰지 않는다 (ui-copy-style) */
export const noDot = <T>(s: T): T => (typeof s === 'string' ? (s.replace(/\s*·\s*/g, ', ') as T) : s);

/**
 * 평가에서 화면에 보이는 설명 글의 가운뎃점을 푼다. 답에서 그대로 옮긴 인용(original, answerSays, cut)은 건드리지 않는다.
 * 예전 응답과 테스트에는 빠진 칸이 있어 있는 칸만 고친다
 */
function feedbackNoDot(f: AnswerFeedback): AnswerFeedback {
  const each = <T>(xs: T[] | undefined, fn: (x: T) => T) => (Array.isArray(xs) ? xs.map(fn) : xs);
  const note = f.interviewerNote;
  return {
    ...f,
    summary: noDot(f.summary),
    structure: f.structure && { ...f.structure, comment: noDot(f.structure.comment) },
    traitFit: each(f.traitFit, (t) => ({ ...t, comment: noDot(t.comment) }))!,
    awkwardExpressions: each(f.awkwardExpressions, (a) => ({ ...a, reason: noDot(a.reason) }))!,
    consistencyIssues: each(f.consistencyIssues, (c) => ({ ...c, risk: noDot(c.risk) }))!,
    spokenStyle: f.spokenStyle && { ...f.spokenStyle, comment: noDot(f.spokenStyle.comment) },
    strengths: each(f.strengths, noDot)!,
    improvements: each(f.improvements, noDot)!,
    interviewerNote: note && { impression: noDot(note.impression), liked: noDot(note.liked), concern: noDot(note.concern) },
    followUpQuestion: noDot(f.followUpQuestion),
  };
}

// ───────── 내용 채점표 ─────────

/**
 * 질문 종류마다 채점표 항목이 뜻하는 것과 무게 (합 100). 칸 이름(answered, myPart ...)은 저장값 호환을 위해 그대로 두고 뜻만 바꾼다.
 * 무게가 0인 칸은 그 질문에서 따지지 않는다. 자기소개나 마지막 한마디에 "내 몫", "결과"가 없다고 깎지 않게
 */
export type { RubricKind };

export const RUBRIC: Record<RubricKind, { label: string; items: Partial<Record<keyof ContentRubric, { weight: number; means: string }>> }> = {
  star: {
    label: '경험 질문',
    items: {
      answered: { weight: 30, means: '질문이 물은 것에 첫머리에서 바로 답했는지 (질문을 피했으면 0)' },
      myPart: { weight: 25, means: '내가 직접 한 일이 팀 일과 섞이지 않고 분명한지' },
      result: { weight: 20, means: '결과와 무엇이 달라졌는지가 숫자나 장면으로 있는지 ("많이 늘었다"처럼 흐리면 1)' },
      reasoning: { weight: 15, means: '무엇을 보고 왜 그렇게 판단했는지가 있는지' },
      order: { weight: 10, means: '결론이 앞에 오고 흐름을 따라가기 쉬운지' },
    },
  },
  // 임원면접 사업 질문, PT 주제처럼 지원자 경험 밖의 상황을 주고 어떻게 판단할지 묻는 질문. "내 몫", "결과 숫자"를 따지지 않는다
  situation: {
    label: '상황 판단 질문',
    items: {
      answered: { weight: 20, means: '첫머리에서 무엇을 하겠다는 결론을 먼저 말했는지 (끝까지 결론이 없으면 0)' },
      reasoning: { weight: 25, means: '무엇을 보고 판단하는지 판단 기준을 밝혔는지 (기준 없이 "상황에 따라"로 넘어가면 1)' },
      myPart: { weight: 20, means: '여러 일 가운데 무엇을 먼저 할지 우선순위와 그 이유가 있는지' },
      result: { weight: 20, means: '예상되는 위험이나 반대 의견을 짚고 대안을 내놓았는지' },
      order: { weight: 15, means: '이 회사의 사업, 제품, 공고의 업무 같은 실제 사실과 이어서 말했는지. 어느 회사에나 할 말이면 1' },
    },
  },
  intro: {
    label: '1분 자기소개',
    items: {
      answered: { weight: 30, means: '첫 문장에서 나를 한 줄로 말하며 시작했는지 (이름과 학교만 늘어놓으면 1)' },
      myPart: { weight: 35, means: '지원한 직무와 이어지는 강점이나 경험을 하나 골라 말했는지' },
      order: { weight: 35, means: '권장 시간 안에 끝나고, 나를 소개하는 말 하나로 흐름이 모이는지' },
    },
  },
  motivation: {
    label: '지원 동기',
    items: {
      answered: { weight: 20, means: '왜 이 회사인지에 첫머리에서 바로 답했는지' },
      reasoning: { weight: 35, means: '이 회사만의 사실(사업, 제품, 공고의 업무)을 짚었는지. 어느 회사에나 할 말이면 1' },
      myPart: { weight: 30, means: '그 이유를 지원자 자신의 경험과 이었는지' },
      order: { weight: 15, means: '결론이 앞에 오고 흐름을 따라가기 쉬운지' },
    },
  },
  closing: {
    label: '마지막 한마디',
    items: {
      answered: { weight: 40, means: '짧고 하고 싶은 말 하나로 모였는지 (길게 다시 자기소개를 하면 1)' },
      myPart: { weight: 40, means: '외운 인사말이 아니라 지원자 자신의 말로 진심이 느껴지는지' },
      order: { weight: 20, means: '끝맺음이 깔끔한지' },
    },
  },
  culture: {
    label: '인성 질문',
    items: {
      answered: { weight: 25, means: '질문이 물은 것에 첫머리에서 바로 답했는지' },
      reasoning: { weight: 25, means: '무엇을 왜 중요하게 여기는지 자기 생각이 있는지' },
      myPart: { weight: 35, means: '그 생각을 보여 준 실제 장면 하나가 있는지 (예가 없으면 1)' },
      order: { weight: 15, means: '결론이 앞에 오고 흐름을 따라가기 쉬운지' },
    },
  },
  technical: {
    label: '직무 지식 질문',
    items: {
      answered: { weight: 25, means: '물은 것에 첫머리에서 바로 답했는지' },
      reasoning: { weight: 40, means: '설명이 맞는지 (틀린 설명이 있으면 1 이하)' },
      result: { weight: 25, means: '원리, 장단점, 직접 써 본 경험까지 깊이 들어갔는지' },
      order: { weight: 10, means: '결론이 앞에 오고 흐름을 따라가기 쉬운지' },
    },
  },
};

const CLOSING = /마지막(으로)?\s*(한\s*마디|하고\s*싶은|하실\s*말|드리고\s*싶은|남기고\s*싶은)|끝으로\s*(한\s*마디|하고\s*싶은)/;

/** 질문 종류(QuestionCategory)와 질문 글로 채점표를 고른다. 마지막 한마디는 종류 칸이 따로 없어 글로 찾는다. followUp: 꼬리질문에 한 답 */
export function rubricKindFor(q: { category?: string; text?: string }, followUp = false): RubricKind {
  // 꼬리질문 답은 앞 질문 종류와 상관없이 한 일과 결과를 묻는다. 직무 지식 꼬리질문은 그대로 직무 지식,
  // 상황 판단 질문(사업 질문, PT 질의응답)의 꼬리질문은 기준과 위험을 더 파고드니 그대로 상황 판단으로 매긴다
  if (followUp) return q.category === 'technical' ? 'technical' : q.category === 'situation' ? 'situation' : 'star';
  if (CLOSING.test(q.text ?? '')) return 'closing';
  switch (q.category) {
    case 'intro':
      return 'intro';
    case 'motivation':
      return 'motivation';
    case 'culture':
      return 'culture';
    case 'technical':
      return 'technical';
    case 'situation':
      return 'situation';
    default:
      return 'star';
  }
}

/** 단계별 몫: 없음 0, 약함 0.3, 흐림 0.6, 분명 1 */
const LEVEL_SHARE = [0, 0.3, 0.6, 1];
/** 서류와 다른 말 하나에 빼는 점수와 상한 */
export const MISMATCH_COST = 10;
export const MISMATCH_MAX = 2;

/**
 * 채점표로 내용 점수를 매긴다. 항목마다 0~3단계라 같은 답을 여러 번 돌려도 점수가 덜 흔들린다.
 * 10점에서 시작해 나머지 85점을 항목 무게대로 나눈다 (질문을 피한 답도 0점은 주지 않고, 다 분명해도 95점까지). 채점표가 없으면 null
 * 질문 종류(kind)에 없는 칸은 세지 않는다. 서류와 다른 말(확인된 consistencyIssues)은 하나에 10점씩, 둘까지 뺀다
 */
export function rubricScore(r: ContentRubric | undefined, mismatches = 0, kind: RubricKind = 'star'): number | null {
  if (!r) return null;
  let sum = 0;
  for (const [k, item] of Object.entries(RUBRIC[kind].items) as [keyof ContentRubric, { weight: number }][]) {
    const level = Math.max(0, Math.min(3, Math.round(Number(r[k]) || 0)));
    sum += item.weight * LEVEL_SHARE[level];
  }
  return Math.max(10, Math.round(10 + sum * 0.85) - MISMATCH_COST * Math.min(MISMATCH_MAX, Math.max(0, mismatches)));
}

// ───────── 서류와 다른 말 확인 ─────────

// "서류에는", "자소서엔" 같은 머리말과 따옴표
const DOC_LEAD = /^\s*(제출\s*)?(서류|이력서|자소서|자기소개서|포트폴리오|경험\s*카드)(에는|엔|에서는|에)\s*/;
const cleanSays = (s: string) => stripQuote(stripQuote((s ?? '').replace(DOC_LEAD, '')).replace(/(라고|이라고)\s*(적혀|쓰여|되어)\s*있(습니다|어요)\.?$/, ''));

/** 두 말이 숫자 표기만 다른지 ("삼천사백 명"과 "3,400명") */
export function sameButFormat(a: string, b: string): boolean {
  const fa = foldForMatch(a);
  const fb = foldForMatch(b);
  if (fa.length < 2 || fb.length < 2) return false;
  if (fa === fb || fa.includes(fb) || fb.includes(fa)) return true;
  const na = [...new Set(numberValues(a))].sort().join(',');
  const nb = [...new Set(numberValues(b))].sort().join(',');
  if (!na || na !== nb) return false;
  // 숫자가 같으면 표기만 다르다. 다만 역할이나 고용 형태를 다르게 말했으면("팀장"과 "팀원") 다른 말이다
  const roles = (s: string) => new Set(s.match(ROLE_WORD) ?? []);
  const ra = roles(a);
  const rb = roles(b);
  return ra.size === rb.size && [...ra].every((r) => rb.has(r));
}

const ROLE_WORD = /팀장|팀원|리더|주도|총괄|혼자|단독|담당|인턴|정규직|계약직|아르바이트|대표|책임자|부팀장|회장|부회장/g;

/**
 * 서류와 다른 말을 확인한다. 답에서 옮긴 말(answerSays)이 실제 답에 있고, 서류에서 옮긴 말(documentSays)이 실제 서류에 있을 때만 남긴다.
 * 숫자 표기만 다른 것("삼천사백"과 "3,400")은 다른 말이 아니다. 서류가 없으면 남기지 않는다
 */
export function verifyConsistency(issues: AnswerFeedback['consistencyIssues'] | undefined, transcript: string, documents: string): AnswerFeedback['consistencyIssues'] {
  if (!Array.isArray(issues) || !documents.trim()) return [];
  return issues.filter((c) => {
    const said = cleanSays(c?.answerSays ?? '');
    const doc = cleanSays(c?.documentSays ?? '');
    if (!containsLoose(transcript, said) || !containsLoose(documents, doc)) return false;
    return !sameButFormat(said, doc);
  });
}

// ───────── 고칠 점의 인용 ─────────

// 지원자가 한 말로 짚은 인용: '"~"라고 하셨는데', '"~"는 말'. 바꿔 말할 예시('"~"처럼 바꾸기')는 따지지 않는다
const SAID_QUOTE = /["“'‘「]([^"”'’」]{2,120})["”'’」]\s*(?:이?라고|고\s*(?:하|말)|라는|이라는|는\s*말|하신|하셨|말씀)/g;

/** 고칠 점에서 지원자가 했다고 짚은 말이 실제 답에 없는 항목을 뺀다 (어색한 표현과 같은 contains로 본다) */
export function dropMisquoted(lines: string[], transcript: string, earlier = ''): string[] {
  const said = `${transcript}\n${earlier}`;
  return lines.filter((l) => [...(l ?? '').matchAll(SAID_QUOTE)].every((m) => contains(said, m[1]) || containsLoose(said, m[1])));
}

// ───────── 다듬은 답의 새 사실 ─────────

// 다듬은 답에서 이어 주는 말. 새 사실이 아니다
const GLUE = new Set('결론 결론부터 말씀 말씀드리면 말씀드리겠습니다 먼저 정리하면 그래서 그때 그다음 다음 덕분에 그러면서 결과 결과적으로 직접 제가 했던 일은 일은 이었습니다 였습니다 했습니다 됐습니다 있습니다 습니다 마지막 마지막으로 이후 이후로'.split(' '));

// 낱말 뒤에 붙는 말끝과 조사의 첫 글자. "관리였습니다"와 "관리를"은 같은 낱말 "관리"다
const ENDING_HEAD = /^(하|했|한|해|할|함|합|됐|된|되|돼|였|이|입|을|를|은|는|에|으|로|과|와|도|만|들|님|께|의|랑|이랑|고|며|서|던)/;

/**
 * 낱말이 자료에 있는지. 자료를 낱말로 나눠 낱말 머리끼리 견준다 (글 중간의 두 글자에 걸려 통과하지 않게).
 * 같은 낱말이거나, 앞이 두 글자 넘게 같고 나머지가 말끝이나 조사일 때만 있다고 본다. 고유 이름("온기제과")은 통째로 있어야 한다
 */
function knownWord(word: string, srcTokens: string[]): boolean {
  const w = squash(word);
  return srcTokens.some((t) => {
    if (t.startsWith(w)) return true;
    let n = 0;
    while (n < w.length && n < t.length && w[n] === t[n]) n++;
    return n >= 2 && (n === w.length || ENDING_HEAD.test(w.slice(n)));
  });
}

// 한글 낱말과 영문, 숫자 낱말을 따로 나눈다 ("3주치를"의 "주치를"도 낱말 머리가 되게)
const tokensOf = (source: string) => source.toLowerCase().match(/[가-힣]{2,}|[a-z0-9]{2,}/g) ?? [];

/** 다듬은 답 한 문장에서 내 답, 질문, 서류에 없는 낱말 */
export function newFactWords(sentence: string, source: string): string[] {
  const src = tokensOf(source);
  // 괄호 빈칸은 지원자가 채울 자리라 새 사실이 아니다
  const body = sentence.replace(/\([^()]{1,40}\)/g, ' ');
  // "쪽을", "건데"처럼 두 글자에 조사가 붙은 말은 새 사실을 가리기엔 약해 세지 않는다
  return probeKeywords(body).filter((w) => !/[a-z]/i.test(w) && !GLUE.has(w) && !(w.length === 2 && /[을를이가은는에도로와과만데]$/.test(w)) && !knownWord(w, src));
}

/** 다듬은 답에서 지어낸 사실이 든 문장을 뺀 뒤 남는 것이 없을 때 보여 줄 빈칸 틀 */
export const IMPROVED_BLANK = '(이 질문에 맞는 내 경험 하나)에서 제가 직접 한 일은 (내가 한 일)이었습니다. 그 뒤로 (달라진 점)이 달라졌습니다.';

/**
 * 다듬은 답(improvedAnswer)에서 지원자가 말하지 않은 사실(사람, 역할, 행동, 숫자)이 든 문장을 뺀다.
 * - 숫자나 수상이 자료(내 답, 앞 답, 질문, 서류)에 없으면 뺀다 (unsupportedClaims)
 * - 자료에 없는 낱말이 둘 넘게 들어 있으면 뺀다 (질문을 피한 답에 "팀원들은 릴스 촬영을 맡았고요"처럼 채운 문장)
 * - 괄호 빈칸("(내가 한 일)")은 지원자가 채울 자리라 둔다
 * - 남는 문장이 없으면 빈칸 틀로 바꾼다
 */
export function trimImprovedAnswer(text: string, source: string): { text: string; dropped: string[] } {
  const sentences = (text.match(/[^.!?。\n]+[.!?。]*/g) ?? []).map((x) => x.trim()).filter(Boolean);
  const kept: string[] = [];
  const dropped: string[] = [];
  for (const s of sentences) {
    const bad = unsupportedClaims(s, source).length > 0 || newFactWords(s, source).length >= 2;
    (bad ? dropped : kept).push(s);
  }
  if (!dropped.length) return { text, dropped };
  const left = kept.filter((s) => squash(s.replace(/\([^()]*\)/g, '')).length >= 8);
  return { text: left.length ? kept.join(' ') : IMPROVED_BLANK, dropped };
}

export interface FeedbackContext {
  /** 권장 시간을 넘긴 말 답 */
  over?: boolean;
  /** 다듬은 답이 기댈 수 있는 자료: 질문, 앞 답(꼬리질문이면), 서류 요약 */
  question?: string;
  earlierAnswer?: string;
  profileDigest?: string;
  /** 질문 종류에 맞는 채점표 (없으면 경험 질문 채점표) */
  kind?: RubricKind;
}

/**
 * 다듬은 답이 기댈 수 있는 서류 문장: 질문이 짚은 서류 문장과, 질문과 답에 이어지는 서류 문장만.
 * 서류 요약 전체와 견주면 어디엔가 있는 두 글자에 걸려 지어낸 문장이 통과한다. 서류를 문장으로 나누지 못하면(모양이 다른 글) 전체를 쓴다
 */
export function improvedSources(profileDigest: string, said: string, question = ''): string {
  if (!profileDigest.trim()) return '';
  const anchors = docAnchors(profileDigest);
  if (!anchors.lines.length) return profileDigest;
  const lines = new Set<string>();
  const cite = question ? citedDoc(question, anchors) : null;
  if (cite) lines.add(cite.line.text);
  for (const l of relatedDocLines(`${question}\n${said}`, anchors, 6)) lines.add(l.title ? `${l.title} ${l.text}` : l.text);
  return [...lines].join('\n');
}

export function cleanFeedback(fb: AnswerFeedback, transcript: string, opts: FeedbackContext = {}): AnswerFeedback {
  const f = feedbackNoDot(unescapeDeep(fb));
  // AI가 서류와 다르다고 짚은 말 (확인 전). 어색한 표현에서 같은 말을 또 짚지 않는 데 쓴다
  const flagged = (Array.isArray(f.consistencyIssues) ? f.consistencyIssues : []).map((c) => c.answerSays);
  f.consistencyIssues = verifyConsistency(f.consistencyIssues, transcript, opts.profileDigest ?? '');
  const score = rubricScore(f.contentRubric, f.consistencyIssues.length, opts.kind);
  if (score != null) f.contentScore = score;
  if (typeof f.improvedAnswer === 'string' && f.improvedAnswer.trim()) {
    const said = [transcript, opts.earlierAnswer ?? ''].join('\n');
    const source = [said, opts.question ?? '', improvedSources(opts.profileDigest ?? '', said, opts.question)].join('\n');
    f.improvedAnswer = trimImprovedAnswer(f.improvedAnswer, source).text;
  }
  const cut = cleanCuts(f.cut, transcript, !!opts.over);
  f.improvements = dropVague(dropMisquoted(f.improvements ?? [], transcript, opts.earlierAnswer));
  const seen = new Set<string>();
  const awkwardExpressions = f.awkwardExpressions.filter((a) => {
    const key = squash(a.original);
    if (!contains(transcript, a.original)) return false; // 답변에 없는 말을 고치라고 하지 않는다
    if (squash(a.suggestion) === key) return false; // 고친 게 없다
    if (flagged.some((x) => contains(x, a.original) || contains(a.original, x))) return false; // 서류 불일치로 이미 짚었다
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { ...f, awkwardExpressions, cut };
}

type TopFix = SessionSummary['topFix'];
/** AI가 준 고칠 점. 예전 응답과 테스트에는 repeats, why가 없다 */
type RawTopFix = Omit<TopFix, 'repeats' | 'why'> & Partial<Pick<TopFix, 'repeats' | 'why'>>;

const stripQuote = (q: string) => (q ?? '').trim().replace(/^["“'‘]+|["”'’]+$/g, '').trim();

/** 인용을 그 번호 답변에서 찾고, 없으면 다른 답변에서 찾는다. 어디에도 없으면 null */
function placeQuote(n: number, quote: string, transcripts: string[]): { n: number; quote: string } | null {
  if (!quote) return null;
  if (n >= 1 && n <= transcripts.length && contains(transcripts[n - 1], quote)) return { n, quote };
  const at = transcripts.findIndex((t) => contains(t, quote));
  return at >= 0 ? { n: at + 1, quote } : null;
}

// 어느 지원자에게나 할 수 있는 고칠 점. 이 사람 답에서만 나올 말이 아니면 날카롭지 않다
const GENERIC_FIX = /^(답변을?\s*)?(좀\s*)?더\s*(구체적|자세|명확)|구체적인\s*(사례|예시|경험|수치|숫자)(를|가)?\s*(들|넣|추가|제시|부족|빠)|(경험|역량|강점|성과)을\s*(더\s*)?(잘\s*)?(어필|강조|드러내|살려)|STAR|두괄식|결론부터\s*말(하세요|해\s*보세요|하기)\.?$/;

/** 막연하거나 어느 답에나 붙는 고칠 점인지 (인용을 짚었어도 문제 자체가 일반론이면 막연하다) */
export function isGenericFix(problem: string): boolean {
  const p = problem.trim();
  return !p || GENERIC_FIX.test(p) || (VAGUE.test(p) && !QUOTED.test(p));
}

/**
 * 보고서 맨 위 고칠 점 하나를 확인한다.
 * - 인용은 그 번호 답변에 실제로 있는 말일 때만 남긴다. 다른 답변에 있으면 번호를 고치고, 어디에도 없으면 인용 없이 둔다
 * - 번호가 범위를 벗어나면 0 (어느 답변인지 모름)
 * - 되풀이된 곳(repeats)도 같은 식으로 맞추고, 실제 답변에 없는 인용과 맨 위 인용과 같은 답변은 뺀다 (많아야 3개, 번호 순)
 */
export function cleanTopFix(fix: RawTopFix | undefined, transcripts: string[]): TopFix | undefined {
  if (!fix) return undefined;
  const quote = stripQuote(fix.quote);
  let n = Math.round(fix.answerNumber);
  if (!(n >= 1 && n <= transcripts.length)) n = 0;
  const main = placeQuote(n, quote, transcripts);
  const answerNumber = main?.n ?? n;
  const seen = new Set([answerNumber]);
  const repeats = (Array.isArray(fix.repeats) ? fix.repeats : [])
    .map((r) => placeQuote(Math.round(r?.answerNumber), stripQuote(r?.quote ?? ''), transcripts))
    .filter((r): r is { n: number; quote: string } => !!r && !seen.has(r.n) && !!seen.add(r.n))
    .sort((a, b) => a.n - b.n)
    .slice(0, 3)
    .map((r) => ({ answerNumber: r.n, quote: r.quote }));
  const why = (fix.why ?? '').trim();
  return { ...fix, answerNumber, quote: main?.quote ?? '', repeats, why: isVagueAdvice(why) ? '' : why };
}

/**
 * 보고서를 다듬는다.
 * - nextOne이 없으면(예전 응답) 첫 우선순위의 첫 문장으로 채운다
 * - 고칠 점 인용이 실제 답변에 있는지 확인한다 (answers를 줄 때)
 * - 막연한 조언만 있는 우선순위는 뺀다
 */
export function cleanSummary(s: SessionSummary, answers?: { transcript: string }[]): SessionSummary {
  const out = unescapeDeep(s);
  const topPriorities = dropVague(out.topPriorities ?? []);
  const first = topPriorities[0] ?? '';
  const nextOne = (out.nextOne || first.split(/(?<=[.!?。])\s|\n/)[0] || '').trim();
  const fixed = answers ? cleanTopFix(out.topFix, answers.map((a) => a.transcript)) : out.topFix;
  const topFix = fixed && answers ? { ...fixed, rewrite: dropBlanks(fixed.rewrite ?? '', answers.map((a) => a.transcript).join('\n')) } : fixed;
  return { ...out, topPriorities, nextOne, ...(topFix ? { topFix } : {}) };
}

/**
 * 바꿔 말하기 예시에서 괄호 빈칸("(처음 목표)", "(결과 판단)")이 든 문장을 뺀다.
 * 지원자가 말하지 않은 목표나 숫자를 채우라는 예시가 되어 버린다. 답에 그대로 있는 괄호 말("(GA4)")은 빈칸이 아니다.
 * 남는 문장이 없으면 빈 문자열 (화면은 바꿔 말하기 칸을 숨긴다)
 */
export function dropBlanks(rewrite: string, said: string): string {
  const src = squash(said);
  const isBlank = (inner: string) => !src.includes(squash(inner));
  const hasBlank = (s: string) => [...s.matchAll(/[(（]([^()（）]{1,40})[)）]/g)].some((m) => isBlank(m[1]));
  if (!hasBlank(rewrite)) return rewrite;
  const sentences = (rewrite.match(/[^.!?。\n]+[.!?。]*/g) ?? []).map((x) => x.trim()).filter(Boolean);
  return sentences.filter((s) => !hasBlank(s)).join(' ');
}

/** 면접 연습 과제는 앱의 모의면접에서 세 문항 이상 답하면 끝난다 (core practiceDoneBy) */
export const PRACTICE_DONE_WHEN = '이 회사 모의면접에서 세 문항 이상 답하기';

// 회사가 주는 경험이나 분위기를 적은 문장. 지원자에게 요구하는 요건이 아니다
const OFFER = /(경험|성장|배울|참여)할\s*수\s*있(습니다|어요)|분위기\s*(속|에서)[^.]*(습니다|어요)|기다립니다|기다리고\s*있습니다|지원을\s*기다/;
// 면접 질문에 소리 내어 답하는 연습인지
const SPOKEN = /면접|답변|자기소개|예상\s*질문/;

/** 면접 연습이 아닌 과제를 결과물에 맞는 종류로 옮긴다 */
function categoryFor(q: RoadmapPlan['quests'][number]): RoadmapPlan['quests'][number]['category'] {
  const t = `${q.title} ${q.doneWhen}`;
  if (/자격증|시험|합격|취득/.test(t)) return 'cert';
  if (/만들|제작|작성|쓰기|기획안|기획서|개선안|리포트|보고서|대시보드|포트폴리오|링크|올리|올린/.test(t)) return 'portfolio';
  if (/공부|강의|읽|정리|조사|분석/.test(t)) return 'study';
  return 'experience';
}

/**
 * 로드맵 결과를 다듬는다. 필수 라벨은 앱(core finalizeRoadmap)에서 붙이고, 여기서는 그 전에
 * - 공고에 없는 인용은 지운다 (출처 문장이 없으면 필수가 될 수 없다)
 * - 회사가 주는 경험이나 분위기 문장을 요건에서 뺀다
 * - 면접 연습(practice)은 소리 내어 답하는 연습만 남기고, 끝내는 조건을 모의면접 규칙과 맞춘다
 */
/** 화면이 링크로 열어도 되는 주소인지 (javascript:, data: 같은 주소는 막는다) */
export const isWebUrl = (u: unknown): u is string => typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u.trim());

export function cleanRoadmap(plan: RoadmapPlan, postingText: string): RoadmapPlan {
  const p = unescapeDeep(plan);
  const quote = (q: string | null) => (q && quoteInPosting(q, postingText) ? q : null);
  const requirements = p.requirements.filter((r) => !OFFER.test(r.sourceQuote ?? '')).map((r) => ({ ...r, sourceQuote: quote(r.sourceQuote) }));
  const quests = p.quests.map((raw) => {
    // AI가 적은 링크는 http(s) 주소만 남긴다
    const q = { ...raw, links: (raw.links ?? []).filter((l) => isWebUrl(l.url)).map((l) => ({ ...l, url: l.url.trim() })) };
    const sourceQuote = quote(q.sourceQuote);
    if (q.category !== 'practice') return { ...q, sourceQuote };
    if (!SPOKEN.test(q.title)) return { ...q, sourceQuote, category: categoryFor(q) };
    return { ...q, sourceQuote, doneWhen: PRACTICE_DONE_WHEN };
  });
  return { ...p, requirements, quests };
}

// 판매용 예상 질문과 모범 답안 자료. 실제로 받은 질문(기출)이 아니다
const TEMPLATE_SITE = /reportworld|happycampus|reportshop|thinkzon|리포트월드|레포트월드|해피캠퍼스|리포트샵|씽크존|예상\s*질문|모범\s*답/i;
// 면접에서 물어서는 안 되는 질문(채용절차법상 직무와 무관한 개인 정보)
const OFF_LIMITS = /결혼|배우자|자녀|출산|임신|나이|종교|가족\s*(반응|관계|직업)/;

/**
 * 회사 조사 결과를 다듬는다.
 * - 판매용 예상 질문 자료에서 온 질문과 물어서는 안 되는 질문은 기출에서 뺀다
 * - 출처가 비었거나 추정인 질문은 기출이 아니니 뺀다 (사용자가 적은 질문은 남긴다)
 * - 웹 검색 없이 조사했으면 바깥 후기를 확인할 수 없으니 사용자가 적은 질문만 남긴다
 * - 후기 연도는 2000년부터 올해까지만 남긴다
 * - 최근 소식은 확인한 주소가 있는 것만, 웹 검색 없이 조사했으면 뺀다
 */
export function cleanInsight(insight: CompanyInsight, opts: { web?: boolean } = {}): CompanyInsight {
  const u = unescapeDeep(insight);
  // 출처 주소는 http(s)만 남긴다 (화면이 링크로 연다)
  const i = { ...u, sources: (u.sources ?? []).map((s) => ({ ...s, url: isWebUrl(s.url) ? s.url.trim() : null })) };
  // 기출 출처 이름이 판매 자료 페이지 제목과 같으면 그 주소로도 판단한다
  const urlOf = new Map(i.sources.map((s) => [s.title.trim(), s.url ?? '']));
  const pastQuestions = i.pastQuestions
    .filter((q) => !TEMPLATE_SITE.test(q.source) && !TEMPLATE_SITE.test(urlOf.get(q.source.trim()) ?? '') && !OFF_LIMITS.test(q.question))
    .filter((q) => isUserPastQuestion(q) || (opts.web !== false && hasRealSource(q)))
    .map((q) => ({ question: q.question, source: q.source.trim(), year: isUserPastQuestion(q) ? null : cleanYear(q.year) }));
  return { ...i, companySummary: noDot(cleanCompanySummary(i.companySummary)), caveats: noDot(i.caveats ?? ''), recentNews: cleanRecentNews(i.recentNews, { web: opts.web }), pastQuestions, resultTiming: cleanResultTiming(i.resultTiming, opts), businessFacts: cleanBusinessFacts(i.businessFacts, { web: opts.web }), products: cleanProducts(i.products, { web: opts.web }) };
}

/** 지난 서류 발표 시기 후기. 웹 검색으로 찾았고 출처 이름이 있을 때만 남긴다 (출처 없는 말은 지어낸 것일 수 있다) */
export function cleanResultTiming(t: CompanyInsight['resultTiming'], opts: { web?: boolean } = {}): CompanyInsight['resultTiming'] {
  if (!t || opts.web === false) return null;
  const text = t.text?.trim().replace(/\s*·\s*/g, ', ') ?? '';
  const source = t.source?.trim() ?? '';
  if (text.length < 4 || !hasRealSource({ source }) || TEMPLATE_SITE.test(source) || /추정|모름|확인\s*(못|안)|알\s*수\s*없/.test(text)) return null;
  return { text, source, year: cleanYear(t.year) };
}


// 기출이나 후기에서 나왔다고만 하고 어디서 나왔는지는 말하지 않는 표시
const PAST_CLAIM = /기출|후기|실제로\s*(나온|받은)|면접에서\s*나온/;

/** AI가 기출에서 왔다고 밝힌 질문을 기출과 이을 때 겹침 하한 (보통은 0.6) */
const PAST_MATCH_LOOSE = 0.3;

const nameKey = (s: string) => s.replace(/[\s()'"·.,]/g, '').toLowerCase();

/**
 * 질문의 근거 표시를 확인된 근거와 맞춘다. 근거가 약하면 표시 없이(basis=null) 직무 공통 질문으로 둔다.
 * - 근거 표시는 확인된 인재상(verified)이나 실제 기출로 이어질 때만 남긴다
 * - 자기소개와 지원 동기는 기출에서 온 것이 아니면 인재상 근거를 붙이지 않는다
 * - 기출이 없는데 기출 질문이라고 한 것은 경험 질문으로 고친다
 */
export function cleanQuestions(questions: InterviewQuestion[], insight: CompanyInsight): InterviewQuestion[] {
  const verified = insight.talentTraits.filter((t) => t.verified).map((t) => nameKey(t.trait));
  // "Professional"과 "Professional(전문성)"처럼 한쪽이 다른 쪽을 품으면 같은 인재상으로 본다
  const isVerified = (name: string) => nameKey(name).length >= 2 && verified.some((v) => v.includes(nameKey(name)) || nameKey(name).includes(v));
  const hasPast = insight.pastQuestions.length > 0;
  return questions.map((q) => {
    // AI가 기출에서 왔다고 한 질문은 말투를 많이 바꿔도("최근 인상 깊었던 ~" → "최근에 인상 깊게 보신 ~") 그 기출로 잇는다.
    // 어느 기출인지 찾지 못하면 기출에서 왔다고 하지 않는다
    const past = q.fromPastQuestion && hasPast ? matchPastQuestion(q.text, insight.pastQuestions, PAST_MATCH_LOOSE) : null;
    const fromPast = !!past;
    const category = q.category === 'past' && !past ? 'experience' : q.category;
    const traitBacked = q.traitsProbed.some(isVerified) || (!!q.basis && verified.some((v) => nameKey(q.basis!).includes(v)));
    const generic = category === 'intro' || category === 'motivation';
    // 기출에서 온 질문은 그 기출의 출처를 한 줄로 붙이고, 출처를 모르면 기출이라는 표시를 하지 않는다
    const pastNote = past ? pastQuestionNote(past) : null;
    const claimed = !!q.basis && PAST_CLAIM.test(q.basis);
    const basis = pastNote ?? (q.basis && !claimed && traitBacked && !generic ? q.basis : null);
    return { ...q, category, fromPastQuestion: fromPast, basis };
  });
}

// ───────── 양식 맞춤 다시 쓰기 ─────────

// 자료에 없으면 지어낸 것으로 보는 성과 낱말
const AWARD = /최우수상|우수상|장려상|금상|은상|동상|대상\s*(을|수상)|우승|입상|수상|특허|표창/g;
// 2023.03의 03과 3월의 3은 같은 숫자로 본다
const numbersIn = (s: string) => new Set((s.match(/\d+(?:,\d{3})*/g) ?? []).map((n) => n.replace(/,/g, '').replace(/^0+(?=\d)/, '')));

/** 문장 하나에서 자료에 없는 숫자나 성과 낱말. 없으면 빈 배열 */
export function unsupportedClaims(sentence: string, source: string): string[] {
  // "삼천사백 명"과 "3,400명"은 같은 숫자다
  const known = new Set([...numbersIn(source), ...numbersIn(normalizeNumbers(source))]);
  // 표기를 맞춘 숫자가 다 자료에 있으면 지어낸 숫자가 없다. 아니면 문장에 적힌 그대로의 숫자로 알려 준다 (부르는 쪽이 문장에서 그 글자를 바꾼다)
  const folded = [...numbersIn(normalizeNumbers(sentence))].filter((n) => !known.has(n));
  const raw = [...numbersIn(sentence)].filter((n) => !known.has(n));
  const nums = folded.length ? (raw.length ? raw : folded) : [];
  const src = squash(source);
  const awards = (sentence.match(AWARD) ?? []).map((a) => a.replace(/\s*(을|수상)$/, '')).filter((a) => !src.includes(squash(a)));
  return [...nums, ...awards];
}

export const NEED_MORE = '이 문항엔 쓸 만한 경험이 더 필요해요. 관련 경험을 알려 주면 다시 써 드릴게요.';

/**
 * 양식 맞춤 답을 다듬는다. 다듬기는 AI에게 맡기고, 여기서는 지어낸 사실을 걸러 낸다.
 * - 지원자 자료(source)에 없는 숫자나 수상 같은 성과가 든 문장은 통째로 뺀다
 * - 뺀 것이 있으면 무엇을 확인해야 하는지, 남은 글이 없으면 어떤 경험이 더 필요한지 missing에 적는다
 * - 글자 수 제한을 넘으면 문장 단위로 줄인다
 * - 자료에 없는 경험 이름은 usedFacts에서 뺀다
 */
export function cleanFormRewrite(draft: FormRewriteDraft, questions: FormQuestionInput[], source: string): FormRewriteDraft {
  const d = unescapeDeep(draft);
  const items = questions.map((q, i) => {
    const got = d.items[i] ?? { question: q.question, text: '', usedFacts: [], missing: '' };
    const dropped: string[] = [];
    const paragraphs = got.text.split(/\n+/).map((para) =>
      (para.match(/[^.!?。]+[.!?。]*/g) ?? [])
        .map((s) => s.trim())
        .filter((s) => {
          const bad = unsupportedClaims(s, source);
          dropped.push(...bad);
          return s && !bad.length;
        })
        .join(' '),
    );
    const text = fitToLimit(paragraphs.filter(Boolean).join('\n'), q.limit, q.unit);
    // 자료에 없는 이름과 "기술/도구:" 같은 자료 머리말은 뺀다
    const usedFacts = got.usedFacts.filter((f) => contains(source, f) && !source.includes(`${f.trim()}:`));
    let missing = got.missing.trim() || (text ? '' : NEED_MORE);
    if (dropped.length) {
      const what = [...new Set(dropped)].slice(0, 3).join(', ');
      missing = `내 자료에 없는 내용(${what})이 들어가 있어서 그 문장은 뺐어요. 실제로 있었던 일이면 경험에 적어 주세요.${missing ? ` ${missing}` : ''}`;
    }
    return { question: q.question, text, usedFacts, missing };
  });
  return { items };
}

/** 나눈 문항을 다듬는다: 앞 번호와 빈 문항, 같은 문항을 빼고, 글자 수를 정수로 */
export function cleanFormQuestions(r: FormQuestions): FormQuestions {
  const seen = new Set<string>();
  const questions = unescapeDeep(r)
    .questions.map((q) => {
      const limit = Math.max(0, Math.min(5000, Math.round(q.limit || 0)));
      // 최소가 최대보다 크면 잘못 읽은 것이라 버린다
      const min = Math.max(0, Math.round(q.min || 0));
      return { ...q, question: q.question.trim().replace(/^(문항\s*)?(\d{1,2}|[①-⑩])\s*[.)]?\s+/, ''), limit, min: limit && min >= limit ? 0 : Math.min(min, 5000), limitText: (q.limitText ?? '').trim().slice(0, 80) };
    })
    .filter((q) => {
      const key = squash(q.question);
      if (key.length < 2 || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 10);
  return { questions };
}
