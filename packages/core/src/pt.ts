import { z } from 'zod';
import type { InterviewQuestion } from './schemas.ts';
import type { InterviewSession } from './types.ts';
import { sizeHint } from './jobs.ts';

/**
 * PT 면접을 실제 순서대로: 주제 보기 → 준비(타이머, 메모) → 발표 → 질의응답.
 * 단계는 면접 기록(session.pt)에 저장해서 나갔다 와도 이어 간다. 메모는 기기에만 둔다(화면 쪽).
 * 발표와 질의응답 답변은 기존 모의면접 화면과 말하기 분석을 그대로 쓴다.
 */

/** AI가 만드는 발표 주제 한 묶음: 주제, 상황, 짧은 자료, 무엇을 내놓아야 하는지 */
export const PtTopic = z.object({
  title: z.string().describe('발표 주제 한 문장 (예: "신규 생산라인 불량률을 6개월 안에 절반으로 줄이는 방안")'),
  situation: z.string().describe('지원자가 놓인 상황 두세 문장. 이 회사와 직무에서 실제로 있을 법한 일'),
  materials: z.array(z.string()).describe('발표에 쓸 짧은 자료 3~5개. 숫자나 사실 한 줄씩 (예: "지난 분기 불량률 4.2%, 업계 평균 2.5%")'),
  ask: z.string().describe('발표에서 내놓아야 할 것 한 문장 (예: "원인과 개선 방안, 실행 일정을 제안해 주세요")'),
});
export type PtTopic = z.infer<typeof PtTopic>;

/** 발표를 듣고 면접관이 물을 질의응답 질문 */
export const PtQna = z.object({
  questions: z.array(z.string()).describe('발표 내용을 파고드는 질문 3~4개. 한 질문에 하나만'),
});
export type PtQna = z.infer<typeof PtQna>;

export type PtStep = 'brief' | 'prep' | 'present' | 'qna';

export interface PtState {
  step: PtStep;
  topic: PtTopic;
  /** 준비 시간(초) */
  prepSec: number;
  /** 발표 시간(초) */
  presentSec: number;
  /** 준비를 시작한 때. 나갔다 와도 남은 시간을 이어서 잰다 */
  prepStartedAt?: string;
  /** 질의응답 질문을 못 받았을 때 대신 물을 질문 (처음 만든 면접 질문 중 발표 주제를 뺀 것) */
  spare: string[];
}

export const PT_STEPS: { key: PtStep; label: string }[] = [
  { key: 'brief', label: '주제 보기' },
  { key: 'prep', label: '준비' },
  { key: 'present', label: '발표' },
  { key: 'qna', label: '질의응답' },
];

/** 고를 수 있는 준비 시간(분) */
export const PT_PREP_CHOICES = [5, 10, 15] as const;
export const PT_PRESENTATION_ID = 'pt-present';
/** 질의응답 질문 수 */
export const PT_QNA_COUNT = 4;

/**
 * 회사 종류에 맞춘 기본 시간. 공공기관은 준비 15분, 발표 5분.
 * 큰 그룹사는 준비 10분, 발표 5분. 나머지는 준비 5분, 발표 3분으로 가볍게.
 */
export function ptDefaults(company: string): { prepMin: number; presentMin: number } {
  const size = sizeHint(company);
  if (size === '공공기관') return { prepMin: 15, presentMin: 5 };
  if (size === '대기업') return { prepMin: 10, presentMin: 5 };
  return { prepMin: 5, presentMin: 3 };
}

/** PT 단계로 진행하는 면접인지. PT 형식이지만 단계 기록 없이 이미 답한 예전 면접은 예전처럼 둔다 */
export function isPtFlow(session: Pick<InterviewSession, 'target' | 'answers' | 'pt'>): boolean {
  return !!session.pt || (session.target.format === 'pt' && session.answers.length === 0);
}

/** AI 주제를 못 받았을 때: 처음 만든 질문의 첫 문항(발표 주제)으로 주제를 만든다 */
export function topicFromQuestion(q: Pick<InterviewQuestion, 'text' | 'intent'> | undefined, role: string): PtTopic {
  return {
    title: q?.text?.trim() || `${role} 업무에서 가장 먼저 고칠 문제와 해결 방안`,
    situation: '',
    materials: [],
    ask: q?.intent?.trim() || '문제와 원인, 해결 방안, 실행 순서를 차례로 말해 주세요.',
  };
}

/** PT 시작 상태. 처음 만든 질문 중 발표 주제(첫 문항)를 뺀 것은 질의응답 대신 질문으로 남긴다 */
export function startPt(args: { topic: PtTopic; company: string; questions: InterviewQuestion[]; prepMin?: number }): PtState {
  const d = ptDefaults(args.company);
  const rest = args.questions.filter((q, i) => !(i === 0 && q.category === 'situation') && q.category !== 'intro');
  return {
    step: 'brief',
    topic: args.topic,
    prepSec: (args.prepMin ?? d.prepMin) * 60,
    presentSec: d.presentMin * 60,
    spare: rest.map((q) => q.text).slice(0, PT_QNA_COUNT),
  };
}

/** 준비에 남은 시간(초). 준비를 시작하지 않았으면 준비 시간 전체 */
export function ptPrepLeftSec(pt: Pick<PtState, 'prepSec' | 'prepStartedAt'>, now = new Date()): number {
  if (!pt.prepStartedAt) return pt.prepSec;
  const used = (now.getTime() - new Date(pt.prepStartedAt).getTime()) / 1000;
  return Math.max(0, Math.ceil(pt.prepSec - Math.max(0, used)));
}

export type PtAction = { type: 'setPrep'; minutes: number } | { type: 'startPrep' } | { type: 'endPrep' } | { type: 'qnaReady' };

/**
 * 단계 바꾸기. 순서를 건너뛰는 동작은 무시한다(지금 상태를 그대로 돌려준다).
 * - 주제 보기에서만 준비 시간을 바꿀 수 있다
 * - 준비 시작은 주제 보기에서, 준비 끝(일찍 끝내기, 시간 다 됨)은 준비에서만
 * - 질의응답은 발표를 마친 뒤에만
 */
export function ptReduce(pt: PtState, action: PtAction, now = new Date()): PtState {
  switch (action.type) {
    case 'setPrep':
      if (pt.step !== 'brief') return pt;
      return { ...pt, prepSec: Math.round(Math.min(60, Math.max(1, action.minutes)) * 60) };
    case 'startPrep':
      if (pt.step !== 'brief') return pt;
      return { ...pt, step: 'prep', prepStartedAt: now.toISOString() };
    case 'endPrep':
      if (pt.step !== 'prep') return pt;
      return { ...pt, step: 'present' };
    case 'qnaReady':
      if (pt.step !== 'present') return pt;
      return { ...pt, step: 'qna' };
  }
}

/** 다시 열었을 때 이어 갈 단계. 준비 중에 나갔다가 준비 시간이 지나 돌아오면 발표로 */
export function ptResume(pt: PtState, now = new Date()): PtState {
  if (pt.step === 'prep' && ptPrepLeftSec(pt, now) <= 0) return { ...pt, step: 'present' };
  return pt;
}

/** 발표 문항. 평가에 주제와 자료가 함께 가도록 intent에 담는다 */
export function ptPresentationQuestion(pt: Pick<PtState, 'topic' | 'presentSec'>): InterviewQuestion {
  const t = pt.topic;
  const parts = [
    'PT 발표',
    t.situation && `상황: ${t.situation}`,
    t.materials.length ? `자료: ${t.materials.join(' / ')}` : '',
    t.ask && `요청: ${t.ask}`,
    '볼 점: 결론을 먼저 말했는지, 자료를 들어 이유를 댔는지, 실행 방안이 구체적인지, 정해진 시간을 나눠 썼는지',
  ].filter(Boolean);
  return {
    id: PT_PRESENTATION_ID,
    text: t.title,
    category: 'situation',
    intent: parts.join('\n').slice(0, 1000),
    traitsProbed: [],
    timeLimitSec: pt.presentSec,
    fromPastQuestion: false,
    basis: null,
    askedBy: null,
  };
}

const squash = (t: string) => t.replace(/[\s.,!?~"'“”]/g, '');

/** 질의응답 질문. AI 질문이 모자라면 남겨 둔 질문으로 채운다. 같은 질문은 한 번만 */
export function ptQnaQuestions(fromAi: string[], spare: string[], count = PT_QNA_COUNT): InterviewQuestion[] {
  const seen = new Set<string>();
  const texts: string[] = [];
  for (const t of [...fromAi, ...spare]) {
    const s = t.trim();
    if (!s || seen.has(squash(s))) continue;
    seen.add(squash(s));
    texts.push(s);
    if (texts.length >= count) break;
  }
  return texts.map((text, i) => ({
    id: `pt-qa${i + 1}`,
    text,
    category: 'situation',
    intent: 'PT 질의응답: 발표에서 말한 방안을 끝까지 설명할 수 있는지',
    traitsProbed: [],
    timeLimitSec: 60,
    fromPastQuestion: false,
    basis: null,
    askedBy: null,
  }));
}

export const isPtPresentation = (q: Pick<InterviewQuestion, 'id'> | undefined) => q?.id === PT_PRESENTATION_ID;

/** 시계 표시. 125 → "2:05" */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ───────── 다대일: 면접관 자리 ─────────

/** 이 면접에 나오는 면접관. 처음 나온 순서대로, 많아야 3명 */
export function panelAskers(questions: Pick<InterviewQuestion, 'askedBy'>[]): string[] {
  const out: string[] = [];
  for (const q of questions) {
    const who = q.askedBy?.trim();
    if (who && !out.includes(who)) out.push(who);
  }
  return out.slice(0, 3);
}

/** 지금 묻는 면접관. 꼬리질문처럼 묻는 사람이 비어 있으면 바로 앞에서 물은 사람이 이어 묻는다 (voice.ts askerVoice와 같은 규칙) */
export function currentAsker(questions: Pick<InterviewQuestion, 'askedBy'>[], index: number): string | null {
  for (let i = Math.min(index, questions.length - 1); i >= 0; i--) {
    const who = questions[i]?.askedBy?.trim();
    if (who) return who;
  }
  return null;
}
