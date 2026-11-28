import type { Debrief, Goal } from './journey.ts';
import { type DebriefSlip, type DebriefReview } from './debriefTalk.schema.ts';

/**
 * 면접 본 날 말로 털어놓는 복기: 받은 질문과 내가 한 답을 말로 털어놓으면, 질문마다 내 말을 집어
 * "면접관에게 이렇게 들렸을 수 있다"와 "다음엔 이렇게"를 보여 주고, 여러 면접에 걸쳐 같은 데서 넘어지는지 센다.
 * - 받은 질문을 이미 적어 뒀으면 질문마다 짧게 "뭐라고 답했어요?"를 묻는다. 적은 게 없으면 한꺼번에 털어놓는다
 * - 어떻게 들렸는지는 AI가 정한다. 여기서는 넘어진 곳의 종류, 내 말 인용 확인, 복기에 합치기, 되풀이 세기만 한다
 */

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
