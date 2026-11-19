import { z } from 'zod';
import type { Debrief, Goal } from './journey.ts';

/**
 * 면접 본 날 말로 털어놓는 복기: 받은 질문과 내가 한 답을 말로 털어놓으면, 질문마다 내 말을 집어
 * "면접관에게 이렇게 들렸을 수 있다"와 "다음엔 이렇게"를 보여 주고, 여러 면접에 걸쳐 같은 데서 넘어지는지 센다.
 * - 받은 질문을 이미 적어 뒀으면 질문마다 짧게 "뭐라고 답했어요?"를 묻는다. 적은 게 없으면 한꺼번에 털어놓는다
 * - 어떻게 들렸는지는 AI가 정한다. 여기서는 넘어진 곳의 종류, 내 말 인용 확인, 복기에 합치기, 되풀이 세기만 한다
 */

/** 넘어진 곳의 종류. 정해 둔 종류라 여러 면접에 걸쳐 같은 데서 넘어지는지 셀 수 있다 */
export const DebriefSlip = z.enum(['long', 'vague', 'noNumber', 'ourNotMine', 'defensive', 'dodge', 'memorized', 'offTarget', 'ok']);
export type DebriefSlip = z.infer<typeof DebriefSlip>;

export const DEBRIEF_SLIP_LABEL: Record<DebriefSlip, string> = {
  long: '배경이 길고 결론이 늦어요',
  vague: '이유나 방법이 한마디로 끝나요',
  noNumber: '규모나 결과 숫자가 없어요',
  ourNotMine: '내가 한 몫이 안 보여요',
  defensive: '변명이나 사과처럼 들려요',
  dodge: '돌려 말해서 오히려 되묻게 해요',
  memorized: '외운 문장처럼 들려요',
  offTarget: '질문과 답이 어긋나요',
  ok: '잘 답했어요',
};

export const DebriefReview = z.object({
  items: z.array(
    z.object({
      question: z.string().describe('면접관이 한 질문. 지원자가 말한 그대로에 가깝게, 한 문장'),
      said: z.string().describe('지원자가 그 질문에 했다고 말한 답. 지원자 말투와 단어를 그대로 살려 두세 문장 안쪽으로 줄인 것. 새 사실을 더하지 않음'),
      quote: z.string().describe('지원자가 털어놓은 말에서 글자 그대로 옮긴 핵심 구절 40자 안쪽. 답을 말하지 않았으면 빈 문자열'),
      slip: DebriefSlip,
      heard: z.string().describe('면접관에게 이 답이 이렇게 들렸을 가능성 한 문장. 잘 답했으면 왜 좋게 들렸을지'),
      next: z.string().describe('다음에 같은 질문을 받으면 할 첫 한두 문장. 지원자가 말한 사실만 쓰고, 말하지 않은 숫자나 이유는 "(처음 목표)"처럼 괄호로 비워 둠. 잘 답했으면 빈 문자열'),
      followUp: z.string().describe('면접관이 이 답에 이어서 물었을 법한 되물음 하나. 없으면 빈 문자열'),
    }),
  ),
  pattern: z.string().describe('이번 면접 여러 답에 되풀이된 것 한 문장. 두 답 이상에서 같은 모양일 때만, 아니면 빈 문자열'),
});
export type DebriefReview = z.infer<typeof DebriefReview>;
export type DebriefTalkItem = DebriefReview['items'][number];

/** 복기에 남기는 털어놓은 기록 */
export interface DebriefTold {
  at: string;
  /** 털어놓은 말을 받아 적은 원문 */
  transcript: string;
  items: DebriefTalkItem[];
  pattern: string;
}

/** 털어놓은 말을 서버로 보낼 모양. 질문마다 답했으면 [질문] 줄을 붙인다 */
export function toldText(answers: { question: string; said: string }[], free: string): string {
  const parts = answers.filter((a) => a.said.trim()).map((a) => `[질문] ${a.question.trim()}\n[내가 한 답] ${a.said.trim()}`);
  if (free.trim()) parts.push(answers.length ? `[그 밖에 기억나는 것]\n${free.trim()}` : free.trim());
  return parts.join('\n\n');
}

/** 털어놓기에 쓸 수 있을 만큼 말했는지 (받아쓰기가 조금 틀려도 되게 넉넉히) */
export function enoughTold(text: string): boolean {
  return text.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, '').length >= 20;
}

const squash = (s: string) => s.replace(/[\s"'“”‘’.,!?…]/g, '');

/**
 * AI가 정리한 복기를 다듬는다.
 * - 인용이 털어놓은 말에 없으면 지운다 (하지 않은 말을 했다고 하지 않게)
 * - 질문이 비었거나 같은 질문이 두 번이면 하나만 남긴다. 많아야 8개
 * - 잘 답한 질문에는 "다음엔 이렇게"를 비운다
 */
export function cleanDebriefReview(r: DebriefReview, transcript: string): DebriefReview {
  const src = squash(transcript);
  const seen = new Set<string>();
  const items: DebriefTalkItem[] = [];
  for (const it of r.items ?? []) {
    const question = (it.question ?? '').replace(/\s+/g, ' ').trim();
    const key = squash(question);
    if (!question || seen.has(key)) continue;
    seen.add(key);
    const quote = (it.quote ?? '').trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
    items.push({
      question,
      said: (it.said ?? '').trim(),
      quote: quote.length >= 2 && src.includes(squash(quote)) ? quote.slice(0, 60) : '',
      slip: it.slip,
      heard: (it.heard ?? '').trim(),
      next: it.slip === 'ok' ? '' : (it.next ?? '').trim(),
      followUp: (it.followUp ?? '').trim(),
    });
    if (items.length >= 8) break;
  }
  const slipped = new Set(items.filter((i) => i.slip !== 'ok').map((i) => i.slip));
  // 되풀이는 두 답 이상에서 넘어졌을 때만 말한다
  const repeats = items.filter((i) => i.slip !== 'ok').length >= 2 && slipped.size < items.filter((i) => i.slip !== 'ok').length;
  return { items, pattern: repeats ? (r.pattern ?? '').trim() : '' };
}

/** 털어놓은 기록을 복기에 합친다. 새로 나온 질문은 더하고, 넘어진 질문은 "아쉬워요"로 둔다 */
export function mergeTold(d: Debrief, told: DebriefTold): Debrief {
  const questions = [...d.questions];
  for (const it of told.items) {
    const at = questions.findIndex((q) => squash(q.text) === squash(it.question));
    const felt = it.slip === 'ok' ? 'good' : 'meh';
    if (at >= 0) questions[at] = { ...questions[at], felt: questions[at].felt === 'meh' ? 'meh' : felt };
    else questions.push({ text: it.question, felt });
  }
  return { ...d, questions, told };
}

export interface SlipRepeat {
  slip: DebriefSlip;
  label: string;
  /** 이 넘어짐이 나온 면접 수 */
  times: number;
  companies: string[];
}

/**
 * 여러 면접에 걸쳐 같은 데서 넘어지는지. 털어놓은 복기 두 번 이상에서 나온 넘어짐만, 많이 나온 것부터.
 * 한 면접 안에서 여러 번 나온 건 한 번으로 센다
 */
export function repeatedSlips(goals: Pick<Goal, 'company' | 'debriefs'>[]): SlipRepeat[] {
  const by = new Map<DebriefSlip, { times: number; companies: Set<string> }>();
  for (const g of goals)
    for (const d of g.debriefs ?? []) {
      if (!d.told) continue;
      for (const slip of new Set(d.told.items.map((i) => i.slip).filter((s) => s !== 'ok'))) {
        const e = by.get(slip) ?? { times: 0, companies: new Set<string>() };
        e.times += 1;
        e.companies.add(g.company);
        by.set(slip, e);
      }
    }
  return [...by.entries()]
    .filter(([, e]) => e.times >= 2)
    .map(([slip, e]) => ({ slip, label: DEBRIEF_SLIP_LABEL[slip], times: e.times, companies: [...e.companies] }))
    .sort((a, b) => b.times - a.times);
}
