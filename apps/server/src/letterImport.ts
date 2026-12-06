import { locateQuote, sliceBetween, type ImportedCardDraft, type ImportedLetterDraft, type LetterImport, type LetterImportResult } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';

/**
 * 내 서류(이력서, 포트폴리오, 예전 자소서)로 경험 카드 만들기의 프롬프트와 응답 다듬기.
 * 나누기, 경험 고르기, 같은 경험 묶기, 기존 카드와 같은지는 AI가 정하고,
 * 여기서는 글에 없는 인용, 숫자, 결과와 목록에 없는 카드 제목만 걸러 낸다.
 * 답 글은 AI가 옮겨 쓰지 않고 붙여 넣은 글에서 시작 문장부터 끝 문장까지 그대로 잘라 온다.
 */

export interface LetterImportArgs {
  text: string;
  /** 이미 있는 경험 카드 (같은 경험이면 새로 만들지 않는다) */
  cards: { title: string; detail: string }[];
}

export const MAX_IMPORT_CHARS = 60000;

export function letterImportPrompt(a: LetterImportArgs): string {
  const cards = a.cards.map((c) => `- ${c.title}: ${c.detail}`).join('\n');
  return `지원자가 가진 서류를 한꺼번에 붙여 넣었어요. 이력서, 포트폴리오, 예전에 여러 회사에 낸 자기소개서가 섞여 있을 수 있어요. 파일이나 채용 사이트에서 복사한 글이라 구분이 엉성할 수 있어요.

[붙여 넣은 글]
${a.text.slice(0, MAX_IMPORT_CHARS)}

[지원자가 이미 가진 경험 카드]
${cards || '(없음)'}

할 일:
1. letters: 자기소개서 부분만 회사와 문항별 답으로 나누세요. 이력서와 포트폴리오 부분은 letters에 넣지 말고, 자소서가 없으면 빈 배열로 두세요.
   - company는 글에 적힌 회사 이름. 회사 이름이 안 보이면 빈 문자열. 짐작해서 넣지 마세요.
   - "[파일: ...]" 줄은 지원자가 넣은 파일 이름이에요. 파일이 바뀌면 다른 자소서일 가능성이 커요. 본문에 회사 이름이 없으면 파일 이름에 든 회사 이름을 써도 돼요. 이 줄은 답에 넣지 마세요.
   - question은 글에 적힌 문항을 그대로. 문항이 안 보이면 답 내용으로 짐작한 짧은 문항(예: "지원 동기", "성장 과정").
   - answerStart와 answerEnd에는 답의 첫 문장과 마지막 문장을 붙여 넣은 글에서 한 글자도 바꾸지 말고 복사하세요. 문항 글은 넣지 마세요.
   - 글자 수 표시, 저장 시각, 사이트 메뉴 글처럼 답이 아닌 것은 건너뛰세요.
2. cards: 글에 실제로 적힌 경험을 경험 카드로 만드세요.
   - 이력서의 경력, 활동, 프로젝트 줄과 포트폴리오의 프로젝트도 경험이에요. 이력서처럼 한두 줄만 있으면 적힌 만큼만 채우고 나머지는 빈 문자열로 두세요.
   - 같은 경험이 이력서, 포트폴리오, 여러 자소서에 나오면 하나로 묶고, 각 글에 흩어진 상황, 한 일, 결과를 모아 채우세요. companies에 그 경험을 쓴 자소서의 회사를 모두 넣으세요.
   - 지원자의 경험 카드 목록에 같은 경험이 있으면 sameAs에 그 카드 제목을 그대로 쓰세요. 비슷해 보여도 다른 일이면 빈 문자열.
   - quotes에는 이 경험이 나온 문장을 붙여 넣은 글에서 그대로 1~3개 복사하세요.
   - "책임감이 강합니다", "소통을 잘합니다"처럼 구체적인 일이 없는 다짐이나 성격 이야기는 카드로 만들지 마세요. 지원 동기나 입사 후 포부 속 계획도 경험이 아니에요.
   - situation, action, result는 지원자 입장의 쉬운 해요체 문장으로 짧게. 글에 적힌 내용만 옮기세요.
   - 하나의 카드에는 하나의 경험만. 많아도 15개까지, 구체적인 것부터.

가장 중요한 규칙: 글에 없는 경험, 숫자, 기간, 인원, 성과, 수상, 자격, 회사명을 만들지 마세요. 이력서 한 줄을 부풀려 상황이나 결과를 지어내지 마세요. 결과가 글에 없으면 result는 빈 문자열로 두세요.
말투 규칙: 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "역량을 어필" 같은 딱딱한 말을 쓰지 마세요. 이모지 금지.`;
}

const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’]/g, '');
const contains = (text: string, part: string) => {
  const p = squash(part);
  return p.length >= 2 && squash(text).includes(p);
};

/** 글에 없는 숫자나 수상이 든 문장을 빼고, 뺀 말을 모은다 */
function keepSupported(field: string, source: string, dropped: string[]): string {
  return (field.match(/[^.!?。\n]+[.!?。]*/g) ?? [])
    .map((s) => s.trim())
    .filter((s) => {
      const bad = unsupportedClaims(s, source);
      dropped.push(...bad);
      return s && !bad.length;
    })
    .join(' ');
}

/**
 * - letters: 답은 붙여 넣은 글에서 잘라 온 것만, 너무 짧거나 같은 답은 뺀다. 글에 없는 회사 이름은 비운다
 * - cards: 인용이 글에 하나도 없으면 버린다. 글에 없는 숫자나 수상이 든 문장은 빼고 dropped에 적는다
 * - org, period, skills는 글에 있는 것만, sameAs는 기존 카드 제목만
 */
export function cleanLetterImport(r: LetterImport, a: LetterImportArgs): LetterImportResult {
  const d = unescapeDeep(r);
  const source = a.text;
  const titles = new Map(a.cards.map((c) => [c.title.trim(), c.title]));

  const seenLetters = new Set<string>();
  const letters: ImportedLetterDraft[] = [];
  for (const l of d.letters) {
    const text = sliceBetween(source, l.answerStart, l.answerEnd);
    if (!text || text.length < 20) continue;
    const key = squash(text).slice(0, 80);
    if (seenLetters.has(key)) continue;
    seenLetters.add(key);
    const company = contains(source, l.company) ? l.company.trim() : '';
    letters.push({ company, question: l.question.trim().replace(/^(문항\s*)?(\d{1,2}|[①-⑩])\s*[.)]?\s+/, '').slice(0, 300), text: text.slice(0, 8000) });
    if (letters.length >= 60) break;
  }
  const companies = new Set(letters.map((l) => l.company).filter(Boolean));

  const seenCards = new Set<string>();
  const cards: ImportedCardDraft[] = [];
  for (const c of d.cards) {
    const quotes = c.quotes.map((q) => q.trim()).filter((q) => q && locateQuote(source, q));
    if (!quotes.length) continue;
    const title = c.title.trim();
    if (!title || unsupportedClaims(title, source).length) continue;
    const key = squash(title);
    if (seenCards.has(key)) continue;
    const dropped: string[] = [];
    const situation = keepSupported(c.situation, source, dropped);
    const action = keepSupported(c.action, source, dropped);
    const result = keepSupported(c.result, source, dropped);
    if (!situation && !action) continue;
    seenCards.add(key);
    cards.push({
      title: title.slice(0, 80),
      org: contains(source, c.org) ? c.org.trim() : '',
      period: contains(source, c.period) ? c.period.trim() : '',
      situation,
      action,
      result,
      skills: [...new Set(c.skills.map((s) => s.trim()).filter((s) => contains(source, s)))].slice(0, 8),
      quotes,
      companies: [...new Set(c.companies.map((x) => x.trim()).filter((x) => companies.has(x)))],
      sameAs: titles.get(c.sameAs.trim()) ?? '',
      dropped: [...new Set(dropped)],
    });
    if (cards.length >= 15) break;
  }
  return { letters, cards };
}
