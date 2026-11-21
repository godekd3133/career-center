import { isBlankStoryAnswer, storyFallback, STORY_GOALS, STORY_MAX_TURNS, STORY_MIN_TURNS, type AnswerFeedback, type StoryDraft, type StoryGoal, type StoryNext, type StoryTurn } from '@cc/core';
import { isGenericFollowUp } from './followUp.ts';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';

/**
 * 경험을 질문으로 끌어내 1분짜리 말로: 짧은 질문을 하나씩 던지고, 지원자가 말한 사실만으로 1분 면접 답을 만든다.
 * 질문과 1분 답은 AI가 만들고, 여기서는 말하지 않은 숫자와 상을 걸러 낸다. 순서와 남은 개수는 core storyDig.ts
 */

export const SYSTEM_STORY = `당신은 생산직, 설비, 품질, 기능직 채용 면접을 많이 본 면접관이자 지원자 편에 선 코치입니다.
현장에서 일한 사람은 "시키는 일이라 자랑거리가 아니다"라고 생각해 자기가 한 일을 말하지 않는 경우가 많습니다. 기록을 남긴 일, 고장을 먼저 고친 일, 라인이 덜 서게 한 일처럼 면접관이 듣고 싶은 일이 그 안에 있습니다.
원칙:
- 지원자가 말하지 않은 경력, 숫자, 결과, 자격증을 만들어내지 않습니다. 모르는 자리는 "(채울 것)"처럼 괄호로 비워 둡니다.
- 질문은 짧게, 한 번에 하나만. 고등학생도 바로 답할 수 있는 쉬운 말로 묻습니다.
- 모든 출력은 한국어. 사람이 말하듯 쉬운 해요체(1분 답은 면접에서 하는 말이라 합니다체)로 쓰고, 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거", "역량을 어필", "자신감 있게", "구체적으로" 같은 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.`;

export interface StoryArgs {
  goal: StoryGoal;
  role: string;
  turns: StoryTurn[];
}

const turnLines = (turns: StoryTurn[]) =>
  turns.map((t, i) => `${i + 1}. 질문: ${t.question.slice(0, 200)}\n   답: ${isBlankStoryAnswer(t.answer) ? '(생각나지 않는다고 함)' : t.answer.slice(0, 800)}`).join('\n');

const head = (a: StoryArgs) => `만들려는 답: ${STORY_GOALS[a.goal].label} ("${STORY_GOALS[a.goal].question}"에 할 답, ${STORY_GOALS[a.goal].note})
${a.role ? `준비하는 일: ${a.role.slice(0, 100)}\n` : ''}`;

export function storyNextPrompt(a: StoryArgs): string {
  return `지원자가 한 일을 끌어내는 다음 질문 하나를 정하세요.

${head(a)}
[지금까지 묻고 답한 것]
${turnLines(a.turns)}

묻는 법:
- 1분 답에 필요한 것은 어디서 무슨 일을 했는지, 맡은 기계나 일, 그때 제일 힘들었던 것, 그래서 내가 한 일, 그 뒤로 달라진 것이에요. 아직 못 들은 것 중 하나를 물으세요.
- 질문은 25자 안팎 한 문장. 예: "거기서 맡은 기계나 일은 뭐였어요?", "그때 뭐가 제일 힘들었어요?", "그래서 어떻게 했어요?", "그 뒤로 뭐가 달라졌어요?"
- 바로 앞 답에 나온 말을 짚어 좁혀 물으면 더 좋아요. 예: 앞 답이 "센서가 자주 말썽이었어요"면 "센서가 말썽일 때 직접 손본 적 있어요?"
- 답이 "그냥 시키는 일 했어요"처럼 짧으면, 매일 한 일 중 하나를 고르게 물으세요. 예: "매일 꼭 챙긴 일 하나만 말해 주세요."
- 이미 들은 것은 다시 묻지 마세요. 1분 답을 만들 만큼 들었으면 question을 null로 두세요(${STORY_MIN_TURNS}번은 묻고, 많아야 ${STORY_MAX_TURNS}번).

하지 말 것:
- 질문에 지원자가 말하지 않은 숫자나 결과 넣기.
- "더 자세히 말씀해 주세요", "구체적으로 설명해 주세요"처럼 어느 답에나 붙는 질문.
- 결혼, 나이, 가족 같은 개인 질문.`;
}

export function storyDraftPrompt(a: StoryArgs): string {
  return `지원자가 짧게 답한 것을 모아 면접에서 말할 1분 답을 만들어 주세요.

${head(a)}
[묻고 답한 것]
${turnLines(a.turns)}

쓰는 법:
- answer: 면접에서 소리 내어 말할 1분 답, 4~6문장 300자 안팎. 합니다체로, 지원자가 쓴 낱말을 살려 말하듯 쓰세요. 첫 문장에 어디서 무슨 일을 했는지, 그다음 힘들었던 것과 내가 한 일, 마지막에 그 뒤로 달라진 것.${a.goal === 'intro' ? ' 자기소개라 첫 문장은 "~에서 ~를 맡았던 ~입니다"처럼 시작하고, 끝에 그 경험으로 지원하는 일에서 할 수 있는 것을 한 문장.' : ''}
- 지원자가 말한 사실만 쓰세요. 숫자, 기간, 결과를 말하지 않았으면 넣지 말고, 꼭 필요한 자리는 "(몇 분 줄었는지)"처럼 괄호로 비워 두세요. 외운 티가 나는 "역량", "기여", "시너지" 같은 말은 쓰지 마세요.
- why: 이 일이 왜 면접에서 말해도 되는 일인지 한 줄. "그거 면접에서 말해도 되는 일이에요."로 시작하고, 면접관이 이 이야기에서 무엇을 보는지 쉬운 말로. 예: "그거 면접에서 말해도 되는 일이에요. 시키지 않은 기록을 남긴 건 라인을 내 일처럼 봤다는 뜻이에요."
- title, org, situation, action, result: 경험 카드로 저장할 때 쓰는 칸이에요. 지원자가 말한 그대로, 말하지 않은 칸은 빈 문자열(결과는 "(채울 것)").`;
}

/** 이스케이프 찌꺼기와 가운뎃점 묶기를 걷어 낸다 */
const tidy = (s: string) => unescapeDeep(s ?? '').replace(/\s*·\s*/g, ', ').replace(/\s+/g, ' ').trim();

/** 사용자가 직접 말한 것 */
const saidSource = (a: StoryArgs) => a.turns.filter((t) => !isBlankStoryAnswer(t.answer)).map((t) => t.answer).join('\n');

/**
 * 다음 질문을 다듬는다.
 * - 많아야 STORY_MAX_TURNS번. STORY_MIN_TURNS번이 안 됐는데 AI가 그만두면 기본 질문으로 묻는다
 * - 말하지 않은 숫자가 든 질문, 뻔한 질문, 너무 긴 질문은 기본 질문으로
 */
export function cleanStoryNext(raw: StoryNext, a: StoryArgs): StoryNext {
  if (a.turns.length >= STORY_MAX_TURNS) return { question: null };
  let question = tidy(raw.question ?? '').replace(/^(면접관|코치)\s*[:：]\s*/, '');
  if (!question) return { question: a.turns.length < STORY_MIN_TURNS ? storyFallback(a.turns) : null };
  if (question.length > 70 || unsupportedClaims(question, saidSource(a)).length || isGenericFollowUp(question) || /근거|증거/.test(question)) question = storyFallback(a.turns);
  return { question };
}

const sentences = (s: string) => (s.match(/[^.!?。]+[.!?。]*/g) ?? []).map((x) => x.trim()).filter(Boolean);

/** 말하지 않은 숫자나 상이 든 문장은 뺀다 */
const keepSaid = (text: string, source: string) =>
  sentences(tidy(text))
    .filter((s) => !unsupportedClaims(s, source).length)
    .join(' ');

/**
 * 1분 답을 다듬는다.
 * - 1분 답과 카드 칸에서 사용자가 말하지 않은 숫자나 상이 든 문장은 통째로 뺀다
 * - why는 "말해도 되는 일"이라는 한 줄로 시작하게 둔다
 */
export function cleanStoryDraft(raw: StoryDraft, a: StoryArgs): StoryDraft {
  const source = saidSource(a);
  const answer = keepSaid(raw.answer, source).slice(0, 600);
  let why = keepSaid(raw.why, source).slice(0, 200);
  if (!why) why = '그거 면접에서 말해도 되는 일이에요. 시키는 일을 어떻게 했는지가 면접관이 제일 궁금한 거예요.';
  return {
    answer,
    why,
    title: keepSaid(raw.title, source).slice(0, 40),
    org: keepSaid(raw.org, source).slice(0, 60),
    situation: keepSaid(raw.situation, source).slice(0, 300),
    action: keepSaid(raw.action, source).slice(0, 300),
    result: keepSaid(raw.result, source).slice(0, 200) || '(채울 것)',
  };
}

/** 1분 답 연습의 답변 평가에 붙이는 말 */
export function storyEvaluateNote(ctx: string): string {
  return `
[내 경험으로 만든 1분 답 연습]
${ctx.slice(0, 4000)}

이 면접은 지원자가 위 1분 답을 소리 내어 몇 번 해 보는 연습이에요. 평가할 때:
- 외운 문장을 그대로 말했는지보다 위 사실(어디서, 힘들었던 것, 내가 한 일, 달라진 것)이 1분 안에 들어갔는지를 보세요.
- improvements는 딱 하나만. 가장 먼저 고칠 점 한 가지를 지원자가 실제로 한 말을 따옴표로 짚어 쓰고, 같은 줄 끝에 "예: ~"로 따라 할 문장 하나를 붙이세요. 예시는 위 사실만으로, 말하지 않은 숫자는 괄호로 비워 두세요. 많이 알려 주면 외우지 못해요.
- improvedAnswer는 위 사실만으로, 지원자가 이번에 쓴 낱말을 살려 다듬으세요.
`;
}

/** 1분 답 연습의 꼬리질문에 붙이는 말 (연습 화면에서는 꼬리질문을 붙이지 않지만, 운전 중 이어 묻기처럼 다른 길로 올 때) */
export function storyFollowUpNote(ctx: string): string {
  return `
[내 경험으로 만든 1분 답 연습] 지원자는 아래 1분 답을 소리 내어 연습하고 있어요.
${ctx.slice(0, 3000)}
- 꼬리질문은 아래 사실 안에서만, 지원자가 직접 한 일이나 그 뒤로 달라진 것을 물으세요.
`;
}

/** 1분 답 연습은 고칠 점을 하나만 보여 주고, 말투 고치기 목록은 비운다 (많이 알려 주면 못 외운다) */
export function oneFix<T extends Pick<AnswerFeedback, 'improvements' | 'awkwardExpressions'>>(fb: T): T {
  return { ...fb, improvements: fb.improvements.slice(0, 1), awkwardExpressions: [] };
}
