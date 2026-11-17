import { z } from 'zod';

/**
 * 영업 롤플레이: AI가 점주, 구매 담당자, MD 같은 까다로운 고객이 되어 반박하고, 지원자는 말이나 글로 설득한다.
 * 고객은 대화마다 숨은 필요(진열 공간, 마진, 회전율 같은)를 하나 갖고, 지원자가 물어서 알아내면 태도가 풀린다.
 * - 고객 대사와 결과 판단은 AI가 한다. 여기서는 질문 횟수 세기, 인용 확인, 걸린 시간 같은 셀 수 있는 것만 한다
 */

/** 내 차례 수. 4번은 꼭 주고받고, 6번이면 끝낸다 */
export const ROLEPLAY_MIN_TURNS = 4;
export const ROLEPLAY_MAX_TURNS = 6;
/** 한 번 말할 수 있는 시간. 1분 넘게 혼자 말하는 습관을 잡으려고 조금 넉넉히 두고 결과에서 짚는다 */
export const ROLEPLAY_TURN_SEC = 90;
/** 이보다 길게 한 번에 말하면 "혼자 오래 말했다"로 본다 */
export const ROLEPLAY_LONG_SEC = 60;

export const RoleplaySetup = z.object({
  customerRole: z.string().describe('고객 역할 (예: "편의점 점주", "대형마트 과자 MD", "병원 구매 담당자")'),
  customerName: z.string().describe('화면에 보일 호칭 (예: "김 사장님", "박 MD님", "이 과장님")'),
  place: z.string().describe('만나는 곳 한 줄 (예: "오후 3시, 손님이 뜸한 편의점 계산대 앞")'),
  product: z.string().describe('지원자가 파는 것. 회사 정보에 있는 실제 제품이면 그 이름 그대로'),
  fromCompany: z.boolean().describe('회사 정보에 나온 실제 제품이나 사업으로 만든 상황이면 true, 기본 상황(볼펜 등)이면 false'),
  brief: z.string().describe('지원자에게 보여 줄 상황 한두 문장, 해요체 (예: "신제품 ○○를 동네 편의점 점주에게 입점시켜 보세요.")'),
  personality: z.string().describe('고객 성격과 말투 한 줄 (지원자에게는 안 보임)'),
  hiddenNeed: z.string().describe('고객이 먼저 말하지 않는 진짜 사정 한 문장 (예: "음료 냉장고 칸이 꽉 차서 새 제품을 넣으려면 하나를 빼야 해요")'),
  needQuestions: z.array(z.string()).describe('이 사정을 알아낼 수 있는 질문 예시 2개 (끝나고 보여 줌)'),
  objections: z.array(z.string()).describe('고객이 쓸 반박 2~3개 (예: "비슷한 거 이미 있어요", "비싸네요")'),
  opening: z.string().describe('고객의 첫마디. 짧고 시큰둥하게, 한두 문장'),
});
export type RoleplaySetup = z.infer<typeof RoleplaySetup>;

export const RoleplayMood = z.enum(['cold', 'curious', 'open']);
export type RoleplayMood = z.infer<typeof RoleplayMood>;

export const RoleplayTurn = z.object({
  reply: z.string().describe('고객이 지금 할 말. 실제 점주나 담당자처럼 짧게, 1~3문장'),
  mood: RoleplayMood.catch('cold').describe('cold 시큰둥, curious 관심이 조금 생김, open 마음이 풀림'),
  needRevealed: z.boolean().catch(false).describe('이번 대답에서 고객이 숨은 사정을 털어놓았으면 true'),
  ended: z.boolean().catch(false).describe('고객이 대화를 끝냈으면 true (계약, 거절, 다음에 오라는 말)'),
});
export type RoleplayTurn = z.infer<typeof RoleplayTurn>;

export const RoleplayReview = z.object({
  headline: z.string().describe('이번 대화를 한 문장으로, 해요체'),
  listening: z.object({
    level: z.enum(['good', 'some', 'none']).catch('some').describe('good 고객 말을 거의 받아서 답함, some 가끔, none 거의 안 받음'),
    comment: z.string().describe('고객 말을 받아서 답했는지 한두 문장, 해요체'),
    moments: z
      .array(
        z.object({
          customer: z.string().describe('고객이 한 말 그대로 (대화에서 복사)'),
          mine: z.string().describe('그 바로 뒤 지원자가 한 말 그대로 (대화에서 복사, 한 문장)'),
          took: z.boolean().describe('지원자가 그 고객 말을 받아서 답했으면 true, 흘려 넘겼으면 false'),
          comment: z.string().describe('한 줄, 해요체'),
        }),
      )
      .describe('짚어 줄 순간 1~3개'),
  }),
  needFound: z.boolean().describe('지원자가 질문으로 고객의 숨은 사정을 알아냈으면 true'),
  needComment: z.string().describe('숨은 사정을 찾았는지, 어떤 질문이 통했거나 무엇을 물었으면 좋았을지 한두 문장'),
  fix: z.object({
    point: z.string().describe('다음에 고칠 점 딱 하나, 한 문장'),
    before: z.string().describe('고칠 점이 드러난 지원자의 말 그대로 (대화에서 복사)'),
    after: z.string().describe('그 말을 바꾼 예시. 지원자가 말하지 않은 제품 사실이나 숫자는 넣지 않기'),
  }),
  good: z.string().catch('').describe('잘한 점 한 줄. 없으면 빈 문자열'),
});
export type RoleplayReview = z.infer<typeof RoleplayReview>;

export interface RoleplayLine {
  speaker: 'customer' | 'me';
  text: string;
}

/** 롤플레이를 위로 올릴 직무인지 (영업, 영업관리, 영업지원, MD, 키어카운트, 바이어 같은) */
export function isSalesRole(role: string | null | undefined): boolean {
  if (!role) return false;
  return /영업|세일즈|sales|키\s*어카운트|key\s*account|\bKAM\b|\bMD\b|머천다이|바이어|buyer|상품\s*기획|유통|점포\s*개발|매장\s*관리|채널\s*관리|거래처|대리점|B2B/i.test(role);
}

// 의문문으로 끝나는 말끝 (물음표가 없는 받아쓰기에서도 잡게)
const ASK_END = /(까요?|나요|가요|는지요|던가요|던데요\?|습니까|ㅂ니까|니까\?|을까|일까|ㄹ까|는지|신가요|있으세요|없으세요|계세요|세요\?|죠\?|지요\?|어요\?|아요\?|에요\?|예요\?|요\?|\?)$/;
// 설명인지 질문인지 말끝만으로는 모를 때 (예: "어떤 걸 쓰세요", "몇 개 나가요")
const SOFT_END = /(세요|셔요|죠|지요|어요|아요|에요|예요|이에요|나|니|냐|래요|대요|요)$/;
const PLEA = /주(시면|실\s*수|시겠|면)\s*(안\s*)?(될까요|돼요|있을까요|있나요|어요|습니까|나요)$/;
const WH = /(어떤|어떻게|어떠|어때|뭐|뭘|무엇|무슨|얼마|몇|언제|어디|왜|누가|누구|어느|혹시)/;

/** 말을 문장으로 나눈다. 받아쓰기는 마침표가 없을 수 있어 "요", "니다" 뒤 띄어쓰기도 끊는 자리로 본다 */
export function saidSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.?!。])\s*|(?<=(?:요|니다|죠|까))\s+(?=[가-힣A-Za-z0-9"'“])/)
    .map((s) => s.trim())
    .filter((s) => s.replace(/[^가-힣A-Za-z0-9]/g, '').length >= 2);
}

/** 한 문장이 고객에게 묻는 말인지 */
export function isQuestion(sentence: string): boolean {
  const s = sentence.trim().replace(/[.!~…\s]+$/, '');
  if (!s) return false;
  // "받아 주시면 안 될까요"처럼 들여 달라고 조르는 말은 고객에게 묻는 질문으로 세지 않는다
  if (PLEA.test(s.replace(/\?$/, '')) && !WH.test(s)) return false;
  if (s.endsWith('?')) return true;
  if (ASK_END.test(s)) {
    // "~다니까", "~거니까"처럼 이유를 대는 말끝은 질문이 아니다
    if (/(니까|으니까|거니까|다니까)$/.test(s) && !WH.test(s)) return false;
    // "~는지"로 끝나도 "궁금한지 모르겠지만" 같은 말은 드물어 질문으로 본다
    return true;
  }
  return SOFT_END.test(s) && WH.test(s);
}

/** 내 말에서 질문한 문장들 */
export function questionsIn(text: string): string[] {
  return saidSentences(text).filter(isQuestion);
}

export interface RoleplayStats {
  myTurns: number;
  /** 고객에게 질문한 횟수 (문장 수) */
  questions: number;
  /** 질문한 문장 그대로 */
  questionLines: string[];
  /** 처음 질문한 내 차례 (1부터). 한 번도 안 했으면 null */
  firstQuestionTurn: number | null;
  /** 질문 없이 설명만 한 내 차례 수 */
  pitchOnlyTurns: number;
}

export function roleplayStats(lines: RoleplayLine[]): RoleplayStats {
  const mine = lines.filter((l) => l.speaker === 'me');
  const perTurn = mine.map((l) => questionsIn(l.text));
  const first = perTurn.findIndex((q) => q.length > 0);
  return {
    myTurns: mine.length,
    questions: perTurn.reduce((n, q) => n + q.length, 0),
    questionLines: perTurn.flat(),
    firstQuestionTurn: first < 0 ? null : first + 1,
    pitchOnlyTurns: perTurn.filter((q) => q.length === 0).length,
  };
}

const squash = (s: string) => s.replace(/[\s"'“”‘’.,!?~…·]/g, '');

/** AI가 "그대로 옮겼다"는 말이 실제로 그 사람 말에 있는지. 짧은 고객 말("비싸네요")도 확인한다 */
export function quoteIn(quote: string | null | undefined, lines: string[]): boolean {
  const q = squash(quote ?? '');
  if (q.length < 2) return false;
  const all = lines.map(squash);
  if (all.some((l) => l.includes(q))) return true;
  // 앞뒤만 조금 다른 긴 인용은 가운데 핵심 구간으로 확인
  if (q.length >= 16) {
    const mid = q.slice(Math.floor(q.length * 0.2), Math.ceil(q.length * 0.8));
    return all.some((l) => l.includes(mid));
  }
  return false;
}

/** "3분 20초" */
export function formatElapsed(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m === 0) return `${s}초`;
  return s ? `${m}분 ${s}초` : `${m}분`;
}

/** 다음 내 차례가 몇 번째인지 보고 고객이 대화를 마무리할 때인지 */
export function roleplayShouldClose(myTurns: number, customerEnded: boolean): boolean {
  if (myTurns >= ROLEPLAY_MAX_TURNS) return true;
  return customerEnded && myTurns >= ROLEPLAY_MIN_TURNS;
}

export interface RoleplayContext {
  company: string;
  role: string;
  /** 회사가 하는 일 */
  summary: string;
  /** 제품, 브랜드, 최근 소식 한 줄씩 */
  products: string[];
  news: string[];
  posting: string;
}

/**
 * 목표의 회사 조사와 공고에서 상황을 만들 재료를 모은다. 회사 정보가 없으면 빈 재료라 기본 상황(볼펜 등)이 된다.
 * 회사 조사에 제품 목록이 붙어 있으면(products 같은 칸) 함께 쓴다
 */
export function roleplayContext(goal: { company: string; role: string; postingText?: string; research?: { companySummary: string; recentNews?: { title: string }[] } & Record<string, unknown> } | null | undefined): RoleplayContext | null {
  if (!goal) return null;
  const r = goal.research;
  const products: string[] = [];
  for (const key of ['products', 'productLines', 'newProducts']) {
    const v = r?.[key];
    if (!Array.isArray(v)) continue;
    for (const p of v) {
      const text = typeof p === 'string' ? p : p && typeof p === 'object' ? [(p as Record<string, unknown>).name, (p as Record<string, unknown>).description ?? (p as Record<string, unknown>).note].filter((x) => typeof x === 'string' && x).join(': ') : '';
      if (text) products.push(text.slice(0, 160));
    }
  }
  return {
    company: goal.company,
    role: goal.role,
    summary: r?.companySummary ?? '',
    products: products.slice(0, 10),
    news: (r?.recentNews ?? []).map((n) => n.title).filter(Boolean).slice(0, 3),
    posting: (goal.postingText ?? '').slice(0, 3000),
  };
}

/** 저장해 두는 지난 롤플레이 한 줄 */
export interface RoleplayLog {
  id: string;
  date: string;
  product: string;
  customerRole: string;
  questions: number;
  needFound: boolean;
  elapsedMs: number;
}
