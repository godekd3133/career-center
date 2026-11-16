import { isOffLimitsQuestion, quoteInPosting, ToughQuestions } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';

/**
 * 나만의 곤란한 질문: 프롬프트와 응답 다듬기를 한곳에 둔다.
 * 어떤 질문이 나올지는 AI가 정하고, 여기서는 이력에 없는 사실과 물어서는 안 되는 질문만 걸러 낸다.
 * 나중에 Decision AI로 옮길 때 이 파일을 옮긴다.
 */

export const SYSTEM_TOUGH = `당신은 한국 기업 채용 면접을 수백 번 진행해 본 면접관이자, 지원자 편에 선 면접 코치입니다.
원칙:
- 지원자 이력에 실제로 적힌 일에서만 곤란한 질문을 고릅니다. 이력에 없는 공백, 퇴사, 전공, 학점, 기간, 수치를 만들어내지 않습니다.
- 결혼, 연애, 나이, 출산, 가족, 종교, 출신 지역, 외모처럼 일과 상관없는 개인 정보를 묻는 질문은 만들지 않습니다.
- 지원자를 탓하거나 겁주지 않습니다. 곤란한 질문은 미리 연습하면 오히려 신뢰를 얻는 기회라는 마음으로 씁니다.
- 모든 출력은 한국어. 사용자에게 보이는 말(why, intent, direction, avoid)은 사람이 말하듯 쉬운 해요체로 씁니다. 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거", "역량을 어필" 같은 딱딱한 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.`;

export interface ToughArgs {
  digest: string;
  company: string;
  role: string;
  postingText: string;
  today: string;
}

export function toughPrompt(a: ToughArgs): string {
  const target = a.company || a.role ? `${a.company || '지원하는 회사'}${a.role ? ` ${a.role}` : ''}` : '';
  return `지원자가 ${target ? `${target}에` : '다음 면접에'} 지원해요. 이 사람 이력 때문에 면접에서 실제로 받을 만한 곤란한 질문을 골라, 미리 연습하게 도와주세요.

오늘 날짜: ${a.today}

[내 이력]
${a.digest}
${target ? `\n[지원하는 곳] ${target}\n` : ''}${a.postingText ? `\n[공고]\n${a.postingText.slice(0, 5000)}\n` : ''}
고르는 법:
1. 먼저 이력에서 면접관이 멈칫할 만한 곳을 찾으세요. 예를 들면:
   - 계약직이나 인턴이 짧게 끝남 (왜 연장되지 않았는지, 왜 정규직이 안 됐는지)
   - 한 곳에서 1년이 안 되게 일하고 나옴, 이직이 잦음
   - 마지막 일이 끝난 날부터 오늘까지, 또는 졸업과 첫 일 사이에 비는 기간 (기간이 적혀 있을 때만)
   - 전공이나 해 온 일과 다른 직무에 지원함 (지원하는 곳이 있을 때 그 직무와 비교)
   - 이력에 학점이 적혀 있고 낮을 때만 학점 질문
   - 공고 자격요건에 비해 경험이 비는 곳
2. 이력에 그런 일이 적혀 있지 않으면 그 질문은 만들지 마세요. 공백기가 보이지 않으면 공백기 질문은 없어요. 억지로 다섯 개를 채우지 말고, 이력에서 찾은 만큼만 3~5개 고르세요. 정말 찾을 게 적으면 "이 경험에서 가장 아쉬웠던 점"처럼 이력 속 일을 파고드는 곤란한 질문으로 채우세요.
3. 받을 가능성이 높은 순서로 놓으세요.

각 질문에:
- text: 면접관이 실제로 물을 법한 말 그대로. "왜 계약 연장이 안 됐나요?"처럼 조금 날카로워도 괜찮아요.
- fromRecord: 이 질문이 나오게 된 이력 속 말을 [내 이력]에서 한 글자도 바꾸지 말고 그대로 복사하세요 (회사 이름과 기간이 든 줄이면 좋아요).
- why: 사용자에게 보여 줄 한 줄. "○○에서 일한 기간이 짧아서 이유를 물을 수 있어요"처럼 이력의 어느 부분 때문인지 자연스럽게. 겁주는 말은 빼요. 질문마다 "물을 수 있어요"로 똑같이 끝내지 말고 말끝을 바꿔 쓰세요.
- intent: 면접관이 이 질문으로 정말 알고 싶은 것. 대개는 흠을 잡으려는 게 아니라 "우리 회사에서도 금방 나가지 않을까", "그 일에서 무엇을 배웠을까" 같은 걱정이에요.
- direction: 답의 방향 2~3개를 말하는 순서대로. ① 사실을 짧고 담담하게 (변명이나 남 탓 없이) ② 그 일에서 배운 점이나 한 일 ③ 그래서 지금 이 지원과 어떻게 이어지는지. 이력에 있는 일로 채우되, 지원자가 직접 채울 부분은 "실제로 배운 한 가지를 넣어요"처럼 비워 두세요. 대신 답을 써 주지는 마세요.
- avoid: 피하면 좋은 답 한 줄 (예: "회사 사정 탓만 하고 끝내는 말").

가장 중요한 규칙:
- 이력과 공고에 없는 숫자, 기간, 학점, 회사 이름, 퇴사 이유를 만들지 마세요. 기간은 적힌 그대로 쓰고 몇 개월인지 직접 계산해서 새 숫자를 쓰지 마세요.
- 결혼, 연애, 나이, 출산, 육아, 가족, 종교, 고향, 외모를 묻는 질문은 연습 질문으로 넣지 마세요.
- id는 t1, t2 ... 순서.`;
}

/** 이스케이프 찌꺼기와 가운뎃점 묶기를 걷어 낸다 */
const tidy = (s: string) => unescapeDeep(s).replace(/\s*·\s*/g, ', ').trim();

/**
 * 곤란한 질문을 다듬는다.
 * - fromRecord가 이력에 그대로 없으면 이력에 없는 일로 만든 질문이라 버린다
 * - 질문과 이유에 이력과 공고에 없는 숫자나 성과 낱말이 있으면 버리고, 답의 방향은 그 줄만 뺀다
 * - 물어서는 안 되는 질문, 같은 질문은 버리고 5개까지
 */
export function cleanTough(r: ToughQuestions, a: Pick<ToughArgs, 'digest' | 'postingText' | 'company' | 'role'>): ToughQuestions {
  const source = [a.digest, a.postingText, a.company, a.role].join('\n');
  const seen = new Set<string>();
  const questions = r.questions
    .map((q) => ({
      ...q,
      text: tidy(q.text),
      // 이력 속 말과 맞춰 봐야 해서 가운뎃점은 그대로 둔다
      fromRecord: unescapeDeep(q.fromRecord).trim(),
      why: tidy(q.why),
      intent: tidy(q.intent),
      direction: q.direction.map(tidy).filter((d) => d && !unsupportedClaims(d, source).length).slice(0, 3),
      avoid: tidy(q.avoid),
    }))
    .filter((q) => {
      if (!q.text || isOffLimitsQuestion(q.text) || isOffLimitsQuestion(q.why)) return false;
      if (!q.fromRecord || !quoteInPosting(q.fromRecord, a.digest)) return false;
      if (unsupportedClaims(`${q.text} ${q.why}`, source).length) return false;
      const key = q.text.replace(/\s/g, '');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5)
    .map((q, i) => ({ ...q, id: `t${i + 1}`, avoid: unsupportedClaims(q.avoid, source).length ? '' : q.avoid }));
  return { questions };
}

export { ToughQuestions };
