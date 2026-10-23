import type { z } from 'zod';
import type { AnswerFeedback, AnswerRecord, CompanyInsight, InterviewQuestion, InterviewTarget, ProviderStatus, SessionSummary, SpeechMetrics } from '@cc/core';
import type { AIProvider, StructuredTask } from './types.ts';

/**
 * 로그인/키 없이 화면 흐름을 체험하는 데모 제공자. 결과가 예시임을 화면에 명시한다.
 * 발화 지표(필러·시간·침묵)는 실제 측정값을 그대로 쓰고, 내용 평가만 규칙 기반으로 흉내낸다.
 */
export class DemoProvider implements AIProvider {
  readonly id = 'demo' as const;

  async status(): Promise<ProviderStatus> {
    return { id: this.id, label: '체험 모드 (AI 없음)', available: true, detail: '예시 질문과 규칙 기반 피드백. 발화 분석은 실제로 측정합니다.', webResearch: false };
  }

  async run<S extends z.ZodType>(task: StructuredTask<S>): Promise<z.infer<S>> {
    const input = task.input as Record<string, unknown>;
    switch (task.kind) {
      case 'research':
        return demoInsight(input.target as InterviewTarget) as z.infer<S>;
      case 'questions':
        return { questions: demoQuestions(input.target as InterviewTarget, input.insight as CompanyInsight) } as z.infer<S>;
      case 'evaluate':
        return demoFeedback(input.question as InterviewQuestion, input.transcript as string, input.metrics as SpeechMetrics) as z.infer<S>;
      case 'summary':
        return demoSummary(input.answers as AnswerRecord[], input.insight as CompanyInsight) as z.infer<S>;
    }
  }
}

function demoInsight(target: InterviewTarget): CompanyInsight {
  const fromNotes = target.extraNotes
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /\?$|까요|니까|세요/.test(l))
    .slice(0, 5)
    .map((question) => ({ question, source: '사용자 입력' }));
  return {
    companySummary: `${target.company}의 ${target.role} 직무 (체험 모드 — 실제 조사를 하지 않았습니다).`,
    talentTraits: [
      { trait: '주도성', description: '시키지 않은 일도 문제를 정의하고 먼저 움직이는 태도', evidence: '일반적 직무 요구 기반 추정', verified: false },
      { trait: '협업·소통', description: '이해관계자와 목표를 맞추고 갈등을 조율하는 능력', evidence: '일반적 직무 요구 기반 추정', verified: false },
      { trait: '성장 지향', description: '실패에서 배우고 빠르게 학습하는 자세', evidence: '일반적 직무 요구 기반 추정', verified: false },
    ],
    roleExpectations: [`${target.role} 실무 기본기`, '문제 해결 과정 설명 능력', '성과를 수치/변화로 설명하는 능력'],
    pastQuestions: fromNotes,
    sources: [],
    caveats: '체험 모드에서는 웹 조사를 하지 않습니다. 실제 인재상은 AI 연결 후 다시 조사하세요.',
  };
}

function demoQuestions(target: InterviewTarget, insight: CompanyInsight): InterviewQuestion[] {
  const base: Omit<InterviewQuestion, 'id'>[] = [
    { text: '1분 동안 간단히 자기소개 부탁드립니다.', category: 'intro', intent: '핵심 역량을 짧게 구조화해 전달하는지', traitsProbed: ['소통'], timeLimitSec: 60, fromPastQuestion: false },
    { text: `${target.company}의 ${target.role} 직무에 지원하신 이유는 무엇인가요?`, category: 'motivation', intent: '회사·직무 이해도와 동기의 진정성', traitsProbed: ['성장 지향'], timeLimitSec: 90, fromPastQuestion: false },
    { text: '시키지 않았지만 스스로 문제를 찾아 해결했던 경험을 말씀해 주세요.', category: 'experience', intent: '주도성과 실행 과정', traitsProbed: ['주도성'], timeLimitSec: 120, fromPastQuestion: false },
    { text: '팀원과 의견이 크게 달랐던 경험과 어떻게 조율했는지 말씀해 주세요.', category: 'culture', intent: '갈등 상황에서의 소통 방식', traitsProbed: ['협업·소통'], timeLimitSec: 120, fromPastQuestion: false },
    { text: '가장 크게 실패했던 경험과 그 뒤에 무엇을 바꾸었는지 말씀해 주세요.', category: 'experience', intent: '실패를 학습으로 연결하는지', traitsProbed: ['성장 지향'], timeLimitSec: 120, fromPastQuestion: false },
    { text: '마지막으로 하고 싶은 말씀이 있으면 해주세요.', category: 'motivation', intent: '마무리 인상', traitsProbed: [], timeLimitSec: 45, fromPastQuestion: false },
  ];
  const past = insight.pastQuestions.slice(0, 2).map((p) => ({ text: p.question, category: 'past' as const, intent: '기출 질문', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: true }));
  const list = [base[0], ...past, ...base.slice(1)].slice(0, Math.max(3, target.questionCount));
  if (list[list.length - 1] !== base[base.length - 1]) list[list.length - 1] = base[base.length - 1];
  return list.map((q, i) => ({ ...q, id: `q${i + 1}` }));
}

function demoFeedback(q: InterviewQuestion, transcript: string, m: SpeechMetrics): AnswerFeedback {
  const hasNumber = /\d/.test(transcript);
  const hasResult = /(결과|덕분에|개선|줄였|늘렸|달성|성공|배웠)/.test(transcript);
  const hasAction = /(제가|직접|분석|제안|도입|만들|설계|진행)/.test(transcript);
  const hasSituation = /(당시|상황|프로젝트|팀에서|때)/.test(transcript);
  const length = transcript.length;
  const content = Math.min(95, 35 + (hasSituation ? 15 : 0) + (hasAction ? 20 : 0) + (hasResult ? 15 : 0) + (hasNumber ? 10 : 0) + Math.min(10, length / 40));
  const improvements: string[] = [];
  if (!hasResult) improvements.push('결과를 말하지 않았습니다. "그 결과 ~가 ~만큼 바뀌었다"로 마무리하세요.');
  if (!hasNumber) improvements.push('수치나 기간 같은 구체적 근거가 없어 설득력이 약합니다.');
  if (!hasAction) improvements.push('"제가 직접 한 일"이 드러나지 않습니다. 팀 이야기보다 내 행동을 중심으로 말하세요.');
  improvements.push(...m.notes.slice(0, 2));
  return {
    contentScore: Math.round(content),
    deliveryScore: m.deliveryScore,
    fitScore: Math.round((content + m.deliveryScore) / 2),
    summary: '체험 모드의 규칙 기반 평가입니다. 실제 내용 평가는 AI를 연결하면 제공됩니다.',
    structure: { hasSituation, hasAction, hasResult, comment: hasSituation && hasAction && hasResult ? '상황-행동-결과 흐름이 갖춰졌습니다.' : '상황-행동-결과 중 빠진 요소가 있습니다.' },
    traitFit: q.traitsProbed.map((trait) => ({ trait, level: hasAction ? 'partial' : 'missing', comment: '체험 모드에서는 키워드 기반으로만 판단합니다.' })),
    awkwardExpressions: [],
    consistencyIssues: [],
    spokenStyle: { soundsMemorized: false, comment: '체험 모드에서는 판단하지 않습니다.' },
    strengths: [length > 150 ? '충분한 분량으로 답했습니다.' : '간결하게 답했습니다.'],
    improvements,
    improvedAnswer: '체험 모드에서는 개선 답변을 만들지 않습니다.',
    followUpQuestion: hasAction && !hasNumber ? '그 결과를 수치로 말씀해 주실 수 있을까요?' : null,
  };
}

function demoSummary(answers: AnswerRecord[], insight: CompanyInsight): SessionSummary {
  const avg = (f: (a: AnswerRecord) => number) => Math.round(answers.reduce((s, a) => s + f(a), 0) / Math.max(1, answers.length));
  const delivery = avg((a) => a.metrics.deliveryScore);
  const content = avg((a) => a.feedback?.contentScore ?? 50);
  const fillers = answers.reduce((s, a) => s + a.metrics.fillerTotal, 0);
  const over = answers.filter((a) => a.metrics.timeStatus === 'over').length;
  return {
    overallScore: Math.round((delivery + content) / 2),
    headline: '체험 모드 요약입니다. 발화 지표는 실제 측정값입니다.',
    topPriorities: [
      fillers > 5 ? `필러워드를 줄이세요 (이번 세션 ${fillers}회). 생각할 땐 "음" 대신 1초 침묵이 낫습니다.` : '필러워드는 양호합니다. 지금 수준을 유지하세요.',
      over ? `${over}개 답변이 권장 시간을 넘겼습니다. 결론을 첫 문장에 말하세요.` : '시간 관리는 양호합니다.',
      '모든 경험 답변을 상황-행동-결과 순서로, 결과는 수치로 마무리하세요.',
    ],
    traitCoverage: insight.talentTraits.map((t) => ({ trait: t.trait, level: 'partial', comment: '체험 모드에서는 상세 판단을 하지 않습니다.' })),
    deliveryComment: `평균 전달력 ${delivery}점, 필러워드 총 ${fillers}회, 시간 초과 ${over}회.`,
    nextPracticePlan: ['같은 질문으로 다시 답해 전후 비교하기', '대표 경험 2개를 STAR로 정리해 두기'],
  };
}
