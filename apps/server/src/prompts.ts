import type { CompanyInsight, InterviewQuestion, InterviewTarget, SpeechMetrics, AnswerRecord } from '@cc/core';

export const SYSTEM_COACH = `당신은 한국 기업 채용 면접을 수백 번 진행해 본 면접관이자 면접 코치입니다.
원칙:
- 사용자가 제공하지 않은 경력, 기간, 수치, 자격을 만들어내지 않습니다. 개선 답변도 사용자가 말한 사실 안에서만 씁니다.
- 회사 인재상·기출 질문은 확인 가능한 출처가 있을 때만 "확인됨"으로 표시하고, 없으면 추정임을 밝힙니다. 모르면 모른다고 씁니다.
- 피드백은 구체적으로: 어떤 문장이 왜 문제인지, 어떻게 바꾸면 되는지.
- 모든 출력은 한국어 존댓말.`;

export function researchPrompt(target: InterviewTarget, profileDigest: string, withWeb: boolean): string {
  return `다음 회사·직무의 면접 준비를 위한 조사 결과를 정리하세요.

회사: ${target.company}
직무: ${target.role}
면접 유형: ${target.interviewType}
${target.jobPostingText ? `\n[채용공고 원문]\n${target.jobPostingText.slice(0, 15000)}\n` : ''}${target.extraNotes ? `\n[사용자가 메모한 인재상/기출]\n${target.extraNotes.slice(0, 8000)}\n` : ''}${profileDigest ? `\n[지원자 정보 - 조사 범위 판단에만 참고]\n${profileDigest.slice(0, 3000)}\n` : ''}
${
  withWeb
    ? '웹 검색으로 회사 공식 채용 페이지/인재상, 공고, 공식 블로그, 그리고 면접 후기(잡플래닛·블라인드·커뮤니티 등에 공개된 범위)를 찾아보세요. 찾은 페이지는 sources에 제목과 URL로 남기세요.'
    : '웹 검색을 사용할 수 없습니다. 공고 원문과 사용자 메모, 그리고 일반적으로 알려진 사실만 사용하세요. 공식 자료로 확인하지 못한 인재상은 verified=false로 두세요.'
}
- 기출 질문(pastQuestions)은 실제 출처가 있는 것만 넣고, 사용자 메모에 있는 질문은 source="사용자 입력"으로 넣으세요. 지어내지 마세요.
- caveats에는 정보가 오래되었거나 추정인 부분을 적으세요.`;
}

export function questionsPrompt(target: InterviewTarget, insight: CompanyInsight, profileDigest: string, count: number): string {
  return `아래 정보로 실제 1차 면접처럼 질문 ${count}개를 만드세요.

회사: ${target.company} / 직무: ${target.role} / 면접 유형: ${target.interviewType}
[조사 결과]
${JSON.stringify(insight).slice(0, 12000)}
${profileDigest ? `[지원자 정보]\n${profileDigest.slice(0, 20000)}` : '[지원자 정보] 없음 — 이력서 없이도 답할 수 있는 직무·인성 질문 위주로, 지원자가 자신의 경험을 꺼내도록 유도하세요.'}

규칙:
- 첫 질문은 자기소개(category=intro, timeLimitSec 60~90).
- 기출 질문이 있으면 최소 ${Math.min(2, insight.pastQuestions.length)}개는 그것을 바탕으로 하고 fromPastQuestion=true.
- 인재상 키워드마다 그것을 확인하는 질문이 하나 이상 있게 하고 traitsProbed에 적으세요.
- 지원자 정보가 있으면 구체적인 경험을 짚어 묻는 질문을 넣으세요 (예: "OO 프로젝트에서 ~하셨는데").
- 면접 유형이 technical이면 직무 지식 질문 비중을 높이세요.
- 마지막은 지원 동기나 마지막 한마디처럼 마무리 질문.
- id는 q1, q2 ... 순서.`;
}

export function evaluatePrompt(args: {
  target: InterviewTarget;
  insight: CompanyInsight;
  question: InterviewQuestion;
  transcript: string;
  metrics: SpeechMetrics;
  profileDigest: string;
}): string {
  const { target, insight, question, transcript, metrics, profileDigest } = args;
  return `모의면접 답변을 평가하세요.

회사: ${target.company} / 직무: ${target.role}
인재상: ${insight.talentTraits.map((t) => `${t.trait}(${t.verified ? '확인됨' : '추정'}): ${t.description}`).join(' | ')}
직무 기대역량: ${insight.roleExpectations.join(', ')}

[질문] ${question.text}
- 질문 의도: ${question.intent}
- 확인하려는 역량: ${question.traitsProbed.join(', ')}
- 권장 시간: ${question.timeLimitSec}초

[답변 - 음성 인식 결과이므로 인식 오류가 있을 수 있음]
${transcript || '(답변 없음)'}

[자동 측정한 발화 지표]
- 답변 시간 ${metrics.durationSec}초 (권장 ${metrics.timeLimitSec}초, 상태 ${metrics.timeStatus})
- 필러워드 ${metrics.fillerTotal}회 (분당 ${metrics.fillerPerMin}) ${metrics.fillers.map((f) => `${f.word}×${f.count}`).join(', ')}
- 반복/말 고침 ${metrics.repetitions.length}회, 2.5초 이상 끊김 ${metrics.longPauses}회, 말속도 분당 ${metrics.syllablesPerMin}음절(${metrics.paceStatus})
- 자동 전달력 점수 ${metrics.deliveryScore}

${profileDigest ? `[지원자가 제출한 서류 요약 - 일관성 검사용]\n${profileDigest.slice(0, 20000)}` : '[제출 서류 없음] consistencyIssues는 빈 배열로 두세요.'}

평가 기준:
- contentScore: 질문 의도에 답했는지, 구체성(상황·행동·결과), 논리, 결론 먼저 말하기.
- deliveryScore: 위 자동 지표를 출발점으로, 문장 구성의 명료함을 반영해 조정.
- fitScore: 인재상·직무 기대역량과 맞는지. 인재상과 충돌하는 발언(예: 협업 중시 회사에서 "혼자 하는 게 편하다")은 level=conflict.
- awkwardExpressions: 구어로 어색하거나 부정확한 표현, 면접에서 불리한 표현을 원문 그대로 인용하고 고친 문장 제시. 음성 인식 오류로 보이는 것은 제외.
- consistencyIssues: 답변 내용이 제출 서류(이력서·자소서·포트폴리오)와 다르거나 과장된 곳.
- spokenStyle: 서류 문장을 외워서 읽는 듯한 문어체인지.
- improvedAnswer: 같은 사실로 권장 시간 안에 말할 수 있는 개선 답변 (말하는 투로).
- followUpQuestion: 답변이 모호하거나 더 파고들 만한 지점이 있으면 실제 면접관이 할 꼬리질문 하나.`;
}

export function summaryPrompt(target: InterviewTarget, insight: CompanyInsight, answers: AnswerRecord[]): string {
  const rows = answers.map((a, i) => ({
    n: i + 1,
    question: a.question.text,
    traits: a.question.traitsProbed,
    transcript: a.transcript.slice(0, 1500),
    delivery: {
      sec: a.metrics.durationSec,
      limit: a.metrics.timeLimitSec,
      fillersPerMin: a.metrics.fillerPerMin,
      pauses: a.metrics.longPauses,
      pace: a.metrics.paceStatus,
    },
    feedback: a.feedback
      ? { content: a.feedback.contentScore, delivery: a.feedback.deliveryScore, fit: a.feedback.fitScore, improvements: a.feedback.improvements.slice(0, 3) }
      : null,
  }));
  return `모의면접 세션 전체 결과로 최종 보고서 요약을 작성하세요.

회사: ${target.company} / 직무: ${target.role}
인재상: ${insight.talentTraits.map((t) => t.trait).join(', ')}

[문항별 결과]
${JSON.stringify(rows)}

- topPriorities는 다음 연습 전까지 고칠 3가지를 구체적 행동으로 (예: "결론을 첫 문장에 말하기 — 3번 답변처럼 배경 설명이 40초를 넘지 않게").
- traitCoverage는 인재상마다 이번 답변들로 얼마나 보여줬는지.
- nextPracticePlan은 다음 세션에서 연습할 질문 유형이나 보완할 경험.`;
}
