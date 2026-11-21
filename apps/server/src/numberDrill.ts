import { angleOrder, fallbackNumberQuestion, hasResultNumber, nextAngle, MAX_PROBES, MIN_PROBES, NUMBER_ANGLE_LABEL, NumberDrillNext, NumberDrillWrap, templateNeeds, type NumberAngle, type NumberTurn } from '@cc/core';
import { isGenericFollowUp } from './followUp.ts';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';

/**
 * 성과 숫자 털기: 이력서 한 줄을 면접관처럼 2~3번 파고드는 질문과, 답을 모아 다시 쓴 한 줄.
 * 질문은 AI가 만들고, 여기서는 사용자가 말하지 않은 숫자가 질문과 문장에 들어가지 않게 걸러 낸다.
 * 줄 고르기와 확인할 숫자 목록은 core numberDrill.ts
 */

export const SYSTEM_NUMBERS = `당신은 경력 영업관리, 영업기획, 구매, 마케팅 면접을 수백 번 본 면접관이자 지원자 편에 선 면접 코치입니다.
경력 면접에서 성과 숫자를 들으면 면접관은 "그 숫자 정말 당신이 만든 거 맞아요?"를 확인합니다. 시장이 같이 컸는지, 팀이나 회사 프로모션 덕은 아닌지, 목표는 얼마였는지, 그 숫자가 어디서 나온 건지를 묻습니다.
다만 오래전 일을 "시장 대비는요?"부터 물으면 지원자는 바로 막힙니다. 어떤 품목이었는지, 그해 상황이 어땠는지, 본인 파트가 무엇을 맡았는지처럼 쉬운 것부터 물어 장면을 떠올리게 하고, 숫자는 마지막에 묻습니다.
원칙:
- 지원자가 말하지 않은 숫자, 시장 규모, 성장률, 회사 실적을 만들어내지 않습니다. 질문 안에 예시 숫자도 넣지 않습니다.
- 회사 시스템 자료나 엑셀을 달라고 하지 않습니다. 지원자가 기억하는 대략의 숫자를 말로 묻습니다.
- 모든 출력은 한국어. 사람이 말하듯 쉬운 해요체로 쓰고, 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거", "역량을 어필" 같은 딱딱한 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.`;

export interface NumberDrillArgs {
  line: string;
  /** 어느 경험인지 (카드 제목, 소속) */
  context: string;
  company: string;
  role: string;
  turns: NumberTurn[];
}

const turnLines = (turns: NumberTurn[]) =>
  turns.map((t, i) => `${i + 1}. [${NUMBER_ANGLE_LABEL[t.angle]}] 질문: ${t.question.slice(0, 200)}\n   답: ${t.unknown ? `(모른다고 함) ${t.answer.slice(0, 300)}` : t.answer.slice(0, 600)}`).join('\n');

const head = (a: NumberDrillArgs) => `${a.company || a.role ? `지원하는 곳: ${[a.company, a.role].filter(Boolean).join(' ')}\n` : ''}[파고들 이력서 한 줄] ${a.line.slice(0, 300)}
${a.context ? `[어느 경험] ${a.context.slice(0, 200)}\n` : ''}`;

export function numberNextPrompt(a: NumberDrillArgs): string {
  const hint: NumberAngle = nextAngle(hasResultNumber(a.line), a.turns);
  return `면접관으로서 지원자 이력서의 한 줄을 파고드는 다음 질문 하나를 정하세요.

${head(a)}${a.turns.length ? `\n[지금까지 묻고 답한 것]\n${turnLines(a.turns)}\n` : ''}
묻는 법:
1. 각도(angle)는 아래 중 하나예요.
   - scene: 그때 장면. 어떤 품목이나 거래처였는지, 그해 상황(원자재 값이 오르던 때인지, 경쟁사가 들어왔는지 같은)은 어땠는지. 숫자 없이 기억만으로 답할 수 있게 물어요
   - market: 같은 기간 시장이나 카테고리 전체는 얼마나 컸는지 (시장이 같이 큰 거 아닌지)
   - myPart: 그 숫자 중 본인이 직접 한 일로 생긴 몫 (팀, 회사 프로모션, 신제품 덕과 나누기)
   - source: 그 숫자가 어디서 확인되는지 (어느 자료, 누가 집계, 무엇과 비교한 숫자인지)
   - target: 처음 목표는 얼마였고 왜 그 숫자로 잡았는지
   - team: 같은 팀 다른 담당자나 평균과 비교하면 어땠는지
   - baseline: 그 전 해나 시작할 때는 얼마였는지
   - scale: 숫자 없이 "개선", "확대"라고만 했을 때 실제로 얼마나 달라졌는지, 절대 규모는 얼마인지
2. 쉬운 것부터, 숫자는 마지막에 물어요. 순서는 scene(그때 장면) → myPart(본인 파트 몫) → 그다음 숫자(source, market, baseline 같은). 첫 질문에서 바로 숫자를 묻지 마세요. 아직 묻지 않은 각도 중 이번에 먼저 물으면 좋은 것: ${hint}. 다만 바로 앞 답이 "많이 늘었어요", "제가 주도했어요"처럼 숫자를 피했으면 각도를 바꾸지 말고 그 말을 짧게 짚어 숫자가 나오게 다시 좁혀 물으세요. 예: "'신제품 입점이 컸다'고 하셨는데, 그중 신제품 매출은 대충 얼마였어요?"
3. question은 면접관이 실제로 할 말 한 문장, 50자 안쪽. 한 번에 하나만 물어요. "대충이라도 괜찮아요"처럼 기억나는 만큼 말하게 열어 두세요.
4. need는 이 질문으로 받으려는 숫자의 이름, 15자 안팎 (예: "작년 담당 채널 매출", "같은 기간 시장 성장률", "처음 목표 성장률", "12%가 나온 자료"). 지원자가 답하지 못하면 이 이름으로 "회사에서 확인할 숫자" 목록에 남아요. "근거", "증거" 같은 말은 쓰지 마세요.
5. 숫자를 물을 때는 앞에서 지원자가 말한 장면을 붙여 떠올리기 쉽게 물어요. 예: "'그해 원자재 값이 많이 올랐다'고 하셨는데, 그때 단가는 대충 얼마나 낮췄어요?"
6. 이미 받은 숫자(need)는 다시 묻지 마세요. 답을 모두 받았거나 더 파고들 게 없으면 question을 null로 두세요.

하지 말 것:
- 질문에 지원자가 말하지 않은 숫자 넣기 ("시장은 5% 컸는데요"처럼 예시 숫자도 안 돼요).
- 회사 자료나 엑셀, 캡처를 보여 달라고 하기.
- "더 자세히 말씀해 주세요", "구체적으로 설명해 주세요"처럼 어느 답에나 붙는 질문.`;
}

export function numberWrapPrompt(a: NumberDrillArgs): string {
  return `지원자가 이력서 한 줄에 대해 면접관 질문에 답했어요. 답을 모아 이력서에 넣을 한 줄로 다시 써 주세요.

${head(a)}
[묻고 답한 것]
${turnLines(a.turns)}

쓰는 법:
- sentence: 원래 줄과 답에서 지원자가 직접 말한 숫자와 사실만으로 다시 쓴 이력서 한 줄, 80자 안쪽. 답에서 나온 숫자(전년 값, 시장 성장률, 내 몫)는 빠뜨리지 말고 넣으세요. 무엇을 했는지, 무엇과 비교한 숫자인지, 내 몫이 보이게. 명사로 끝내도 돼요 (예: "편의점 채널 매출 전년 대비 12% 성장 (같은 기간 카테고리 5% 성장), 신규 입점 SKU 30개 중 직접 제안 18개").
- 모른다고 한 숫자는 sentence에 넣지 마세요. 대신 template에 sentence와 같은 줄을 쓰되, 그 숫자가 들어갈 자리를 {숫자 이름}으로 비워 두세요. 숫자 이름은 위 질문의 need와 글자까지 같게 쓰세요 (예: 모른다고 한 need가 "지금 반품률"이면 "반품률 6%에서 {지금 반품률}로 낮춤"). 모른다고 한 숫자가 하나라도 있으면 template은 꼭 채우고, 없을 때만 빈 문자열. 숫자가 나온 곳처럼 줄에 들어갈 자리가 없는 것은 비워 두지 않아도 돼요.
- 두 숫자를 빼거나 나눠서 새 숫자를 만들지 마세요 (12%와 5%를 듣고 "7%p 높게"라고 쓰지 않기). 말한 숫자를 말한 그대로 쓰세요.
- "약 ", "대략" 같은 말은 지원자가 대충이라고 했을 때만 붙이세요.
- sayUnsure: 모른다고 했거나 "쯤", "정도", "기억으로는"처럼 확인하지 못한 채 말한 숫자가 있으면, 그 숫자를 면접에서 거짓말 없이 말하는 법을 한두 문장으로 써 주세요. 지원자가 말한 대략의 숫자가 있으면 그 숫자로 범위를 말해도 되는지(예: "약 10억 원대"처럼), "제 기억으로는", "당시 팀 보고에서 본 숫자로는"처럼 어디서 본 숫자인지 붙이는 말, 범위조차 모르면 숫자는 빼고 무엇이 달라졌는지만 말하라는 것 중에 이 답에 맞는 것을 고르세요. 지원자가 말하지 않은 숫자를 예로 들지 마세요. 확인하지 못한 숫자가 없으면 빈 문자열.`;
}

/** 이스케이프 찌꺼기와 가운뎃점 묶기를 걷어 낸다 */
const tidy = (s: string) => unescapeDeep(s ?? '').replace(/\s*·\s*/g, ', ').replace(/\s+/g, ' ').trim();

// 말로 답하면 "두 개", "세 곳"처럼 우리말 수로 말한다. 다시 쓴 줄의 "2개"와 같은 숫자로 본다
const NATIVE: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스무: 20 };
const NATIVE_COUNT = /(스무|다섯|여섯|일곱|여덟|아홉|한|두|세|네|열)\s*(개|명|곳|건|배|번|가지|군데|점포|팀)/g;
export function nativeDigits(text: string): string {
  return [...text.matchAll(NATIVE_COUNT)].map((m) => `${NATIVE[m[1]]}${m[2]}`).join(' ');
}

/** 사용자가 직접 말한 것: 원래 줄, 경험 이름, 모른다고 하지 않은 답 (우리말 수는 숫자로도 적어 둔다) */
const saidSource = (a: NumberDrillArgs) => {
  const said = [a.line, a.context, ...a.turns.filter((t) => !t.unknown).map((t) => t.answer)].join('\n');
  return `${said}\n${nativeDigits(said)}`;
};

const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’·()\[\]{}-]/g, '');

/**
 * 다음 질문을 다듬는다.
 * - 줄 하나에 MAX_PROBES번까지만 묻는다. MIN_PROBES번이 안 됐는데 AI가 그만두면 다음 각도의 기본 질문으로 묻는다
 * - 사용자가 말하지 않은 숫자가 든 질문, 뻔한 질문은 기본 질문으로 바꾼다
 * - 이미 받은 숫자를 다시 물으면 다음 각도로
 */
export function cleanNumberNext(raw: NumberDrillNext, a: NumberDrillArgs): NumberDrillNext {
  const hasNumber = hasResultNumber(a.line);
  if (a.turns.length >= MAX_PROBES) return { question: null, angle: raw.angle ?? 'myPart', need: '' };
  const asked = new Set(a.turns.map((t) => t.angle));
  const askedNeeds = a.turns.map((t) => squash(t.need)).filter(Boolean);
  const fallback = (): NumberDrillNext => {
    const angle = angleOrder(hasNumber).find((x) => !asked.has(x)) ?? 'myPart';
    return { angle, ...fallbackNumberQuestion(angle) };
  };
  let question = tidy(raw.question ?? '');
  // 확인할 숫자 이름은 화면에 그대로 보인다. 딱딱한 말이면 각도의 기본 이름으로
  const rawNeed = tidy(raw.need ?? '').slice(0, 40);
  const need = /근거|증거/.test(rawNeed) ? '' : rawNeed;
  const angle = raw.angle ?? 'myPart';
  if (!question) return a.turns.length < MIN_PROBES ? fallback() : { question: null, angle, need: '' };
  if (unsupportedClaims(question, saidSource(a)).length || isGenericFollowUp(question) || /근거|증거/.test(question)) return fallback();
  if (need && askedNeeds.includes(squash(need))) return fallback();
  question = question.replace(/^면접관\s*[:：]\s*/, '');
  return { question, angle, need: need || fallbackNumberQuestion(angle).need };
}

/** 같은 숫자를 가리키는 이름인지: 앞 세 글자 넘게 같거나 한쪽이 다른 쪽을 품는다 */
function alike(a: string, b: string): boolean {
  const x = squash(a);
  const y = squash(b);
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  return i >= 3 || x.includes(y) || y.includes(x);
}

/**
 * 다시 쓴 줄을 다듬는다.
 * - sentence에 사용자가 말하지 않은 숫자나 상이 있으면 쓰지 않는다 (빈 문자열)
 * - template은 모른다고 한 숫자 자리만 비워 둘 수 있다. 다른 이름의 빈자리나 말하지 않은 숫자가 있으면 쓰지 않는다
 */
export function cleanNumberWrap(raw: Omit<NumberDrillWrap, 'sayUnsure'> & { sayUnsure?: string }, a: NumberDrillArgs): NumberDrillWrap {
  const source = saidSource(a);
  const sentence = tidy(raw.sentence).replace(/\{[^{}]*\}/g, '').trim();
  const needs = a.turns.filter((t) => t.unknown && t.need.trim()).map((t) => t.need.trim());
  const unknown = needs.map(squash);
  let template = tidy(raw.template ?? '');
  // 빈자리 이름이 need와 조금 다르면("개선폭"과 "개선율") 남은 것끼리 순서대로 맞춘다
  const stray = templateNeeds(template).filter((x) => !unknown.includes(squash(x)));
  const free = needs.filter((n) => !templateNeeds(template).some((x) => squash(x) === squash(n)));
  if (stray.length && stray.length === free.length && stray.every((x, i) => alike(x, free[i]))) stray.forEach((x, i) => (template = template.split(`{${x}}`).join(`{${free[i]}}`)));
  const slots = templateNeeds(template);
  const slotOk = slots.length > 0 && slots.every((s) => unknown.includes(squash(s)));
  if (!unknown.length || !slotOk || unsupportedClaims(template.replace(/\{[^{}]*\}/g, ''), source).length) template = '';
  // 확인 못 한 숫자 말하는 법: 사용자가 말하지 않은 숫자를 예로 들면 쓰지 않는다 (화면에서 기본 안내로 바꾼다)
  const unsure = tidy(raw.sayUnsure ?? '');
  const sayUnsure = unsure && !unsupportedClaims(unsure, source).length && !/근거|증거/.test(unsure) ? unsure : '';
  return { sentence: sentence && !unsupportedClaims(sentence, source).length ? sentence : '', template, sayUnsure };
}
