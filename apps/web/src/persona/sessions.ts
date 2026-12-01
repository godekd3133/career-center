import { analyzeSpeech, countSyllables, GENERIC_INSIGHT, withJosa,type AnswerFeedback, type AnswerRecord, type CompanyInsight, type InterviewSession, type InterviewTarget, type NextOne, type PauseSpan, type QuestionCategory, type SessionQuestion, type SessionSummary } from '@cc/core';

/**
 * 시연용 연습 기록. 말버릇과 말속도가 시간이 갈수록 나아지는 흐름으로 쓴다.
 * 말하기 지표는 앱과 같은 analyzeSpeech로 계산한다 (지어낸 숫자를 넣지 않는다).
 */

export const q = (id: string, text: string, category: QuestionCategory, timeLimitSec: number, intent: string, traitsProbed: string[] = [], extra: Partial<SessionQuestion> = {}): SessionQuestion => ({
  id,
  text,
  category,
  intent,
  traitsProbed,
  timeLimitSec,
  fromPastQuestion: false,
  basis: null,
  askedBy: null,
  ...extra,
});

interface AnswerSpec {
  q: SessionQuestion;
  text: string;
  /** 1분에 몇 음절로 말했는지 */
  spm: number;
  /** 2초 넘게 멈춘 횟수 */
  long?: number;
  /** 첫마디까지 걸린 초. 없으면 질문 유형에 맞춘 값 (START_SEC) */
  start?: number;
  content: number;
  fit: number;
  summary: string;
  strength: string;
  improve: string;
  /** 결과를 말하지 않았으면 false */
  result?: boolean;
  concern?: string;
  followUp?: string | null;
  traits?: [string, 'strong' | 'partial' | 'missing'][];
  awkward?: [string, string, string][];
}

const stripFillers = (t: string) => t.replace(/(^|\s)(음|어)(?=\s)/g, '').replace(/\s+/g, ' ').replace(/것 같습니다/g, '했습니다').trim();

/**
 * 첫마디까지 걸린 초. 김지원은 겪은 일은 금방 꺼내고, 지원 동기는 생각하느라 오래 멈춘다 (내 말버릇의 "질문마다 시작하기까지").
 * 같은 유형 안에서도 조금씩 다르게 답 길이로 ±0.2초를 더한다
 */
const START_SEC: Record<QuestionCategory, number> = { intro: 0.9, experience: 1.3, past: 2.4, situation: 2.2, culture: 2.6, technical: 3, motivation: 4.3 };

export function answer(s: AnswerSpec): AnswerRecord {
  const speakMs = Math.round((countSyllables(s.text) / s.spm) * 60000);
  const startMs = Math.round((s.start ?? START_SEC[s.q.category] + ((s.text.length % 5) - 2) / 10) * 1000);
  const longs = s.long ?? 0;
  // 첫마디 전 쉼은 맨 앞에 두고, 나머지 쉼은 그 뒤로 민다
  const pauses: PauseSpan[] = [{ startMs: 0, durationMs: startMs }, ...Array.from({ length: longs }, (_, i) => ({ startMs: startMs + 6000 + i * 9000, durationMs: 2700 }))];
  // 숨 고르는 짧은 쉼 (1초, 머뭇거림으로 세지 않는다). 답 길이를 권장 시간의 40%쯤으로 맞춘다 (첫마디 전 쉼도 그 안에 든다)
  const breaths = Math.max(0, Math.ceil((Math.min(s.q.timeLimitSec * 420, speakMs * 2.4) - speakMs - longs * 2700 - startMs) / 1000));
  for (let i = 0; i < breaths; i++) pauses.push({ startMs: startMs + 3000 + i * 2500, durationMs: 1000 });
  const durationMs = speakMs + pauses.reduce((n, p) => n + p.durationMs, 0);
  const metrics = analyzeSpeech({ transcript: s.text, rawTranscript: s.text, durationMs, timeLimitSec: s.q.timeLimitSec, pauses, verbatim: true });
  const result = s.result ?? true;
  const feedback: AnswerFeedback = {
    contentScore: s.content,
    deliveryScore: metrics.deliveryScore,
    fitScore: s.fit,
    summary: s.summary,
    structure: { hasSituation: true, hasAction: true, hasResult: result, comment: result ? '상황, 한 일, 결과 순서가 잘 이어졌어요.' : '무엇이 달라졌는지 결과 문장이 빠졌어요.' },
    traitFit: (s.traits ?? []).map(([trait, level]) => ({ trait, level, comment: level === 'strong' ? `${withJosa(trait, '이', '가')} 드러나는 장면이 분명했어요.` : level === 'partial' ? `${withJosa(trait, '이', '가')} 보이지만 장면이 짧았어요.` : `${withJosa(trait, '을', '를')} 보여 줄 장면이 없었어요.` })),
    awkwardExpressions: (s.awkward ?? []).map(([original, suggestion, reason]) => ({ original, suggestion, reason })),
    consistencyIssues: [],
    spokenStyle: { soundsMemorized: false, comment: '외운 글처럼 들리지 않고 자연스러웠어요.' },
    strengths: [s.strength],
    improvements: [s.improve],
    improvedAnswer: stripFillers(s.text),
    interviewerNote: { impression: s.summary, liked: s.strength, concern: s.concern ?? '' },
    followUpQuestion: s.followUp ?? null,
  };
  return { questionId: s.q.id, question: s.q, transcript: s.text, rawTranscript: s.text, segments: [], pauses, durationMs, metrics, feedback };
}

interface SummarySpec {
  overall: number;
  headline: string;
  fix: { n: number; quote: string; problem: string; rewrite: string; why: string };
  priorities: string[];
  nextOne: string;
  traits?: [string, 'strong' | 'partial' | 'missing'][];
  delivery: string;
  plan: string[];
  verdict: { level: 'pass' | 'borderline' | 'notYet'; reasons: string[]; levelUp: string };
}

export function summary(s: SummarySpec): SessionSummary {
  return {
    overallScore: s.overall,
    headline: s.headline,
    topFix: { answerNumber: s.fix.n, quote: s.fix.quote, problem: s.fix.problem, rewrite: s.fix.rewrite, repeats: [], why: s.fix.why },
    topPriorities: s.priorities,
    nextOne: s.nextOne,
    traitCoverage: (s.traits ?? []).map(([trait, level]) => ({ trait, level, comment: level === 'strong' ? '답에서 분명하게 보였어요.' : level === 'partial' ? '조금 보였어요.' : '아직 보이지 않았어요.' })),
    deliveryComment: s.delivery,
    nextPracticePlan: s.plan,
    verdict: s.verdict,
  };
}

export interface SessionArgs {
  id: string;
  createdAt: string;
  company: string;
  role: string;
  postingText?: string;
  extraNotes?: string;
  insight?: CompanyInsight;
  goalId?: string;
  drill?: InterviewSession['drill'];
  style?: InterviewTarget['interviewerStyle'];
  answers: AnswerRecord[];
  summary: SessionSummary;
  nextOne?: NextOne;
  focus?: NextOne;
  rehearsal?: InterviewSession['rehearsal'];
}

export function session(a: SessionArgs): InterviewSession {
  const questions = a.answers.map((x) => x.question).filter((x, i, arr) => arr.findIndex((y) => y.id === x.id) === i);
  return {
    id: a.id,
    createdAt: a.createdAt,
    provider: 'claude-subscription',
    target: {
      company: a.company,
      role: a.role,
      jobPostingText: a.postingText ?? '',
      extraNotes: a.extraNotes ?? '',
      interviewType: 'mixed',
      questionCount: questions.length,
      ...(a.style ? { interviewerStyle: a.style, format: 'one' as const } : {}),
    },
    insight: a.insight ?? GENERIC_INSIGHT,
    questions,
    answers: a.answers,
    summary: a.summary,
    status: 'completed',
    ...(a.goalId ? { goalId: a.goalId, kind: 'goal' as const } : { kind: 'drill' as const, drill: a.drill ?? 'daily' }),
    ...(a.nextOne ? { nextOne: a.nextOne } : {}),
    ...(a.focus ? { focus: a.focus } : {}),
    ...(a.rehearsal ? { rehearsal: a.rehearsal } : {}),
  };
}

// ───────── 자주 쓰는 질문 ─────────

export const Q = {
  fail: q('daily', '실패했던 경험과 거기서 배운 점을 말해 주세요.', 'experience', 90, '내가 실제로 받을 질문에 미리 답해 보기'),
  proud: q('daily', '최근에 가장 뿌듯했던 일을 1분 안에 말해 주세요.', 'experience', 90, '내가 실제로 받을 질문에 미리 답해 보기'),
  word: q('daily', '본인을 한 단어로 표현하면 무엇인가요?', 'experience', 90, '내가 실제로 받을 질문에 미리 답해 보기'),
  result: q('daily', '성과를 냈던 경험과 그 결과를 말해 주세요.', 'experience', 90, '내가 실제로 받을 질문에 미리 답해 보기'),
  why: q('daily', '지원한 직무를 고른 이유를 천천히 말해 주세요.', 'experience', 90, '내가 실제로 받을 질문에 미리 답해 보기'),
  intro60: q('q1', '1분 동안 자기소개 부탁드립니다.', 'intro', 60, '첫인상과 핵심 강점'),
  intro30: q('q1', '30초 안에 간단히 자기소개 해 주세요.', 'intro', 30, '첫인상 30초'),
};

export const NEXT = {
  filler: (from: string): NextOne => ({ key: 'speech:filler', label: '"음", "어" 같은 말버릇', title: '생각할 땐 "음" 대신 1초 쉬기', fromSessionId: from }),
  result: (from: string): NextOne => ({ key: 'content:result', label: '결과를 말하지 않음', title: '마지막 문장을 결과로 끝내기', fromSessionId: from }),
  hedge: (from: string): NextOne => ({ key: 'speech:hedge', label: '"~것 같습니다" 같은 흐린 말끝', title: '"~했습니다"로 끝맺기', fromSessionId: from }),
};
