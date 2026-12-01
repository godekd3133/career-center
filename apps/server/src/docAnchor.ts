/**
 * 지원자 서류(이 회사 자소서, 표준 이력서, 경험 카드)에서 질문이 짚을 만한 "닻"을 찾는다.
 * 닻은 서류의 숫자(두 자리 이상이거나 단위가 붙은 숫자)와 서류에만 있는 고유 낱말(가게 이름, 프로젝트 이름, 한 일)이다.
 * 질문 만들기와 꼬리질문의 후처리가 "이 질문이 내 서류를 짚는지"를 이것으로 센다.
 *
 * 서류 글은 앱이 보내는 profileDigest 모양을 따른다 (digestProfile + withCoverLetter):
 * - "경험 - 제목 (곳, 기간): 상황 ... / 행동 ... / 결과 ..." 줄
 * - "이력서 원문:", "포트폴리오 원문:" 뒤의 글
 * - "OO에 낼 자기소개서:" 뒤의 글
 */

export type DocFrom = 'letter' | 'resume';
export interface DocLine {
  /** 서류에 적힌 문장 그대로 */
  text: string;
  from: DocFrom;
  /** 경험 카드 제목 (경험 줄일 때만) */
  title?: string;
}

const LETTER_HEAD = /^.{0,80}에 낼 자기소개서:\s*$/m;
const RAW_HEAD = /^(이력서 원문|포트폴리오 원문):\s*$/m;

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?。])\s+|\n+/)
    .map((s) => s.replace(/^\s*[-•*]\s*/, '').trim())
    .filter((s) => s.length >= 8);
}

/** 서류 글을 문장 단위로 나눈다. 이름, 희망 직무 같은 머리 줄은 질문 재료가 아니라 뺀다 */
export function docLines(digest: string): DocLine[] {
  if (!digest.trim()) return [];
  const out: DocLine[] = [];
  const head = LETTER_HEAD.exec(digest);
  const profile = head ? digest.slice(0, head.index) : digest;
  const letter = head ? digest.slice(head.index + head[0].length) : '';
  const raw = RAW_HEAD.exec(profile);
  const lines = (raw ? profile.slice(0, raw.index) : profile).split('\n');
  for (const line of lines) {
    // 곳 이름에 괄호가 또 있을 수 있다: "(스킨케어 스타트업 (체험형 인턴), 2025.07 - 2025.12)"
    const m = /^경험 - (.+?) \(.*\):\s*(상황 .*)$/.exec(line);
    if (!m) continue;
    for (const part of m[2].split(' / ')) {
      const body = part.replace(/^(상황|행동|결과|링크)\s*/, '').trim();
      if (!body || body === '-' || /^https?:/.test(body)) continue;
      for (const s of body.split(/(?<=[.!?])\s+/)) if (s.trim().length >= 6) out.push({ text: s.trim(), from: 'resume', title: m[1] });
    }
  }
  if (raw) for (const s of sentences(profile.slice(raw.index + raw[0].length))) out.push({ text: s, from: 'resume' });
  for (const s of sentences(letter)) out.push({ text: s, from: 'letter' });
  return out;
}

// ───────── 숫자 ─────────

const NUM = /\d[\d,]*(?:\.\d+)?/g;
const normNum = (n: string) => n.replace(/,/g, '').replace(/^0+(?=\d)/, '');
const isYear = (n: string) => /^(19|20)\d\d$/.test(n);

/** 글에 든 숫자 (쉼표와 앞 0은 뗀다) */
export function numbersOf(text: string): string[] {
  return [...text.matchAll(NUM)].map((m) => normNum(m[0]));
}

/** 질문을 서류에 잇는 숫자: 두 자리 이상이면 숫자만("1200"), 한 자리면 단위까지("2배", "9팩"). 연도는 뺀다 */
export function anchorNumbers(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*([가-힣%])?/g)) {
    const n = normNum(m[1]);
    if (isYear(n)) continue;
    if (n.replace('.', '').length >= 2) out.push(n);
    else if (m[2]) out.push(`${n}${m[2]}`);
  }
  return out;
}

// ───────── 고유 낱말 ─────────

const JOSA = ['에서는', '으로는', '이라고', '에서', '으로', '에게', '까지', '부터', '처럼', '라고', '이랑', '하고', '보다', '은', '는', '이', '가', '을', '를', '에', '의', '도', '만', '와', '과', '로', '랑'];

// 어느 지원자 서류에나 나오는 말. 이 말만 겹치면 "내 서류를 짚었다"고 보지 않는다
const COMMON = new Set(
  (
    '경험 상황 행동 결과 고객 회사 브랜드 마케팅 마케터 데이터 숫자 팀원 팀 일 생각 저는 제가 저 우리 이번 처음 직접 가장 정말 많이 함께 위해 통해 대한 그리고 하지만 이후 입사 지원 직무 업무 역할 ' +
    '프로젝트 문제 해결 성과 방법 이유 다시 확인 정확한 수치 예전 정도 평균 동안 만에 사람 모든 오래 세계 노력 능력 역량 책임감 소통 협업 열정 도전 성장 목표 계획 과정 분석 개선 기획 운영 관리 ' +
    '활동 참여 담당 진행 시작 이상 이하 매주 매일 주로 실제 당시 그때 지금 앞으로 좋은 새로운 작은 큰 더 잘 꼭 왜 어떻게 무엇 누구 언제 어디 얼마 본인 지원자 면접 질문 말씀 자기소개 자소서 이력서 ' +
    '대학 학교 수업 과제 동안에 사용 만들 만들어 정리 결론 의견 회의 부서 사람들 친구 선배 후배 고민 반응 결정 판단 실험 제안 효과 변화 차이 비교 기준'
  ).split(' '),
);

function stripJosa(w: string): string {
  for (const j of JOSA) if (w.length - j.length >= 2 && w.endsWith(j)) return w.slice(0, -j.length);
  return w;
}

// 말끝이 붙은 낱말(맡았어요, 늘렸습니다, 바꾸고)은 질문에 그대로 나오지 않아 닻으로 쓰지 않는다
const VERB_END = /(어요|아요|해요|예요|이에요|습니다|니다|었고|았고|했고|하고|하며|면서|있게|하는|했던|었던|된다|한다|였다|었다|았다|했다|으며|어서|아서|해서|려면|으면|겠다|지만|는데|은데|던|쓰고|바꾸고|만들고|읽고|보고|늘고|적고)$/;

function words(text: string): string[] {
  // 숫자 바로 뒤 단위("1,200명에서"의 "명에서")는 낱말로 보지 않는다
  return (text.match(/(?<![\d,.])[가-힣A-Za-z][가-힣A-Za-z0-9]+/g) ?? [])
    .filter((w) => !VERB_END.test(w))
    .map(stripJosa)
    .filter((w) => w.length >= 2);
}

/** 문장과 경험 제목을 함께 본다 (제목의 "인턴", "온기제과"도 그 경험의 말이다) */
const lineText = (l: DocLine) => (l.title ? `${l.title} ${l.text}` : l.text);

const squash = (s: string) => s.toLowerCase().replace(/[\s.,!?…~"'“”‘’()·]/g, '');

export interface DocAnchors {
  lines: DocLine[];
  /** 서류의 숫자 */
  numbers: Set<string>;
  /** 서류에만 있는 낱말 (공고, 회사 조사, 흔한 말에 있는 낱말은 뺀다) */
  words: Set<string>;
}

/**
 * 서류에서 닻을 모은다.
 * context: 공고 원문, 회사 조사처럼 서류가 아닌 글. 여기 나오는 낱말("식품", "비비고")은 서류에 있어도 서류를 짚었다고 보지 않는다
 */
export function docAnchors(digest: string, context = ''): DocAnchors {
  const lines = docLines(digest);
  const ctx = squash(context);
  const numbers = new Set(lines.flatMap((l) => anchorNumbers(l.text)));
  const ws = new Set<string>();
  for (const l of lines) for (const w of words(lineText(l))) if (!COMMON.has(w) && !ctx.includes(squash(w)) && !/^\d/.test(w)) ws.add(w);
  return { lines, numbers, words: ws };
}

export interface DocCite {
  /** 가장 많이 겹친 서류 문장 */
  line: DocLine;
  numbers: string[];
  words: string[];
}

/** 글이 짚은 서류의 숫자와 낱말 */
function hitsIn(text: string, a: DocAnchors): { numbers: string[]; words: string[] } {
  const nums = [...new Set(anchorNumbers(text))].filter((n) => a.numbers.has(n));
  const t = squash(text);
  const ws = [...a.words].filter((w) => t.includes(squash(w)));
  return { numbers: nums, words: ws };
}

/**
 * 글(질문)이 서류를 짚는지. 서류의 숫자 하나, 또는 서류에만 있는 낱말이 세 글자 이상 하나나 두 글자 둘이면 짚었다고 본다.
 * 짚었으면 가장 많이 겹친 서류 문장을 돌려준다 (질문의 내부 표시 docQuote)
 */
export function citedDoc(text: string, a: DocAnchors): DocCite | null {
  if (!a.lines.length) return null;
  const hit = hitsIn(text, a);
  const weight = hit.numbers.length * 2 + hit.words.reduce((s, w) => s + (w.length >= 3 ? 2 : 1), 0);
  if (weight < 2) return null;
  let best: DocCite | null = null;
  let bestScore = 0;
  for (const line of a.lines) {
    const lt = squash(lineText(line));
    const nums = hit.numbers.filter((n) => anchorNumbers(line.text).includes(n));
    const ws = hit.words.filter((w) => lt.includes(squash(w)));
    const score = nums.length * 2 + ws.length;
    if (score > bestScore) {
      bestScore = score;
      best = { line, numbers: nums, words: ws };
    }
  }
  return best;
}

/**
 * 글(질문과 답)과 이어지는 서류 문장. 서류에만 있는 낱말이나 숫자가 겹치는 문장을 많이 겹친 순서로.
 * 꼬리질문이 "자소서엔 ~라고 쓰셨는데"로 이을 재료다
 */
export function relatedDocLines(text: string, a: DocAnchors, max = 4): DocLine[] {
  const hit = hitsIn(text, a);
  if (!hit.numbers.length && !hit.words.length) return [];
  return a.lines
    .map((line) => {
      const lt = squash(lineText(line));
      const score = hit.numbers.filter((n) => anchorNumbers(line.text).includes(n)).length * 2 + hit.words.filter((w) => lt.includes(squash(w))).length + (anchorNumbers(line.text).length ? 0.5 : 0);
      return { line, score };
    })
    .filter((x) => x.score >= 1)
    .sort((x, y) => y.score - x.score)
    .slice(0, max)
    .map((x) => x.line);
}

// ───────── 서류 문장에서 짧은 인용 뽑기 ─────────

/** "늘렸습니다." → "늘렸다". 해요체나 다른 끝은 그대로 */
function plainEnding(s: string): string {
  // "~늘고", "~쓰고"로 끝나면 그 낱말을 뗀다 ("3,400명으로 늘고" → "3,400명으로")
  const ws = s.trim().split(/\s+/);
  if (ws.length >= 3 && /(고|며)[.,]?$/.test(ws[ws.length - 1])) s = ws.slice(0, -1).join(' ');
  return s
    .replace(/[.!?]+$/, '')
    .replace(/습니다$/, '다')
    .replace(/였어요$/, '였다')
    .replace(/었어요$/, '었다')
    .replace(/았어요$/, '았다')
    .replace(/했어요$/, '했다')
    .trim();
}

/** 구절 첫머리에 오면 어색한 말 ("만에 팔로워를", "됐고 쿠폰이") */
export const LEAD_SKIP = /^(만에|동안|정도|뒤에?|후에?|그|저는|제가|음|어)$|(고|며|서)$/;

/**
 * 서류 문장에서 질문에 넣을 짧은 구절을 뽑는다. 숫자가 있으면 그 숫자가 든 마디를, 없으면 문장 앞부분을.
 * 말끝은 "~다"로 맞춰 "'~늘렸다'고 쓰셨는데"처럼 이어지게 한다. 서류에 없는 말은 넣지 않는다 (낱말을 고르기만 한다)
 */
export function docPhrase(line: string, max = 30): string {
  const clauses = line.split(/,\s+|(?<=고)\s+(?=\S)/).map((c) => c.trim()).filter(Boolean);
  const withNum = clauses.find((c) => anchorNumbers(c).length) ?? clauses.find((c) => numbersOf(c).length);
  let pick = (withNum ?? clauses[0] ?? line).trim();
  const plain = plainEnding(pick);
  if (plain.length <= max) return plain;
  // 길면 마지막 숫자 낱말과 그 뒤 낱말 하나(늘렸다)를 남기고 앞을 덜어 낸다
  const ws = pick.split(/\s+/);
  const i = ws.map((w) => /\d/.test(w)).lastIndexOf(true);
  if (i >= 0) {
    const end = Math.min(ws.length, i + 2);
    let start = Math.max(0, end - 6);
    while (start < i && plainEnding(ws.slice(start, end).join(' ')).length > max) start++;
    while (start < i && LEAD_SKIP.test(ws[start])) start++;
    return plainEnding(ws.slice(start, end).join(' '));
  }
  pick = '';
  for (const w of ws) {
    if ((pick + ' ' + w).trim().length > max) break;
    pick = (pick + ' ' + w).trim();
  }
  return plainEnding(pick || ws[0]);
}

/** 받침이 있는 글자인지 (한글이 아니면 false) */
function hasBatchim(ch: string): boolean {
  const code = ch.charCodeAt(0) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
}

/** 인용 뒤에 붙는 말: '늘렸다'고, '입문반'이라고, '3,400명으로'라고 */
export function quoteTail(quote: string): string {
  const last = quote.trim().slice(-1);
  if (last === '다' || last === '요') return '고';
  return hasBatchim(last) ? '이라고' : '라고';
}

/** "자소서에", "이력서에" */
export function docLabel(from: DocFrom): string {
  return from === 'letter' ? '자소서' : '이력서';
}
