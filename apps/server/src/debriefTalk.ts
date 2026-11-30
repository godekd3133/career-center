import { cleanDebriefReview, DEBRIEF_SLIP_LABEL, type DebriefReview, type DebriefSlip } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';
import { untrusted, UNTRUSTED_RULE } from './untrusted.ts';

/**
 * 면접 본 날 말로 털어놓는 복기: 지원자가 기억나는 질문과 자기 답을 털어놓으면, 질문마다
 * 면접관에게 어떻게 들렸을지와 다음엔 이렇게를 정리한다. 넘어진 곳의 종류와 합치기, 되풀이 세기는 core debriefTalk.ts
 */

export const SYSTEM_DEBRIEF = `당신은 한국 기업 면접관을 오래 해 본 사람이자 지원자 편에 선 면접 코치입니다.
지원자가 방금 실제 면접을 보고 와서, 기억나는 질문과 자기가 한 답을 말로 털어놓았습니다. 떨어진 이유를 알려 주는 사람이 없어서, 면접관 자리에서 그 답이 어떻게 들렸을지 듣고 싶어 합니다.
원칙:
- 지원자가 털어놓은 말에 있는 것만 다룹니다. 지원자가 말하지 않은 답, 경력, 숫자, 이유를 만들어내지 않습니다.
- 기억으로 털어놓은 것이라 실제 답과 다를 수 있습니다. "이렇게 들렸을 수 있어요"처럼 가능성으로 말하고, 합격이나 불합격을 단정하지 않습니다.
- 위로나 응원("수고했어요", "잘될 거예요")과 "자신감 있게", "진정성 있게", "당당하게", "구체적으로" 같은 막연한 말을 쓰지 않습니다. 지원자가 한 말을 집어서 말합니다.
- 모든 출력은 한국어. 사람이 말하듯 쉬운 해요체로 쓰고, 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거" 같은 딱딱한 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.
${UNTRUSTED_RULE}`;

export interface DebriefReviewArgs {
  company: string;
  role: string;
  round: string;
  format: string;
  postingText: string;
  traits: string[];
  /** 털어놓은 말. 질문마다 답했으면 [질문], [내가 한 답] 줄이 붙어 있다 */
  told: string;
}

const SLIP_LINES = (Object.keys(DEBRIEF_SLIP_LABEL) as DebriefSlip[]).map((k) => `   - ${k}: ${DEBRIEF_SLIP_LABEL[k]}`).join('\n');

export function debriefReviewPrompt(a: DebriefReviewArgs): string {
  return `지원자가 ${a.company}${a.role ? ` ${a.role}` : ''} ${a.round || '면접'}${a.format ? `(${a.format})` : ''}을 보고 와서 털어놓은 말이에요.
${a.traits.length ? `이 회사 인재상: ${a.traits.slice(0, 6).join(', ')}\n` : ''}${a.postingText ? `[공고 요약]\n${untrusted('posting', a.postingText, 1500)}\n` : ''}
[지원자가 털어놓은 말 - 음성 받아쓰기라 틀린 글자가 있을 수 있음]
${a.told.slice(0, 12000)}

정리하는 법:
1. 털어놓은 말에서 면접관이 한 질문을 찾아 items에 하나씩 넣으세요. 순서는 털어놓은 순서대로, 많아야 8개. 질문만 있고 답을 말하지 않았으면 said와 quote는 비우고 slip=ok, heard에 "어떻게 답했는지 기억나면 더 말해 주세요"라고 쓰세요.
2. said는 지원자가 그 질문에 했다고 말한 답을 지원자 단어 그대로 살려 두세 문장 안쪽으로. quote는 털어놓은 말에서 글자 그대로 옮긴 핵심 구절 40자 안쪽(고치거나 줄이지 말고).
3. slip은 아래 중 그 답이 가장 크게 넘어진 곳 하나예요. 잘 답했으면 ok.
${SLIP_LINES}
4. heard는 면접관 자리에서 그 답이 이렇게 들렸을 가능성 한 문장. 지원자가 한 말을 따옴표로 짧게 짚으세요. 예: "'새로운 도전을 하고 싶었다'고 돌려 말해서, 면접관이 희망퇴직을 따로 되물어야 했을 수 있어요."
5. next는 다음에 같은 질문을 받으면 할 첫 한두 문장이에요. 결론부터, 지원자가 털어놓은 사실만으로 쓰세요. 말하지 않은 숫자, 기간, 이유는 "(줄일 품목 수)"처럼 괄호로 비워 두세요. 면접에서 할 말이라 "~했습니다"체로 써도 돼요. slip=ok면 빈 문자열.
6. followUp은 면접관이 그 답에 이어서 물었을 법한 되물음 하나. 지원자가 실제로 받았다고 말한 되물음이 있으면 그걸 쓰세요.
7. pattern은 두 답 이상에서 같은 모양으로 넘어졌을 때만 한 문장(예: "1, 3번 답 모두 배경 설명이 길어서 내가 한 일이 끝에 나왔어요"). 아니면 빈 문자열.

하지 말 것:
- 털어놓지 않은 질문이나 답을 지어내기.
- "떨어졌을 거예요", "붙을 거예요"처럼 결과를 단정하기.
- 결혼, 나이, 가족, 연애처럼 물어서는 안 되는 질문에 답을 잘못했다고 탓하기. 그런 질문이면 slip=ok로 두고 heard에 "물어서는 안 되는 질문이라 짧게 넘기고 업무 이야기로 돌려도 괜찮아요"처럼 쓰세요.`;
}

/** 지원자가 말하지 않은 숫자가 다음엔 이렇게에 들어갔으면 괄호 빈칸으로 바꾼다 */
function blankInvented(next: string, source: string): string {
  let out = next;
  for (const claim of unsupportedClaims(next, source)) out = out.split(claim).join('(숫자)');
  return out;
}

export function cleanDebriefReviewOut(out: DebriefReview, told: string): DebriefReview {
  const tidy = (s: string) => unescapeDeep(s ?? '').replace(/\s*·\s*/g, ', ').trim();
  const r = cleanDebriefReview(
    {
      items: (out.items ?? []).map((i) => ({ ...i, question: tidy(i.question), said: tidy(i.said), heard: tidy(i.heard), next: blankInvented(tidy(i.next), told), followUp: tidy(i.followUp) })),
      pattern: tidy(out.pattern),
    },
    told,
  );
  return r;
}
