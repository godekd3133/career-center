import { z } from 'zod';
import type { InterviewQuestion } from './schemas.ts';
import type { Profile } from './types.ts';
import { countSyllables } from './speech.ts';
import { isOffLimitsQuestion } from './tough.ts';

/**
 * 공백기 첫 질문 30초와 이어지는 질문.
 * "6년 동안 뭐 하셨어요?"보다 그다음 "그럼 실무 감각은요?"에서 무너진다는 말에서 나왔다.
 * 지원자가 말한 사실(공백 동안 한 일, 지금 준비한 것, 일할 준비)로만 30초 답 초안을 같이 만들고,
 * 그 답과 이어지는 되물음 2~3개를 모의면접으로 소리 내어 연습한다.
 * - 어떤 되물음이 나올지, 초안을 어떻게 쓸지는 AI가 정한다. 여기서는 공백 찾기, 길이 재기, 면접 질문으로 바꾸기만 한다
 * - 결혼, 나이, 가족 같은 질문은 되물음으로 만들지 않는다 (곤란한 질문과 같은 원칙)
 */

export const GapAnswer = z.object({
  question: z.string().describe('면접관이 공백기를 처음 물을 때 실제로 할 법한 말 한 문장. 존댓말, 50자 안팎'),
  draft: z
    .string()
    .describe('지원자가 첫 질문에 30초 안팎(한글 120~170자)으로 할 답. 지원자가 말한 사실만 쓰고, 모르는 곳은 "(채울 것)" 괄호 빈칸. 말하듯 쉬운 합니다체 3~4문장'),
  followUps: z
    .array(
      z.object({
        id: z.string(),
        text: z.string().describe('그 답을 들은 면접관이 이어서 되물을 말 한 문장. 존댓말'),
        intent: z.string().describe('면접관이 이 되물음으로 정말 걱정하는 것 한 문장, 해요체'),
        direction: z.array(z.string()).describe('답의 방향 2개. 순서대로 말하면 되게, 해요체. 지원자가 말한 사실만 쓰고 채울 곳은 비워 둔다'),
      }),
    )
    .describe('되물음 2~3개. 실제로 나올 가능성이 높은 순서'),
});
export type GapAnswer = z.infer<typeof GapAnswer>;
export type GapFollowUp = GapAnswer['followUps'][number];

/** 지원자가 먼저 알려 주는 내 상황 (말한 것만 초안에 쓴다) */
export interface GapSituation {
  /** 공백 동안 한 일 */
  did: string;
  /** 지금 다시 일하려고 준비한 것 */
  prepared: string;
  /** 언제부터, 어떤 시간에 일할 수 있는지 (선택) */
  ready: string;
}

/** 소리 내어 읽는 속도 (1초에 몇 음절). 편한 말속도(1분 280~340음절)에 문장 사이 숨 쉬는 틈을 더해 조금 느리게 잡는다 */
export const SPEAK_SYLLABLES_PER_SEC = 4.5;

/** 소리 내어 읽으면 몇 초쯤 걸릴지 */
export function speakSeconds(text: string): number {
  return Math.round(countSyllables(text) / SPEAK_SYLLABLES_PER_SEC);
}

/** 첫 질문 답의 알맞은 길이 (초) */
export const GAP_ANSWER_RANGE = { min: 20, max: 40, target: 30 };

export type LengthVerdict = 'short' | 'ok' | 'long';

/** 지금 답 길이가 30초 안팎인지 */
export function gapLengthVerdict(seconds: number): LengthVerdict {
  return seconds < GAP_ANSWER_RANGE.min ? 'short' : seconds > GAP_ANSWER_RANGE.max ? 'long' : 'ok';
}

export const GAP_LENGTH_COPY: Record<LengthVerdict, string> = {
  short: '조금 짧아요. 지금 준비하고 있는 것 하나만 더 붙여도 충분해요.',
  ok: '이 정도 길이면 충분해요. 더 붙이지 않아도 돼요. 나머지는 되물을 때 꺼내면 돼요.',
  long: '첫 답으로는 길어요. 덧붙인 문장부터 빼 보세요. 빠진 이야기는 되물을 때 하면 돼요.',
};

const filled = (s?: string) => !!s && s.trim().length > 0;

// "2012.03", "2012-3", "2012/03", "2012년 3월"
const YM = /(\d{4})\s*(?:[.\-/]\s*|년\s*)(\d{1,2})/g;
const ONGOING = /현재|재직|진행|지금까지|now|present/i;

/** 기간 글의 끝난 달. 끝나지 않았거나 읽지 못하면 null */
export function periodEnd(period: string): { y: number; m: number } | null {
  const p = period.trim();
  if (!p || ONGOING.test(p)) return null;
  const ym = [...p.matchAll(YM)].map((x) => ({ y: Number(x[1]), m: Number(x[2]) })).filter((x) => x.m >= 1 && x.m <= 12);
  if (ym.length >= 2) return ym[ym.length - 1];
  // 연도만 적었으면 그해 12월에 끝난 것으로 본다 (공백을 크게 잡지 않게)
  const years = [...p.matchAll(/(\d{4})/g)].map((x) => Number(x[1]));
  if (years.length >= 2) return { y: years[years.length - 1], m: 12 };
  // "2019.02 퇴사"처럼 끝난 달 하나만 있으면 그 달
  if (ym.length === 1 && /퇴사|종료|까지|~\s*\d/.test(p)) return ym[0];
  return null;
}

export interface CareerGap {
  /** 마지막 일이 끝난 뒤 오늘까지 몇 개월 */
  months: number;
  /** 경험 카드에 적힌 그 일 (제목, 회사, 기간) */
  line: string;
  /** "6년쯤", "8개월쯤" */
  label: string;
}

/**
 * 경험 카드 기간으로 본 경력 공백. 마지막 일이 끝나고 6개월 넘게 지났을 때만.
 * 지금 다니는 곳이 있거나 기간을 읽을 수 없으면 null
 */
export function careerGap(p: Profile, today: string): CareerGap | null {
  const [ty, tm] = today.split('-').map(Number);
  if (!ty || !tm) return null;
  const cards = p.experiences.filter((e) => filled(e.title) && filled(e.period));
  if (!cards.length || cards.some((e) => ONGOING.test(e.period))) return null;
  let last: { e: Profile['experiences'][number]; end: { y: number; m: number } } | null = null;
  for (const e of cards) {
    const end = periodEnd(e.period);
    if (end && (!last || end.y * 12 + end.m > last.end.y * 12 + last.end.m)) last = { e, end };
  }
  if (!last) return null;
  const months = (ty - last.end.y) * 12 + (tm - last.end.m);
  if (months < 6) return null;
  const head = [last.e.org, last.e.period].map((x) => x.trim()).filter(Boolean).join(', ');
  return { months, line: `${last.e.title.trim()}${head ? ` (${head})` : ''}`, label: months >= 12 ? `${Math.floor(months / 12)}년쯤` : `${months}개월쯤` };
}

/** 내 상황을 AI에 넘길 글. 지원자가 적은 칸만 */
export function gapSituationText(s: GapSituation): string {
  return [
    filled(s.did) ? `공백 동안 한 일: ${s.did.trim()}` : '',
    filled(s.prepared) ? `지금 준비한 것: ${s.prepared.trim()}` : '',
    filled(s.ready) ? `일할 준비 (언제부터, 어떤 시간): ${s.ready.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** 초안을 만들 만큼 내 상황을 알려 줬는지 (한 일이나 준비한 것 중 하나는 있어야 한다) */
export function gapSituationReady(s: GapSituation): boolean {
  return s.did.trim().length >= 2 || s.prepared.trim().length >= 2;
}

/**
 * 공백기 연습을 모의면접 질문으로 바꾼다.
 * - 첫 질문은 30초 안팎(권장 45초)으로, 지원자가 다듬은 답을 평가가 보고 외운 문장을 읽는지, 덧붙이다 길어지는지 짚게 한다
 * - 되물음은 그 답 다음에 나오는 순서 그대로, 권장 60초
 */
export function gapSessionQuestions(a: { question: string; myAnswer: string; followUps: GapFollowUp[] }): InterviewQuestion[] {
  const first: InterviewQuestion = {
    id: 'gap1',
    text: a.question.trim(),
    category: 'experience',
    intent: [
      '경력 공백을 처음 묻는 질문이에요. 면접관은 공백 자체보다 지금 다시 일할 준비가 됐는지, 금방 그만두지 않을지를 알고 싶어해요.',
      a.myAnswer.trim() ? `지원자가 미리 만든 30초 답: "${a.myAnswer.trim()}"` : '',
      '외운 문장을 그대로 읽는 대신 이 흐름을 자기 말로 30초 안팎에 말하는지, 짧으면 성의 없어 보일까 봐 덧붙이다 변명처럼 길어지지 않는지 봐 주세요. 짧고 담담하면 깎지 마세요.',
    ]
      .filter(Boolean)
      .join(' '),
    traitsProbed: ['솔직함', '일할 준비'],
    timeLimitSec: 45,
    fromPastQuestion: false,
    basis: '첫 질문이에요. 같이 만든 30초 답을 내 말로 해 봐요.',
    askedBy: null,
  };
  const rest = a.followUps
    .filter((q) => q.text.trim() && !isOffLimitsQuestion(q.text))
    .slice(0, 3)
    .map(
      (q, i): InterviewQuestion => ({
        id: `gap${i + 2}`,
        text: q.text.trim(),
        category: 'experience',
        intent: [
          q.intent.trim(),
          q.direction.length ? `좋은 답의 방향: ${q.direction.join(' → ')}` : '',
          '첫 답에 이어 나오는 되물음이에요. 부풀리거나 변명하지 않고, 해 본 것과 아직 안 해 본 것을 나눠 말한 뒤 지금 하고 있는 것으로 잇는지 봐 주세요.',
        ]
          .filter(Boolean)
          .join(' '),
        traitsProbed: ['솔직함', '일할 준비'],
        timeLimitSec: 60,
        fromPastQuestion: false,
        basis: '앞 답을 들으면 이어서 나올 수 있어요.',
        askedBy: null,
      }),
    );
  return [first, ...rest];
}
