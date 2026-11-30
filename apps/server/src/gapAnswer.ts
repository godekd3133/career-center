import { GapAnswer, isOffLimitsQuestion } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';
import { untrusted, UNTRUSTED_RULE } from './untrusted.ts';

/**
 * 공백기 첫 질문 30초와 이어지는 질문: 프롬프트와 응답 다듬기를 한곳에 둔다.
 * 초안을 어떻게 쓸지와 어떤 되물음이 나올지는 AI가 정하고, 여기서는 지원자가 말하지 않은 숫자와 물어서는 안 되는 질문만 걸러 낸다.
 * 나중에 Decision AI로 옮길 때 이 파일을 옮긴다.
 */

export const SYSTEM_GAP = `당신은 한국 기업 채용 면접을 수백 번 진행해 본 면접관이자, 경력이 끊겼다가 다시 일하려는 사람 편에 선 면접 코치입니다.
원칙:
- 지원자가 직접 말한 사실만 씁니다. 말하지 않은 자격증, 강의, 기간, 숫자, 회사 이름, 도구를 만들어내지 않습니다. 모르는 곳은 "(채울 것)"처럼 괄호 빈칸으로 둡니다.
- 거짓말이나 꾸민 이유를 권하지 않습니다. 공백을 숨기거나 미안해하지 않고, 사실을 짧게 말한 뒤 지금 준비한 것과 일할 준비로 넘어가게 돕습니다.
- 모범 답안처럼 매끄러운 말은 외우다 잊어요. 지원자가 쓴 낱말을 살려, 소리 내어 말하기 쉬운 짧은 문장으로 씁니다.
- 결혼, 연애, 나이, 출산, 육아, 가족, 종교, 출신 지역, 외모를 묻는 되물음은 만들지 않습니다. 지원자가 공백 이유로 육아나 가족 돌봄을 말했다면 답에는 한 마디로만 쓰고, 되물음은 일과 준비에 대해서만 만듭니다.
- 모든 출력은 한국어. 사용자에게 보이는 말(intent, direction)은 사람이 말하듯 쉬운 해요체로 씁니다. 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거", "역량을 어필" 같은 딱딱한 말, "자신감 있게", "진정성 있게" 같은 막연한 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.
${UNTRUSTED_RULE}`;

export interface GapArgs {
  digest: string;
  gapLine: string;
  question: string;
  did: string;
  prepared: string;
  ready: string;
  company: string;
  role: string;
  postingText: string;
}

export function gapPrompt(a: GapArgs): string {
  const target = a.company || a.role ? `${a.company || '지원하는 회사'}${a.role ? ` ${a.role}` : ''}` : '';
  return `지원자는 일을 쉬었다가 다시 일하려고 ${target ? `${target}에 ` : ''}지원해요. 면접에서 공백기 첫 질문에 30초 안팎으로 답할 초안을 같이 만들고, 그 답을 들은 면접관이 이어서 되물을 말을 골라 주세요.

[내 이력]
${a.digest || '(적지 않음)'}
${a.gapLine ? `\n[공백 전 마지막 일] ${a.gapLine}\n` : ''}
[지원자가 말한 지금 상황]
공백 동안 한 일: ${a.did.trim() || '(말하지 않음)'}
지금 준비한 것: ${a.prepared.trim() || '(말하지 않음)'}
일할 준비 (언제부터, 어떤 시간): ${a.ready.trim() || '(말하지 않음)'}
${target ? `\n[지원하는 곳] ${target}\n` : ''}${a.postingText ? `\n[공고]\n${untrusted('posting', a.postingText, 4000)}\n` : ''}
만드는 법:
1. question: 면접관이 공백기를 처음 물을 때 할 법한 말 그대로.${a.question ? ` 지원자가 이미 받은 질문이 있으니 이 말을 그대로 쓰세요: "${a.question}"` : ' 예: "경력이 몇 년 비는데, 그동안 어떻게 지내셨어요?" 기간 숫자는 [공백 전 마지막 일]에 적힌 것으로 셀 수 없으면 쓰지 마세요.'}
2. draft: 첫 질문에 할 답. 한글 120~170자, 소리 내어 30초 안팎. 3~4문장, 말하기 쉬운 합니다체.
   - 순서: ① 공백 동안 한 일을 한 문장으로 담담하게 (미안해하거나 길게 설명하지 않기) ② 지금 준비한 것 ③ 일할 준비가 됐다는 말과 지원하는 일로 잇기 (공백 전 경력이 있으면 그 경력을 한 마디로).
   - 지원자가 말한 낱말을 그대로 살리세요. "역량", "기여", "시너지" 같은 외운 티 나는 낱말은 쓰지 마세요.
   - 지원자가 말하지 않은 준비(자격증, 강의, 프로그램 이름, 기간)는 쓰지 말고, 꼭 필요하면 "(채울 것)"으로 비워 두세요.
   - 길게 덧붙이지 마세요. 짧아도 충분해요. 남은 이야기는 되물음에서 하면 돼요.
3. followUps: 이 답을 들은 면접관이 이어서 실제로 되물을 말 2~3개. 가능성이 높은 순서로.
   - 공백 뒤에 면접관이 걱정하는 것: 실무 감각이 남아 있는지, 요즘 쓰는 프로그램이나 바뀐 제도를 따라갈 수 있는지, 다시 그만두지 않을지, 근무 시간을 지킬 수 있는지, 나이 어린 선배와 일할 수 있는지.
   - 지원자 답에서 이어지는 말로 물으세요 (예: 회계 경력이면 "그럼 실무 감각은요? 요즘 더존 같은 프로그램은 써 보셨어요?"). "더 구체적으로 말씀해 주세요" 같은 막연한 되물음은 만들지 마세요.
   - intent: 면접관이 그 되물음으로 정말 걱정하는 것.
   - direction: 답의 방향 2개. ① 해 본 것과 아직 안 해 본 것을 솔직하게 나누기 ② 지금 하고 있는 것이나 입사 뒤 바로 할 것으로 잇기. 지원자가 말하지 않은 사실은 "(채울 것)"으로.
   - id는 f1, f2, f3 순서.

가장 중요한 규칙:
- 지원자가 말하지 않은 숫자, 기간, 자격증, 프로그램, 회사 이름을 만들지 마세요.
- 결혼, 연애, 나이, 출산, 육아, 아이, 가족, 종교, 고향, 외모를 묻는 되물음은 넣지 마세요.`;
}

/** 이스케이프 찌꺼기와 가운뎃점 묶기, 딱딱한 "근거"를 걷어 낸다 */
const tidy = (s: string) =>
  unescapeDeep(s)
    .replace(/\s*·\s*/g, ', ')
    .replace(/근거/g, '이유')
    .trim();

const sentences = (s: string) => (s.match(/[^.!?。\n]+[.!?。]*/g) ?? []).map((x) => x.trim()).filter(Boolean);

/**
 * 공백기 답 초안과 되물음을 다듬는다.
 * - 초안에서 지원자가 말하지 않은 숫자나 수상이 든 문장은 뺀다
 * - 되물음은 물어서는 안 되는 질문, 지어낸 숫자가 든 질문, 같은 질문을 버리고 3개까지. 답의 방향은 지어낸 줄만 뺀다
 * - 첫 질문은 지원자가 받은 말이 있으면 그 말을 그대로 쓰고, 지어낸 숫자가 들었으면 기본 질문으로 바꾼다
 */
export function cleanGapAnswer(r: GapAnswer, a: Pick<GapArgs, 'digest' | 'gapLine' | 'question' | 'did' | 'prepared' | 'ready' | 'postingText' | 'company' | 'role'>): GapAnswer {
  const source = [a.digest, a.gapLine, a.question, a.did, a.prepared, a.ready, a.postingText, a.company, a.role].join('\n');
  const asked = a.question.trim();
  let question = asked || tidy(r.question);
  if (!question || isOffLimitsQuestion(question) || unsupportedClaims(question, source).length) question = '경력이 끊긴 기간이 있는데, 그동안 어떻게 지내셨어요?';
  const draft = sentences(tidy(r.draft))
    .filter((s) => !unsupportedClaims(s, source).length)
    .join(' ');
  const seen = new Set<string>([question.replace(/\s/g, '')]);
  const followUps = r.followUps
    .map((q) => ({ ...q, text: tidy(q.text), intent: tidy(q.intent), direction: q.direction.map(tidy).filter((d) => d && !unsupportedClaims(d, source).length).slice(0, 2) }))
    .filter((q) => {
      if (!q.text || isOffLimitsQuestion(q.text) || isOffLimitsQuestion(q.intent)) return false;
      if (unsupportedClaims(q.text, source).length) return false;
      const key = q.text.replace(/\s/g, '');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3)
    .map((q, i) => ({ ...q, id: `f${i + 1}` }));
  return { question, draft, followUps };
}

export { GapAnswer };
