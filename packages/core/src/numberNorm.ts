/**
 * 숫자 표기를 맞춰 글을 견준다. 말로 한 답은 받아쓰기가 "삼천사백 명", "3천4백 명"처럼 적고 서류는 "3,400명"이라
 * 글자 그대로 견주면 같은 말을 다르다고 본다 (서류와 다른 말, 인용 확인).
 * - 한자어 수("삼천사백", "십이만")와 숫자에 붙은 단위("3천4백", "1.2만", "3만 4천")를 아라비아 숫자로
 * - 쉼표 자리("1,200")를 떼고, "퍼센트", "프로"를 %로
 * - 띄어쓰기와 문장부호를 지운다
 * 한글 수는 단위(십, 백, 천, 만, 억, 조)와 숫자가 함께 있을 때만 바꾼다. "이번", "사장"의 한 글자는 수가 아니다
 */

const DIGIT: Record<string, number> = { 영: 0, 공: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 륙: 6, 칠: 7, 팔: 8, 구: 9 };
const SMALL: Record<string, number> = { 십: 10, 백: 100, 천: 1000 };
// 조(兆)는 "조사", "구조"와 헷갈려 세지 않는다. 면접 답에 조 단위 숫자는 드물다
const BIG: Record<string, number> = { 만: 1e4, 억: 1e8 };

// 숫자와 단위가 이어진 덩어리. 단위 사이 띄어쓰기("3만 4천")도 한 덩어리로 본다
const RUN = /(?:\d+(?:\.\d+)?|[영공일이삼사오육륙칠팔구십백천만억])(?:\s?(?:\d+(?:\.\d+)?|[영공일이삼사오육륙칠팔구십백천만억]))*/g;

/** 숫자 덩어리 하나를 값으로. 수로 읽을 수 없으면 null */
export function parseKoreanNumber(run: string): number | null {
  const s = run.replace(/\s/g, '');
  const tokens = s.match(/\d+(?:\.\d+)?|[^\d]/g) ?? [];
  let total = 0;
  let section = 0;
  let current: number | null = null;
  for (const t of tokens) {
    if (/^\d/.test(t)) {
      if (current != null) return null; // 숫자 둘이 붙었다 ("3 4")
      current = Number(t);
    } else if (t in DIGIT) {
      if (current != null) return null; // "삼사"는 수가 아니다
      current = DIGIT[t];
    } else if (t in SMALL) {
      section += (current ?? 1) * SMALL[t];
      current = null;
    } else if (t in BIG) {
      const sec = section + (current ?? 0);
      total += (sec || 1) * BIG[t];
      section = 0;
      current = null;
    } else return null;
  }
  return total + section + (current ?? 0);
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000));

/** 글 속 숫자 표기를 아라비아 숫자로 바꾼다 (띄어쓰기는 그대로) */
export function normalizeNumbers(text: string): string {
  const noComma = text.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  const converted = noComma.replace(RUN, (whole) => {
    // "3천이 넘었다", "실천이"의 끝 "이"는 조사다
    const tail = /[십백천만억]이$/.test(whole) ? '이' : '';
    const run = tail ? whole.slice(0, -1) : whole;
    const units = (run.match(/[십백천만억]/g) ?? []).length;
    if (!units) return whole;
    const body = run.trim();
    const first = body[0];
    // 아라비아 숫자로 시작하면 바꾼다 (3천, 1.2만). 한글 숫자로 시작하면 바로 뒤가 단위일 때만 (삼천, 이십)
    // 단위로 시작하면 단위가 둘 넘고 숫자가 있을 때만 (천이백, 만오천). "천천히", "만", "기억"은 그대로
    const ok = /\d/.test(first) || (first in DIGIT ? /^.\s?[십백천만억]/.test(body) : units >= 2 && /[영공일이삼사오육륙칠팔구]/.test(body));
    if (!ok) return whole;
    const v = parseKoreanNumber(body);
    if (v == null) return whole;
    const lead = run.match(/^\s*/)?.[0] ?? '';
    const trail = run.match(/\s*$/)?.[0] ?? '';
    return `${lead}${fmt(v)}${trail}${tail}`;
  });
  return converted.replace(/(\d)\s*(퍼센트|프로)/g, '$1%');
}

/** 견주기용으로 접는다: 숫자 표기를 맞추고, 소문자로, 띄어쓰기와 문장부호를 지운다 */
export function foldForMatch(text: string): string {
  return normalizeNumbers(text.toLowerCase()).replace(/[\s.,!?…~"'“”‘’「」『』()[\]·:;\-]/g, '');
}

/** 글에 든 숫자 값들 (표기를 맞춘 뒤). 연도도 숫자로 센다 */
export function numberValues(text: string): string[] {
  return (normalizeNumbers(text).match(/\d+(?:\.\d+)?/g) ?? []).map((n) => n.replace(/^0+(?=\d)/, ''));
}

/**
 * 짧은 구절이 긴 글에 들어 있는지. 글자 그대로, 또는 숫자 표기를 맞춘 뒤 들어 있으면 true.
 * 말로 한 답은 받아쓰기 오류가 있어 긴 구절(12자 넘게)은 두 글자씩 쪼갠 조각이 85% 넘게 있으면 들어 있다고 본다
 */
export function containsLoose(text: string, part: string): boolean {
  const p = foldForMatch(part);
  if (p.length < 2) return false;
  const t = foldForMatch(text);
  if (t.includes(p)) return true;
  if (p.length < 12) return false;
  const grams = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) grams.add(t.slice(i, i + 2));
  let hit = 0;
  for (let i = 0; i < p.length - 1; i++) if (grams.has(p.slice(i, i + 2))) hit++;
  return hit / (p.length - 1) >= 0.85;
}
