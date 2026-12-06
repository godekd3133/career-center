import { usableBrand, type MasterPortfolioDraft, type PortfolioArgs, type PortfolioCase, type PortfolioDraft } from '@cc/core';
import { newFactWords, noDot, unescapeDeep, unsupportedClaims } from './postprocess.ts';
import { untrusted } from './untrusted.ts';
import { DOC_TONE_RULE } from './writingTone.ts';

/**
 * 공고 맞춤 포트폴리오의 프롬프트와 다듬기.
 * 모양은 사용자의 최신 손 포트폴리오(모두투어 채널, 제휴영업 슬라이드)를 따른다.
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

export function portfolioPrompt(a: PortfolioArgs, brandHint = ''): string {
  const cards = a.cards.map((c) => `- id=${c.id} | ${c.title} | ${c.detail}`).join('\n');
  const co = a.company || '지원하는 회사';
  return `지원자의 마스터 포트폴리오(경험 목록)로 ${co}${a.role ? ` ${a.role}` : ''} 공고에 맞춘 포트폴리오를 만들어 주세요. 새 경험을 지어내는 일이 아니라, 있는 경험을 이 공고가 보는 순서와 말로 다시 묶는 일이에요.

[공고]
${a.postingText ? untrusted('posting', a.postingText, 8000) : '(없음)'}

[회사 자료]
${a.research || '(없음)'}

[경험 목록]
${cards || '(없음)'}

만드는 법 (발표 슬라이드 한 벌이에요. 장마다 크게 보이는 제목 한 문장, 그림이나 숫자, 짧은 줄로 채우고 긴 문단은 쓰지 마세요):
1. claim: 표지 한 줄. 이 직무에서 내가 할 일을 한 문장으로.
2. keyNumbers: 표지 숫자 3개. 사례에 쓴 숫자 중 공고와 가장 가까운 것. 숫자 이름(label)은 그 숫자가 실제로 센 것을 그대로 말하세요. 같은 것을 가리킬 때만 공고의 말로 바꿔 불러도 돼요(업셀링 제안 성공률 → "파트너 맞춤 제안 성공률"). 주소 변환을 "실적 데이터 정리"로, 문의 처리량을 "채널 실적"으로 바꾸는 것처럼 다른 일로 만들지 마세요.
3. motive와 headlines.motive: 회사 자료에 출처와 함께 적힌 숫자만 facts에 2~4개 넣고, source는 자료에 적힌 출처 이름 그대로 쓰세요. text는 3~4문장으로, 그 숫자나 소식에서 본 회사의 지금, 그래서 필요한 일, 그 일이 내가 해 온 일이라는 순서로. 회사 자료에 없는 회사 이야기는 쓰지 마세요.
4. tasks와 headlines.tasks: 공고의 주요 업무에서 3개를 골라, 업무마다 이어지는 내 경험 한 줄과 크게 보여 줄 값을 붙이세요.
5. profile: 경험 목록의 회사나 단체마다 그곳에서 한 일 2~3개를 짧은 명사형으로.
6. cases: 5~7개. 경험을 사례로 잘게 나누세요. 한 경험에 따로 보여 줄 만한 일(숫자가 바뀐 일, 기준을 만든 일, 혼자 맡아 낸 성과)이 둘이면 두 사례로 나눠요. 공고의 주요 업무 순서로 놓고, 공고와 이어지지 않는 경험은 빼세요.
   - title은 결과를 말하는 한 문장이에요. 숫자가 있으면 제목에 넣으세요.
   - 그림 하나를 고르세요. 숫자가 바뀐 일은 beforeAfter, 일한 순서가 중요한 일은 steps, 숫자가 여럿이면 numbers, 만든 자료나 맡은 일이 여럿이면 items. 내가 한 일이 팀이나 고객에게 낸 효과면 beforeAfter의 칸 이름을 "제가 한 일", "팀에 생긴 변화"로 쓰세요.
   - 한 장이 비어 보이지 않게 그림 아래 numbers 줄(2~3개)과 context(1~2문장)를 자료에 있는 것으로 채우세요. 같은 숫자를 두 번 쓰지는 마세요. note와 tools는 빈 문자열로 두세요.
   - beforeAfter의 두 칸은 자료에 둘 다 있을 때만 쓰세요. "자료 없음"처럼 한쪽을 지어 채우지 마세요. 견준 대상이 내 예전 값이 아니면(팀 평균, 숙련 인력) 칸 이름을 "이전" 대신 "팀 평균"처럼 실제 대상으로 쓰세요.
   - 단계 수나 칸 수를 세어 만든 숫자("2단계", "탭 5개")는 numbers에 넣지 마세요. 자료에 적힌 결과 숫자만 넣고, 없으면 비워 두세요.
   - 경험을 부를 때 공고의 말로 바꿔 불러도 돼요. 하지만 한 일 자체는 바꾸지 마세요. 자료에 없는 방법(예: 렌탈, 할인)을 넣거나 있던 방법을 빼서 다른 일로 만들지 마세요.
   - atCompany는 "${co}에서" 뒤에 올 한 문장으로, 이 경험을 공고의 어떤 일에 쓸지 쓰세요.
7. plan과 headlines.plan: 3개월, 6개월, 12개월에 할 일. 이름(title)과 한 문장(text). 공고에 적힌 일로.
8. closing: 마지막 장 한 줄. 표지 주장을 다른 말로 다시.
9. design: 이 포트폴리오를 ${co}의 디자인처럼 보이게 칠할 회사 색을 고르세요. ${brandHint ? `${co}의 로고와 홈페이지에서 찾은 색은 ${brandHint}이에요. 이 색이 회사 브랜드 색과 맞으면 그대로 쓰고, 로고의 일부 색이라면 실제 대표 색으로 고르세요.` : `${co}의 로고와 홈페이지에서 색을 찾지 못했어요. 이 회사의 브랜드 색을 확실히 알 때만 넣고, 모르면 비워 두세요.`}

가장 중요한 규칙: 경험 목록에 없는 경험, 숫자, 기간, 인원, 성과, 수상, 회사명을 만들지 마세요. 숫자는 자료에 적힌 표기 그대로 쓰세요. cardId는 경험 목록의 id 그대로 쓰세요.
글 모양: 문장은 습니다체, 업무와 내 경험 한 줄과 단계 이름은 명사형으로 짧게 쓰세요.

${PORTFOLIO_TONE_RULE}

${DOC_TONE_RULE}`;
}

/** 마스터 포트폴리오: 공고 없이 경험 전부를 사례 한 장씩으로 */
export function masterPortfolioPrompt(a: PortfolioArgs): string {
  const cards = a.cards.map((c) => `- id=${c.id} | ${c.title} | ${c.detail}`).join('\n');
  return `지원자의 경험 목록으로 마스터 포트폴리오를 만들어 주세요. 특정 회사에 내는 글이 아니라, 회사마다 맞춘 포트폴리오를 만들 때 쓰는 원본이에요.${a.role ? ` 지원자가 원하는 직무는 ${a.role}이에요.` : ''}

[경험 목록]
${cards || '(없음)'}

만드는 법:
1. cases: 경험마다 사례 하나를 만드세요. 한 경험에 따로 보여 줄 만한 일이 둘이면 두 사례로 나눠도 돼요. 경험 목록 순서를 지키고, 빼는 경험 없이 모두 넣으세요.
   - title은 결과를 말하는 한 문장이에요. 숫자가 있으면 제목에 넣으세요.
   - 그림 하나를 고르세요. 숫자가 바뀐 일은 beforeAfter, 일한 순서가 중요한 일은 steps, 숫자가 여럿이면 numbers, 만든 자료나 맡은 일이 여럿이면 items.
   - 한 장이 비어 보이지 않게 그림 아래 numbers 줄(2~3개)과 context(1~2문장)를 자료에 있는 것으로 채우세요. 같은 숫자를 두 번 쓰지는 마세요. note와 tools는 빈 문자열로 두세요.
   - beforeAfter의 두 칸은 자료에 둘 다 있을 때만 쓰세요. "자료 없음"처럼 한쪽을 지어 채우지 마세요. 견준 대상이 내 예전 값이 아니면(팀 평균, 숙련 인력) 칸 이름을 "이전" 대신 "팀 평균"처럼 실제 대상으로 쓰세요.
   - 단계 수나 칸 수를 세어 만든 숫자("2단계", "탭 5개")는 numbers에 넣지 마세요. 자료에 적힌 결과 숫자만 넣고, 없으면 비워 두세요.
   - 한 일 자체는 바꾸지 마세요. 자료에 없는 방법을 넣거나 있던 방법을 빼지 마세요.
2. keyNumbers: 사례에 쓴 숫자 중 가장 크게 보여 줄 것 3개.
3. profile: 경험 목록의 회사나 단체마다 그곳에서 한 일 2~3개를 짧은 명사형으로.
4. claim: 내가 해 온 일을 한 문장으로.

가장 중요한 규칙: 경험 목록에 없는 경험, 숫자, 기간, 인원, 성과, 수상, 회사명을 만들지 마세요. 숫자는 자료에 적힌 표기 그대로 쓰세요. cardId는 경험 목록의 id 그대로 쓰세요.
글 모양: 문장은 습니다체, 단계 이름은 명사형으로 짧게 쓰세요.

${PORTFOLIO_TONE_RULE}

${DOC_TONE_RULE}`;
}

/** 마스터는 맞춤본과 같은 거름망을 거치고, 공고에 딸린 칸은 비워 둔다 (화면은 같은 사례 모양으로 그린다) */
export function cleanMasterPortfolio(raw: MasterPortfolioDraft, a: PortfolioArgs): PortfolioDraft {
  const full: PortfolioDraft = {
    claim: raw.claim,
    keyNumbers: raw.keyNumbers,
    headlines: { motive: '', tasks: '', plan: '' },
    motive: { facts: [], text: '' },
    tasks: [],
    profile: raw.profile ?? [],
    cases: raw.cases.map((c) => ({ ...c, atCompany: '' })),
    plan: [],
    closing: '',
    design: { brand: '', accent: '' },
  };
  // 마스터는 경험 전부라서 7개로 자르지 않는다
  return cleanPortfolio(full, a, '', 60);
}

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
export function cleanDesign(design: PortfolioDraft['design'] | undefined, found = ''): PortfolioDraft['design'] {
  const brand = hexOf(design?.brand) || hexOf(found);
  const accent = hexOf(design?.accent);
  return { brand, accent: accent && accent !== brand ? accent : '' };
}

/** 글 칸 전체에서 가운뎃점 묶기를 쉼표로 (서류 말투 규칙) */
const undot = <T>(v: T): T => (typeof v === 'string' ? noDot(v) : Array.isArray(v) ? (v.map(undot) as T) : v && typeof v === 'object' ? (Object.fromEntries(Object.entries(v).map(([k, x]) => [k, undot(x)])) as T) : v);

export function cleanPortfolio(raw: PortfolioDraft, a: PortfolioArgs, found = '', maxCases = 7): PortfolioDraft {
  return undot(cleanPortfolioRaw(raw, a, found, maxCases));
}

function cleanPortfolioRaw(raw: PortfolioDraft, a: PortfolioArgs, found: string, maxCases: number): PortfolioDraft {
  const d = unescapeDeep(raw);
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
    const side = (x: PortfolioCase['before']) => ({ kicker: trim(x.kicker), value: trim(x.value), label: trim(x.label) });
    // "CJ제일제당에서"는 화면이 붙인다. AI가 앞에 또 붙였으면 뗀다
    const at = trim(c.atCompany).replace(new RegExp(`^${escapeRe(a.company)}\\s*에서[,\\s]*`), '');
    const atCompany = clean(at, `${src}\n${a.postingText}\n${a.research}`) ? at : '';
    kept.push({ oldNo: i + 1, c: { ...c, cardId: trim(c.cardId), before: side(c.before), after: side(c.after), context, note, tools, atCompany, steps: c.steps.map(trim).filter(Boolean).slice(0, 5), numbers: numbers.slice(0, 3) } });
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

  // 프로필 경력 줄: 경험 목록에 있는 회사만, 한 일은 자료에 있는 말이 든 것만
  const profile = (d.profile ?? [])
    .filter((p) => trim(p.org) && allCards.includes(trim(p.org)))
    .map((p) => ({ org: trim(p.org), duties: p.duties.map(trim).filter((t) => t && clean(t, allCards) && noteFromSource(t, allCards)).slice(0, 3) }))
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
    motive: { facts, text: motiveText },
    tasks,
    profile,
    cases,
    plan,
    closing: headline(d.closing),
    design: cleanDesign(d.design, found),
  };
}

/** 말투를 다시 볼 글 (사례 제목, 설명, 회사에서 한 줄, 지원동기, 장 제목, 입사 후 계획, 마무리) */
export function portfolioSentences(d: PortfolioDraft): string[] {
  const h = d.headlines;
  return [...d.cases.flatMap((c) => [c.title, c.context, c.atCompany]), d.motive.text, ...d.plan.map((p) => p.text), d.claim, h.motive, h.tasks, h.plan, d.closing];
}

/** 말투를 고친 글을 같은 자리에 다시 넣는다 (portfolioSentences와 같은 순서) */
export function withPortfolioSentences(d: PortfolioDraft, texts: string[]): PortfolioDraft {
  let i = 0;
  const next = () => texts[i++] ?? '';
  const cases = d.cases.map((c) => ({ ...c, title: next(), context: next(), atCompany: next() }));
  const motive = { ...d.motive, text: next() };
  const plan = d.plan.map((p) => ({ ...p, text: next() }));
  const claim = next();
  const headlines = { motive: next(), tasks: next(), plan: next() };
  return { ...d, cases, motive, plan, claim, headlines, closing: next() };
}
