import type { FollowUpProbe } from './schemas.ts';
import type { InterviewTarget } from './types.ts';
import { spokenSyllables } from './speech.ts';

/**
 * 꼬리질문을 몇 번까지 이어 붙일지와, 꼬리질문이 남은 질문과 겹치는지 계산한다.
 * 꼬리질문 id는 원 질문 id 뒤에 "-f"를 붙인다 (q1 → q1-f → q1-f-f).
 */

/** 이 질문이 원 질문에서 몇 번째 꼬리질문인지. 원 질문은 0 */
export function followUpDepth(questionId: string): number {
  const m = /((?:-f)+)$/.exec(questionId);
  return m ? m[1].length / 2 : 0;
}

export interface FollowUpRules {
  /** 영어로 답하기 연습 */
  english?: boolean;
  /** 전날 30분 연습: 질문 5개로 시간을 맞춰서 꼬리질문을 붙이지 않는다 */
  rehearsal?: boolean;
  /** 운전 모드: 25분 안에 끝나게 질문 하나에 꼬리질문 하나로 시간을 잡아 둬서 하나만 */
  driving?: boolean;
  /**
   * 면접관 스타일. 꼬리를 무는 면접관('deep')과 압박 면접관('pressure')은 원 질문 하나에 꼬리질문을 둘까지 붙인다.
   * 'pressure'는 아직 InterviewTarget에 없어서 여기서만 받는다
   */
  style?: FollowUpStyle;
}

/** 꼬리질문 규칙에 쓰는 면접관 스타일 (InterviewTarget의 스타일과 압박 면접) */
export type FollowUpStyle = NonNullable<InterviewTarget['interviewerStyle']> | 'pressure';

/** 꼬리질문을 둘까지 붙이는 면접관 스타일 */
const PROBING_STYLES = new Set<FollowUpStyle>(['deep', 'pressure']);

/**
 * 원 질문 하나에 붙일 꼬리질문 수.
 * 영어 연습은 자기소개 하나를 두 번 파고든다("무엇을 했나요" 다음 "거기서 배운 건요"). 실제 외국계 면접에서 막히는 게 두 번째 질문이라서.
 * 꼬리를 무는 면접관과 압박 면접관도 둘. 그 밖의 한국어 모의면접과 운전 모드는 하나, 전날 30분 연습은 없음
 */
export function maxFollowUps(rules: FollowUpRules): number {
  if (rules.rehearsal) return 0;
  if (rules.driving) return 1;
  return rules.english || (rules.style && PROBING_STYLES.has(rules.style)) ? 2 : 1;
}

/** 방금 답한 질문 뒤에 꼬리질문을 하나 더 붙여도 되는지 */
export function canAskFollowUp(questionId: string, rules: FollowUpRules): boolean {
  return followUpDepth(questionId) < maxFollowUps(rules);
}

/** 이보다 짧게 답하면 보통 꼬리질문 대신 "예를 들어 주세요"로 묻는다 (spokenSyllables) */
export const SHORT_ANSWER_SYLLABLES = 10;

/**
 * 방금 답한 뒤 붙일 꼬리질문 종류.
 * - null: 꼬리질문을 붙이지 않는다 (붙일 수 있는 수를 다 썼거나, 한마디도 없었다)
 * - 'example': 답이 짧아서(SHORT_ANSWER_SYLLABLES 미만) 장면 하나를 예로 들어 달라고 묻는다. AI에 넘길 probe는 'example'
 * - 'probe': 보통 꼬리질문 (종류는 AI가 고르고 nextProbeChoices로 다듬는다)
 */
export function followUpKind(questionId: string, rules: FollowUpRules, transcript: string): 'probe' | 'example' | null {
  if (!canAskFollowUp(questionId, rules)) return null;
  const n = spokenSyllables(transcript);
  if (n === 0) return null;
  return n < SHORT_ANSWER_SYLLABLES ? 'example' : 'probe';
}

/**
 * 두 번째 꼬리질문으로 고를 종류. 앞 꼬리질문과 다른 쪽으로 묻는다.
 * 한 일이나 결과를 물었으면 배운 것, 다시 한다면 쪽으로. 배운 것을 물었으면 다시 한다면이나 한 일로
 */
export function nextProbeChoices(prev: FollowUpProbe | null | undefined): FollowUpProbe[] {
  switch (prev) {
    case 'learned':
      return ['redo', 'didIt'];
    case 'redo':
      return ['learned', 'result'];
    default:
      return ['learned', 'redo'];
  }
}

/** AI가 고른 종류가 앞 꼬리질문과 같은 쪽이면 바꿀 종류를, 괜찮으면 null */
export function probeToReplace(prev: FollowUpProbe | null | undefined, got: FollowUpProbe | null | undefined): FollowUpProbe | null {
  if (!prev) return null;
  const choices = nextProbeChoices(prev);
  return got && choices.includes(got) ? null : choices[0];
}

// ───────── 남은 질문과 겹치는지 ─────────

// 질문끼리 비교할 때 빼는 흔한 말. 이것만 겹쳐서는 같은 질문으로 보지 않는다
const KO_COMMON = new Set(['어떻게', '어떤', '무엇', '무엇인가요', '무엇이었나요', '있나요', '있으신가요', '있었나요', '말씀해', '말씀해주세요', '주세요', '해주세요', '해', '본인', '지원자', '지원자님', '경험', '그때', '그', '이', '저', '좀', '조금', '더', '구체적으로', '하셨나요', '했나요', '생각하시나요', '생각하나요', '이유', '이유는', '왜']);
const EN_COMMON = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'so', 'of', 'in', 'on', 'at', 'to', 'for', 'from', 'with', 'about', 'into', 'by', 'as',
  'what', 'how', 'why', 'when', 'where', 'which', 'who', 'whom', 'whose',
  'do', 'does', 'did', 'done', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'have', 'has', 'had',
  'can', 'could', 'would', 'will', 'should', 'may', 'might', 'must',
  'you', 'your', 'yours', 'yourself', 'i', 'me', 'my', 'we', 'our', 'us', 'they', 'them', 'their', 'it', 'its', 'he', 'she', 'his', 'her',
  'this', 'that', 'these', 'those', 'there', 'here', 'then', 'than',
  'mentioned', 'mention', 'said', 'say', 'tell', 'told', 'talk', 'talked', 'please', 'briefly', 'just', 'really', 'actually', 'exactly', 'also',
  'more', 'most', 'some', 'any', 'one', 'very', 'like', 'think', 'thing', 'things', 'something', 'anything',
  'experience', 'example', 'give', 'share', 'describe', 'walk', 'through', 'time', 'now', 'let', "let's", 'switch', 'english', 'moment', 'bit',
  'part', 'yours', 'okay', 'ok', 'well', 'sounds', 'interesting', 'great',
]);

function enStem(w: string): string {
  let s = w.replace(/'s$/, '');
  if (s.length > 5 && /(ing|ed)$/.test(s)) s = s.replace(/(ing|ed)$/, '');
  else if (s.length > 3 && /s$/.test(s) && !/ss$/.test(s)) s = s.slice(0, -1);
  // 어미가 달라도 같은 낱말로 보게 앞 다섯 글자만 쓴다 (managed, manager, managing)
  return s.slice(0, 5);
}

/** 질문의 핵심 낱말. 한국어는 조사를 떼고 앞 두 글자, 영어는 소문자로 흔한 말을 빼고 어근만 */
export function questionKeywords(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.replace(/[’]/g, "'").replace(/[^\p{L}\p{N}'\s]/gu, ' ').split(/\s+/)) {
    if (!raw) continue;
    if (/^[A-Za-z']+$/.test(raw)) {
      const w = raw.toLowerCase().replace(/^'+|'+$/g, '');
      if (w.length < 3 || EN_COMMON.has(w)) continue;
      out.add(enStem(w));
      continue;
    }
    const w = raw.replace(/'/g, '').replace(/(에서|으로|에게|까지|부터|이라|라고|은|는|이|가|을|를|에|로|와|과|의|도|만)$/, '');
    if (w.length < 2 || KO_COMMON.has(w)) continue;
    // 어미가 달라도 같은 낱말로 보게 앞 두 글자만 쓴다 (해결하셨나요, 해결 방법)
    out.add(w.slice(0, 2));
  }
  return out;
}

/** 꼬리질문이 남은 질문과 많이 겹치는지. 핵심 낱말이 둘 이상, 절반 이상 같으면 겹친다고 본다 */
export function overlapsUpcoming(followUp: string, upcoming: string[]): boolean {
  const a = questionKeywords(followUp);
  if (a.size === 0) return false;
  return upcoming.some((u) => {
    const b = questionKeywords(u);
    if (b.size === 0) return false;
    let shared = 0;
    for (const w of a) if (b.has(w)) shared += 1;
    return shared >= 2 && shared / Math.min(a.size, b.size) >= 0.5;
  });
}
