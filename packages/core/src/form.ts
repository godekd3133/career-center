/**
 * 회사가 준 자소서·지원서 양식에 맞춰 다시 쓰기.
 * 글자 수 세기와 제한 맞추기는 서버(후처리)와 화면이 같은 규칙을 쓰도록 여기 한 곳에 둔다.
 */

/** 글자 수를 공백 포함으로 세는지, 공백 빼고 세는지 */
export type CharUnit = 'withSpaces' | 'withoutSpaces';

export interface FormQuestionInput {
  question: string;
  /** 글자 수 제한. 없으면 0 */
  limit: number;
  unit: CharUnit;
  /** 최소 글자 수. 없으면 0 (예전 기록에는 없다) */
  min?: number;
  /** 양식에 적힌 글자 수 안내 그대로 (예: "1000 bytes", "최소 300자, 최대 700자"). 바이트를 글자로 바꿨는지 보여 주려고 둔다 */
  limitText?: string;
}

export interface FormRewriteItem extends FormQuestionInput {
  id: string;
  text: string;
  /** 답에 쓴 내 경험 (경험 카드 제목, 이력서 항목 등) */
  usedFacts: string[];
  /** 자료가 모자라 더 알려 주면 좋은 것. 충분하면 빈 문자열 */
  missing: string;
  /** AI가 이 답을 쓴 때. 내가 고쳐도 바뀌지 않는다 (예전 기록에는 없다) */
  writtenAt?: string;
}

/** 목표에 저장하는 양식 맞춤 결과 */
export interface FormRewriteDoc {
  items: FormRewriteItem[];
  /** free: 양식 없이 경험으로 쓴 한 편, form: 받은 양식 문항마다 (예전 기록에는 없고 form으로 본다) */
  mode?: 'form' | 'free';
  /** 이번 글에서 뺀 경험 카드 id. 없으면 모든 카드를 녹인다 */
  excludedCards?: string[];
  updatedAt: string;
}

/** 공백 포함 글자 수와 공백 뺀 글자 수. 줄바꿈도 공백으로 센다 */
export function countChars(text: string): { withSpaces: number; withoutSpaces: number } {
  const chars = [...text.replace(/\r\n/g, '\n')];
  return { withSpaces: chars.length, withoutSpaces: chars.filter((c) => !/\s/.test(c)).length };
}

/** 한글처럼 ASCII가 아닌 글자는 2바이트, 영문, 숫자, 공백은 1바이트로 센다 (국내 채용 사이트 대부분의 셈법) */
export function countBytes(text: string): number {
  return [...text.replace(/\r\n/g, '\n')].reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 1 : 2), 0);
}

/** 양식 안내가 바이트로 적혀 있는지 */
export const isByteLimit = (limitText = '') => /byte|바이트/i.test(limitText);

export function charCount(text: string, unit: CharUnit): number {
  return countChars(text)[unit];
}

/**
 * 제한을 넘으면 문장 단위로 뒤에서부터 덜어 낸다. 문장 하나가 제한보다 길면 그 문장을 잘라 끝을 맺는다.
 * 지어낸 말을 덧붙이지 않으려고 줄이기만 하고 늘리지는 않는다.
 */
export function fitToLimit(text: string, limit: number, unit: CharUnit): string {
  const t = text.trim();
  if (!limit || charCount(t, unit) <= limit) return t;
  const sentences = t.match(/[^.!?。\n]+[.!?。]*\s*|\n+/g) ?? [t];
  let out = '';
  for (const s of sentences) {
    if (charCount((out + s).trimEnd(), unit) > limit) break;
    out += s;
  }
  out = out.trim();
  if (out) return out;
  // 첫 문장부터 넘친다: 글자 단위로 자른다
  const chars = [...t];
  let cut = '';
  for (const c of chars) {
    if (charCount(cut + c, unit) > limit) break;
    cut += c;
  }
  return cut.trim();
}

/** 문항과 답을 한 덩어리 글로 (전체 복사, 내려받기) */
export function formRewriteText(items: Pick<FormRewriteItem, 'question' | 'text'>[]): string {
  return items
    .filter((i) => i.text.trim())
    .map((i) => `${i.question}\n\n${i.text.trim()}`)
    .join('\n\n\n');
}

/** 목표에 붙은 자소서: 이 회사에 실제로 낸 글을 붙여 넣었으면 그것, 아니면 양식에 맞춰 쓴 답 */
export interface GoalLetterSource {
  formRewrite?: { items: Pick<FormRewriteItem, 'question' | 'text'>[] };
  submittedLetter?: { text: string };
}

/** 이 목표의 자소서를 한 덩어리 글로. 낸 글이 있으면 그 글이 면접관이 읽을 글이라 먼저 쓴다 */
export function goalLetterText(goal: GoalLetterSource): string {
  return goal.submittedLetter?.text.trim() || formRewriteText(goal.formRewrite?.items ?? []);
}

/** 면접 질문을 고르거나 답을 평가할 때 넘길 내 자료: 표준 이력서 요약에 이 회사에 쓴 자소서를 붙인다. 자소서가 없으면 그대로 */
export function withCoverLetter(digest: string, goal: GoalLetterSource & { company: string }): string {
  const letter = goalLetterText(goal);
  if (!letter) return digest;
  return [digest, `${goal.company}에 낼 자기소개서:\n${letter.slice(0, 8000)}`].filter(Boolean).join('\n');
}
