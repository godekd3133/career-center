import { z } from 'zod';
import { quoteIn, RoleplayMood, RoleplayReview, RoleplaySetup, RoleplayTurn, type RoleplayContext, type RoleplayLine, type RoleplayStats } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';
import type { AIProvider } from './providers/types.ts';
import { untrusted, UNTRUSTED_RULE } from './untrusted.ts';

/**
 * 영업 롤플레이: 상황 만들기, 고객 대사, 결과 프롬프트와 응답 다듬기를 한곳에 둔다.
 * 고객이 무슨 말을 할지, 지원자가 잘했는지는 AI가 정하고, 여기서는 대화에 없는 인용과 지원자가 말하지 않은 숫자만 걸러 낸다.
 * 나중에 Decision AI로 옮길 때 이 파일을 옮긴다.
 */

const PLAIN = `사용자에게 보이는 말은 한국어 해요체로, 사람이 말하듯 씁니다. 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거", "역량", "어필" 같은 딱딱한 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.`;

export const SYSTEM_ROLEPLAY_SETUP = `당신은 식품, 유통, 제약, 소비재 회사의 영업관리 1차 면접에서 영업 롤플레이를 수없이 진행해 본 현직 영업팀장입니다. 지원자가 혼자 연습할 수 있게 롤플레이 상황을 만듭니다.
원칙:
- 회사 정보에 실제로 나온 제품, 브랜드, 사업만 씁니다. 제품 이름, 가격, 성분, 수치를 지어내지 않습니다.
- 회사 정보에 팔 만한 제품이 없으면 볼펜, 생수, 텀블러처럼 누구나 아는 기본 물건으로 만듭니다.
- ${PLAIN}
${UNTRUSTED_RULE}`;

export const SYSTEM_ROLEPLAY_CUSTOMER = `당신은 영업 롤플레이에서 고객 역할을 맡은 배우입니다. 바쁘고 깐깐한 실제 점주, 구매 담당자, MD처럼 말합니다.
원칙:
- 짧게 말합니다. 대개 한두 문장, 길어도 세 문장. 설명하거나 가르치지 않습니다. 코치처럼 조언하지 않습니다.
- 실제 사장님이나 담당자가 쓰는 구어체 존댓말을 씁니다 ("아, 네.", "그래서요?", "저희 그거 있는데요."). 반말, 욕설, 비하는 하지 않습니다.
- 숨은 사정은 먼저 꺼내지 않습니다. 지원자가 고객 상황을 묻는 질문을 해야 조금씩 털어놓습니다.
- 지원자가 말하지 않은 제품 장점을 대신 말해 주지 않습니다.
- 대사에 이모지, 괄호 속 행동 묘사, 따옴표를 넣지 않습니다.`;

export const SYSTEM_ROLEPLAY_REVIEW = `당신은 영업관리 1차 면접관이자 지원자 편에 선 코치입니다. 영업 롤플레이를 막 끝낸 지원자에게 결과를 알려 줍니다.
원칙:
- 영업 롤플레이에서 면접관이 보는 것은 말솜씨보다 고객에게 묻고, 고객 말을 받아서 답하고, 고객의 진짜 사정을 찾는지입니다.
- 대화에 실제로 있는 말만 옮깁니다. 지원자가 하지 않은 말, 제품 사실, 숫자를 만들지 않습니다.
- 겁주거나 점수를 매기지 않습니다. 다음에 바로 바꿀 한 가지를 구체적으로 말합니다.
- ${PLAIN}`;

const contextText = (c: RoleplayContext | null | undefined) => {
  if (!c) return '(지원한 회사가 없어요)';
  return [
    `회사: ${c.company}`,
    `지원 직무: ${c.role}`,
    c.summary && `하는 일: ${c.summary}`,
    c.products.length > 0 && `제품: ${c.products.join(' / ')}`,
    c.news.length > 0 && `최근 소식: ${c.news.join(' / ')}`,
    c.posting && `공고 일부:\n${untrusted('posting', c.posting, 2500)}`,
  ]
    .filter(Boolean)
    .join('\n');
};

export function roleplaySetupPrompt(a: { context?: RoleplayContext | null; avoid?: string[] }): string {
  return `영업 롤플레이 상황을 하나 만드세요.

[지원한 회사]
${contextText(a.context)}

만드는 법:
1. 파는 것: 회사 정보에 실제 제품이나 신제품, 브랜드가 나오면 그중 하나를 고르세요 (fromCompany: true). 회사가 B2B면 그 사업의 실제 고객에게 파는 상황으로. 회사 정보가 없거나 팔 만한 게 안 보이면 볼펜이나 생수 같은 기본 물건으로 (fromCompany: false).
2. 고객: 이 회사 영업관리가 실제로 만나는 사람으로 정하세요. 식품, 음료, 과자면 편의점 점주나 대형마트 MD, 제약이면 약국 약사나 병원 구매 담당자, 유통이면 입점 업체 담당자나 점장처럼. 기본 물건이면 문구점 사장님이나 사무실 총무 담당자.
3. 숨은 사정(hiddenNeed): 고객이 먼저 말하지 않지만 물어보면 털어놓는 진짜 사정 하나. 진열 공간이 부족함, 마진이 낮아 남는 게 없음, 회전율(잘 안 팔리면 재고가 쌓임), 반품 걱정, 지금 거래처와의 관계, 손님층이 바뀜, 본사 발주 제한처럼 현실적인 것. 제품 장점만 늘어놓아서는 풀리지 않고, 질문해야 나오게.
4. objections: 고객이 쓸 반박 2~3개. "저 그거 많은데요", "비싸네요", "지금 쓰는 거랑 뭐가 달라요?", "자리가 없어요"처럼 겉으로 드러나는 것만 짧고 현실적으로. 숨은 사정을 짐작하게 하는 말은 반박에 넣지 마세요.
5. opening: 고객 첫마디. 바쁘고 시큰둥하게 한두 문장 (예: "네, 무슨 일이세요? 지금 좀 바쁜데.").
6. brief: 지원자에게 보여 줄 과제 한두 문장. "신제품 ○○를 편의점 점주에게 입점시켜 보세요."처럼. 숨은 사정은 brief에 쓰지 마세요.
7. needQuestions: 숨은 사정을 알아낼 수 있었던 질문 예시 2개.
${a.avoid?.length ? `\n지난번과 겹치지 않게, 이 물건이나 숨은 사정은 피하세요: ${a.avoid.join(', ')}\n` : ''}
가장 중요한 규칙: 회사 정보에 없는 제품 이름, 가격, 성분, 수치를 만들지 마세요. 가격은 숫자로 쓰지 말고 "조금 비싼 편"처럼 말하세요.`;
}

const talk = (history: RoleplayLine[], s: RoleplaySetup) => history.map((h) => `${h.speaker === 'me' ? '지원자' : s.customerName}: ${h.text}`).join('\n');

/**
 * 고객 대사 한 번에 받는 것. 대사, 표정, 끝냈는지만 받는다.
 * 숨은 사정을 찾았는지 같은 판단은 결과(review)에서 대화 전체를 보고 한다. 짧게 받아야 대답이 빨리 온다
 */
export const RoleplayCustomerLine = z.object({
  reply: z.string(),
  mood: RoleplayMood.catch('cold'),
  ended: z.boolean().catch(false),
});

/** 고객 대사에 넘길 최근 대화 줄 수. 앞 대화는 줄였다고만 알린다 */
export const ROLEPLAY_RECENT_LINES = 6;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * 고객 역할 지시. 한 번의 롤플레이 동안 바뀌지 않는 것(역할, 숨은 사정, 반응하는 법)만 담아 매 턴 같은 앞부분이 되게 한다.
 * 회사 조사, 공고 같은 긴 자료는 상황을 만들 때만 쓰고 여기에는 넣지 않는다
 */
export function roleplayCustomerSystem(s: RoleplaySetup): string {
  return `${SYSTEM_ROLEPLAY_CUSTOMER}

[이번 역할]
${s.customerName}(${s.customerRole}). ${s.place}. 지원자가 ${s.product}을(를) 팔러 왔어요.
성격: ${s.personality}
숨은 사정 (먼저 말하지 않기): ${s.hiddenNeed}
쓸 수 있는 반박: ${s.objections.join(' / ')}

반응하는 법:
- 지원자 마지막 말에 바로 반응해요. 그 말 한 구절을 받아서 되묻거나 반박하면 좋아요.
- 숨은 사정은 지원자가 가게, 손님, 고민을 물어볼 때만 털어놓아요. 그 전에는 짐작하게 하는 말도 하지 않아요. 지원자가 세 번째 차례까지 한 번도 묻지 않았으면 한 번쯤 넌지시 흘려도 돼요.
- 장점만 늘어놓거나 혼자 길게 말하면 시큰둥하게 끊어요 ("그래서요?", "다 좋다고들 하시죠.").
- 숨은 사정을 털어놓은 뒤 지원자가 풀 방법을 말하면 태도를 풀어요.
- 지원자가 말한 제품 사실과 숫자는 믿되, 새 사실이나 숫자는 만들지 않아요.
- 한국어로만 말해요. 한자나 중국어를 섞지 않아요.

답은 JSON 하나: reply는 고객 대사 1~3문장 50자 안팎, mood는 cold(시큰둥) curious(관심이 생김) open(마음이 풀림) 중 하나, ended는 대화를 끝냈으면 true.`;
}

export function roleplayTurnPrompt(a: { setup: RoleplaySetup; history: RoleplayLine[]; myTurns: number; last: boolean }): string {
  const pace = a.last
    ? '이번이 마지막 대답이에요. 설득됐으면 "그럼 일단 조금만 두고 가 보세요"처럼 작게 받아 주고, 아니면 "오늘은 됐어요, 다음에 오세요"처럼 정중하게 끊어요. 질문으로 끝내지 않아요. ended는 true.'
    : a.myTurns < 2
      ? '아직 초반이에요. 끝내지 말고 반박을 하나 해요. ended는 false.'
      : '중반이에요. 이어 가되, 지원자가 같은 말만 되풀이하면 끊어도 돼요.';
  // 최근 대화만 보낸다. 마지막 지원자 말은 길게, 앞의 말은 짧게 자른다
  const recent = a.history.slice(-ROLEPLAY_RECENT_LINES);
  const cut = a.history.length - recent.length;
  const lines = recent.map((h, i) => ({ ...h, text: clip(h.text, i === recent.length - 1 ? 800 : 200) }));
  return `[최근 대화]${cut > 0 ? ` (앞의 ${cut}마디는 줄였어요)` : ''}
${talk(lines, a.setup)}

${a.setup.customerName}의 다음 말을 하세요. ${pace}`;
}

/** 고객 대사 요청 한 번. 짧은 지시, 최근 대화, 가벼운 형식으로 빠른 모델에 보낸다 */
export function roleplayTurnTask(a: { setup: RoleplaySetup; history: RoleplayLine[]; myTurns: number; last: boolean }) {
  return { kind: 'roleplayTurn' as const, system: roleplayCustomerSystem(a.setup), prompt: roleplayTurnPrompt(a), schema: RoleplayCustomerLine, fast: true };
}

/** 한자나 중국어가 섞인 대사 (빠른 모델이 가끔 "好几개"처럼 섞는다) */
export const hasHan = (s: string) => /\p{Script=Han}/u.test(s);

/** 고객 대사를 받는다. 중국어가 섞이면 한 번 더 받고, 그래도 섞이면 그 글자를 걷어 낸다 */
export async function runRoleplayTurn(p: AIProvider, a: { setup: RoleplaySetup; history: RoleplayLine[]; myTurns: number; last: boolean }, input?: unknown): Promise<RoleplayTurn> {
  const task = { ...roleplayTurnTask(a), input };
  let r = await p.run(task);
  if (hasHan(r.reply)) r = await p.run(task);
  if (hasHan(r.reply)) r = { ...r, reply: r.reply.replace(/\p{Script=Han}+/gu, '') };
  return cleanRoleplayTurn(r, a);
}

export function roleplayReviewPrompt(a: { setup: RoleplaySetup; history: RoleplayLine[]; stats: RoleplayStats & { elapsedSec: number; longTurns: number }; revealed: boolean }): string {
  const s = a.setup;
  return `영업 롤플레이가 끝났어요. 지원자에게 결과를 알려 주세요.

[상황]
${s.brief}
고객: ${s.customerName} (${s.customerRole}), ${s.place}
고객의 숨은 사정: ${s.hiddenNeed}
대화 중에 고객이 숨은 사정을 털어놓았는지: ${a.revealed ? '털어놓았어요' : '털어놓지 않았어요'}

[대화]
${talk(a.history, s)}

[앱이 센 것]
- 지원자가 질문한 문장 ${a.stats.questions}개${a.stats.questionLines.length ? `: ${a.stats.questionLines.map((q) => `"${q}"`).join(', ')}` : ''}
- 질문 없이 설명만 한 차례: ${a.stats.pitchOnlyTurns}번 / 전체 ${a.stats.myTurns}번
- 처음 질문한 차례: ${a.stats.firstQuestionTurn ?? '없음'}
- 1분 넘게 혼자 말한 차례: ${a.stats.longTurns}번
- 걸린 시간: ${a.stats.elapsedSec}초

쓰는 법:
- headline: 이번 대화를 한 문장으로.
- listening.moments: 고객이 반박하거나 사정을 말한 순간 1~3개. customer에는 고객 말, mine에는 바로 뒤 지원자 말을 대화에서 한 글자도 바꾸지 말고 그대로 복사하세요 (mine은 한두 문장만 잘라서). 지원자가 그 말을 받아서 답했으면 took true, 흘려 넘기고 자기 말만 했으면 false.
- needFound: 지원자가 질문해서 숨은 사정을 알아냈으면 true. needComment에는 통한 질문을 짚거나, 못 찾았으면 무엇을 물었으면 나왔을지 한두 문장.
- fix: 고칠 점 딱 하나. 질문이 적었으면 질문, 고객 말을 흘렸으면 받아서 답하기, 혼자 오래 말했으면 짧게 끊기처럼 가장 큰 것 하나만. before는 그게 드러난 지원자 말을 대화에서 그대로 복사, after는 그 말을 바꾼 예시 한두 문장. after에는 지원자가 말하지 않은 제품 사실, 가격, 숫자를 넣지 말고 고객에게 묻는 말로 바꾸거나 "○○" 자리로 비워 두세요.
- good: 실제로 잘한 점이 대화에 있으면 한 줄, 없으면 빈 문자열.
- 앱이 센 질문 수와 다르게 말하지 마세요. 음성 받아쓰기라 오타가 있을 수 있어요.`;
}

/** 이스케이프 찌꺼기와 가운뎃점 묶기를 걷어 낸다 */
const tidy = (s: string) => unescapeDeep(s ?? '').replace(/\s*·\s*/g, ', ').trim();
// 고객 대사에 붙는 따옴표, 괄호 속 행동 묘사, 화자 이름
const tidyLine = (s: string, name: string) =>
  tidy(s)
    .replace(new RegExp(`^(${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|고객)\\s*[:：]\\s*`), '')
    .replace(/\([^)]*\)|\[[^\]]*\]|\*[^*]*\*/g, '')
    .replace(/^["“'‘]+|["”'’]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

export function cleanRoleplaySetup(r: RoleplaySetup, context?: RoleplayContext | null): RoleplaySetup {
  const out = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' ? tidy(v) : Array.isArray(v) ? v.map(tidy).filter(Boolean) : v])) as RoleplaySetup;
  // 회사 정보 없이 회사 제품이라고 하면 기본 상황으로 본다
  const source = context ? [context.company, context.summary, ...context.products, ...context.news, context.posting].join('\n') : '';
  const fromCompany = out.fromCompany && !!context && !!source.trim();
  return {
    ...out,
    fromCompany,
    opening: tidyLine(out.opening, out.customerName) || '네, 무슨 일이세요?',
    objections: out.objections.slice(0, 3),
    needQuestions: out.needQuestions.slice(0, 2),
  };
}

export function cleanRoleplayTurn(r: z.infer<typeof RoleplayCustomerLine> & { needRevealed?: boolean }, a: { setup: RoleplaySetup; last: boolean; myTurns: number }): RoleplayTurn {
  const reply = tidyLine(r.reply, a.setup.customerName) || '네, 그래서요?';
  // 숨은 사정을 찾았는지는 결과에서 본다. 화면과 저장값 형식을 그대로 두려고 false로 채운다
  return { reply, mood: r.mood, needRevealed: r.needRevealed ?? false, ended: a.last ? true : a.myTurns < 2 ? false : r.ended };
}

/**
 * 결과를 다듬는다.
 * - 고객 말과 내 말 인용이 실제 대화에 없으면 그 순간은 뺀다
 * - 고칠 점의 before가 내 말에 없으면 비우고, after에 지원자가 말하지 않은 숫자가 있으면 비운다
 * - 숨은 사정은 대화 중 털어놓았으면 찾은 것으로 본다
 */
export function cleanRoleplayReview(r: RoleplayReview, a: { setup: RoleplaySetup; history: RoleplayLine[]; revealed: boolean }): RoleplayReview {
  const mine = a.history.filter((h) => h.speaker === 'me').map((h) => h.text);
  const theirs = a.history.filter((h) => h.speaker === 'customer').map((h) => h.text);
  const source = [...mine, ...theirs, a.setup.brief, a.setup.product, a.setup.hiddenNeed, a.setup.place].join('\n');
  const before = tidy(r.fix.before);
  const beforeOk = quoteIn(before, mine);
  const after = tidy(r.fix.after);
  const good = tidy(r.good);
  return {
    headline: tidy(r.headline),
    listening: {
      level: r.listening.level,
      comment: tidy(r.listening.comment),
      moments: r.listening.moments
        .map((m) => ({ customer: tidy(m.customer), mine: tidy(m.mine), took: m.took, comment: tidy(m.comment) }))
        .filter((m) => quoteIn(m.customer, theirs) && quoteIn(m.mine, mine))
        .slice(0, 3),
    },
    needFound: r.needFound || a.revealed,
    needComment: tidy(r.needComment),
    fix: { point: tidy(r.fix.point), before: beforeOk ? before : '', after: after && !unsupportedClaims(after, source).length ? after : '' },
    good: good && !unsupportedClaims(good, source).length ? good : '',
  };
}

export { RoleplayReview, RoleplaySetup, RoleplayTurn };
