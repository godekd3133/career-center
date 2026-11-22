import { z } from 'zod';
import type { CompanyInsight, InterviewQuestion } from './schemas.ts';

/**
 * 구조 설명 연습 (화이트보드 대신): 클래스 이름과 누가 누구를 부르는지를 글로 몇 줄 적으면
 * 면접관이 화살표 하나를 집어 "이건 왜 이쪽을 참조해요?"를 묻는다. 그림 그리기는 하지 않는다.
 * - 어떤 화살표를 물을지는 AI가 정한다. 여기서는 적은 글 읽기, 적지 않은 클래스를 짚은 질문 거르기, 순서만 한다
 */

export interface StructureEdge {
  from: string;
  to: string[];
  /** 줄 끝에 적은 메모 (예: "// 이벤트로 알림") */
  note: string;
}

/** 한 번에 받는 줄 수와 글자 수 */
export const STRUCTURE_MAX_LINES = 30;
export const STRUCTURE_MAX_CHARS = 3000;
export const STRUCTURE_QUESTION_COUNT = 5;

const ARROW = /\s*(?:-{1,2}>|={1,2}>|→|⇒|->>)\s*/;
const NAME = /^[A-Za-z_가-힣][\w.가-힣<>]*$/;

/** 이름 앞뒤의 목록 기호, 따옴표, 번호, "()"를 걷는다 */
const cleanName = (s: string) =>
  s
    .trim()
    .replace(/^(?:[-*•]|\d+[.)])\s*/, '')
    .replace(/^[`"']+|[`"']+$/g, '')
    .replace(/\(\)$/, '')
    .trim();

/**
 * "BattleManager -> EnemySpawner, UIManager" 같은 줄을 읽는다. 화살표가 없는 줄은 건너뛴다.
 * 줄 끝 "//" 나 "(" 뒤는 메모로 둔다
 */
export function parseStructure(text: string): StructureEdge[] {
  const out: StructureEdge[] = [];
  for (const raw of text.split(/\r?\n/).slice(0, STRUCTURE_MAX_LINES)) {
    const noteAt = raw.search(/\s*(\/\/|\s#)/);
    const head = noteAt >= 0 ? raw.slice(0, noteAt) : raw;
    // 괄호 안은 이름이 아니라 메모로 ("GameManager(싱글톤) -> UIManager")
    const inParens = [...head.matchAll(/\(([^)]*)\)/g)].map((m) => m[1].trim()).filter(Boolean);
    const body = head.replace(/\([^)]*\)/g, ' ');
    const note = [...inParens, noteAt >= 0 ? raw.slice(noteAt).replace(/^\s*(\/\/|#)\s*/, '').trim() : ''].filter(Boolean).join(', ');
    const parts = body.split(ARROW);
    if (parts.length < 2) continue;
    // "A -> B -> C"는 A가 B를, B가 C를 부르는 두 줄로 본다
    for (let i = 0; i < parts.length - 1; i++) {
      const from = cleanName(parts[i].split(/[,，]/).pop() ?? '');
      const to = parts[i + 1]
        .split(/[,，、]|\s+(?:and|그리고|와|과)\s+/)
        .map(cleanName)
        .filter((n) => NAME.test(n) && n !== from);
      if (!NAME.test(from) || !to.length) continue;
      const prev = out.find((e) => e.from === from);
      if (prev) prev.to = [...new Set([...prev.to, ...to])];
      else out.push({ from, to: [...new Set(to)], note: i === parts.length - 2 ? note.slice(0, 120) : '' });
    }
  }
  return out;
}

/** 적은 클래스 이름 전부 */
export function structureNames(edges: StructureEdge[]): string[] {
  return [...new Set(edges.flatMap((e) => [e.from, ...e.to]))];
}

/** 꼬리질문과 평가 때 면접관이 볼 구조. 지원자가 적은 그대로 */
export function structureContext(edges: StructureEdge[], project = ''): string {
  const lines = edges.map((e) => `${e.from} -> ${e.to.join(', ')}${e.note ? ` (메모: ${e.note})` : ''}`);
  return `${project.trim() ? `프로젝트: ${project.trim().slice(0, 100)}\n` : ''}${lines.join('\n')}`.slice(0, STRUCTURE_MAX_CHARS);
}

/** 구조 질문의 종류: 왜 이쪽을 참조하는지, 다른 방법이면, 바꿔야 한다면 */
export const StructureQuestionKind = z.enum(['why', 'alternative', 'change']);
export type StructureQuestionKind = z.infer<typeof StructureQuestionKind>;

export const STRUCTURE_KIND_LABEL: Record<StructureQuestionKind, string> = {
  why: '왜 이쪽을 참조해요',
  alternative: '다른 방법이라면',
  change: '바뀐다면',
};

export const StructureQuestions = z.object({
  questions: z.array(
    z.object({
      kind: StructureQuestionKind,
      from: z.string().describe('질문이 짚는 화살표의 시작 클래스. 지원자가 적은 이름 그대로'),
      to: z.string().describe('그 화살표가 가리키는 클래스. 지원자가 적은 이름 그대로'),
      question: z.string().describe('면접관이 소리 내어 묻는 말. 하나만 묻는 구어 존댓말, 60자 안팎. 클래스 이름은 적은 그대로'),
      intent: z.string().describe('이 질문으로 확인하려는 것 한 문장'),
    }),
  ),
});
export type StructureQuestions = z.infer<typeof StructureQuestions>;
export type StructureQuestion = StructureQuestions['questions'][number];

const KIND_ORDER: Record<StructureQuestionKind, number> = { why: 0, alternative: 1, change: 2 };

/**
 * AI가 만든 구조 질문을 다듬는다.
 * - 지원자가 적지 않은 화살표(없는 클래스, 적지 않은 방향)를 짚은 질문은 버린다
 * - 같은 화살표는 한 번만, 왜 → 다른 방법 → 바뀐다면 순서로
 */
export function cleanStructureQuestions(list: StructureQuestion[], edges: StructureEdge[], count = STRUCTURE_QUESTION_COUNT): StructureQuestion[] {
  const has = (from: string, to: string) => edges.some((e) => e.from === from && e.to.includes(to));
  const seen = new Set<string>();
  const out: StructureQuestion[] = [];
  for (const q of list) {
    const from = cleanName(q.from ?? '');
    const to = cleanName(q.to ?? '');
    const question = (q.question ?? '').replace(/\s+/g, ' ').trim();
    if (!question || question.length > 160 || !has(from, to)) continue;
    const key = `${from}>${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...q, from, to, question, intent: (q.intent ?? '').trim() });
  }
  return out
    .map((q, i) => ({ q, i }))
    .sort((a, b) => KIND_ORDER[a.q.kind] - KIND_ORDER[b.q.kind] || a.i - b.i)
    .map((x) => x.q)
    .slice(0, count);
}

/** 구조 질문을 모의면접 질문으로. 질문 아래에 어느 화살표를 보고 물었는지 보여 준다 */
export function structureSessionQuestions(list: StructureQuestion[]): InterviewQuestion[] {
  return list.map((q, i) => ({
    id: `st${i + 1}`,
    text: q.question,
    category: 'technical',
    intent: q.intent,
    traitsProbed: [STRUCTURE_KIND_LABEL[q.kind], '구조를 말로 설명하기'],
    timeLimitSec: 90,
    fromPastQuestion: false,
    basis: `${q.from} -> ${q.to}`,
    askedBy: null,
  }));
}

/** 구조 설명 연습의 회사 자리: 회사 인재상 대신 이 연습에서 보는 것 */
export const STRUCTURE_INSIGHT: CompanyInsight = {
  companySummary: '내가 적은 구조를 보고 화살표마다 이유를 묻는 기술면접 연습이에요.',
  talentTraits: [],
  roleExpectations: ['클래스를 왜 그렇게 나눴는지 말하기', '참조 방향을 왜 그렇게 정했는지 말하기', '다른 방법과 무엇이 다른지 말하기'],
  pastQuestions: [],
  sources: [],
  caveats: '',
};
