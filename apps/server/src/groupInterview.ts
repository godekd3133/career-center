import { cleanGroupSetup, GROUP_MEMBERS, GROUP_QUESTIONS, GROUP_SEATS, GROUP_STYLE_LABEL, ME, type GroupReview, type GroupSetup } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';

/**
 * 조별 인성면접: 질문과 AI 지원자 넷의 답을 한 번에 만들고, 끝나면 내 답을 다른 지원자 답 사이에서 돌아본다.
 * 순서, 시간 어림, 견주기는 core groupInterview.ts
 */

export const SYSTEM_GROUP = `당신은 생산직, 설비, 품질, 기능직과 사무직 채용에서 지원자 다섯 명을 한 번에 보는 조별 인성면접을 많이 진행한 면접관이자 지원자 편에 선 코치입니다.
원칙:
- 결혼, 연애, 나이, 출산, 가족, 종교, 출신 지역, 외모, 주량을 묻는 질문은 만들지 않습니다.
- 진짜 지원자(나)가 말하지 않은 경력, 숫자, 결과를 만들어내지 않습니다.
- 모든 출력은 한국어. 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거", "역량을 어필", "자신감 있게", "구체적으로" 같은 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.`;

const STYLE_RULE: Record<keyof typeof GROUP_STYLE_LABEL, string> = {
  short: '한두 문장으로 짧게 끝낸다. "이상입니다"로 끝내기도 한다. 예시나 결과를 거의 말하지 않는다',
  numbers: '전에 일한 곳의 숫자를 한두 개 넣는다(예: "하루 300개", "불량 2%"). 다만 말투는 평범하고 조금 외운 티가 난다',
  plain: '무난하고 평범하게 말한다. "성실", "책임감" 같은 흔한 말을 쓰고 예시는 하나 짧게',
  long: '"음", "그러니까" 같은 말버릇이 있고 배경을 길게 늘어놓다 결론이 늦게 나온다. 3~5문장',
};

export function groupSetupPrompt(a: { role: string; company: string }): string {
  return `조별 인성면접을 준비해 주세요. 진짜 지원자(나)와 함께 앉은 AI 지원자 ${GROUP_MEMBERS}명이 같은 질문에 돌아가며 답해요.

지원하는 일: ${a.role.slice(0, 100) || '생산직'}${a.company ? `\n회사: ${a.company.slice(0, 100)}` : ''}

questions: 이 일에 지원한 다섯 명에게 똑같이 묻는 인성 질문 ${GROUP_QUESTIONS}개. 실제 조별 면접에서 자주 나오는 것으로, 한 사람당 30초~1분에 답할 수 있게. 예: "교대 근무나 주말 특근은 괜찮으세요?", "같이 일하는 선배와 생각이 다르면 어떻게 하시겠어요?", "전 직장을 그만둔 이유가 뭐예요?", "본인 단점 하나만 말씀해 주세요." 서로 겹치지 않게.

members: 아래 ${GROUP_MEMBERS}명 그대로, 질문마다 각자의 답을 질문 순서대로 answers에.
${GROUP_SEATS.map((s) => `- ${s.name}: ${STYLE_RULE[s.style]}`).join('\n')}
- intro는 그 지원자가 어떤 사람인지 15자 안팎(예: "물류센터 2년", "전문대 기계과 졸업 예정"). 모두 같은 일에 지원한 사람이에요.
- 답은 사람이 말하듯 합니다체 구어로. 너무 매끄럽거나 모범 답안처럼 쓰지 마세요. 서로 말투와 길이가 달라야 해요.
- 앞사람 말을 따라 하지는 않지만, 가끔 "저도 앞 분처럼"으로 시작해도 돼요.
- closing: 마지막에 면접관이 "하고 싶은 말 있는 분?"이라고 하면 손을 들 사람만 한 문장. ${GROUP_MEMBERS}명 중 한두 명만 들고 나머지는 빈 문자열.`;
}

export function cleanGroupSetupOut(raw: GroupSetup) {
  const u = unescapeDeep(raw);
  return cleanGroupSetup(u);
}

export interface GroupReviewArgs {
  role: string;
  questions: { text: string }[];
  lines: { speaker: string; text: string; question: number; sec: number; typed?: boolean }[];
  compare: string;
}

export function groupReviewPrompt(a: GroupReviewArgs): string {
  const byQ = a.questions
    .map((q, i) => {
      const said = a.lines.filter((l) => l.question === i && l.speaker !== '면접관');
      return `[질문 ${i + 1}] ${q.text.slice(0, 200)}\n${said.map((l) => `- ${l.speaker}${l.speaker === ME ? (l.typed ? ' (글로 답함)' : ` (${l.sec}초)`) : ''}: ${l.text.slice(0, l.speaker === ME ? 1500 : 500)}`).join('\n') || '- (아무도 답하지 않음)'}`;
    })
    .join('\n\n');
  return `조별 인성면접이 끝났어요. 면접관 자리에서 "나"의 답을 다른 지원자 답 사이에서 돌아봐 주세요.

지원하는 일: ${a.role.slice(0, 100) || '생산직'}
말한 양: ${a.compare}

${byQ}

쓰는 법:
- heard: 다섯 명을 연달아 들은 면접관에게 "나"의 답이 어떻게 들렸을지 한두 문장. 다른 지원자와 견줘서(예: "B처럼 숫자는 없었지만 C보다 내가 한 일이 하나 더 들렸어요"). 위 말한 양 숫자는 그대로 써도 되지만 새 숫자는 만들지 마세요.
- fix: 다음에 고칠 점 딱 하나. "나"가 실제로 한 말을 따옴표로 짧게 짚어 한 문장. 막연한 말("자신감 있게", "구체적으로") 금지.
- example: 그 점을 고쳐 따라 할 수 있는 예시 한두 문장. "나"가 말한 사실만 쓰고, 말하지 않은 숫자나 경험은 "(했던 일)"처럼 괄호로 비워 두세요.
- bestLine: "나"의 답에서 가장 괜찮았던 말을 글자 그대로 한 구절. 마땅한 게 없으면 빈 문자열.
- 위로나 칭찬을 늘어놓지 마세요.`;
}

const tidy = (s: string) => unescapeDeep(s ?? '').replace(/\s*·\s*/g, ', ').replace(/\s+/g, ' ').trim();
const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’·()\[\]-]/g, '');
const sentences = (s: string) => (s.match(/[^.!?。]+[.!?。]*/g) ?? []).map((x) => x.trim()).filter(Boolean);

/**
 * 돌아보기를 다듬는다.
 * - example에서 내가 말하지 않은 숫자나 상이 든 문장은 뺀다 (말한 양 숫자는 괜찮다)
 * - heard에 말하지 않은 숫자가 있으면 그 문장을 뺀다 (다른 지원자 답과 말한 양 숫자는 괜찮다)
 * - bestLine은 내 답에 글자 그대로 있을 때만
 */
export function cleanGroupReview(raw: GroupReview, a: GroupReviewArgs): GroupReview {
  const mine = a.lines.filter((l) => l.speaker === ME).map((l) => l.text).join('\n');
  const all = [a.compare, ...a.lines.map((l) => l.text)].join('\n');
  const keep = (text: string, source: string) =>
    sentences(tidy(text))
      .filter((s) => !unsupportedClaims(s, source).length)
      .join(' ');
  const best = tidy(raw.bestLine).replace(/^["“'‘]|["”'’]$/g, '');
  return {
    heard: keep(raw.heard, all).slice(0, 300),
    fix: keep(raw.fix, `${mine}\n${a.compare}`).slice(0, 200),
    example: keep(raw.example, mine).slice(0, 300),
    bestLine: best && squash(mine).includes(squash(best)) ? best.slice(0, 160) : '',
  };
}
