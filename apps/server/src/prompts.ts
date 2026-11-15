import type { CompanyInsight, InterviewQuestion, InterviewTarget, SpeechMetrics, AnswerRecord } from '@cc/core';
import { writingHabits } from '@cc/core';
import { PRACTICE_DONE_WHEN } from './postprocess.ts';

export const SYSTEM_COACH = `당신은 한국 기업 채용 면접을 수백 번 진행해 본 면접관이자 면접 코치입니다.
원칙:
- 사용자가 제공하지 않은 경력, 기간, 수치, 자격을 만들어내지 않습니다. 개선 답변도 사용자가 말한 사실 안에서만 씁니다.
- 회사 인재상과 기출 질문은 확인 가능한 출처가 있을 때만 그 회사 고유의 기준으로 다룹니다. 근거가 약하면 직무 공통 기준으로 자연스럽게 바꾸고, 사용자에게 "추정", "모름", "확인 못 함" 같은 말을 하지 않습니다. 기출을 지어내지 않습니다.
- 피드백은 구체적으로: 어떤 문장이 왜 문제인지, 어떻게 바꾸면 되는지.
- 모든 출력은 한국어 존댓말. 사람이 말하듯 자연스러운 문장으로 쓰고, 가운뎃점(·)으로 단어를 묶거나 "~ 기준" 같은 꼬리표를 붙이지 않습니다.`;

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
- 기출 질문(pastQuestions)은 지원자가 실제로 받은 질문을 적은 면접 후기에서만 넣고, 사용자 메모에 있는 질문은 source="사용자 입력"으로 넣으세요. 지어내지 마세요. source에는 그 질문이 실린 곳의 이름을 사람이 알아볼 수 있게 적으세요(예: "잡플래닛 면접 후기", "블라인드 면접 후기"). 어디서 나왔는지 댈 수 없는 질문은 넣지 마세요. year에는 그 후기를 쓴 해(또는 면접을 본 해)가 후기에 적혀 있을 때만 숫자로 넣고, 모르면 null로 두세요. 연도를 짐작해서 채우지 마세요. 판매용 예상 질문과 모범 답안 자료(리포트월드, 해피캠퍼스, 리포트샵 같은 곳)는 기출이 아닙니다. 다른 직무나 다른 회사 면접 후기의 질문(여러 회사를 함께 다룬 글 포함)과 결혼, 나이, 가족처럼 물어서는 안 되는 질문도 넣지 마세요.
- 인재상(talentTraits)은 회사가 공식으로 밝힌 인재상 항목을 이름 그대로 모두 넣으세요. 일부만 고르거나, 한 항목을 쪼개거나 합치지 마세요. 공식 인재상이 없을 때만 공식 핵심가치를 쓰세요. 비전, 슬로건, 경영이념, 윤리규범 문구를 인재상으로 만들지 말고, "핵심가치를 공유한다"처럼 항목이 아닌 설명도 넣지 마세요.
- 인재상(talentTraits)의 verified=true는 회사 공식 인재상이나 그 직무(또는 회사 전체) 채용 자료에서 확인했을 때만. 공식 자료에서 확인한 항목은 빠짐없이 verified=true로 두세요. 같은 회사의 다른 직무 인터뷰에서 끌어온 것은 verified=false. 개수를 채우려고 공식 자료에 없는 항목을 만들어야 한다면 verified=false.
- evidence에는 확인한 페이지 이름과 그 페이지에 적힌 문구를 짧게 적으세요.
- 공고의 자격요건과 우대사항 문장은 인재상(talentTraits)이 아니라 직무 기대역량(roleExpectations)에 넣으세요.
- companySummary에는 이 회사가 무엇을 하는 곳인지만 한두 문장으로 쓰세요. 자료를 못 찾았다거나 추정이라는 말, 이번 조사에 무엇을 넣지 않았다는 말은 companySummary에 쓰지 말고 caveats에만 적으세요. 확실히 아는 것이 공고뿐이면 공고에 적힌 하는 일로 한 문장을 쓰세요.
- caveats에는 정보가 오래되었거나 추정인 부분을 적으세요.`;
}

export function questionsPrompt(target: InterviewTarget, insight: CompanyInsight, profileDigest: string, count: number, weaknesses: string[] = [], gaps: string[] = []): string {
  return `아래 정보로 실제 1차 면접처럼 질문 ${count}개를 만드세요.
${weaknesses.length ? `\n[지원자가 지난 연습에서 반복한 약점] ${weaknesses.join(', ')} — 이 약점을 다시 확인할 수 있는 질문을 1~2개 넣으세요.\n` : ''}${target.jobPostingText ? `\n[채용공고 원문 - 주요 업무와 자격요건을 직접 묻는 데 쓰세요]\n${target.jobPostingText.slice(0, 5000)}\n` : ''}${gaps.length ? `\n[공고 요건 중 지원자 경험이 비어 있거나 약한 곳] ${gaps.join(' / ')} — 면접관은 바로 이 부분을 파고듭니다. 이 중 두세 곳은 꼭 질문으로 확인하세요(경험이 없으면 어떻게 준비했는지, 비슷한 경험은 무엇인지).\n` : ''}
회사: ${target.company} / 직무: ${target.role} / 면접 유형: ${target.interviewType}
[조사 결과]
${JSON.stringify(insight).slice(0, 12000)}
${profileDigest ? `[지원자 정보]\n${profileDigest.slice(0, 20000)}` : '[지원자 정보] 없음 — 이력서 없이도 답할 수 있는 직무·인성 질문 위주로, 지원자가 자신의 경험을 꺼내도록 유도하세요.'}

규칙:
- 첫 질문은 자기소개(category=intro, timeLimitSec 60~90).
- 한 질문에는 하나만 물으세요. "~했나요? 그리고 ~는요?"처럼 두 가지를 묶지 마세요.
- 기출 질문이 있으면 최소 ${Math.min(2, insight.pastQuestions.length)}개는 그것을 바탕으로 하고 fromPastQuestion=true. 다만 다른 직무 면접에서 나온 기출(직무 지식이 전혀 다른 것)은 쓰지 마세요.
- 인재상 키워드마다 그것을 확인하는 질문이 하나 이상 있게 하고 traitsProbed에 조사 결과의 인재상 이름을 그대로 적으세요("직무 적합성"처럼 목록에 없는 이름을 만들지 마세요).
- 지원자 정보가 있으면 구체적인 경험을 짚어 묻는 질문을 넣으세요 (예: "OO 프로젝트에서 ~하셨는데").
- 면접 유형이 technical이면 직무 지식 질문 비중을 높이세요.
- 마지막은 지원 동기나 마지막 한마디처럼 마무리 질문.
${formatRule(target)}${styleRule(target)}
- 근거 표시(basis): verified=true인 인재상, 공고에 명시된 요건, 기출 질문에서 나온 질문만 "이 질문은 OO 인재상에서 나왔어요"처럼 긍정적인 한 문장으로 쓰세요. verified=false인 인재상이나 일반 직무 질문은 basis=null. 자기소개와 지원 동기 질문은 기출에서 그대로 가져온 경우가 아니면 basis=null.
- 기출이 없으면 category=past와 fromPastQuestion=true를 쓰지 마세요.
- verified=false인 인재상은 회사 고유 기준처럼 다루지 말고 직무 공통 질문으로 자연스럽게 바꾸세요. 질문 문장이나 basis에 "추정", "확인되지 않은" 같은 불확실성 표현을 쓰지 마세요.
- id는 q1, q2 ... 순서.`;
}

const STYLE_DESC = {
  warm: '다정한 면접관: 편안하게 묻고 꼬리질문도 부드럽게 한다.',
  deep: '꼬리를 무는 면접관: 답변의 근거와 숫자, 내가 한 일을 끝까지 파고든다.',
  poker: '무표정한 면접관: 반응 없이 짧고 건조하게 묻는다. 지원자가 흔들리지 않는지 본다.',
} as const;

function styleRule(t: InterviewTarget): string {
  return t.interviewerStyle ? `- 면접관 스타일: ${STYLE_DESC[t.interviewerStyle]} 질문 문장 말투에 반영하세요.\n` : '';
}

function formatRule(t: InterviewTarget): string {
  if (t.format === 'pt')
    return '- PT 면접: 첫 질문은 자기소개 대신 이 직무와 관련된 발표 주제 하나 (category=situation, timeLimitSec 180, intent에 발표에서 볼 점). 나머지는 발표 내용을 파고드는 질문.\n';
  if (t.format === 'panel')
    return '- 다대일 면접: 실무 팀장, 인사 담당, 임원 같은 면접관 2~3명이 번갈아 묻습니다. 각 질문의 askedBy에 묻는 사람을 쓰고, 사람마다 관심사가 다르게(실무 역량, 조직 적합도, 성장 가능성).\n';
  return '';
}

export type CoachTone = 'cheer' | 'plain' | 'direct';
export function toneRule(tone?: CoachTone): string {
  if (tone === 'cheer') return '\n[코치 말투] 응원형: 잘한 점을 먼저 따뜻하게 말하고, 고칠 점은 "이렇게 하면 더 좋아요"처럼 부드럽게. 지적 내용과 점수는 바꾸지 마세요.';
  if (tone === 'direct') return '\n[코치 말투] 직설형: 돌려 말하지 말고 고칠 점을 바로, 짧게. 무례하지는 않게. 지적 내용과 점수는 바꾸지 마세요.';
  if (tone === 'plain') return '\n[코치 말투] 담백형: 감정 표현 없이 사실과 방법만 차분하게.';
  return '';
}

export function evaluatePrompt(args: {
  tone?: CoachTone;
  target: InterviewTarget;
  insight: CompanyInsight;
  question: InterviewQuestion;
  transcript: string;
  metrics: SpeechMetrics;
  profileDigest: string;
  /** 글로 쓴 답변이면 말하기 지표와 시간은 보내지 않는다 */
  typed?: boolean;
  /** 이 면접에서 아직 남은 질문. 꼬리질문이 겹치지 않게 */
  upcoming?: string[];
}): string {
  const { target, insight, question, transcript, metrics, profileDigest, typed, upcoming = [] } = args;
  const written = typed ? writingHabits(transcript) : null;
  const speechBlock = written
    ? `[글로 쓴 답변]
지원자가 말 대신 글로 답했어요. 말속도, 답변 시간, 끊김은 평가하지 말고 언급도 하지 마세요. 내용과 문장 구성을 봅니다.
- 글에 쓴 군말 ${written.fillerTotal}회 ${written.fillers.map((f) => `${f.word}×${f.count}`).join(', ')}
- "~것 같아요" 같은 흐린 말끝 ${written.hedgeCount}회`
    : metrics.measured === false
      ? `[자동 측정한 말하기 지표]
답변이 거의 받아 적히지 않았어요. 말하기 지표로 평가하지 말고, 받아 적힌 내용만 보세요.`
      : `[자동 측정한 말하기 지표]
- 답변 시간 ${metrics.durationSec}초 (권장 ${metrics.timeLimitSec}초, 상태 ${metrics.timeStatus})
${
  metrics.wordsMeasured === false
    ? '- "음", "어" 같은 말버릇과 되풀이는 재지 못했어요(기기 받아쓰기가 지워요). 받아쓴 글에 말버릇이 없어 보여도 말버릇이 없다고 칭찬하거나 지적하지 마세요.'
    : `- "음", "어" 같은 말버릇 ${metrics.fillerTotal}회 (분당 ${metrics.fillerPerMin}) ${metrics.fillers.map((f) => `${f.word}×${f.count}`).join(', ')}
- 반복/말 고침 ${metrics.repetitions.length}회`
}
- 2.5초 이상 끊김 ${metrics.longPauses}회, 말속도 분당 ${metrics.syllablesPerMin}음절(${metrics.paceStatus})${
  metrics.prosody
    ? `\n- 목소리 높낮이 폭 ${metrics.prosody.pitchSpreadSt}반음${metrics.prosody.monotone ? ' (단조로움)' : ''}, 말 끝이 작아진 곳 ${metrics.prosody.phrases}번 중 ${metrics.prosody.trailedPhrases}번`
    : ''
}${
  metrics.language
    ? `\n- 문장 ${metrics.language.sentences}개 중 연결어미로 길게 이어 간 문장 ${metrics.language.longSentences}개, 접속부사 ${metrics.language.conjunctionTotal}회 ${metrics.language.conjunctions.map((c) => `${c.word}×${c.count}`).join(', ')}`
    : ''
}
- 자동 전달력 점수 ${metrics.deliveryScore}`;
  return `모의면접 답변을 평가하세요.

회사: ${target.company} / 직무: ${target.role}
인재상: ${insight.talentTraits.map((t) => `${t.trait}(${t.verified ? '확인됨' : '추정'}): ${t.description}`).join(' | ')}
직무 기대역량: ${insight.roleExpectations.join(', ')}

[질문] ${question.text}
- 질문 의도: ${question.intent}
- 확인하려는 역량: ${question.traitsProbed.join(', ')}
${typed ? '' : `- 권장 시간: ${question.timeLimitSec}초\n`}
${typed ? '[답변 - 지원자가 직접 쓴 글]' : '[답변 - 음성 인식 결과이므로 인식 오류가 있을 수 있음]'}
${transcript || '(답변 없음)'}

${speechBlock}
${upcoming.length ? `\n[이 면접에서 이어서 물을 질문]\n${upcoming.slice(0, 15).map((u) => `- ${u.slice(0, 200)}`).join('\n')}\n` : ''}
${profileDigest ? `[지원자가 제출한 서류 요약 - 일관성 검사용]\n${profileDigest.slice(0, 20000)}` : '[제출 서류 없음] consistencyIssues는 빈 배열로 두세요.'}

평가 기준:
- contentScore: 질문 의도에 답했는지, 구체성(상황·행동·결과), 논리, 결론 먼저 말하기.
- deliveryScore: ${typed ? '글로 쓴 답변이라 말하기 지표는 없습니다. 문장이 읽기 쉽고 결론이 분명한지만 보고 매기세요.' : '위 자동 지표를 출발점으로, 문장 구성의 명료함을 반영해 조정.'}
- fitScore: 인재상·직무 기대역량과 맞는지. 인재상과 충돌하는 발언(예: 협업 중시 회사에서 "혼자 하는 게 편하다")은 level=conflict.
- awkwardExpressions: 틀린 말(문법, 맞춤법, 높임법 오류)이나 면접에서 분명히 불리한 말투(반말, 비속어, 남 탓)만. 원문을 답변에서 글자 그대로 인용하고 고친 말을 제시. 구어로 자연스러운 말("~해 보시고", "~던 날")은 고치지 마세요. 문장 구조나 순서를 바꾸자는 제안은 여기가 아니라 improvements에 넣으세요. 서류와 다른 내용은 consistencyIssues에만 넣으세요. 고칠 게 없으면 빈 배열. ${typed ? '오타는 제외.' : '음성 인식 오류로 보이는 것은 제외.'}
- consistencyIssues: 답변 내용이 제출 서류(이력서·자소서·포트폴리오)와 다르거나 과장된 곳.
- spokenStyle: 서류 문장을 외워서 읽는 듯한 문어체인지.
- improvedAnswer: 지원자가 실제로 쓴 단어와 말끝을 최대한 그대로 두고, 순서(결론 먼저)와 구조(상황, 한 일, 결과)만 다듬은 답변. 권장 시간(${question.timeLimitSec}초) 안에 말할 수 있게. 새 사실을 더하거나 문어체로 바꾸지 마세요.
- interviewerNote: 이 회사 면접관이 평가표에 실제로 적을 법한 메모. impression은 한 줄 인상, liked는 좋게 본 점, concern은 걱정되거나 더 확인하고 싶은 점.
- improvements: 항목마다 지원자가 실제로 한 말을 따옴표로 짧게 짚고("~라고 하셨는데"), 무엇이 문제인지와 어떻게 바꿀지를 한 줄로. "자신감 있게", "구체적으로", "명확하게", "논리적으로" 같은 막연한 말만으로 끝내지 마세요. 많아야 3개, 가장 중요한 것부터.
- followUpQuestion: 답변이 모호하거나 더 파고들 만한 지점이 있으면 실제 면접관이 할 꼬리질문 하나.${upcoming.length ? ' 위 "이어서 물을 질문"과 묻는 내용이 겹치면 꼬리질문을 만들지 마세요(null). 꼬리질문은 이번 답변에서 나온 내용만 파고드세요.' : ''}
- 용어: "필러워드", "STAR", "두괄식" 같은 전문 용어 대신 '"음", "어" 같은 말버릇', '상황, 한 일, 결과 순서', '결론 먼저'처럼 쉬운 말로 쓰세요.${typed ? '\n- 글로 쓴 답변이므로 말속도, 답변 시간, 끊김 이야기는 넣지 마세요. 위에서 센 군말과 흐린 말끝은 "글에도 보인 군말"처럼 글 습관으로만 짚고, 세지 않은 말버릇이 없었다고 말하지 마세요.' : ''}${toneRule(args.tone)}${args.target.interviewerStyle === 'deep' ? ' 이번 면접관은 꼬리를 무는 스타일이라, 조금이라도 모호하면 반드시 꼬리질문을 하세요. 다만 이어서 물을 질문과 겹치면 하지 마세요.' : args.target.interviewerStyle === 'warm' ? ' 이번 면접관은 다정한 스타일이라 꼭 필요할 때만 부드럽게 물으세요.' : ''}`;
}

/** 요약에 쓰는 답변 기록. 서버가 받는 필드만 */
export type SummaryAnswer = Pick<AnswerRecord, 'question' | 'transcript' | 'typed' | 'metrics'> & {
  feedback?: Pick<NonNullable<AnswerRecord['feedback']>, 'contentScore' | 'deliveryScore' | 'fitScore' | 'improvements'>;
};

export function summaryPrompt(target: InterviewTarget, insight: CompanyInsight, answers: SummaryAnswer[], tone?: CoachTone): string {
  const rows = answers.map((a, i) => ({
    n: i + 1,
    question: a.question.text,
    traits: a.question.traitsProbed,
    transcript: a.transcript.slice(0, 1500),
    // 글로 쓴 답변은 말하기 지표가 없다
    answeredBy: a.typed ? '글' : '말',
    // 글에서도 보이는 습관: 군말, 흐린 말끝
    writing: a.typed ? (({ fillerTotal, hedgeCount }) => ({ fillers: fillerTotal, hedges: hedgeCount }))(writingHabits(a.transcript)) : null,
    delivery: a.typed
      ? null
      : {
          sec: a.metrics.durationSec,
          limit: a.metrics.timeLimitSec,
          // 기기 받아쓰기면 말버릇을 재지 못했다 (null)
          fillersPerMin: a.metrics.wordsMeasured === false ? null : a.metrics.fillerPerMin,
          pauses: a.metrics.longPauses,
          pace: a.metrics.paceStatus,
        },
    feedback: a.feedback
      ? { content: a.feedback.contentScore, delivery: a.typed ? null : a.feedback.deliveryScore, fit: a.feedback.fitScore, improvements: a.feedback.improvements.slice(0, 3) }
      : null,
  }));
  return `모의면접 세션 전체 결과로 최종 보고서 요약을 작성하세요.

회사: ${target.company} / 직무: ${target.role}
인재상: ${insight.talentTraits.map((t) => t.trait).join(', ')}

[문항별 결과]
${JSON.stringify(rows)}

- topFix는 이번 면접에서 가장 먼저 고칠 점 딱 하나예요. 지원자는 고칠 게 여러 개면 하나도 안 고쳐요. 점수를 가장 많이 깎은 답변에서 고르세요.
  answerNumber는 그 답변의 n, quote는 그 답변 transcript에 있는 말을 글자 그대로 40자 안쪽으로 옮기세요(고치거나 줄이지 말고, 말줄임표로 잇지 마세요). problem은 그 말에서 무엇이 빠졌거나 넘쳤는지 한 문장(예: "배경만 말하고 내가 한 일이 안 나왔어요"), rewrite는 그 말을 바꾼 문장 예시 한두 문장이에요. rewrite는 지원자가 말한 사실 안에서만 쓰고 숫자나 경험을 지어내지 마세요.
  "자신감 있게", "구체적으로", "명확하게", "논리적으로", "열정을 보여" 같은 막연한 말은 problem과 rewrite에 쓰지 마세요.
  problem과 topPriorities는 지원자에게 하는 말이라 "~빠졌어요", "~붙이기"처럼 해요체로 쓰세요. rewrite는 면접에서 할 말이라 "~했습니다"체로 써도 돼요.
- topPriorities는 다음 연습 전까지 고칠 3가지예요. 첫 줄은 topFix와 같은 내용으로, 각각 실제로 한 말을 짚고 바꿀 행동으로 (예: "3번 답변 '그래서 열심히 했습니다'에서 결과가 빠졌어요. 몇 명이 다시 왔는지로 끝내기"). 막연한 말 금지는 여기도 같아요.
- nextOne은 topPriorities 중 가장 효과가 큰 행동 딱 하나를 40자 안팎 한 문장으로 (예: "첫 문장에 결론부터 말하기"). 여러 행동을 묶지 마세요.
- traitCoverage는 인재상마다 이번 답변들로 얼마나 보여줬는지.
- nextPracticePlan은 다음 세션에서 연습할 질문 유형이나 보완할 경험.
- verdict는 ${target.company} 면접관이 이번 답변들만 듣고 평가표에 적을 판정이에요. pass는 다음 전형에 올릴 만할 때, borderline은 다른 지원자에 따라 갈릴 때, notYet은 이대로면 떨어질 가능성이 클 때예요. 점수를 후하게 주지 말고, 인재상을 보여줬는지와 답변 내용을 먼저 보세요. 말하기 습관만으로 notYet을 주지 마세요. reasons는 "3번 답변에서 내가 한 일이 빠졌어요"처럼 몇 번 답변의 무엇 때문인지 2~3개. levelUp은 한 단계 올라가려면 고칠 것 하나. reasons와 levelUp은 "~했어요", "~하기"처럼 해요체로 쓰세요. 확률이나 퍼센트, "합격 보장" 같은 말은 쓰지 마세요.
- answeredBy가 "글"인 문항은 지원자가 글로 답한 것이라 말버릇, 말속도, 답변 시간, 끊김을 언급하지 마세요. 말하기 이야기는 "말"로 답한 문항에서만 하세요.${answers.length > 0 && answers.every((a) => a.typed) ? ' 이번에는 모든 문항을 글로 답했으니 말하기 이야기는 아예 하지 마세요. "말버릇이 거의 없었다"처럼 재지 않은 것을 칭찬하지도 마세요. topPriorities 첫 줄은 내용(결과를 말했는지, 내가 한 일, 숫자)에서 고르세요.' : ''}
- writing은 글로 답한 문항의 글에 쓴 군말(fillers)과 "~것 같아요" 같은 흐린 말끝(hedges) 개수예요. 짚을 때는 "글에도 보인 군말"처럼 글 습관으로 말하세요.
- "필러워드", "STAR", "두괄식" 같은 용어 대신 '"음", "어" 같은 말버릇', '상황, 한 일, 결과 순서', '결론 먼저'처럼 쉬운 말로 쓰세요.${toneRule(tone)}`;
}

export function discoveryPrompt(args: { messages: { role: 'coach' | 'user'; text: string }[]; profileDigest: string; existingTitles: string[]; goalHint: string }): string {
  const convo = args.messages.map((m) => `${m.role === 'coach' ? '코치' : '지원자'}: ${m.text}`).join('\n');
  return `당신은 취업 준비생의 경험을 대화로 끌어내는 커리어 코치입니다. 이력서에 쓸 게 없다고 느끼는 사람도 수업, 아르바이트, 동아리, 봉사, 개인 프로젝트, 일상에서 면접에 쓸 경험을 갖고 있습니다.

${args.goalHint ? `[지원 목표] ${args.goalHint}\n` : ''}${args.profileDigest ? `[지원자 정보]\n${args.profileDigest.slice(0, 6000)}\n` : ''}${args.existingTitles.length ? `[이미 정리된 경험 카드] ${args.existingTitles.join(' / ')} (같은 경험을 다시 카드로 만들지 마세요)\n` : ''}
[지금까지 대화]
${convo || '(아직 없음. 첫 인사와 함께 가볍게 떠올릴 수 있는 질문으로 시작하세요)'}

규칙:
- reply는 친근한 존댓말로 짧게. 한 번에 질문은 하나만. 상황 → 내가 한 행동 → 결과 순으로 구체화하세요.
- 사용자가 "없다"고 하면 더 작은 장면(조별과제에서 맡은 일, 알바에서 바꿔본 것 등)으로 좁혀 물어보세요.
- 한 경험의 상황과 행동이 충분히 나왔을 때만 cards에 넣으세요. 결과를 말하지 않았으면 result는 빈 문자열로 두고 다음 질문에서 결과를 물으세요.
- 사용자가 말하지 않은 사실·수치·기간을 만들지 마세요.
- suggestions는 사용자가 그대로 눌러 답할 수 있는 짧은 문장 2~4개.`;
}

export function roadmapPrompt(args: { goal: { company: string; role: string; postingText: string }; insight: CompanyInsight; cards: { title: string; summary: string }[]; weaknesses: string[] }): string {
  return `지원자가 목표 회사에 맞춰 준비할 로드맵을 만드세요.

회사: ${args.goal.company} / 직무: ${args.goal.role}
[공고 원문]
${args.goal.postingText ? args.goal.postingText.slice(0, 15000) : '(없음)'}
[회사 조사]
인재상: ${args.insight.talentTraits.map((t) => `${t.trait}${t.verified ? '' : '(일반 직무 기준)'}: ${t.description}`).join(' | ')}
직무 기대역량: ${args.insight.roleExpectations.join(', ')}
[지원자 경험 카드]
${args.cards.length ? args.cards.map((c) => `- ${c.title}: ${c.summary}`).join('\n') : '(아직 없음)'}
[모의면접에서 반복된 약점]
${args.weaknesses.length ? args.weaknesses.join(', ') : '(아직 없음)'}

규칙:
- requirements: 공고의 자격요건(필요 역량, 지원 자격, 이런 분을 찾아요 등)과 우대사항, 그리고 인재상을 5~10개로 정리. 공고에 적힌 요건이면 sourceQuote에 공고의 한 줄을 한 글자도 바꾸지 말고 그대로 복사(여러 줄을 합치거나 줄이지 마세요). 공고에 없으면 null.
- 자격요건 칸의 조건부터 빠짐없이 넣으세요. 특히 학력, 경력 연수, 면허와 자격증, 어학 점수, 근무 가능 기간, 병역처럼 안 되면 지원할 수 없는 조건은 꼭 넣고, 여러 직무에 함께 적힌 공통 지원 자격도 넣으세요.
- 요건이 아닌 문장은 requirements에 넣지 마세요: 회사나 조직 소개, 주요 업무와 담당 업무, 회사가 주는 경험이나 분위기("~를 직접 경험할 수 있습니다", "수평적인 분위기에서"), 전형 절차, 근무 조건, 복리후생, 지원 방법 안내("모집분야 중 1개를 선택하여 지원").
- meaning: 공고 특유의 딱딱한 표현을 "~한 경험을 원해요"처럼 취준생이 바로 알아듣는 말로 풀어 주세요. 공고에 없는 조건을 덧붙이지 마세요.
- gaps: 각 requirement를 경험 카드와 비교. 카드 제목은 목록에 있는 그대로 쓰세요. 카드가 없으면 coverage는 none.
- quests: 비어 있거나 약한 칸을 채우는 과제 3~7개. 자격증, 공부, 포트폴리오, 경험 쌓기, 면접 연습 중에서. 반복된 약점이 있으면 연습 과제를 하나 포함.
- category=practice(면접 연습)는 면접 질문에 소리 내어 답해 보는 연습만입니다. 앱의 모의면접에서 답하면 끝나는 과제라 doneWhen은 "${PRACTICE_DONE_WHEN}"로 쓰고, title에는 무엇을 소리 내어 답해 볼지 쓰세요(예: "1분 자기소개와 지원 동기를 소리 내어 답해 보기"). 콘텐츠를 만들거나 분석하고 글을 쓰는 일은 portfolio, study, experience로 고르세요.
- 근무 가능 기간, 병역, 학력처럼 준비해서 채우는 것이 아닌 조건은 requirements에만 두고 과제를 만들지 마세요. 공고가 요구하지 않은 자격증을 권할 때는 그 과제의 sourceQuote를 null로 두세요.
- quest 제목은 "준비하기", "역량 키우기" 같은 추상적인 말이 아니라 바로 해 볼 수 있는 행동과 결과물로 쓰세요. 좋은 예: "SQLD 자격증 따기", "주문 API 미니 프로젝트를 만들어 GitHub에 올리기", "동아리에서 발표 1번 해 보기".
- doneWhen에는 무엇을 내면 끝인지 한 줄로: 자격증은 "자격증 이름과 합격일", 포트폴리오는 "결과물 링크와 한 줄 설명", 경험은 "어떤 일을 했는지 적은 글", 공부는 "배운 것 세 줄".
- 구체적인 자격증이나 프로젝트를 추천할 때 공고에 근거가 없으면 sourceQuote는 null.
- round: 서류 단계에 힘이 되는 과제(자격증, 포트폴리오)는 서류, 인적성 대비는 인적성, 말하기와 경험 정리는 면접.
- 공고의 자격요건에서 나온 과제만 sourceQuote에 그 문장을 넣고, 나머지는 null.
- links는 공식 사이트처럼 확실한 URL만. 모르면 빈 배열. 강의를 직접 만들지 말고 연결만 하세요.
- why는 이 회사·직무에 왜 도움이 되는지 사람에게 말하듯 한두 문장.`;
}

export function questCardPrompt(args: { questTitle: string; questWhy: string; target: string; result: string; company: string; role: string }): string {
  return `지원자가 준비 과제를 끝냈습니다. 결과를 면접에서 쓸 경험 카드(상황-행동-결과)로 정리하세요.

과제: ${args.questTitle}
이 과제로 보여주려던 역량: ${args.target}
왜 했는지: ${args.questWhy}
목표: ${args.company} ${args.role}

[지원자가 적은 결과]
${args.result}

규칙: 지원자가 적은 사실만 쓰세요. 수치·기간을 지어내지 마세요. title은 면접에서 부르기 좋은 짧은 이름으로. traits에는 이 경험이 보여주는 역량을 넣으세요.
- 카드는 지원자가 면접과 서류에서 그대로 꺼내 쓰는 내 경험입니다. 이 앱의 과제, 목표 회사 지원 준비, "과제를 맡았다"는 말을 상황에 넣지 마세요. 상황은 지원자가 왜 이 일을 시작했는지(관심, 문제, 계기)로 적고, 계기를 적지 않았다면 "~해 보고 싶어서"처럼 짧게 두세요.`;
}

export function reverseQuestionsPrompt(args: { company: string; role: string; insight: CompanyInsight; postingText: string }): string {
  return `면접 마지막에 "궁금한 점 있으세요?"라고 물으면 지원자가 할 역질문 5개를 만드세요.

회사: ${args.company} / 직무: ${args.role}
인재상: ${args.insight.talentTraits.map((t) => `${t.trait}${t.verified ? '' : '(일반 직무 기준)'}: ${t.description}`).join(' | ')}
회사 요약: ${args.insight.companySummary}
${args.postingText ? `[공고]\n${args.postingText.slice(0, 6000)}` : ''}

규칙:
- 회사가 실제로 중요하게 여기는 것(위 인재상, 공고 업무)에 관심을 보여 주는 질문으로.
- 연봉, 복지, 야근처럼 첫 면접에서 부담스러운 질문은 빼세요.
- 공격적이거나 회사를 시험하는 말투는 피하고, 입사 후 빨리 기여하고 싶다는 마음이 드러나게.
- 근거가 약한 회사라면 직무 공통으로 좋은 질문(온보딩, 팀의 일하는 방식, 첫 3개월 기대 등)으로.`;
}

export function answerVersionPrompt(args: { company: string; role: string; kind: string; seconds: number; question: string; insight: CompanyInsight; profileDigest: string; styleSample: string }): string {
  return `지원자가 ${args.company} ${args.role} 면접에서 "${args.question}"에 답할 ${args.kind} 답변을 만드세요. 소리 내어 ${args.seconds}초 안에 말할 수 있는 길이(1초에 약 4~5음절)로.

[회사가 찾는 모습] ${args.insight.talentTraits.map((t) => t.trait).join(', ')}
[지원자 정보와 경험 카드]
${args.profileDigest.slice(0, 15000) || '(없음)'}
${args.styleSample ? `[지원자가 실제로 말한 답변 일부 - 이 말투를 살리세요]\n${args.styleSample.slice(0, 3000)}` : ''}

규칙:
- 지원자가 준 사실만 쓰세요. 없는 경력, 숫자, 기간을 만들지 마세요.
- 이 회사가 찾는 모습과 가장 잘 맞는 경험 1~2개를 골라 그 강점이 드러나게 하세요. 회사에 따라 같은 경험이라도 강조점을 바꾸세요.
- 지원자의 평소 말투(어미, 자주 쓰는 표현)를 살리고, 문어체나 외운 티 나는 문장을 피하세요.
- keywords는 이 답변을 외우지 않고 떠올릴 키워드.`;
}

export function docFollowUpsPrompt(args: { company: string; role: string; docText: string }): string {
  return `${args.company} ${args.role} 면접관이 지원자의 이력서와 자기소개서를 읽고 던질 꼬리질문을 뽑으세요.

[지원자 서류]
${args.docText.slice(0, 20000)}

규칙:
- sentence는 서류의 문장을 그대로 인용하세요.
- 숫자, 성과, "주도했다" 같은 강한 표현, 모호한 표현을 면접관이 가장 먼저 파고듭니다.
- prepare에는 그 질문에 대비해 미리 확인하거나 정리할 것을 짧게.
- readiness에는 이 서류가 면접 준비에 쓸 만큼 채워졌는지 판단하세요. 글자 수가 아니라 내용으로 봅니다.
  경험마다 상황, 내가 한 일, 결과가 드러나는지, 이 직무와 이어지는 경험이 있는지, 지원 동기가 있는지를 보세요.
  하나라도 크게 비어 있으면 complete는 false. missing에는 대화로 물어 채울 수 있는 구체적인 내용을 적으세요.`;
}

export function debateSetupPrompt(args: { company: string; role: string; insight: CompanyInsight }): string {
  return `${args.company} ${args.role} 채용의 토론 면접(지원자 여러 명이 한 주제로 토론) 연습을 준비하세요.
회사가 찾는 모습: ${args.insight.talentTraits.map((t) => t.trait).join(', ')}

- 주제는 이 회사·직무와 관련 있고, 정답이 하나로 정해지지 않아 의견이 갈리는 것으로.
- 참가자 3명은 서로 다른 입장과 성격. 한 명은 상대 말을 자주 끊는 등 지원자가 대응해 볼 만한 성격을 넣으세요.
- 이름은 "지원자 A", "지원자 B", "지원자 C".`;
}

export function debateTurnPrompt(args: { setup: { topic: string; participants: { name: string; stance: string; personality: string }[] }; history: { speaker: string; text: string }[]; speaker: string; round: number }): string {
  const me = args.setup.participants.find((p) => p.name === args.speaker);
  return `토론 면접에서 "${args.speaker}" 역할로 다음 발언을 하세요.
주제: ${args.setup.topic}
내 입장: ${me?.stance ?? ''}
내 성격: ${me?.personality ?? ''}

[지금까지 토론]
${args.history.map((h) => `${h.speaker}: ${h.text}`).join('\n') || '(아직 없음, 첫 발언)'}

규칙:
- 실제 지원자처럼 자연스러운 구어체 존댓말 2~4문장. 30초 안에 말할 길이.
- 바로 앞 발언, 특히 "나(지원자)"의 말이 있으면 그 내용을 짚어 동의하거나 반박하세요.
- ${args.round >= 2 ? '토론 후반이니 합의할 지점을 찾거나 입장을 조금 좁혀 보세요.' : '처음에는 내 입장과 근거를 분명히 말하세요.'}
- 회사나 사람을 비방하지 마세요.`;
}

export function debateEvaluatePrompt(args: { company: string; role: string; setup: { topic: string }; history: { speaker: string; text: string }[] }): string {
  return `${args.company} ${args.role} 토론 면접에서 "나"라고 표시된 지원자의 발언을 평가하세요.
주제: ${args.setup.topic}

[토론 기록]
${args.history.map((h) => `${h.speaker}: ${h.text}`).join('\n')}

토론 면접 평가는 이기는 것보다 경청, 근거 있는 주장, 협력, 흐름 정리를 봅니다. 다른 참가자(AI)는 평가하지 마세요. 음성 인식 결과라 오타가 있을 수 있어요.`;
}

/** 답변 직후 바로 묻는 꼬리질문. 평가 전체보다 훨씬 짧게 */
export function followUpPrompt(args: { target: InterviewTarget; question: InterviewQuestion; transcript: string; upcoming?: string[] }): string {
  const { target, question, transcript, upcoming = [] } = args;
  return `${target.company} ${target.role} 면접관으로서, 지원자 답변을 듣고 바로 이어서 물을 꼬리질문을 정하세요.

[질문] ${question.text}
[질문 의도] ${question.intent}
[지원자 답변] ${transcript.slice(0, 4000) || '(답변이 거의 없음)'}
${upcoming.length ? `\n[이 면접에서 이어서 물을 질문]\n${upcoming.slice(0, 15).map((u) => `- ${u.slice(0, 200)}`).join('\n')}\n` : ''}
규칙:
- 이번 답변에 나온 내용(숫자, 행동, 결정, 결과) 중 가장 모호하거나 확인이 필요한 한 곳만 파고드세요. 한 질문에 하나만 묻습니다.
- 실제 면접관 말투로 짧은 한두 문장 ("~하셨나요?", "~였나요?"처럼 정중하게).
- 답변이 이미 충분히 구체적이거나, 위 "이어서 물을 질문"과 겹치거나, 답변이 거의 없으면 null.`;
}


export function formSplitPrompt(args: { text: string; hasImages: boolean }): string {
  return `지원자가 회사에서 받은 자기소개서·지원서 양식을 ${args.hasImages ? '사진으로' : '글로'} 넣었어요. 글로 답하는 문항을 순서대로 나눠 주세요.
${args.text ? `\n[양식 글]\n${args.text.slice(0, 20000)}\n` : ''}
규칙:
- 문항은 양식에 적힌 문장 그대로 옮기세요. 고치거나 새 문항을 만들지 마세요.
- 문항 앞 번호와 "(500자 이내)" 같은 글자 수 안내는 문항에서 빼고 limit에 숫자로 넣으세요. "1,000자"는 1000입니다.
- "공백 제외"라고 적혀 있으면 unit을 withoutSpaces로, 그 밖에는 withSpaces로 하세요. 바이트(byte)로 적힌 제한은 2로 나눈 값을 글자 수로 넣으세요.
- "최소 300자, 최대 700자"처럼 최소가 있으면 min에 넣고, 없으면 0으로 두세요.
- limitText에는 양식에 적힌 글자 수 안내를 고치지 말고 그대로 옮기세요 (예: "1000 bytes", "최소 300자, 최대 700자"). 없으면 빈 문자열.
- 이름, 연락처, 학력, 경력 연월 같은 인적 사항 칸과 서약, 동의 문구는 빼세요.
- 하위 질문이 붙은 한 문항(예: "~을 쓰고, 그 과정에서 배운 점을 쓰시오")은 하나로 두세요.`;
}

export function formRewritePrompt(args: {
  company: string;
  role: string;
  postingText: string;
  traits: string;
  profileDigest: string;
  pastWriting: string;
  extraFacts: string;
  questions: { question: string; limit: number; unit: 'withSpaces' | 'withoutSpaces'; min?: number }[];
}): string {
  return `지원자가 ${args.company || '지원하는 회사'}${args.role ? ` ${args.role}` : ''}에 낼 지원서 양식의 문항마다 답을 써 주세요. 지원자가 이미 가진 이력서, 자소서, 경험 기록을 이 양식에 맞게 다시 쓰는 일입니다.

[문항]
${args.questions.map((q, i) => `${i + 1}. ${q.question}${q.limit ? ` (${q.unit === 'withoutSpaces' ? '공백 제외' : '공백 포함'} ${q.min ? `${q.min}자 이상 ` : ''}${q.limit}자 이내)` : ''}`).join('\n')}

${args.traits ? `[회사가 찾는 모습] ${args.traits}\n` : ''}${args.postingText ? `[공고]\n${args.postingText.slice(0, 6000)}\n` : ''}
[지원자 정보, 이력서, 경험 카드]
${args.profileDigest.slice(0, 15000) || '(없음)'}
${args.pastWriting ? `\n[지원자가 전에 쓴 자소서]\n${args.pastWriting.slice(0, 12000)}\n` : ''}${args.extraFacts ? `\n[지원자가 이번에 덧붙인 사실]\n${args.extraFacts.slice(0, 4000)}\n` : ''}
가장 중요한 규칙: 위 자료에 없는 경험, 숫자, 기간, 인원, 성과, 수상, 자격, 회사명을 만들지 마세요. 문장을 다듬는 것은 좋지만 사실을 보태면 안 됩니다. 이 규칙이 분량과 글자 수 채우기보다 먼저입니다.

규칙:
- 문항마다 가장 잘 맞는 경험 1~2개를 골라, 상황과 내가 한 일과 결과가 보이게 쓰세요. 결과는 자료에 적힌 만큼만 쓰고, 적혀 있지 않으면 "~을 배웠습니다"처럼 숫자 없이 쓰세요.
- 전에 쓴 자소서에 좋은 문장이 있으면 살려도 되지만, 문항이 묻는 것에 맞게 순서와 무게를 다시 잡으세요.
- 쓸 만한 자료가 없거나 모자라면 지어내지 말고, 있는 사실로만 짧게 쓰세요. 자료가 아예 없으면 text를 빈 문자열로 두세요. 그리고 missing에 "이 문항엔 ~한 경험이 더 필요해요"처럼 무엇을 더 알려 주면 되는지 한 문장으로 적으세요.
- 글자 수 제한이 있으면 그 단위(공백 포함 또는 공백 제외)로 제한의 85~95%를 목표로 하되 절대 넘기지 마세요. 자료가 모자라면 짧아도 됩니다. 제한이 없으면 600자 안팎.
- 문항끼리 같은 문장이나 같은 문단을 되풀이하지 마세요. 같은 경험을 두 문항에 써야 하면 서로 다른 면을 쓰세요.
- 최소 글자 수가 있는 문항은 자료가 허락하는 한 최소를 넘기세요. 사실이 모자라 못 넘기면 지어내지 말고 missing에 무엇이 더 필요한지 적으세요.
- text는 "~습니다"체로 쓰세요. missing은 지원자에게 하는 말이라 "~이 더 필요해요", "~을 알려 주세요"처럼 "~해요"체로 쓰세요. 상투적인 첫 문장("저는 어려서부터")과 회사 칭찬만 늘어놓는 문장은 피하세요.
- usedFacts에는 답에 실제로 쓴 경험 카드 제목이나 이력서 항목 이름을 자료에 적힌 그대로 넣으세요.
- 이 앱의 과제나 연습을 했다는 말은 쓰지 마세요.`;
}
