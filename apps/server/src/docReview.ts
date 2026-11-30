import { locateQuote, quoteInPosting, type DocReview, type DocReviewLetter } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';
import { untrusted, UNTRUSTED_RULE } from './untrusted.ts';

/**
 * 떨어진 서류 돌아보기의 프롬프트와 응답 다듬기를 한곳에 둔다.
 * 무엇이 덜 보였는지는 AI가 고르고, 여기서는 지어낸 인용과 숫자만 걸러 낸다. 나중에 Decision AI로 옮길 때 이 파일을 옮긴다.
 */

export interface DocReviewArgs {
  company: string;
  role: string;
  postingText: string;
  traits: string;
  letters: DocReviewLetter[];
  /** 연락 없이 끝났는지 (말투만 바뀐다) */
  noNews: boolean;
}

export const SYSTEM_DOC_REVIEW = `당신은 취업 준비생 곁에서 함께 준비해 온 햄스터 코치입니다. 서류에서 떨어진 지원자와 낸 자소서를 공고와 나란히 놓고 봅니다.
원칙:
- 떨어진 이유는 회사만 압니다. 이유를 안다고 말하거나 "이것 때문에 떨어졌다"고 단정하지 않습니다. 공고와 비교해 글에서 덜 보인 것만 말합니다.
- 지원자를 탓하지 않습니다. 점수를 매기지 않습니다.
- 지원자의 글과 공고에 없는 경험, 숫자, 기간, 성과, 자격을 만들지 않습니다.
- 모든 출력은 한국어 해요체. 사람이 말하듯 쉽게 쓰고, 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "추정", "역량을 어필" 같은 딱딱한 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.
${UNTRUSTED_RULE}`;

export function docReviewPrompt(a: DocReviewArgs): string {
  const letters = a.letters.map((l, i) => `(${i + 1}) ${l.question ? `문항: ${l.question}\n` : ''}${l.text}`).join('\n\n');
  return `${a.company || '지원한 회사'}${a.role ? ` ${a.role}` : ''} 서류가 ${a.noNews ? '연락 없이 끝났어요' : '아쉽게 떨어졌어요'}. 낸 자소서를 공고와 비교해서, 다음 지원에 쓸 것을 찾아 주세요.

[낸 자소서]
${letters}

${a.traits ? `[회사가 찾는 모습]\n${a.traits.slice(0, 3000)}\n\n` : ''}${a.postingText ? `[공고]\n${untrusted('posting', a.postingText, 6000)}\n\n` : ''}할 일:
1. lessShown: 공고의 자격요건, 우대사항, 하는 일과 회사가 찾는 모습 중 회사가 서류에서 보려 했을 것인데 내 글에서 덜 보인 것 1~3개.
   - postingQuote에는 그것이 적힌 공고나 회사가 찾는 모습의 문장을 그대로 복사하세요.
   - myQuote에는 내 글에서 그것과 가장 가까운 문장을 그대로 복사하세요. 전혀 없으면 빈 문자열.
   - note에는 내 글에서 어떻게 덜 보였는지 한두 문장. 읽는 사람이 어떻게 받아들였을지는 짐작하지 마세요. "~가 안 보여서 떨어졌어요"처럼 이유로 말하지 말고 "~는 글에서 잘 안 보였어요", "~했다는 건 있는데 결과가 빠져 있어요"처럼 보이는 것만 말하세요.
   - 학력, 전공, 경력 연수, 자격증처럼 글로 바꿀 수 없는 요건은 고르지 마세요. 공고에 없는 요건을 만들지 마세요.
2. wellShown: 내 글에 잘 드러난 것 0~2개, 30자 안팎 한 줄씩. 없으면 빈 배열.
3. nextChange: 다음 지원에서 바꿀 것 딱 하나. 위에서 고른 것 중 다른 공고에도 통할 것으로.
   - title은 행동이 드러나는 짧은 문장, how는 내 글에 있는 경험으로 어떻게 바꿀지 두 문장 안으로.
   - 내 글에 꺼낼 경험이 아예 없어서 글을 고쳐서는 안 되면 needsExperience를 true로.

가장 중요한 규칙: 내 글과 공고에 없는 숫자, 기간, 인원, 성과, 수상, 회사 이야기를 만들지 마세요.`;
}

/** 이스케이프 찌꺼기와 가운뎃점 묶기를 걷어 낸다 */
const tidy = (s: string) => unescapeDeep(s).replace(/\s*·\s*/g, ', ').trim();

/** 이유를 안다고 말하는 문장 ("이것 때문에 떨어졌어요") */
const BLAME = /(때문에|탓에|해서|여서|이어서)\s*(서류(에서)?\s*)?(떨어|탈락|불합격)/;

/**
 * - postingQuote가 공고나 회사가 찾는 모습에 없으면 그 항목을 버린다 (공고에 없는 요건을 만들지 않게)
 * - myQuote는 내 글에 실제로 있어야 한다 (없으면 비운다)
 * - 내 글과 공고에 없는 숫자나 수상이 든 말, 떨어진 이유를 단정하는 말은 버린다
 * - 덜 보인 것은 3개까지, 잘 드러난 것은 2개까지
 */
export function cleanDocReview(r: DocReview, a: Pick<DocReviewArgs, 'postingText' | 'traits' | 'letters'>): DocReview {
  const d = unescapeDeep(r);
  const mine = a.letters.map((l) => l.text).join('\n');
  const posting = `${a.postingText}\n${a.traits}`;
  const source = `${mine}\n${posting}`;
  const ok = (s: string) => !!s.trim() && !unsupportedClaims(s, source).length && !BLAME.test(s);
  const inMine = (q: string) => !!q.trim() && !!locateQuote(mine, q);
  const seen = new Set<string>();
  const lessShown = d.lessShown
    .map((p) => ({ ...p, point: tidy(p.point), note: tidy(p.note), postingQuote: p.postingQuote.trim(), myQuote: inMine(p.myQuote) ? p.myQuote.trim() : '' }))
    .filter((p) => p.point && ok(p.note) && ok(p.point))
    .filter((p) => quoteInPosting(p.postingQuote, posting) || !!locateQuote(posting, p.postingQuote))
    .filter((p) => !seen.has(p.point) && !!seen.add(p.point))
    .slice(0, 3);
  const wellShown = d.wellShown.map(tidy).filter(ok).slice(0, 2);
  const how = tidy(d.nextChange.how);
  const title = tidy(d.nextChange.title);
  const nextChange = {
    title: ok(title) ? title : lessShown[0] ? `${lessShown[0].point} 글에 담기` : '',
    how: ok(how) ? how : '',
    needsExperience: !!d.nextChange.needsExperience,
  };
  return { lessShown, wellShown, nextChange };
}
