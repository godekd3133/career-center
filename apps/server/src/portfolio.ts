import { PortfolioDraft as PortfolioDraftSchema, usableBrand, type MasterCase, type MasterPortfolioDraft, type PortfolioArgs, type PortfolioCase, type PortfolioDraft } from '@cc/core';
import { newFactWords, noDot, unescapeDeep, unsupportedClaims } from './postprocess.ts';
import { z } from 'zod';
import { untrusted } from './untrusted.ts';
import { DOC_TONE_RULE } from './writingTone.ts';

/**
 * 공고 맞춤 포트폴리오의 프롬프트와 다듬기.
 * 모양은 사용자의 최신 손 포트폴리오(신성통상 영업관리, 2026-12-03)를 따른다.
 * 사례를 고르고 나누는 일은 AI가 하고, 여기서는 지어낸 숫자, 없는 경험, 출처 없는 회사 숫자를 걸러 낸다.
 */

/** 지원자가 손 포트폴리오를 고치며 준 피드백 (2026-11-03 ~ 12-04 취준 작업). 서류 공통 규칙(DOC_TONE_RULE)에 더해 포트폴리오에만 붙인다 */
export const PORTFOLIO_TONE_RULE = `포트폴리오 글 규칙 (지원자가 직접 고친 포트폴리오에서 나온 것):
- 장 제목과 사례 제목은 사람이 쓴 헤드라인처럼 사실과 숫자 위주로 담백하게 쓰세요. "~을 해 왔습니다", "~을 붙였습니다"처럼 이 장을 설명하는 제목, 후킹형, 격언형, 대구형 제목은 쓰지 마세요.
- 시제: 지나간 일은 "~했습니다", 지금 다니는 곳(재직 중)에서 하는 일은 "~하고 있습니다", 입사 뒤 할 일(atCompany, plan)만 "~하겠습니다"로 쓰세요. 지원동기도 "~가 됩니다", "~입니다" 같은 판단으로 끝내지 말고 사실과 내가 해 온 일로 쓰세요.
- atCompany는 장마다 끝 모양이 같지 않게 쓰세요. "~하는 데 쓰겠습니다"를 사례마다 되풀이하지 말고, 공고의 일 하나를 짚어 무엇을 하겠다고 바로 쓰세요.
- 사내 영어 용어는 한국어로 풀어 쓰세요(Inquiry → 조회, Reject → 반려). 직함과 도구 이름(Account Management, Agency Operation, Excel, Productivity)만 그대로 두세요.
- 처음 보는 사람이 바로 알아듣게 쓰세요. "자동화 5시트"처럼 줄인 말 대신 "엑셀 파일 하나에 탭 5개"처럼 풀어 쓰세요.
- 맡아 본 일을 "운영", "총괄"로 부풀리지 말고 "맡아 본", "담당한"으로 쓰세요.
- 문서를 읽는 법, 이 장이 무엇인지 설명하는 말, 제3자가 쓴 듯한 메모를 넣지 마세요. 지원자 본인이 직접 만든 글처럼 쓰세요.`;

/** 요청으로 받는 마스터 사례 모양 (스키마의 사례 칸에서 맞춤본에 옮길 것만) */
export const MasterCaseSchema = PortfolioDraftSchema.shape.cases.element
  .pick({ cardId: true, title: true, visual: true, before: true, after: true, steps: true, numbers: true, rows: true })
  .extend({ table: PortfolioDraftSchema.shape.cases.element.shape.table.default({ head: [], rows: [] }), examples: z.array(z.string()).default([]) });

/** 마스터 사례 한 줄 요약 (AI가 고를 때 보는 것) */
function masterLine(m: MasterCase): string {
  const pic =
    m.visual === 'beforeAfter' ? `${m.before.value} → ${m.after.value}` : m.visual === 'numbers' ? m.numbers.map((n) => `${n.value} ${n.label}`).join(', ') : m.steps.join(' > ');
  const table = m.table?.head.length ? ` | 표 ${[m.table.head, ...m.table.rows].map((r) => r.join(', ')).join(' / ')}` : '';
  const ex = m.examples?.length ? ` | 사례 ${m.examples.join(' / ')}` : '';
  return `- cardId=${m.cardId} | ${m.title} | 그림 ${pic} | ${m.rows.map((r) => `${r.label ? `[${r.label}] ` : ''}${r.text}`).join(' / ').slice(0, 900)}${table}${ex}`;
}

/** 1단계 회사 분석(portfolioConcept.ts)을 내용 프롬프트에 넣는 칸 */
function conceptBlock(concept: string): string {
  if (!concept) return '';
  return `
[회사 분석]
AI가 웹에서 이 회사의 주력 상품, 산업, 직무를 찾아 정리한 거예요. 사례를 고르고 순서와 title을 정할 때 "이 회사에서 이 직무"와 "앞세울 점"을 따르고, 지원동기(motive.why)는 주력 상품과 산업 흐름에 닿게 쓰세요. 회사 숫자는 출처가 있는 [회사 자료]에서만 가져오세요.
${concept}
`;
}

export function portfolioPrompt(a: PortfolioArgs, brandHint = '', concept = ''): string {
  const cards = a.cards.map((c) => `- id=${c.id} | ${c.title} | ${c.detail}`).join('\n');
  const master = (a.master ?? []).map(masterLine).join('\n');
  const co = a.company || '지원하는 회사';
  return `지원자의 마스터 포트폴리오(경험 목록)로 ${co}${a.role ? ` ${a.role}` : ''} 공고에 맞춘 포트폴리오를 만들어 주세요. 새 경험을 지어내는 일이 아니라, 있는 경험을 이 공고가 보는 순서와 말로 다시 묶는 일이에요.

[공고]
${a.postingText ? untrusted('posting', a.postingText, 8000) : '(없음)'}

[회사 자료]
${a.research || '(없음)'}
${conceptBlock(concept)}
[경험 목록]
${cards || '(없음)'}
${
  master
    ? `
[마스터 포트폴리오 사례]
지원자가 이미 다듬어 둔 사례 칸이에요. 맞춤 포트폴리오는 이 마스터를 바탕으로 ${co}${a.role ? ` ${a.role}` : ''}에 맞춰 다시 짜는 거예요.
마스터를 그대로 옮기면 안 돼요. 먼저 공고의 주요업무와 자격요건을 읽고, 사례마다 그중 어느 일을 보여 주는지 정한 뒤 짜세요.
- 순서: 공고의 주요업무와 가장 가까운 일을 한 회사부터 놓으세요. 마스터 순서(시간 순)를 따르지 마세요. 같은 회사 사례는 붙여 두세요.
- 고르기: 공고와 이어지는 사례만 남기고, 한 경험에서 공고가 보는 일이 둘이면 두 칸으로 나누세요.
- title: 그 사례가 보여 주는 공고의 일이 드러나게 새로 지으세요 (예: 공고가 제휴처 관리와 채널 실적 분석을 보면 "멈춘 영업건 입점 연결" 대신 "협력사 15곳 영업건 관리"). 사실과 다른 일로 바꾸지는 마세요.
- 그림: 이 공고에서 가장 먼저 보여 줄 숫자나 순서로 다시 고르세요.
- 줄: 공고의 일과 맞닿은 사실이 든 줄을 앞에 두고, 상관없는 줄은 빼세요. 문장은 마스터 문장을 바탕으로 다듬되 마스터와 경험 목록에 없는 사실이나 해석을 붙이지 마세요.
- cardId는 고른 사례 그대로 쓰고, 목록에 없는 경험으로 사례를 만들지 마세요.
${master}
`
    : ''
}${
  a.masterWhy
    ? `
[마스터 지원동기]
지원자가 마스터에 써 둔 두 칸이에요. motive.why.role과 motive.why.me는 이 글을 바탕으로 ${co}${a.role ? ` ${a.role}` : ''}에 맞게 다시 쓰세요. 이 직무의 일과 가까운 사실을 앞에 두고, 마스터에 없는 사실은 넣지 마세요. company 칸은 회사 자료로 새로 쓰세요.
- role: ${a.masterWhy.role}
- me: ${a.masterWhy.me}
`
    : ''
}
만드는 법 (지원자가 직접 만든 포트폴리오 모양이에요. 표지, 자기소개, 지원동기, 경력마다 한 장, 감사합니다 순서이고, 경력 장에는 사례 칸이 2~3개 들어가요. 화면이 학력, 자격, 연락처, 회사와 기간은 채워요):
1. claim: 표지에서 "${a.role || '이 직무'} 지원자, [이름]입니다" 앞에 붙는 꾸밈말이에요. 맡아 본 범위를 숫자로 ("가맹점 100곳과 에이전시 15곳을 맡아 본").
2. headlines.motive: 지원동기 장 맨 위 한 문장. 회사의 지금과 지원 직무를 이어서 ("매장별 매출과 재고를 챙기는 일이 중요해진 지금, 올젠 영업관리에 지원합니다").
3. motive.facts: 회사 자료에 출처와 함께 적힌 숫자 2~4개, source는 자료에 적힌 출처 이름 그대로. label은 그 숫자가 무엇인지("2025년 매출"), value는 숫자와 단위("1조 4,104억 원", "10.5% 감소").
4. motive.why: 세 칸을 2~3문장씩. company(왜 ${co}인가)는 회사 자료의 숫자나 소식으로 회사의 지금을 말하고 내 경험 하나를 잇기, role(왜 이 직무인가)은 내가 맡아 본 범위와 한 일, me(왜 나인가)는 일하는 방식이 드러나는 일 하나를 구체적으로. 회사 자료에 없는 회사 이야기는 쓰지 마세요.
5. keyNumbers: 사례에 쓴 숫자 중 공고와 가장 가까운 것 3개. 숫자 이름(label)은 그 숫자가 실제로 센 것을 그대로 말하세요. 주소 변환을 "실적 데이터 정리"로 바꾸는 것처럼 다른 일로 만들지 마세요.
6. cases: 4~12개. 장 수는 많아져도 괜찮아요. 경험을 사례 칸으로 나누세요. 한 경험에 따로 보여 줄 일(숫자가 바뀐 일, 기준을 만든 일, 혼자 맡아 낸 성과)이 둘이면 두 칸으로 나눠요. 공고와 가까운 회사부터 놓고, 같은 회사의 사례는 붙여 두세요. 한 장에 3칸씩 들어가고, 칸이 더 있으면 그 회사 장이 다음 장으로 이어져요. 한 회사의 경험에 따로 보여 줄 일이 여럿이면(만든 자료, 바꾼 방식, 숫자 결과) 2~3칸으로 나눠 그 회사 장을 채우세요. 자료에 있는 일만 나누고, 나눌 일이 없으면 한 칸으로 두세요. 공고와 조금이라도 이어지는 경험(대외활동, 공모전 포함)은 넣고, 전혀 이어지지 않는 것만 빼세요.
   - title은 칸 맨 위 이름이에요. 문장이 아니라 12자 안팎 명사형("가맹점 이탈 방지", "업셀링", "VBA 자동화").
   - 그림 하나를 고르세요. 숫자가 바뀐 일은 beforeAfter(두 value 모두 숫자, "약 12%" → "82.3%", after.label에 그 숫자의 이름), 일한 순서가 중요한 일은 steps, 크게 보여 줄 숫자가 있으면 numbers(1~2개, "30% 단축", "3일 이상"처럼 숫자와 뜻을 함께), 만든 자료나 맡은 일이 여럿이면 items. "기준 없음"처럼 글을 숫자 칸에 넣지 마세요.
   - rows는 그림 아래 줄 1~4개예요. 경험 자료의 상황, 기준, 한 일, 협업, 결과 칸을 전부 옮기지 말고, 이 사례의 요점을 보여 주는 줄만 고르세요. 사례마다 줄 구성이 달라야 해요. 지원자가 직접 만든 포트폴리오에서는 이탈 방지는 기준, 행동, 결과, 업셀링은 문제, 행동, 협업, 결과, 홍보물 기획은 행동 한 줄, 처리량은 꼬리표 없는 숫자 줄 두 개였어요.
   - label은 문제, 기준, 행동, 협업, 결과 중에서 쓰세요. 자료의 "상황"이 풀어야 할 문제면 문제, "한 일"은 행동으로 바꿔 쓰세요. 대외활동처럼 그 일에 맞는 짧은 이름(캠프, 기획, 홍보)이 더 맞으면 그 이름을, 숫자나 사실을 나열하는 줄은 label을 비워 두세요. 상황 설명만 하는 줄은 넣지 마세요. text는 경험 자료의 문장을 거의 그대로 두고 다듬기만 하세요. 지원자가 쓴 말을 공고 말로 바꾸거나 새 해석을 붙이지 마세요. 같은 말을 두 줄에 쓰지 마세요.
   - 단계 수나 칸 수를 세어 만든 숫자("2단계", "탭 5개")는 numbers에 넣지 마세요.
   - items는 "상담 흐름: 단계별 안내 순서"처럼 이름과 설명을, 바꾼 예가 자료에 있으면 "창신1동 → 창신동"처럼 전과 후를 써도 돼요. numbers는 견줄 두 값(평균 약 230건, 하루 최대 518건)이면 둘을 함께 넣으세요.
   - table은 자료에 종류별로 나눈 내용(업종별 패키지 구성처럼)이 있을 때만, examples는 자료에 실제 가게나 고객 사례가 있을 때만 채우세요.
   - 한 일 자체는 바꾸지 마세요. 자료에 없는 방법(예: 렌탈, 할인)을 넣거나 있던 방법을 빼지 마세요.
   - context, note, tools, atCompany는 빈 문자열로 두세요.
7. profile: 경험 목록의 회사나 단체마다 intro에 그곳이 어떤 곳이고 무슨 일을 했는지 한 문장("쿠팡이츠 상점 영업 채널인 영업대행사가 가져온 영업건을 검수해 등록하고, 입점 이후 이슈까지 챙기는 일을 하고 있습니다."), duties에 한 일 2~3개를 짧은 명사형으로. 자료에 그곳의 업무 흐름이 3개 이상 적혀 있으면 work에 업무 이름과 설명(리드 검수: 입점 적합 기준 평가)을 3~6개 넣으세요.
8. tasks, plan은 빈 배열, headlines.tasks, headlines.plan, closing은 빈 문자열로 두세요.
9. design: 이 포트폴리오를 ${co}의 디자인처럼 보이게 칠할 회사 색을 고르세요. ${brandHint ? `${co}의 로고와 홈페이지에서 찾은 색은 ${brandHint}이에요. 이 색이 회사 브랜드 색과 맞으면 그대로 쓰고, 로고의 일부 색이라면 실제 대표 색으로 고르세요.` : `${co}의 로고와 홈페이지에서 색을 찾지 못했어요. 이 회사의 브랜드 색을 확실히 알 때만 넣고, 모르면 비워 두세요.`} style은 장 모양이에요. ${co} 홈페이지나 브랜드가 굵고 색을 넓게 쓰면 solid, 하얗고 선이 담백하면 clean, 그 밖에는 paper를 고르세요.

가장 중요한 규칙: 경험 목록에 없는 경험, 숫자, 기간, 인원, 성과, 수상, 회사명을 만들지 마세요. 숫자는 자료에 적힌 표기 그대로 쓰세요. cardId는 경험 목록의 id 그대로 쓰세요.
글 모양: 문장은 습니다체, 사례 이름과 단계 이름은 명사형으로 짧게 쓰세요.

${PORTFOLIO_TONE_RULE}

${DOC_TONE_RULE}`;
}

/** 마스터 포트폴리오: 공고 없이 경험 전부를 사례 한 장씩으로 */
export function masterPortfolioPrompt(a: PortfolioArgs): string {
  const cards = a.cards.map((c) => `- id=${c.id} | ${c.title} | ${c.detail}`).join('\n');
  return `지원자의 경험 목록으로 마스터 포트폴리오를 만들어 주세요. 특정 회사에 내는 글이 아니라, 회사마다 맞춘 포트폴리오를 만들 때 쓰는 원본이에요.${a.role ? ` 지원자가 원하는 직무는 ${a.role}이에요.` : ''}

[경험 목록]
${cards || '(없음)'}

만드는 법 (지원자가 직접 만든 포트폴리오 모양이에요. 경력마다 한 장, 한 장에 사례 칸 2~3개):
1. cases: 경험마다 사례 칸 하나를 만드세요. 한 경험에 따로 보여 줄 만한 일이 둘이면 두 칸으로 나눠도 돼요. 경험 목록 순서를 지키고, 빼는 경험 없이 모두 넣으세요.
   - title은 칸 맨 위 이름이에요. 문장이 아니라 12자 안팎 명사형("가맹점 이탈 방지", "업셀링", "VBA 자동화").
   - 그림 하나를 고르세요. 숫자가 바뀐 일은 beforeAfter(두 value 모두 숫자, after.label에 그 숫자의 이름), 일한 순서가 중요한 일은 steps, 크게 보여 줄 숫자가 있으면 numbers(1~2개), 만든 자료나 맡은 일이 여럿이면 items. "기준 없음"처럼 글을 숫자 칸에 넣지 마세요.
   - rows는 그림 아래 줄 1~4개예요. 경험 자료의 상황, 기준, 한 일, 협업, 결과 칸을 전부 옮기지 말고, 이 사례의 요점을 보여 주는 줄만 고르세요. 사례마다 줄 구성이 달라야 해요. 지원자가 직접 만든 포트폴리오에서는 이탈 방지는 기준, 행동, 결과, 업셀링은 문제, 행동, 협업, 결과, 홍보물 기획은 행동 한 줄, 처리량은 꼬리표 없는 숫자 줄 두 개였어요.
   - label은 문제, 기준, 행동, 협업, 결과 중에서 쓰세요. 자료의 "상황"이 풀어야 할 문제면 문제, "한 일"은 행동으로 바꿔 쓰세요. 대외활동처럼 그 일에 맞는 짧은 이름(캠프, 기획, 홍보)이 더 맞으면 그 이름을, 숫자나 사실을 나열하는 줄은 label을 비워 두세요. 상황 설명만 하는 줄은 넣지 마세요. text는 경험 자료의 문장을 거의 그대로 두고 다듬기만 하세요.
   - 단계 수나 칸 수를 세어 만든 숫자("2단계", "탭 5개")는 numbers에 넣지 마세요.
   - items는 "상담 흐름: 단계별 안내 순서"처럼 이름과 설명을, 바꾼 예가 자료에 있으면 "창신1동 → 창신동"처럼 전과 후를 써도 돼요. numbers는 견줄 두 값(평균 약 230건, 하루 최대 518건)이면 둘을 함께 넣으세요.
   - table은 자료에 종류별로 나눈 내용(업종별 패키지 구성처럼)이 있을 때만, examples는 자료에 실제 가게나 고객 사례가 있을 때만 채우세요.
   - 한 일 자체는 바꾸지 마세요. 자료에 없는 방법을 넣거나 있던 방법을 빼지 마세요.
   - context, note, tools는 빈 문자열로 두세요.
2. keyNumbers: 사례에 쓴 숫자 중 가장 크게 보여 줄 것 3개.
3. profile: 경험 목록의 회사나 단체마다 intro에 그곳이 어떤 곳이고 무슨 일을 했는지 한 문장, duties에 한 일 2~3개를 짧은 명사형으로. 자료에 그곳의 업무 흐름이 3개 이상 적혀 있으면 work에 업무 이름과 설명을 3~6개 넣으세요.
4. claim: 표지에서 "[직무] 지원자, [이름]입니다" 앞에 붙는 꾸밈말. 맡아 본 범위를 숫자로("가맹점 100곳과 에이전시 15곳을 맡아 본").
5. why: 어느 회사에 내도 같은 지원동기 두 칸을 2~3문장씩 쓰세요. 회사 이름은 넣지 마세요. role(왜 ${a.role || '이 직무'}인가)은 맡아 본 범위와 한 일이 이 직무의 일과 가장 가깝다는 것을 사실로("페이히어에서는 대형 가맹점 약 100곳을 맡아, 이탈 위험이 보이는 가게에 먼저 연락해 원인을 확인하고 재계약으로 이어 갔습니다."), me(왜 나인가)는 일하는 방식이 드러나는 일 하나를 구체적으로 쓰세요.

가장 중요한 규칙: 경험 목록에 없는 경험, 숫자, 기간, 인원, 성과, 수상, 회사명을 만들지 마세요. 숫자는 자료에 적힌 표기 그대로 쓰세요. cardId는 경험 목록의 id 그대로 쓰세요.
글 모양: 문장은 습니다체, 단계 이름은 명사형으로 짧게 쓰세요.

${PORTFOLIO_TONE_RULE}

${DOC_TONE_RULE}`;
}

/**
 * 만든 포트폴리오에 지원자가 피드백을 주면 그 말대로 고친 판을 다시 만든다.
 * 지금 판 전체를 보여 주고, 말한 곳만 고치게 한다. 고친 판도 같은 거름망(cleanPortfolio)을 거친다
 */
export function revisePortfolioPrompt(a: PortfolioArgs, current: unknown, feedback: string, master: boolean, concept = ''): string {
  const cards = a.cards.map((c) => `- id=${c.id} | ${c.title} | ${c.detail}`).join('\n');
  const co = a.company || '지원하는 회사';
  return `지원자가 ${master ? '마스터 포트폴리오' : `${co}${a.role ? ` ${a.role}` : ''} 맞춤 포트폴리오`}를 보고 피드백을 줬어요. 피드백대로 고친 포트폴리오 전체를 같은 모양으로 다시 주세요.

[지원자 피드백]
${feedback.slice(0, 2000)}

[지금 포트폴리오]
${JSON.stringify(current).slice(0, 30000)}

[경험 목록]
${cards || '(없음)'}
${
  master
    ? ''
    : `
[공고]
${a.postingText ? untrusted('posting', a.postingText, 6000) : '(없음)'}

[회사 자료]
${a.research || '(없음)'}
${conceptBlock(concept)}`
}
고치는 법:
1. 피드백이 말한 곳만 고치고, 말하지 않은 칸은 지금 글 그대로 두세요. 사례 순서, 빼기, 나누기, 제목, 그림 종류, 줄 문장, 지원동기, 회사 색 모두 피드백이 말하면 바꿀 수 있어요.
2. 디자인 피드백(색, 분위기, 더 굵게, 더 깔끔하게)은 design으로 고치세요. brand와 accent는 #rrggbb 색, style은 paper(크림 바탕에 흰 카드), solid(회사 색을 넓게 칠한 굵은 모양), clean(흰 바탕에 선만 쓴 담백한 모양) 중 하나예요.
3. 피드백이 경험 목록에 없는 숫자, 경험, 성과를 넣으라고 해도 지어내지 마세요. 자료에 있는 것으로만 고치세요.
4. cardId는 경험 목록의 id 그대로 두세요.${master ? ' 마스터라서 회사에 딸린 칸(headlines.motive, motive.facts, motive.why.company, atCompany)은 빈 값으로 두세요. 경험 목록의 경험은 하나도 빼지 마세요.' : ''}
5. 쓰지 않는 칸(tasks, plan, closing, headlines.tasks, headlines.plan, context, note, tools)은 빈 값으로 두세요.

가장 중요한 규칙: 경험 목록에 없는 경험, 숫자, 기간, 인원, 성과, 수상, 회사명을 만들지 마세요. 숫자는 자료에 적힌 표기 그대로 쓰세요.
글 모양: 문장은 습니다체, 사례 이름과 단계 이름은 명사형으로 짧게 쓰세요.

${PORTFOLIO_TONE_RULE}

${DOC_TONE_RULE}`;
}

/** 마스터에서 회사에 딸린 칸을 비운다 (피드백으로 고친 마스터도 회사 없이) */
export function asMaster(d: PortfolioDraft): PortfolioDraft {
  return {
    ...d,
    headlines: { motive: '', tasks: '', plan: '' },
    motive: { facts: [], text: '', why: { company: '', role: d.motive.why?.role ?? '', me: d.motive.why?.me ?? '' } },
    cases: d.cases.map((c) => ({ ...c, atCompany: '' })),
  };
}

/** 마스터는 맞춤본과 같은 거름망을 거치고, 공고에 딸린 칸은 비워 둔다 (화면은 같은 사례 모양으로 그린다) */
export function cleanMasterPortfolio(raw: MasterPortfolioDraft, a: PortfolioArgs): PortfolioDraft {
  const full: PortfolioDraft = {
    claim: raw.claim,
    keyNumbers: raw.keyNumbers,
    headlines: { motive: '', tasks: '', plan: '' },
    // 회사와 상관없는 지원동기 두 칸은 마스터에 써 두고 맞춤본이 옮겨 쓴다 (취준 마스터의 지원동기 장)
    motive: { facts: [], text: '', why: { company: '', role: raw.why?.role ?? '', me: raw.why?.me ?? '' } },
    tasks: [],
    profile: raw.profile ?? [],
    cases: raw.cases.map((c) => ({ ...c, atCompany: '' })),
    plan: [],
    closing: '',
    design: { brand: '', accent: '', style: 'paper' },
  };
  // 마스터는 경험 전부라서 7개로 자르지 않는다
  return cleanPortfolio(full, a, '', 60);
}

/** 줄 꼬리표: 자료 모양대로 짧은 이름이나 빈칸. 길거나 문장이면 비운다 */
export const rowLabel = (l: string | undefined) => {
  const t = (l ?? '').trim().replace(/[[\]:]/g, '');
  return t.length <= 4 && !/[.,]/.test(t) ? t : '';
};

const trim = (s: string | undefined) => (s ?? '').trim();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 보충 줄 조각(" | "로 나눈 것) 중 자료에 있는 말이 하나도 없는 조각은 뺀다 (자료에 없는 "엑셀" 같은 도구 이름) */
function noteFromSource(note: string, src: string): string {
  return note
    .split('|')
    .map(trim)
    .filter((part) => {
      if (!part) return false;
      const words = part.match(/[가-힣]{2,}|[a-z0-9]{2,}/gi) ?? [];
      return !words.length || newFactWords(part, src).length < words.length;
    })
    .join(' | ');
}

/**
 * - 사례: 목록에 없는 경험은 버리고, 제목과 그림에 자료에 없는 숫자가 있으면 그 사례를 버린다. 보충 줄과 회사에서 한 줄만 틀리면 그 줄만 비운다
 * - 숫자 카드: 그 사례의 경험 자료에 있는 숫자만. 가리킨 사례가 빠졌으면 버린다
 * - 회사 숫자: 회사 자료에 있는 숫자이고 출처 이름이 자료에 있을 때만
 * - 요건 대응표: 없는 사례 번호는 0으로, 내 경험 줄에 지어낸 숫자가 있으면 비운다
 */
const hexOf = (s: string | undefined) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(trim(s));
  return m && usableBrand(`#${m[1]}`) ? `#${m[1].toLowerCase()}` : '';
};

/** 회사 색: AI가 고른 색이 쓸 만하면 그 색, 아니면 로고에서 찾은 색 */
export function cleanDesign(design: Partial<PortfolioDraft['design']> | undefined, found = ''): PortfolioDraft['design'] {
  const brand = hexOf(design?.brand) || hexOf(found);
  const accent = hexOf(design?.accent);
  const style = design?.style && ['paper', 'solid', 'clean'].includes(design.style) ? design.style : 'paper';
  return { brand, accent: accent && accent !== brand ? accent : '', style };
}

const hasDigit = (t: string) => /\d/.test(t);
const EMPTY_SIDE = { kicker: '', value: '', label: '' };

/**
 * 사례 그림을 손 포트폴리오처럼 맞춘다.
 * - 전후 비교는 두 칸 모두 숫자일 때만 ("기준 없음 → 기준 2개" 같은 글 칸은 쓰지 않는다). 아니면 숫자 카드나 단계로 바꾼다
 * - 칸마다 그림은 하나라서 전후 비교, 단계, 카드 칸에는 숫자 줄을 두지 않는다
 */
export function fitVisual(c: PortfolioCase): PortfolioCase {
  let v = c;
  if (v.visual === 'beforeAfter' && !(hasDigit(v.before.value) && hasDigit(v.after.value))) {
    const moved = hasDigit(v.after.value) ? [{ value: v.after.value, label: v.after.label }] : [];
    const numbers = [...moved, ...v.numbers.filter((n) => n.value !== v.after.value)].slice(0, 3);
    v = { ...v, visual: numbers.length ? 'numbers' : v.steps.length ? 'steps' : 'numbers', before: EMPTY_SIDE, after: EMPTY_SIDE, numbers };
  }
  if (v.visual === 'beforeAfter') return { ...v, numbers: [], steps: [] };
  if ((v.visual === 'steps' || v.visual === 'items') && !v.steps.length) v = { ...v, visual: 'numbers' };
  if (v.visual === 'steps' || v.visual === 'items') return { ...v, before: EMPTY_SIDE, after: EMPTY_SIDE, numbers: [] };
  return { ...v, before: EMPTY_SIDE, after: EMPTY_SIDE, steps: [] };
}

/** 글 칸 전체에서 가운뎃점 묶기를 쉼표로 (서류 말투 규칙) */
const undot = <T>(v: T): T => (typeof v === 'string' ? noDot(v) : Array.isArray(v) ? (v.map(undot) as T) : v && typeof v === 'object' ? (Object.fromEntries(Object.entries(v).map(([k, x]) => [k, undot(x)])) as T) : v);

export function cleanPortfolio(raw: PortfolioDraft, a: PortfolioArgs, found = '', maxCases = 12): PortfolioDraft {
  return undot(cleanPortfolioRaw(raw, a, found, maxCases));
}

/**
 * 맞춤본은 마스터를 바탕으로 AI가 공고에 맞춰 다시 짠다. AI가 비워 둔 칸만 같은 경험의 마스터 사례로 채운다
 * (제목이 같은 사례, 없으면 그 경험의 첫 사례). 마스터에 없는 경험이면 AI가 쓴 것을 둔다
 */
export function fromMaster(cases: PortfolioCase[], master: MasterCase[] | undefined): PortfolioCase[] {
  if (!master?.length) return cases;
  return cases.map((c) => {
    const same = master.filter((m) => m.cardId === c.cardId);
    const m = same.find((x) => x.title.trim() === c.title.trim()) ?? same[0];
    if (!m) return c;
    const hasPic = c.visual === 'beforeAfter' ? !!(c.before.value && c.after.value) : c.visual === 'numbers' ? c.numbers.length > 0 : c.steps.length > 0;
    return {
      ...c,
      title: c.title.trim() || m.title,
      ...(hasPic ? {} : { visual: m.visual, before: m.before, after: m.after, steps: m.steps, numbers: m.numbers }),
      rows: c.rows?.length ? c.rows : m.rows,
      table: c.table?.head.length ? c.table : m.table,
      examples: c.examples?.length ? c.examples : m.examples,
    };
  });
}

function cleanPortfolioRaw(raw: PortfolioDraft, a: PortfolioArgs, found: string, maxCases: number): PortfolioDraft {
  const unescaped = unescapeDeep(raw);
  const d = { ...unescaped, cases: fromMaster(unescaped.cases, a.master) };
  const byId = new Map(a.cards.map((c) => [c.id, c]));
  const allCards = a.cards.map((c) => `${c.title} ${c.detail}`).join('\n');
  const srcOf = (id: string) => {
    const c = byId.get(id);
    return c ? `${c.title} ${c.detail}` : '';
  };
  const clean = (text: string, source: string) => !unsupportedClaims(text, source).length;

  const kept: { oldNo: number; c: PortfolioDraft['cases'][number] }[] = [];
  d.cases.forEach((c, i) => {
    const src = srcOf(trim(c.cardId));
    if (!src || !trim(c.title)) return;
    const visualText = [c.before.value, c.after.value].join(' ');
    // 제목과 큰 그림의 숫자가 틀리면 사례를 버리고, 숫자 줄, 설명, 보충 줄, 회사에서 한 줄은 틀린 것만 뺀다
    if (![c.title, visualText, ...c.steps].every((t) => clean(t, src))) return;
    const note = clean(c.note, src) ? noteFromSource(c.note, src) : '';
    const tools = clean(c.tools ?? '', src) ? noteFromSource((c.tools ?? '').replace(/,/g, '|'), src).replace(/ \| /g, ', ') : '';
    const context = clean(c.context ?? '', src) ? trim(c.context) : '';
    const numbers = (c.numbers ?? []).filter((n) => trim(n.value) && clean(n.value, src));
    // 그림 아래 줄: 자료에 없는 숫자나 성과가 든 줄은 뺀다
    // 표: 칸 수가 맞고 자료에 없는 숫자가 없을 때만. 사례 상자: 자료에 없는 숫자가 든 줄은 뺀다
    const head = (c.table?.head ?? []).map(trim).filter(Boolean).slice(0, 4);
    const tableRows = (c.table?.rows ?? []).map((r) => r.map(trim)).filter((r) => r.length === head.length && r.some(Boolean)).slice(0, 6);
    const table = head.length >= 2 && tableRows.length && clean([...head, ...tableRows.flat()].join(' '), src) ? { head, rows: tableRows } : { head: [], rows: [] };
    const examples = (c.examples ?? []).map(trim).filter((t) => t && clean(t, src)).slice(0, 2);
    const rows = (c.rows ?? []).filter((r) => trim(r.text) && clean(r.text, src)).map((r) => ({ label: rowLabel(r.label), text: trim(r.text) })).slice(0, 5);
    const side = (x: PortfolioCase['before']) => ({ kicker: trim(x.kicker), value: trim(x.value), label: trim(x.label) });
    // "CJ제일제당에서"는 화면이 붙인다. AI가 앞에 또 붙였으면 뗀다
    const at = trim(c.atCompany).replace(new RegExp(`^${escapeRe(a.company)}\\s*에서[,\\s]*`), '');
    const atCompany = clean(at, `${src}\n${a.postingText}\n${a.research}`) ? at : '';
    kept.push({ oldNo: i + 1, c: fitVisual({ ...c, cardId: trim(c.cardId), before: side(c.before), after: side(c.after), context, note, tools, atCompany, steps: c.steps.map(trim).filter(Boolean).slice(0, 5), numbers: numbers.slice(0, 3), rows, table, examples }) });
  });
  const renum = new Map(kept.map((k, i) => [k.oldNo, i + 1]));
  const cases = kept.map((k) => k.c).slice(0, maxCases);

  const keyNumbers = d.keyNumbers
    .map((n) => ({ ...n, caseNo: renum.get(n.caseNo) ?? 0 }))
    .filter((n) => n.caseNo && trim(n.value) && clean(n.value, srcOf(cases[n.caseNo - 1].cardId)))
    .slice(0, 3);

  const research = a.research;
  const facts = d.motive.facts.filter((f) => trim(f.value) && trim(f.source) && clean(f.value, research) && research.includes(trim(f.source))).slice(0, 4);
  const motiveText = clean(d.motive.text, `${research}\n${allCards}`) ? trim(d.motive.text) : '';
  const whySrc = `${research}\n${allCards}\n${a.postingText}`;
  const whyOf = (t: string | undefined) => (clean(t ?? '', whySrc) ? trim(t) : '');
  // 마스터에 써 둔 왜 직무, 왜 나는 AI가 고쳐 써도 마스터 글을 그대로 쓴다 (취준 맞춤본이 마스터 문단을 옮겨 쓴 것처럼)
  const fixed = (t: string | undefined) => (trim(t) && clean(trim(t), allCards) ? trim(t) : '');
  const why = {
    company: whyOf(d.motive.why?.company),
    // 마스터 글을 바탕으로 AI가 이 회사에 맞게 고친다. 고친 글이 걸러지면 마스터 글
    role: whyOf(d.motive.why?.role) || fixed(a.masterWhy?.role),
    me: whyOf(d.motive.why?.me) || fixed(a.masterWhy?.me),
  };

  // 프로필 경력 줄: 경험 목록에 있는 회사만, 한 일은 자료에 있는 말이 든 것만
  const profile = (d.profile ?? [])
    .filter((p) => trim(p.org) && allCards.includes(trim(p.org)))
    .map((p) => ({
      org: trim(p.org),
      // 회사 장 맨 위 한 문장: 자료에 있는 말로만
      intro: clean(p.intro ?? '', allCards) && noteFromSource(p.intro ?? '', allCards) ? trim(p.intro) : '',
      duties: p.duties.map(trim).filter((t) => t && clean(t, allCards) && noteFromSource(t, allCards)).slice(0, 3),
      // 업무 띠: 이름과 설명 모두 자료에 있는 말이 든 것만, 3개가 안 되면 띠를 두지 않는다
      work: ((w) => (w.length >= 3 ? w : []))((p.work ?? []).map((x) => ({ name: trim(x.name), text: trim(x.text) })).filter((x) => x.name && clean(`${x.name} ${x.text}`, allCards) && noteFromSource(x.name, allCards)).slice(0, 6)),
    }))
    .slice(0, 8);

  const tasks = d.tasks
    .filter((t) => trim(t.task) && trim(t.mine) && clean(`${t.mine} ${t.number}`, allCards))
    .slice(0, 3);

  const anySrc = `${a.postingText}\n${research}\n${allCards}`;
  const plan = (['3개월', '6개월', '12개월'] as const)
    .map((when) => d.plan.find((p) => p.when === when))
    .filter((p): p is PortfolioDraft['plan'][number] => !!p && !!trim(p.text) && clean(`${p.title ?? ''} ${p.text}`, anySrc))
    .map((p) => ({ ...p, title: trim(p.title), text: trim(p.text) }));
  const headline = (t: string | undefined) => (clean(t ?? '', anySrc) ? trim(t) : '');
  const h = d.headlines ?? { motive: '', tasks: '', plan: '' };

  return {
    claim: trim(d.claim),
    keyNumbers,
    headlines: { motive: headline(h.motive), tasks: headline(h.tasks), plan: headline(h.plan) },
    motive: { facts, text: motiveText, why },
    tasks,
    profile,
    cases,
    plan,
    closing: headline(d.closing),
    design: cleanDesign(d.design, found),
  };
}

/** 말투를 다시 볼 글 (사례 이름, 설명, 회사에서 한 줄, 그림 아래 줄, 지원동기, 장 제목, 입사 후 계획, 마무리) */
export function portfolioSentences(d: PortfolioDraft): string[] {
  const h = d.headlines;
  const w = d.motive.why ?? { company: '', role: '', me: '' };
  return [
    ...d.cases.flatMap((c) => [c.title, c.context, c.atCompany, ...(c.rows ?? []).map((r) => r.text), ...(c.examples ?? [])]),
    d.motive.text,
    w.company,
    w.role,
    w.me,
    ...d.plan.map((p) => p.text),
    d.claim,
    h.motive,
    h.tasks,
    h.plan,
    d.closing,
  ];
}

/** 말투를 고친 글을 같은 자리에 다시 넣는다 (portfolioSentences와 같은 순서) */
export function withPortfolioSentences(d: PortfolioDraft, texts: string[]): PortfolioDraft {
  let i = 0;
  const next = () => texts[i++] ?? '';
  const cases = d.cases.map((c) => ({ ...c, title: next(), context: next(), atCompany: next(), rows: (c.rows ?? []).map((r) => ({ ...r, text: next() })), examples: (c.examples ?? []).map(() => next()) }));
  const motive = { ...d.motive, text: next(), why: { company: next(), role: next(), me: next() } };
  const plan = d.plan.map((p) => ({ ...p, text: next() }));
  const claim = next();
  const headlines = { motive: next(), tasks: next(), plan: next() };
  return { ...d, cases, motive, plan, claim, headlines, closing: next() };
}
