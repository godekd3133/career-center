import { quoteIn, SALARY_ASKER_LABEL, SalaryInterviewerLine, SalaryReview, type SalaryAsker, type SalaryLine, type SalaryScene } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';

/**
 * 연봉 이야기 연습: 면접관(대표나 인사 담당자) 대사와 끝나고 보여 줄 고칠 점 하나.
 * 면접관이 무슨 말을 할지, 지원자 말에서 무엇을 고칠지는 AI가 정하고,
 * 여기서는 지원자가 말하지 않은 금액이 대사와 예시에 들어가지 않게, 인용이 실제 내 말인지만 확인한다.
 * 차례 세기와 고정 안내는 core salaryTalk.ts
 */

const PLAIN = `사용자에게 보이는 말은 한국어 해요체로, 사람이 말하듯 씁니다. 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거", "역량", "어필" 같은 딱딱한 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.`;

export const SYSTEM_SALARY_INTERVIEWER = `당신은 중견, 중소 제조사와 서비스 회사에서 경력직을 뽑아 온 대표이자 인사 담당자 역할을 맡은 배우입니다. 면접 끝에 연봉 이야기를 꺼내고, 지원자의 답에 꼬리를 물어 되묻습니다.
원칙:
- 짧게 말합니다. 한두 문장. 코치처럼 가르치거나 조언하지 않습니다.
- 실제 대표나 인사 담당자가 쓰는 정중한 구어체 존댓말을 씁니다. 무례하거나 겁주지 않지만, 쉽게 받아 주지도 않습니다.
- 금액은 지원자가 말한 금액과 회사가 제시한다고 미리 정해 둔 금액만 씁니다. 업계 평균, 다른 회사 연봉, 그 밖의 금액을 지어내지 않습니다.
- 대사에 이모지, 괄호 속 행동 묘사, 따옴표를 넣지 않습니다.`;

export const SYSTEM_SALARY_REVIEW = `당신은 경력직 이직을 많이 도운 면접 코치입니다. 연봉 이야기 연습을 막 끝낸 지원자에게 고칠 점 하나를 알려 줍니다.
원칙:
- 대화에 실제로 있는 지원자의 말만 옮깁니다. 지원자가 하지 않은 말과 금액을 만들지 않습니다.
- 다른 회사 연봉 수준이나 업계 평균을 말하지 않습니다. 우리에게 확실한 자료가 없습니다.
- 겁주거나 점수를 매기지 않습니다. 다음에 바로 바꿀 한 가지를 말합니다.
- ${PLAIN}`;

export interface SalaryTalkArgs {
  company: string;
  role: string;
  asker: SalaryAsker;
  scene: SalaryScene;
  /** 지금 연봉. 사용자가 쓴 그대로 ("7천 초반") */
  current: string;
  /** 회사가 제시한다고 정해 둔 금액. 사용자가 쓴 그대로, 없으면 빈 문자열 */
  offer: string;
  history: SalaryLine[];
}

const talk = (a: SalaryTalkArgs) => a.history.map((h) => `${h.speaker === 'me' ? '지원자' : SALARY_ASKER_LABEL[a.asker]}: ${h.text.slice(0, 1200)}`).join('\n');
const myTurnsOf = (a: SalaryTalkArgs) => a.history.filter((h) => h.speaker === 'me').length;

const head = (a: SalaryTalkArgs) => `[회사와 자리] ${[a.company, a.role].filter(Boolean).join(' ') || '(정하지 않음)'}
[연봉 이야기를 꺼내는 사람] ${SALARY_ASKER_LABEL[a.asker]}
[지원자가 알려 준 지금 연봉] ${a.current.trim() || '(알려 주지 않음)'}
[회사가 제시할 금액] ${a.offer.trim() || '(정해 두지 않음. 금액을 말하지 말고 "지금보다는 조금 낮게"처럼 말하기)'}`;

const sceneText = (s: SalaryScene) =>
  s === 'lower'
    ? '회사는 지원자를 이사 직함으로 모시고 싶지만 연봉은 지금 연봉보다 낮게 제안하려 해요. 직함과 성장 가능성을 앞세워 낮은 연봉을 받아들이게 하려고 해요.'
    : '회사는 지원자의 지금 연봉과 희망 연봉을 물어요. 지원자가 말한 금액이 부담스러워서 조금 깎으려고 해요.';

export function salaryTurnPrompt(a: SalaryTalkArgs, last: boolean): string {
  const mine = myTurnsOf(a);
  const pace = !a.history.length
    ? '면접을 마무리하며 연봉 이야기를 처음 꺼내세요. "지금 연봉은 어느 정도세요?"처럼 묻거나, 장면이 이사 직함 제안이면 그 제안을 먼저 하세요.'
    : last
      ? '이번이 마지막 말이에요. "말씀하신 내용으로 검토해 보고 연락드릴게요"처럼 정중하게 마무리하세요. 질문으로 끝내지 마세요. ended는 true.'
      : '지원자의 바로 앞 말에서 한 구절을 받아 꼬리를 물어 되물으세요. 예: 금액을 말했으면 "그 금액은 저희가 바로 맞추기는 어려운데, 어디까지 조정이 될까요?", 금액을 피했으면 "그래도 생각하시는 숫자가 있으실 텐데요?", 조건을 물었으면 짧게 답하고 다시 결정을 재촉하기. ended는 false.';
  return `경력직 면접 끝의 연봉 이야기예요. 면접관의 다음 말을 하세요.

${head(a)}
[장면] ${sceneText(a.scene)}
${a.history.length ? `\n[지금까지 대화]\n${talk(a)}\n` : ''}
지원자가 답한 횟수: ${mine}번
${pace}

금액 규칙: 지원자가 말한 금액이나 위에 정해 둔 제시 금액만 쓰세요. 그 밖의 금액, 업계 평균, 다른 회사 연봉은 말하지 마세요.
답은 JSON 하나: line은 면접관 대사 1~2문장 60자 안팎, ended는 마무리했으면 true.`;
}

export function salaryReviewPrompt(a: SalaryTalkArgs): string {
  return `연봉 이야기 연습이 끝났어요. 지원자에게 고칠 점 하나를 알려 주세요.

${head(a)}
[장면] ${sceneText(a.scene)}

[대화]
${talk(a)}

쓰는 법:
- headline: 이번 대화를 한 문장으로.
- fix: 고칠 점 딱 하나. 흔히 아쉬운 것은 이래요: 지금 연봉을 묻자 "7천 초반입니다"처럼 숫자만 말하고 끝내 상대가 깎을 여지만 줬다, 성과급이 들어간 금액인지 말하지 않았다, 희망 금액을 먼저 크게 낮춰 말했다, "회사 사정에 맞추겠습니다"처럼 바로 물러섰다, 사과하듯 말했다, 직함 제안에 계약 기간이나 성과급 같은 조건은 묻지 않고 바로 받거나 거절했다. 이 대화에서 가장 큰 것 하나만 고르세요.
  - quote: 그게 드러난 지원자의 말을 대화에서 한 글자도 바꾸지 말고 그대로 복사 (한두 문장).
  - point: 무엇을 바꾸면 좋은지 한 문장.
  - after: 그 말을 바꾼 예시 한두 문장. 지원자가 말하지 않은 금액은 넣지 말고 "(희망 금액)", "(성과급 포함 여부)"처럼 괄호로 비워 두세요. 지원자가 말한 금액은 그대로 써도 돼요.
- good: 실제로 잘한 점이 대화에 있으면 한 줄, 없으면 빈 문자열.
- 다른 회사 연봉 수준이나 업계 평균은 말하지 마세요. 음성 받아쓰기라 오타가 있을 수 있어요.`;
}

const tidy = (s: string) => unescapeDeep(s ?? '').replace(/\s*·\s*/g, ', ').replace(/\s+/g, ' ').trim();
const tidyLine = (s: string) =>
  tidy(s)
    .replace(/^(대표|인사\s*담당자|면접관)(님)?\s*[:：]\s*/, '')
    .replace(/\([^)]*\)|\[[^\]]*\]|\*[^*]*\*/g, '')
    .replace(/^["“'‘]+|["”'’]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

/** 지원자가 말하거나 정해 둔 금액: 지금 연봉, 제시 금액, 내 말 */
const saidSource = (a: SalaryTalkArgs) => [a.current, a.offer, a.company, a.role, ...a.history.filter((h) => h.speaker === 'me').map((h) => h.text)].join('\n');

/** AI 대사를 쓸 수 없을 때 하는 기본 대사 */
export function fallbackSalaryLine(a: SalaryTalkArgs, last: boolean): string {
  if (!a.history.length)
    return a.scene === 'lower' ? '저희는 이사 직함으로 모시고 싶은데요, 연봉은 지금보다 조금 낮게 생각하고 있어요. 어떠세요?' : '지금 연봉은 어느 정도 받고 계세요? 저희가 맞춰 볼 수 있을지 보려고요.';
  if (last) return '알겠습니다. 말씀 주신 내용으로 검토해 보고 연락드릴게요.';
  return '그 금액은 저희가 바로 맞추기는 어려운데, 어디까지 조정이 될까요?';
}

/** 면접관 대사를 다듬는다. 말하지 않은 금액이 들어가면 기본 대사로, 마지막 차례면 마무리로 */
export function cleanSalaryLine(raw: SalaryInterviewerLine, a: SalaryTalkArgs, last: boolean): SalaryInterviewerLine {
  const line = tidyLine(raw.line);
  const ok = line && !unsupportedClaims(line, saidSource(a)).length;
  const ended = last ? true : myTurnsOf(a) < 1 ? false : raw.ended;
  return { line: ok ? line : fallbackSalaryLine(a, last), ended };
}

/** 결과를 다듬는다. 인용이 내 말에 없으면 비우고, 예시에 말하지 않은 금액이 있으면 비운다 */
export function cleanSalaryReview(r: SalaryReview, a: SalaryTalkArgs): SalaryReview {
  const mine = a.history.filter((h) => h.speaker === 'me').map((h) => h.text);
  const source = saidSource(a);
  const quote = tidy(r.fix.quote).replace(/^["“'‘]+|["”'’]+$/g, '');
  const after = tidy(r.fix.after);
  const good = tidy(r.good);
  return {
    headline: tidy(r.headline),
    fix: { quote: quoteIn(quote, mine) ? quote : '', point: tidy(r.fix.point), after: after && !unsupportedClaims(after, source).length ? after : '' },
    good: good && !unsupportedClaims(good, source).length ? good : '',
  };
}

export { SalaryInterviewerLine, SalaryReview };
