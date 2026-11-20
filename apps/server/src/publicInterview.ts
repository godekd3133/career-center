import { DEBATE_HABIT_TEXT, debateHabitOf, isPublicOrg, PUBLIC_DEBATE_THEMES, rehearsedFindings, smoothestStretch, type RehearsedAnswer, type RehearsedFinding, type StretchPace } from '@cc/core';

/**
 * 공기업 2차 인성면접과 외운 답 짚기. 공공기관일 때만, 또는 되풀이가 실제로 있을 때만 프롬프트에 붙는 블록들.
 * 판단(외운 티로 들리는지, 어떤 상황을 물을지)은 AI가 하고, 여기서는 잰 값과 지켜야 할 결을 건넨다.
 */

export { isPublicOrg };

/** 회사 알아보기: 공공기관이면 그 기관의 인재상과 핵심가치를 함께 */
export function publicResearchNote(company: string): string {
  if (!isPublicOrg(company)) return '';
  return `
- 이곳은 공공기관이에요. 공공기관은 기관마다 인재상과 핵심가치가 따로 있고 서로 달라요(예를 들어 한국전력공사와 국민건강보험공단은 다릅니다). 그 기관 공식 홈페이지의 인재상과 핵심가치를 찾아 둘 다 talentTraits에 이름 그대로 넣으세요. 인재상 항목을 먼저, 핵심가치 항목은 description 앞에 "핵심가치: "를 붙여 구분하세요. 다른 기관이나 공공기관 일반의 공직가치(청렴, 공정, 책임)를 이 기관 것처럼 넣지 마세요.
- 공공기관 2차 면접은 인성면접(경험과 상황 질문)과 토론 면접이 많아요. 면접 후기에 2차 면접에서 받은 질문이 적혀 있으면 위 기출 규칙 그대로 pastQuestions에 넣으세요.`;
}

/** 면접 질문 만들기: 공기업 인성면접 결 */
export function publicQuestionsNote(company: string): string {
  if (!isPublicOrg(company)) return '';
  return `- 공공기관 2차 인성면접이에요. 인재상 질문은 위 조사 결과에 있는 이 기관의 인재상과 핵심가치 이름으로만 묻고(traitsProbed도 그 이름), 다른 기관의 가치를 가져오지 마세요.
- 공직가치(청렴, 공정, 책임, 공익)는 "청렴이란 무엇이라고 생각하세요?" 같은 정의 질문으로 묻지 말고, 지원자가 그 자리에서 판단해야 하는 상황 질문 1~2개로 물으세요(category=situation). 결의 예: "상사 지시와 규정이 다르면 어떻게 하시겠어요?", "동료가 작은 규정을 어기는 걸 보면 어떻게 하시겠어요?", "민원인이 규정에 없는 부탁을 하면 어떻게 하시겠어요?" 이 기관이 하는 일(조사 결과의 사업)에 맞게 장면을 바꿔 쓰세요.
- 나머지 인성 질문도 "~한 경험이 있으세요?"처럼 지원자가 실제로 겪은 장면을 꺼내게 하세요.
`;
}

/** 꼬리질문: 외운 공직가치 문장을 말하면 경험으로 끌어내린다 */
export function publicFollowUpNote(company: string): string {
  if (!isPublicOrg(company)) return '';
  return `
[공공기관 면접] 답이 "청렴은 공직자의 기본입니다", "국민의 신뢰를 얻는 것이 가장 중요하다고 생각합니다", "공익을 먼저 생각하겠습니다"처럼 외운 공직가치 문장이나 다짐으로 채워지고 실제로 겪은 장면이 없으면, 그 문장을 quote로 집고 probe=didIt으로 "그래서 실제로 그런 적 있어요?"처럼 지원자가 겪은 일로 끌어내리세요. 예: "아까 '규정을 지키는 게 신뢰'라고 하셨는데, 실제로 그런 적 있어요?" 상황 질문에 "규정대로 하겠습니다"로만 답했으면 "그럼 상사 지시를 안 따르는 거네요?"처럼 그 선택의 대가를 되물어도 돼요(probe=didIt).
`;
}

function stretchLine(s: StretchPace & { n?: number }): string {
  const where = s.n ? `${s.n}번 답 ` : '';
  return `${where}${s.startSec}~${s.endSec}초 구간: 분당 ${s.paceInside}음절(나머지 ${s.paceElsewhere}음절), 그 구간 끊김 ${s.pausesInside}번(나머지 ${s.pausesElsewhere}번)${s.smoother ? ' → 이 구간만 빨라지고 끊김이 없어졌어요' : ''}`;
}

const REWRITE_RULE = `바꿔 말한 예시를 줄 때는 외운 문장을 더 매끄러운 문장으로 바꾸지 마세요. 매끄러우면 또 외웁니다. 그 문장 대신 그때 실제로 있었던 장면 하나(누가, 무엇을 했고, 지원자가 무슨 말을 했는지)를 지원자가 말한 사실로 넣고, 말한 적 없는 장면은 "(그때 실제로 한 말)"처럼 괄호로 비워 두세요. 외운 단어는 하나쯤 남겨도 돼요. "자연스럽게 말해 보세요", "외운 티가 나지 않게", "진정성 있게" 같은 말은 쓰지 마세요.`;

/** 평가: 이번 답과 앞 답들에 똑같이 나온 말, 말로 한 답이면 그 구간의 말속도와 끊김 */
export function rehearsedEvaluateNote(args: { transcript: string; typed?: boolean; segments?: RehearsedAnswer['segments']; pauses?: RehearsedAnswer['pauses']; earlier?: { transcript: string; typed?: boolean }[] }): string {
  const earlier = (args.earlier ?? []).filter((e) => e.transcript.trim());
  const me = earlier.length + 1;
  const all: RehearsedAnswer[] = [...earlier.map((e, i) => ({ n: i + 1, text: e.transcript, typed: e.typed })), { n: me, text: args.transcript, typed: args.typed, segments: args.segments, pauses: args.pauses }];
  const found = earlier.length ? rehearsedFindings(all).filter((f) => f.answers.includes(me)) : [];
  const smooth = args.typed ? null : smoothestStretch(args.segments, args.pauses);
  if (!found.length && !smooth) return '';
  const lines = found.map((f) => {
    const before = f.answers.filter((n) => n !== me);
    const stretch = f.stretches.find((s) => s.n === me);
    return `- "${f.phrase}"가 이번 답과 이 면접의 앞 답 ${before.length}개(${before.join(', ')}번)에 글자 그대로 나왔어요.${stretch ? `\n  ${stretchLine({ ...stretch, n: undefined })}` : ''}`;
  });
  if (smooth && !found.some((f) => f.stretches.some((s) => s.n === me && s.smoother))) lines.push(`- 이번 답에서 말이 확 빨라진 곳: "${smooth.text.slice(0, 120)}"\n  ${stretchLine(smooth)}`);
  return `
[외운 답으로 들릴 수 있는 곳 - 코드로 센 값]
${lines.join('\n')}
면접관은 여러 답에 같은 문장이 나오거나, 한 문장만 빨라지고 끊김 없이 흘러가면 "준비된 답"으로 듣고 그 뒤의 진짜 경험을 의심해요. 위 값이 실제로 그렇게 들릴 만하면 improvements 하나에서 그 말을 따옴표로 짚고 몇 번 답에 똑같이 나왔는지, 또는 몇 초 구간에서 말이 빨라지고 끊김이 없어졌는지를 숫자 그대로 알려 주세요. 문장이 짧고 흔하거나 그 구간이 고유명사, 숫자 나열이라 빨라진 것이면 짚지 마세요. ${REWRITE_RULE}
`;
}

/** 보고서: 여러 답에 되풀이된 말과 구간 측정 */
export function rehearsedSummaryNote(answers: RehearsedAnswer[]): string {
  const found: RehearsedFinding[] = answers.length >= 2 ? rehearsedFindings(answers) : [];
  if (!found.length) return '';
  const lines = found.map((f) => {
    const st = f.stretches.map((s) => `\n  ${stretchLine(s)}`).join('');
    return `- "${f.phrase}": ${f.answers.join(', ')}번 답에 글자 그대로${st}`;
  });
  return `
[여러 답에 똑같이 나온 말 - 코드로 찾은 것]
${lines.join('\n')}
같은 문장이 세 답 이상에 나왔거나, 두 답이라도 말로 한 답에서 그 구간만 빨라지고 끊김이 없어졌다면 면접관에게는 "준비된 답처럼 들린다"로 남아요. 그렇다면 이것을 topFix로 고르세요. problem은 "'신뢰를 주는 길이라고 생각했습니다'가 1, 3, 5번 답에서 똑같이 나왔어요"처럼 그 말과 답 번호로, 말로 한 답이면 "5번 답 12~16초에서 말이 갑자기 빨라지고 끊김이 없어졌어요"처럼 잰 값을 덧붙이세요. quote와 repeats는 그 말이 나온 답에서 글자 그대로 옮기세요. why는 면접관이 이걸 듣고 무엇을 의심하는지 한 문장. rewrite: ${REWRITE_RULE}
`;
}

/** 토론 준비: 참가자 셋의 말하는 버릇을 고정하고, 공공기관이면 공기업 토론 결의 주제로 */
export function debateSetupNote(company: string): string {
  const habits = [0, 1, 2].map((i) => `지원자 ${'ABC'[i]}: ${DEBATE_HABIT_TEXT[debateHabitOf(i)]}`).join(' / ');
  const pub = isPublicOrg(company)
    ? `\n- 이곳은 공공기관이에요. 공기업 토론 면접에 자주 나오는 결로, 이 기관이 하는 일과 닿는 주제 하나를 고르세요. 결의 예: ${PUBLIC_DEBATE_THEMES.join(', ')}. 주제를 "기출"이라고 부르지 말고, 배경 설명에 확인하지 못한 숫자는 넣지 마세요.`
    : '';
  return `- 참가자의 말하는 버릇은 실제 토론 면접처럼 이렇게 정해 주세요. personality에 그대로 담고, 입장은 서로 다르게: ${habits}.${pub}`;
}

/** 토론 발언: 참가자 버릇, 말 자르기, 사회자 재촉 뒤 */
export function debateTurnNote(args: { index: number; cutIn?: boolean; wrapUp?: boolean }): string {
  const habit = debateHabitOf(args.index);
  const rule =
    args.cutIn
      ? '- 지금 "나"가 말하는 도중에 끼어드는 거예요. "잠깐만요, 말씀 중에 죄송한데요"처럼 말을 자르며 시작해, "나"의 말 한 구절을 짚어 반박하는 한두 문장만 하세요.'
      : habit === 'interrupter'
        ? '- 앞사람 말이 끝나기 전에 끼어드는 버릇이 있어요. "잠깐만요"처럼 말을 자르며 시작하고 2~3문장으로 세게 반박하세요.'
        : habit === 'quiet'
          ? '- 거의 말을 안 하는 사람이에요. 한 문장, 20자 안팎으로 짧게 동의하거나 "저도 비슷하게 생각해요" 정도만 하세요. 사회자나 다른 사람이 의견을 물어 주면 그때만 한 문장 더.'
          : '- 결론 없이 길게 말하는 사람이에요. 배경과 사례를 4~5문장으로 늘어놓고, 그래서 찬성인지 반대인지는 끝까지 분명히 말하지 마세요.';
  const wrap = args.wrapUp ? '\n- 사회자가 방금 시간이 얼마 안 남았다며 결론을 내 달라고 했어요. 버릇은 그대로 두되 결론 쪽으로 한 마디는 하세요.' : '';
  return `${rule}${wrap}`;
}

/** 토론 평가: 말 자르기와 재촉에 어떻게 했는지 */
export const DEBATE_EVALUATE_NOTE = `
- 다른 참가자 중에는 말을 자르는 사람, 거의 말을 안 하는 사람, 결론 없이 긴 사람이 있었어요. "나"가 말이 잘렸을 때 흔들리지 않고 내 말을 이어 갔는지, 말 안 하는 사람의 의견을 물어 끌어들였는지, 긴 말을 한 문장으로 정리해 흐름을 돌렸는지를 listening, collaboration, leadership에서 보세요. 해당 장면이 없었으면 억지로 넣지 마세요.
- 사회자가 "이제 결론 내 주세요"라고 재촉한 뒤 "나"의 발언이 결론(팀이 합의할 수 있는 안)을 냈는지 leadership에서 꼭 보세요.
- improvements는 "나"가 실제로 한 말을 따옴표로 짚고, 다음엔 무슨 말로 바꿀지를 한 줄로. "적극적으로", "자연스럽게" 같은 막연한 말은 쓰지 마세요.`;
