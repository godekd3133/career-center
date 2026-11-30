import { isOffLimitsQuestion, quoteInPosting, ToughQuestions, workConditionHints } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';
import { untrusted, UNTRUSTED_RULE } from './untrusted.ts';

/**
 * 나만의 곤란한 질문: 프롬프트와 응답 다듬기를 한곳에 둔다.
 * 어떤 질문이 나올지는 AI가 정하고, 여기서는 이력에 없는 사실과 물어서는 안 되는 질문만 걸러 낸다.
 * 나중에 Decision AI로 옮길 때 이 파일을 옮긴다.
 */

export const SYSTEM_TOUGH = `당신은 한국 기업 채용 면접을 수백 번 진행해 본 면접관이자, 지원자 편에 선 면접 코치입니다.
원칙:
- 지원자 이력에 실제로 적힌 일에서만 곤란한 질문을 고릅니다. 이력에 없는 공백, 퇴사, 전공, 학점, 기간, 수치를 만들어내지 않습니다.
- 결혼, 연애, 나이, 출산, 가족, 종교, 출신 지역, 외모처럼 일과 상관없는 개인 정보를 묻는 질문은 만들지 않습니다. 술을 얼마나 마시는지 묻는 질문도 만들지 않습니다.
- 거짓말이나 꾸민 이유를 권하지 않습니다. 사실 가운데 말할 수 있는 것을 고르고, 그것을 앞으로 하고 싶은 일 쪽으로 긍정적으로 말하도록 돕습니다.
- 지원자를 탓하거나 겁주지 않습니다. 곤란한 질문은 미리 연습하면 오히려 신뢰를 얻는 기회라는 마음으로 씁니다.
- 모든 출력은 한국어. 사용자에게 보이는 말(why, intent, direction, avoid)은 사람이 말하듯 쉬운 해요체로 씁니다. 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거", "역량을 어필" 같은 딱딱한 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.
${UNTRUSTED_RULE}`;

export interface ToughArgs {
  digest: string;
  company: string;
  role: string;
  postingText: string;
  today: string;
}

/** [내 이력]의 희망 직무 줄 */
const desiredRolesIn = (digest: string) => (digest.match(/^희망 직무: (.+)$/m)?.[1] ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** 이 지원에서 근무 조건 질문을 넣을지와 어떤 조건인지 (공고에 적혀 있거나 영업, 현장 직무일 때) */
export const toughWorkConditions = (a: Pick<ToughArgs, 'digest' | 'role' | 'postingText'>) => workConditionHints({ role: a.role, postingText: a.postingText, desiredRoles: desiredRolesIn(a.digest) });

const SALES_ROLE = /영업|세일즈|sales|\bMD\b|key\s*account/i;

export function toughPrompt(a: ToughArgs): string {
  const conditions = toughWorkConditions(a);
  const sales = SALES_ROLE.test([a.role, ...desiredRolesIn(a.digest)].join(' '));
  const target = a.company || a.role ? `${a.company || '지원하는 회사'}${a.role ? ` ${a.role}` : ''}` : '';
  return `지원자가 ${target ? `${target}에` : '다음 면접에'} 지원해요. 이 사람 이력 때문에 면접에서 실제로 받을 만한 곤란한 질문을 골라, 미리 연습하게 도와주세요.

오늘 날짜: ${a.today}

[내 이력]
${a.digest}
${target ? `\n[지원하는 곳] ${target}\n` : ''}${a.postingText ? `\n[공고]\n${untrusted('posting', a.postingText, 5000)}\n` : ''}
고르는 법:
1. 먼저 이력에서 면접관이 멈칫할 만한 곳을 찾으세요. 예를 들면:
   - 계약직이나 인턴이 짧게 끝남 (왜 연장되지 않았는지, 왜 정규직이 안 됐는지)
   - 한 곳에서 1년이 안 되게 일하고 나옴, 이직이 잦음
   - 마지막 일이 끝난 날부터 오늘까지, 또는 졸업과 첫 일 사이에 비는 기간 (기간이 적혀 있을 때만)
   - 전공이나 해 온 일과 다른 직무에 지원함 (지원하는 곳이 있을 때 그 직무와 비교)
   - 이력에 학점이 적혀 있고 낮을 때만 학점 질문
   - 공고 자격요건에 비해 경험이 비는 곳
   - 경력직이면(지금 다니거나 오래 다닌 회사가 있으면) 아래도 꼭 보세요. 지금 다니는 회사가 있으면 이직 이유 질문은 거의 꼭 나오니 하나는 넣으세요:
     - 이직 이유 (leaving-reason): 지금 회사를 왜 떠나려는지. "왜 이직하세요?", 그리고 지원자가 말할 법한 포장된 이유(예: "도메인을 넓히고 싶어서")를 한 번 더 파고드는 질문
     - 직함과 실제 역할 (title-role): 이력의 직함과 지원하는 직무 이름이 다를 때 (예: 기획자로 일했는데 PM에 지원). "왜 PM이 아니라 기획자 타이틀이에요?"처럼
     - 짧은 근속 (short-tenure), 연차에 맞는 경험 (seniority-depth): 연차에 비해 리드, 의사결정, 성과 책임 같은 경험이 이력에서 보이지 않을 때${
       sales
         ? `
   - 영업이나 영업관리 직무라서 아래 영업 현장 질문(sales-pressure)도 보세요. 이력에 영업 경험이 있으면 그 경험에서, 신입이면 "그런 일이 생기면 어떻게 하실 거예요?"처럼 상황 질문으로. 영업 경력이 있으면 실적이 못 미쳤던 때 질문은 꼭 하나 넣으세요:
     - 실적이 목표에 못 미친 달이나 분기에 어떻게 했는지
     - 거래처(대형마트 MD, 대리점, 점주 등)가 무리한 조건을 걸 때 어디까지 받아들이는지. 실제 결정은 윗선에서 하는 경우가 많으니, 내가 한 판단과 회사가 정한 것을 나눠 말하게 도와요
     - 가장 힘들었던 거래처 갈등과 어떻게 풀었는지`
         : ''
     }${
       conditions.length
         ? `
   - 이 지원은 근무 조건 질문(work-conditions)이 자주 나와요. 이번에 챙길 조건: ${conditions.join(', ')}. 이 가운데 가장 나올 법한 것 ${sales ? '2개를' : '1~2개만'} 골라 질문으로 넣으세요 (예: "지방 발령이 나도 괜찮으세요?", "주말 근무가 있을 수 있는데 가능하세요?", "회식 자리는 어떠세요?").
     - 회식은 "회식 자리는 어떠세요?"처럼 자리에 함께하는지로만 물어요. 술을 얼마나 마시는지, 주량은 묻지 마세요.
     - 발령 질문에 가족, 고향, 결혼 이야기를 섞지 마세요.
     - fromRecord에는 공고에서 그 조건이 적힌 말을 그대로 복사하고, 공고에 없으면 [내 이력]의 "희망 직무: ..." 줄을 그대로 복사하세요.
     - direction은 "무조건 네"가 아니라, 가능한 범위와 조건을 솔직하고 긍정적으로 말하는 순서로 (예: 지역은 가리지 않는다 → 첫해 적응 계획 → 오래 일하고 싶은 이유). 정말 어려운 조건이 있으면 숨기지 말고 대안과 함께 말하게 도와요.`
         : ''
     }
2. 이력에 그런 일이 적혀 있지 않으면 그 질문은 만들지 마세요. 공백기가 보이지 않으면 공백기 질문은 없어요.${sales || conditions.length ? ` 다만 위의 ${[sales ? '영업 현장 질문' : '', conditions.length ? '근무 조건 질문' : ''].filter(Boolean).join('과 ')}은 지원하는 직무에서 나오는 거라 이력에 없어도 괜찮아요.` : ''} 억지로 다섯 개를 채우지 말고, 이력에서 찾은 만큼만 3~5개 고르세요. 정말 찾을 게 적으면 "이 경험에서 가장 아쉬웠던 점"처럼 이력 속 일을 파고드는 곤란한 질문으로 채우세요.
3. 받을 가능성이 높은 순서로 놓으세요.

각 질문에:
- text: 면접관이 실제로 물을 법한 말 그대로. "왜 계약 연장이 안 됐나요?"처럼 조금 날카로워도 괜찮아요.
- fromRecord: 이 질문이 나오게 된 이력 속 말을 [내 이력]에서 한 글자도 바꾸지 말고 그대로 복사하세요 (회사 이름과 기간이 든 줄이면 좋아요).
- why: 사용자에게 보여 줄 한 줄. "○○에서 일한 기간이 짧아서 이유를 물을 수 있어요"처럼 이력의 어느 부분 때문인지 자연스럽게. 겁주는 말은 빼요. 질문마다 "물을 수 있어요"로 똑같이 끝내지 말고 말끝을 바꿔 쓰세요.
- intent: 면접관이 이 질문으로 정말 알고 싶은 것. 대개는 흠을 잡으려는 게 아니라 "우리 회사에서도 금방 나가지 않을까", "그 일에서 무엇을 배웠을까" 같은 걱정이에요.
- direction: 답의 방향 2~3개를 말하는 순서대로. ① 사실을 짧고 담담하게 (변명이나 남 탓 없이) ② 그 일에서 배운 점이나 한 일 ③ 그래서 지금 이 지원과 어떻게 이어지는지. 이직 이유는 거짓 이유로 포장하지 말고, 진짜 이유 가운데 말할 수 있는 사실(예: 더 큰 범위를 맡고 싶다)을 고르고 다음 회사에서 하고 싶은 일 쪽으로 말하게 해요. 꼬리질문을 두 번 받아도 버틸 만큼 구체적인 사례 하나를 붙이게 하세요. 이력에 있는 일로 채우되, 지원자가 직접 채울 부분은 "실제로 배운 한 가지를 넣어요"처럼 비워 두세요. 대신 답을 써 주지는 마세요.
- avoid: 피하면 좋은 답 한 줄 (예: "회사 사정 탓만 하고 끝내는 말").

가장 중요한 규칙:
- 이력과 공고에 없는 숫자, 기간, 학점, 회사 이름, 퇴사 이유를 만들지 마세요. 기간은 적힌 그대로 쓰고 몇 개월인지 직접 계산해서 새 숫자를 쓰지 마세요.
- 결혼, 연애, 나이, 출산, 육아, 가족, 종교, 고향, 외모, 주량을 묻는 질문은 연습 질문으로 넣지 마세요.${conditions.length ? '' : '\n- 이 지원에는 근무 조건(발령, 주말 근무, 회식 등) 질문을 넣지 마세요.'}
- id는 t1, t2 ... 순서.`;
}

/** 이스케이프 찌꺼기와 가운뎃점 묶기, 딱딱한 "근거"를 걷어 낸다 */
const tidy = (s: string) =>
  unescapeDeep(s)
    .replace(/\s*·\s*/g, ', ')
    .replace(/근거\s*없이\s*/g, '')
    .replace(/근거/g, '이유')
    .trim();

// 종류를 다르게 달아도 근무 조건 질문으로 보는 말
const CONDITION_WORDS = /발령|주말\s*(근무|출근)|회식|교대\s*근무|야간\s*근무/;

// 이력 대신 공고나 지원 직무에서 나올 수 있는 종류
const FROM_POSTING = new Set(['work-conditions', 'posting-gap', 'sales-pressure']);

/**
 * 곤란한 질문을 다듬는다.
 * - fromRecord가 이력에 그대로 없으면 이력에 없는 일로 만든 질문이라 버린다 (근무 조건, 공고와 비교, 영업 현장 질문은 공고나 지원 직무에 있어도 된다)
 * - 근무 조건 질문은 공고나 직무에 그런 조건이 있을 때만, 2개까지
 * - 질문과 이유에 이력과 공고에 없는 숫자나 성과 낱말이 있으면 버리고, 답의 방향은 그 줄만 뺀다
 * - 물어서는 안 되는 질문, 같은 질문은 버리고 5개까지
 */
export function cleanTough(r: ToughQuestions, a: Pick<ToughArgs, 'digest' | 'postingText' | 'company' | 'role'>): ToughQuestions {
  const source = [a.digest, a.postingText, a.company, a.role].join('\n');
  const seen = new Set<string>();
  const conditionsOk = toughWorkConditions(a).length > 0;
  let conditionCount = 0;
  const fromWhere = (kind: string, quote: string) =>
    quoteInPosting(quote, a.digest) || (FROM_POSTING.has(kind) && (quoteInPosting(quote, a.postingText) || (!!a.role.trim() && quote.replace(/\s/g, '') === a.role.replace(/\s/g, ''))));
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
      if (!q.fromRecord || !fromWhere(q.kind, q.fromRecord)) return false;
      if (unsupportedClaims(`${q.text} ${q.why}`, source).length) return false;
      const key = q.text.replace(/\s/g, '');
      if (seen.has(key)) return false;
      const condition = q.kind === 'work-conditions' || CONDITION_WORDS.test(q.text);
      if (condition && (!conditionsOk || ++conditionCount > 2)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5)
    .map((q, i) => ({ ...q, id: `t${i + 1}`, avoid: unsupportedClaims(q.avoid, source).length ? '' : q.avoid }));
  return { questions };
}

export { ToughQuestions };
