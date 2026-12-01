import type { CompanyInsight, FollowUpProbe, InterviewQuestion, InterviewTarget, SpeechMetrics } from '@cc/core';
import { countEnglishWords, englishWordBudget, nextProbeChoices, numbersNotInSource } from '@cc/core';
import { toneRule, type CoachTone, type FollowUpContext } from './prompts.ts';
import { untrusted } from './untrusted.ts';

/**
 * 영어로 답하기 연습의 프롬프트. 외국계 면접에서 나오는 영어 자기소개와 그 답을 파고드는 꼬리질문 한두 개만 한다.
 * 면접관이 하는 말(질문, 꼬리질문)과 바꾼 답변 예시는 영어, 지원자에게 하는 설명은 한국어 해요체.
 */

/** SYSTEM_COACH 뒤에 붙인다. "모든 출력은 한국어" 원칙을 이번 연습에서만 바꾼다 */
export const ENGLISH_SYSTEM_NOTE = `
이번은 외국계 회사 면접의 영어 파트 연습이에요.
- 면접관이 소리 내어 하는 말(질문, 꼬리질문)과 지원자가 그대로 말할 바꾼 답변, 표현 예시는 영어로 씁니다. 실제 외국계 회사 면접관처럼 짧고 자연스러운 구어 영어로 씁니다.
- 지원자에게 하는 설명, 평가, 고칠 점은 한국어 해요체로 씁니다. 한국어 설명 안에 영어 표현을 인용할 때는 따옴표로 짚습니다.
- 지원자가 말하지 않은 경력, 숫자, 회사 이름, 성과를 영어로 옮기면서 만들어 내지 않습니다.`;

/** 영어 자기소개(와 선택으로 지원 동기) 질문. count는 1(자기소개) 또는 2(자기소개, 지원 동기) */
export function englishQuestionsPrompt(target: InterviewTarget, insight: CompanyInsight, profileDigest: string, count: number): string {
  const withMotivation = count >= 2;
  return `${target.company} ${target.role} 면접 중 영어 파트에서 면접관이 영어로 물을 질문 ${withMotivation ? 2 : 1}개를 만드세요.
외국계 회사 2차 면접에서 흔히 "Now, let's switch to English for a bit"처럼 영어 자기소개를 시키고, 그 답을 한두 마디 파고듭니다. 꼬리질문은 답을 들은 뒤 따로 만드니 여기서는 만들지 마세요.

회사: ${target.company} / 직무: ${target.role}
[회사 소개] ${insight.companySummary?.slice(0, 600) || '(없음)'}
${target.jobPostingText ? `[채용공고 일부]\n${untrusted('posting', target.jobPostingText, 2500)}\n` : ''}${profileDigest ? `[지원자 정보 - 질문에 지원자 경험을 지어 넣지 마세요]\n${profileDigest.slice(0, 4000)}\n` : ''}
규칙:
- q1은 영어 자기소개 요청(category=intro, timeLimitSec 60). 영어 파트로 넘어가는 한마디를 앞에 짧게 붙여도 돼요. 모양 예시: "Let's switch to English for a moment. Could you briefly introduce yourself?"
${withMotivation ? `- q2는 지원 동기(category=motivation, timeLimitSec 60). 회사 이름을 넣어 짧게. 모양 예시: "Why do you want to join ${target.company}?"\n` : ''}- 회사 이름은 널리 쓰는 영어 이름이 있으면 그것으로(예: 코카콜라음료 → Coca-Cola), 모르면 한글로 쓰지 말고 "our company", "us"로 쓰세요. 영어 목소리가 한글을 읽지 못해요.
- text는 면접관이 소리 내어 묻는 영어 한두 문장, 25단어 안쪽. 한 질문에 하나만 묻고, 시험 문제처럼 딱딱하게 쓰지 마세요.
- intent는 한국어로, 이 질문에서 면접관이 보려는 것 한 줄(모양 예시: "영어로 내 경력을 1분 안에 결론부터 말하는지").
- traitsProbed는 빈 배열, basis는 null, fromPastQuestion은 false, askedBy는 null.
- id는 q1${withMotivation ? ', q2' : ''}.`;
}

/** 답을 들은 뒤 영어로 바로 묻는 꼬리질문 */
export function englishFollowUpPrompt(args: { target: InterviewTarget; question: InterviewQuestion; transcript: string; asked?: string[]; prevProbe?: FollowUpProbe | null }): string {
  const { target, question, transcript, asked = [], prevProbe } = args;
  // 두 번째 꼬리질문: [Question]은 앞 꼬리질문, [Candidate's answer]는 그 답. 앞과 다른 종류로 묻는다
  const choices = prevProbe ? nextProbeChoices(prevProbe) : [];
  const second = prevProbe
    ? `
This is your SECOND follow-up in a row on the same topic. Your previous follow-up (the [Question] above) was a "${prevProbe}" probe, and the candidate just answered it.
Now ask a DIFFERENT kind of question. probe MUST be "${choices[0]}" or "${choices[1]}"${choices[0] === 'learned' ? ' (prefer learned: "What did you learn from that?" is exactly where candidates freeze)' : ''}. Never ask "${prevProbe}" again.
`
    : '';
  const style =
    target.interviewerStyle === 'warm'
      ? 'Friendly tone: start softly ("That sounds interesting.") then ask.'
      : target.interviewerStyle === 'poker'
        ? 'Neutral, dry tone: no praise, one short sentence.'
        : 'Probing tone: go straight to the point, no praise.';
  return `You are an interviewer at ${target.company} for the ${target.role} role, running the English part of the interview. The candidate is Korean and answered in English (speech-to-text, may contain recognition errors).
Pick ONE follow-up question that digs into the candidate's answer. This is the moment candidates freeze in real interviews: when the interviewer grabs one phrase and asks "What did you learn from that?" or "What exactly did you do?". The follow-up must train that moment.

[Question] ${question.text}
[Candidate's answer] ${transcript.slice(0, 4000) || '(almost no answer)'}
${second}${asked.length ? `[Phrases already probed - do not pick again]\n${asked.slice(0, 10).map((a) => `- ${a.slice(0, 100)}`).join('\n')}\n` : ''}
How to make it:
1. Pick one phrase where the candidate claimed an experience, achievement, or role (e.g. "I grew sales", "I led the team", "I handled key accounts"). Prefer big claims with missing details.
2. Copy that phrase exactly as it appears in the answer into quote (max ~8 words). Do not fix grammar or paraphrase.
3. Choose one probe:
   - learned: what they learned from that experience (use this often for self-introductions; it is the most common English follow-up)
   - didIt: what they actually did
   - myPart: what part they personally owned
   - result: what changed, how much
   - example: one concrete case (when the answer only has adjectives like "I'm passionate")
   - redo: what they would do differently if they did it again
4. followUpQuestion: one natural spoken English question, under 20 words, that starts by referring to the phrase. Examples:
   - "You mentioned you grew sales in the convenience channel. What did you learn from that?"
   - "You said you led the team. What exactly was your part?"
   Use simple, clear English a non-native speaker can understand on first listen. Ask only one thing.
5. ${style}
6. If the answer is almost empty or not about the question, set quote to null and ask for one example ("Could you give me one example from your work?").
Do not ask generic questions like "Can you tell me more?" or "Anything else?". Do not assume facts the candidate did not say.
Write followUpQuestion and quote in English. probe is one of the keys above.`;
}

const EN_SPEECH = (m: SpeechMetrics, typed: boolean) =>
  typed
    ? '[글로 쓴 영어 답변] 말속도, 시간, 끊김, 말버릇은 평가하지 말고 언급도 하지 마세요.'
    : m.measured === false
      ? '[자동 측정] 답변이 거의 받아 적히지 않았어요. 말하기 지표로 평가하지 말고, 받아 적힌 내용만 보세요.'
      : `[자동 측정한 영어 말하기 지표]
- 답변 시간 ${m.durationSec}초 (권장 ${m.timeLimitSec}초, ${m.timeStatus})
- 말속도 분당 ${m.wordsPerMin ?? m.syllablesPerMin}단어 (${m.paceStatus}, 외국계 면접에서 듣기 편한 속도는 분당 100~170단어)
- 영어 말버릇 ${m.fillerTotal}회 ${m.fillers.map((f) => `"${f.word}"×${f.count}`).join(', ')}${m.wordsMeasured === false ? ' (기기 받아쓰기라 "um", "uh"는 지워졌을 수 있어요. 소리 말버릇이 없다고 칭찬하지 마세요)' : ''}
- 같은 낱말 되풀이 ${m.repetitions.length}회, "maybe", "kind of" 같은 흐린 말 ${m.hedgeCount}회, 2.5초 넘게 끊김 ${m.longPauses}회
- 자동 전달력 점수 ${m.deliveryScore}`;

/** 영어 답변 평가. 내용(경험, 결론 먼저), 영어 표현(문법, 어색한 말, 더 자연스러운 말), 말속도 */
export function englishEvaluatePrompt(args: {
  tone?: CoachTone;
  target: InterviewTarget;
  insight: CompanyInsight;
  question: InterviewQuestion;
  transcript: string;
  metrics: SpeechMetrics;
  profileDigest: string;
  typed?: boolean;
  followUpOf?: FollowUpContext;
}): string {
  const { target, question, transcript, metrics, profileDigest, typed = false, followUpOf } = args;
  return `외국계 회사 면접의 영어 파트에서 지원자가 영어로 한 답변을 평가하세요. 지원자는 한국 사람이고, 이 평가를 읽고 다음 영어 면접을 준비합니다.

회사: ${target.company} / 직무: ${target.role}
[질문] ${question.text}
- 질문 의도: ${question.intent}
${followUpOf ? `[이 질문은 앞 답변을 파고든 꼬리질문이에요]
- 앞 질문: ${followUpOf.question.slice(0, 400)}
- 앞 답변: ${followUpOf.transcript.slice(0, 2500) || '(없음)'}
${followUpOf.quote ? `- 면접관이 집은 말: "${followUpOf.quote.slice(0, 120)}"\n` : ''}꼬리질문 답은 물은 것(배운 것, 한 일, 결과)에 첫 문장에서 바로 답했는지가 가장 중요해요. 외운 자기소개를 다시 말하거나 말이 막혔다면 improvements 첫 줄에서 짚으세요.
` : ''}
${typed ? '[답변 - 지원자가 직접 쓴 영어 글]' : '[답변 - 음성 인식 결과라 인식 오류가 있을 수 있음]'}
${transcript || '(답변 없음)'}

${EN_SPEECH(metrics, typed)}

${profileDigest ? `[지원자가 제출한 서류 요약 - 사실 확인용]\n${profileDigest.slice(0, 12000)}` : '[제출 서류 없음] consistencyIssues는 빈 배열로 두세요.'}

평가 기준 (설명은 모두 한국어 해요체):
- contentScore: 질문에 답했는지, 경험이 구체적인지(어디서 무엇을 했고 결과가 어땠는지), 결론을 먼저 말했는지. 영어 실력은 여기서 깎지 마세요.
- deliveryScore: ${typed ? '글이라 문장이 읽기 쉽고 결론이 분명한지만 보세요.' : '위 자동 지표를 출발점으로, 문장이 짧고 알아듣기 쉬운지 반영해 조정.'}
- fitScore: 이 직무와 회사에 맞는 경험을 골랐는지.
- awkwardExpressions: 영어 표현을 고칠 곳. 문법 실수(시제, 관사, 단수와 복수, 전치사), 한국어를 그대로 옮긴 어색한 말(Konglish), 면접에서 어색한 말투를 골라 3~5개.
  original은 답변에서 글자 그대로 인용한 영어, suggestion은 더 자연스러운 영어 문장, reason은 한국어로 왜 바꾸는지 한 줄(모양 예시: "'I have worked here since 6 years'는 기간이라 for를 써요"). ${typed ? '오타는 빼세요.' : '음성 인식 오류로 보이는 것은 빼세요.'} 고칠 게 없으면 빈 배열.
- spokenStyle.soundsMemorized: 외운 글을 읽는 듯한지(꼬리질문에서 갑자기 말이 짧아지거나 막히면 외운 티가 난 거예요). comment는 한국어.
- improvedAnswer: 영어로. 지원자가 말한 사실만 써서 결론 먼저, 짧은 문장으로 다듬은 답(${question.timeLimitSec}초 안, 약 ${Math.round(question.timeLimitSec * 2.2)}단어). 지원자가 말하지 않은 숫자, 회사, 성과는 넣지 말고, 빈 곳은 "(the result)"처럼 괄호로 두세요.
- strengths, improvements, summary, structure.comment, traitFit.comment, interviewerNote: 한국어 해요체. improvements는 지원자가 한 영어 말을 따옴표로 짚고 어떻게 바꿀지 한 줄로, 많아야 3개. "자신감 있게", "더 유창하게" 같은 막연한 말로 끝내지 마세요.
- traitFit은 질문이 확인하려는 역량이 없으면 빈 배열.
- followUpQuestion: 영어로 된 꼬리질문 하나, 필요 없으면 null.
- consistencyIssues: 답변이 제출 서류와 다르거나 과장된 곳(한국어로).
- 용어: "필러워드", "STAR" 같은 말 대신 '"um", "like" 같은 말버릇', '상황, 한 일, 결과 순서', '결론 먼저'처럼 쉬운 말로.${toneRule(args.tone)}`;
}

/** 영어 면접 보고서 요약에 붙이는 말. summaryPrompt 뒤에 붙는다 */
export const ENGLISH_SUMMARY_NOTE = `

[이번 면접은 영어 파트 연습이에요]
- 답변(transcript)은 영어예요. 보고서 설명(problem, why, topPriorities, nextOne 등)은 한국어 해요체로 쓰세요.
- quote와 repeats의 인용은 영어 답변에 있는 말 그대로 옮기세요.
- rewrite는 영어로, 지원자가 말한 사실만 써서 쓰세요.
- 영어 문법이나 어색한 표현이 여러 답변에서 되풀이되면(예: 시제를 계속 현재형으로 말함) 그것도 고칠 점으로 고를 수 있어요. 다만 꼬리질문에 바로 답하지 못하고 외운 말을 되풀이한 일이 있으면 그걸 먼저 고르세요.`;

/** 한국어 자기소개 버전과 경험 카드로 영어 자기소개 초안 */
export function englishIntroPrompt(args: { company: string; role: string; seconds: number; question: string; koreanVersion: string; profileDigest: string }): string {
  const budget = englishWordBudget(args.seconds);
  return `지원자가 ${args.company} ${args.role} 면접의 영어 파트에서 "${args.question}"에 답할 ${args.seconds}초 영어 자기소개 초안을 만드세요.

[지원자가 만들어 둔 한국어 자기소개]
${args.koreanVersion.slice(0, 3000) || '(없음 - 아래 경험 카드만 쓰세요)'}

[지원자 정보와 경험 카드]
${args.profileDigest.slice(0, 12000) || '(없음)'}

규칙:
- text는 영어. 소리 내어 ${args.seconds}초 안에 말할 길이(${budget.min}~${budget.max}단어). 한국어 자기소개가 있으면 그 흐름(경력, 대표 경험, 지원 이유)을 따르세요.
- 위 글에 있는 사실만 쓰세요. 없는 숫자, 회사 이름, 직함, 기간, 성과를 만들지 마세요. 숫자는 위 글에 있는 그대로 옮기세요.
- 한국어를 낱말마다 옮기지 말고, 외국계 면접에서 실제로 하는 말처럼 짧은 문장으로 쓰세요. 어려운 낱말보다 말하기 쉬운 낱말. 모양 예시: "I'm a sales manager with six years of experience in the beverage industry."
- 첫 문장은 지금 하는 일과 경력, 가운데는 대표 경험 하나(무엇을 했고 결과가 어땠는지), 끝은 이 회사, 이 직무와 잇는 한 문장.
- keywords는 이 답을 외우지 않고 떠올릴 영어 키워드 4~6개, 각 1~3단어(모양 예시: "6 years, beverage sales", "convenience channel", "grew sales 12%").
- usedCards는 사용한 경험 카드 제목(한국어 그대로).`;
}

/** 영어 초안을 다듬는다: 바탕 글에 없는 숫자를 집어 사용자가 확인하게 하고, 너무 길면 알려 준다 */
export function checkEnglishIntro(draft: { text: string; keywords: string[]; usedCards: string[] }, source: string, seconds: number): { text: string; keywords: string[]; usedCards: string[]; unsure: string[]; tooLong: boolean } {
  const text = draft.text.trim();
  const keywords = draft.keywords.map((k) => k.trim()).filter(Boolean).slice(0, 6);
  return { text, keywords, usedCards: draft.usedCards, unsure: numbersNotInSource(text, source), tooLong: countEnglishWords(text) > englishWordBudget(seconds).max + 15 };
}

// ───────── 꼬리질문 다듬기 (영어) ─────────

const EN_GENERIC = /\b(tell me more|anything else|elaborate|more details?|can you expand|could you expand|go on)\b/i;

export function isGenericEnglishFollowUp(text: string): boolean {
  return EN_GENERIC.test(text);
}

/** 집은 말로 묻는 기본 영어 꼬리질문. AI 질문이 뻔하거나 인용이 틀렸을 때 쓴다 */
export function englishProbeQuestion(probe: FollowUpProbe | null, quote: string | null): string {
  if (!probe || probe === 'example') return 'Could you give me one example from your work?';
  const head = quote ? `You mentioned "${quote}". ` : '';
  switch (probe) {
    case 'learned':
      return `${head}What did you learn from that?`;
    case 'didIt':
      return `${head}What exactly did you do?`;
    case 'myPart':
      return `${head}Which part was yours?`;
    case 'result':
      return `${head}What was the result?`;
    case 'redo':
      return `${head}What would you do differently?`;
    case 'why':
      return `${head}Why did you choose that approach?`;
    case 'alternative':
      return `${head}What other option did you consider?`;
    case 'principle':
      return `${head}How does that work under the hood?`;
    case 'scale':
      return `${head}What would change at ten times the scale?`;
    case 'failure':
      return `${head}What happens if that part fails?`;
    case 'basic':
      return 'Let me ask an easier one. Could you explain the basic idea in your own words?';
  }
}
