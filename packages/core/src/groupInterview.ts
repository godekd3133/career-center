import { z } from 'zod';
import { countSyllables } from './speech.ts';
import { isOffLimitsQuestion } from './tough.ts';

/**
 * 조별 인성면접: 지원자 다섯 명이 한 줄로 앉아 15분 동안 같은 질문에 돌아가며 답한다.
 * AI 지원자 넷의 답을 먼저 듣고 내 차례가 오며, 끝나면 내가 몇 번 몇 초 말했는지를 다른 지원자와 견줘 보여 준다.
 * - 질문과 AI 지원자의 답, 끝난 뒤 고칠 점은 AI가 만든다. 여기서는 순서, 거르기, 시간 어림, 견주기만 한다
 * - AI 지원자는 너무 매끄럽지 않게: 짧게 끝내는 사람, 숫자를 넣는 사람, 평범한 사람, 길게 돌려 말하는 사람이 섞인다
 */

export const GROUP_MINUTES = 15;
/** 나를 뺀 AI 지원자 수 */
export const GROUP_MEMBERS = 4;
/** AI가 만드는 인성 질문 수. 끝에 "마지막으로 하고 싶은 말"을 하나 더 붙인다 */
export const GROUP_QUESTIONS = 3;
/** 내 답 한 번의 제한 시간 */
export const GROUP_TURN_SEC = 60;

export const GroupStyle = z.enum(['short', 'numbers', 'plain', 'long']);
export type GroupStyle = z.infer<typeof GroupStyle>;

/** 자리마다 말하는 방식. 이름표 아래 작게 보인다 */
export const GROUP_STYLE_LABEL: Record<GroupStyle, string> = {
  short: '짧게 끝내는 편',
  numbers: '숫자를 넣는 편',
  plain: '무난하게 말하는 편',
  long: '길게 돌려 말하는 편',
};

/** 자리 순서와 말하는 방식 (지원자 A부터) */
export const GROUP_SEATS: { name: string; style: GroupStyle }[] = [
  { name: '지원자 A', style: 'plain' },
  { name: '지원자 B', style: 'numbers' },
  { name: '지원자 C', style: 'short' },
  { name: '지원자 D', style: 'long' },
];

export const GROUP_CLOSING = '마지막으로 하고 싶은 말 있는 분은 손 들고 말씀해 주세요.';

/** 질문과 AI 지원자 답 (AI 응답) */
export const GroupSetup = z.object({
  questions: z
    .array(
      z.object({
        text: z.string().describe('면접관이 다섯 명에게 똑같이 묻는 인성 질문 한 문장, 40자 안팎'),
        intent: z.string().catch('').describe('이 질문으로 보려는 것 한 문장'),
      }),
    )
    .describe(`인성 질문 ${GROUP_QUESTIONS}개`),
  members: z
    .array(
      z.object({
        name: z.string().describe('지원자 A, 지원자 B처럼 받은 이름 그대로'),
        intro: z.string().catch('').describe('어떤 지원자인지 15자 안팎 (예: "물류센터 2년, 지게차 자격")'),
        answers: z.array(z.string()).describe('질문마다 이 지원자가 하는 답, 질문 순서대로'),
        closing: z.string().catch('').describe('"마지막으로 하고 싶은 말"에 손을 들면 그 말, 안 들면 빈 문자열'),
      }),
    )
    .describe(`AI 지원자 ${GROUP_MEMBERS}명`),
});
export type GroupSetup = z.infer<typeof GroupSetup>;

/** 끝난 뒤 돌아보기 (AI 응답) */
export const GroupReview = z.object({
  heard: z.string().describe('면접관 자리에서 내 답들이 다른 지원자 사이에서 어떻게 들렸을지 한두 문장'),
  fix: z.string().describe('다음에 고칠 점 딱 하나, 내 말을 따옴표로 짚어 한 문장'),
  example: z.string().describe('그 점을 고쳐 따라 할 예시 한두 문장. 내가 말한 사실만, 모르는 건 괄호 빈칸'),
  bestLine: z.string().catch('').describe('내 답에서 가장 괜찮았던 말을 글자 그대로. 없으면 빈 문자열'),
});
export type GroupReview = z.infer<typeof GroupReview>;

export interface GroupQuestion {
  text: string;
  intent: string;
  /** 마지막 질문처럼 손 든 사람만 답한다 */
  volunteer?: boolean;
}

export interface GroupLine {
  /** '나' 또는 지원자 이름, 면접관은 '면접관' */
  speaker: string;
  text: string;
  /** 몇 번째 질문의 답인지 */
  question: number;
  /** 말한 시간(초). 내 말은 잰 시간, AI 지원자와 글로 쓴 답은 글자 수로 어림한다 */
  sec: number;
  typed?: boolean;
}

export const ME = '나';
export const INTERVIEWER = '면접관';

/** 보통 말속도(분당 310음절, 연습 탭 편한 속도의 가운데)로 읽었을 때 걸리는 초 */
export function spokenSec(text: string): number {
  const n = countSyllables(text);
  return n ? Math.max(1, Math.round((n / 310) * 60)) : 0;
}

/** 질문마다 내가 몇 번째로 답하는지. 앞사람 답을 먼저 듣게 처음은 넷째, 다음은 셋째, 다음은 마지막 */
const MY_SLOTS = [3, 2, 4, 1];

/**
 * 한 질문에서 답하는 순서. 지원자 자리는 질문마다 한 칸씩 돌고, 나는 MY_SLOTS 자리에 들어간다.
 * 손 드는 질문은 손 든 AI 지원자 하나 다음에 내가 고르고, 나머지 손 든 사람이 이어 간다
 */
export function groupOrder(questionIndex: number, names: string[], volunteers?: string[]): string[] {
  if (volunteers) {
    const v = names.filter((n) => volunteers.includes(n));
    return v.length ? [v[0], ME, ...v.slice(1)] : [ME];
  }
  const k = questionIndex % Math.max(1, names.length);
  const rotated = [...names.slice(k), ...names.slice(0, k)];
  const at = Math.min(MY_SLOTS[questionIndex % MY_SLOTS.length], rotated.length);
  return [...rotated.slice(0, at), ME, ...rotated.slice(at)];
}

const tidy = (s: string) => (s ?? '').replace(/\s*·\s*/g, ', ').replace(/\s+/g, ' ').trim();

const FALLBACK_QUESTIONS: GroupQuestion[] = [
  { text: '본인 장점 하나를 일했던 경험과 함께 말씀해 주세요.', intent: '장점을 실제로 한 일로 보여 주는지' },
  { text: '같이 일하는 사람과 생각이 달랐을 때 어떻게 하셨어요?', intent: '부딪혔을 때 어떻게 풀어 가는지' },
  { text: '정해진 규칙이 비효율적이라고 느끼면 어떻게 하실 거예요?', intent: '규칙을 지키면서 고칠 점을 말하는 방법' },
];
const FALLBACK_ANSWER: Record<GroupStyle, string> = {
  short: '저는 맡은 일은 끝까지 하는 편입니다. 이상입니다.',
  numbers: '전에 일할 때 하루 목표를 정해 두고 매일 확인했습니다. 그래서 맡은 일을 빠뜨린 적이 거의 없습니다.',
  plain: '저는 성실한 편이라고 생각합니다. 시간 약속을 잘 지키고, 모르는 건 바로 물어보면서 일했습니다.',
  long: '음, 저는 그런 상황이 오면 일단 이야기를 들어 보는 편인데요, 그게 꼭 맞는 방법인지는 모르겠지만, 그래도 서로 얘기해 보면 대부분은 풀렸던 것 같습니다.',
};

/**
 * AI가 만든 질문과 답을 다듬는다.
 * - 결혼, 나이, 가족처럼 물어서는 안 되는 질문은 버리고, 모자라면 기본 질문으로 채운다
 * - 지원자는 자리 순서대로 이름과 말하는 방식을 붙이고, 빠진 답은 그 방식의 기본 답으로 채운다
 * - 마지막에 손 드는 질문을 붙인다. 모두 손 들었으면 짧게 끝내는 사람은 내린다
 */
export function cleanGroupSetup(raw: GroupSetup): { questions: GroupQuestion[]; members: { name: string; style: GroupStyle; intro: string; answers: string[]; closing: string }[] } {
  const seen = new Set<string>();
  const picked: { q: GroupQuestion; i: number }[] = [];
  (raw.questions ?? []).forEach((q, i) => {
    const text = tidy(q.text);
    const key = text.replace(/\s/g, '');
    if (!text || text.length > 120 || isOffLimitsQuestion(text) || seen.has(key)) return;
    seen.add(key);
    picked.push({ q: { text, intent: tidy(q.intent) }, i });
  });
  const kept = picked.slice(0, GROUP_QUESTIONS);
  const questions = [...kept.map((x) => x.q)];
  for (const f of FALLBACK_QUESTIONS) if (questions.length < GROUP_QUESTIONS && !questions.some((q) => q.text === f.text)) questions.push(f);
  const members = GROUP_SEATS.map((seat, k) => {
    const got = raw.members?.find((m) => tidy(m.name) === seat.name) ?? raw.members?.[k];
    const answers = questions.map((_, qi) => {
      const from = qi < kept.length ? kept[qi].i : -1;
      const a = tidy(from >= 0 ? (got?.answers?.[from] ?? '') : '').slice(0, 400);
      return a || FALLBACK_ANSWER[seat.style];
    });
    return { name: seat.name, style: seat.style, intro: tidy(got?.intro ?? '').slice(0, 40), answers, closing: tidy(got?.closing ?? '').slice(0, 300) };
  });
  if (members.every((m) => m.closing)) members.forEach((m) => m.style === 'short' && (m.closing = ''));
  return { questions: [...questions, { text: GROUP_CLOSING, intent: '손 들고 한마디 더 하는지', volunteer: true }], members };
}

export interface GroupStat {
  speaker: string;
  /** 말한 횟수 */
  turns: number;
  /** 말한 시간(초) */
  sec: number;
}

/** 사람마다 몇 번 몇 초 말했는지. 면접관은 빼고, 나를 맨 앞에 */
export function groupStats(lines: GroupLine[], names: string[]): GroupStat[] {
  return [ME, ...names].map((speaker) => {
    const mine = lines.filter((l) => l.speaker === speaker && l.text.trim());
    return { speaker, turns: mine.length, sec: mine.reduce((n, l) => n + Math.max(0, Math.round(l.sec)), 0) };
  });
}

export interface GroupCompare {
  myTurns: number;
  mySec: number;
  /** 다른 지원자 평균 */
  avgTurns: number;
  avgSec: number;
  /** 다른 지원자와 견준 내 말의 양 */
  amount: 'less' | 'similar' | 'more';
}

/** 나와 다른 지원자 평균을 견준다. 평균의 0.7배 아래면 적게, 1.4배 위면 많이 */
export function groupCompare(stats: GroupStat[]): GroupCompare {
  const me = stats.find((s) => s.speaker === ME) ?? { speaker: ME, turns: 0, sec: 0 };
  const others = stats.filter((s) => s.speaker !== ME);
  const avg = (f: (s: GroupStat) => number) => (others.length ? Math.round((others.reduce((n, s) => n + f(s), 0) / others.length) * 10) / 10 : 0);
  const avgSec = avg((s) => s.sec);
  const amount = avgSec === 0 ? 'similar' : me.sec < avgSec * 0.7 ? 'less' : me.sec > avgSec * 1.4 ? 'more' : 'similar';
  return { myTurns: me.turns, mySec: me.sec, avgTurns: avg((s) => s.turns), avgSec, amount };
}

/** 견준 결과를 한 줄로 (숫자는 잰 그대로) */
export function groupCompareLine(c: GroupCompare): string {
  const head = `${c.myTurns}번, ${c.mySec}초 말했어요. 다른 지원자는 평균 ${c.avgTurns}번, ${Math.round(c.avgSec)}초예요.`;
  if (c.amount === 'less') return `${head} 다른 사람보다 꽤 짧아서 면접관 기억에 덜 남았을 수 있어요.`;
  if (c.amount === 'more') return `${head} 다른 사람보다 꽤 길어서 다음 사람 시간을 쓴 것처럼 보였을 수 있어요.`;
  return `${head} 다른 사람과 비슷한 길이예요.`;
}
