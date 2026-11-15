import { z } from 'zod';
import { locateQuote } from './tailor.ts';

/**
 * 예전 자소서로 경험 카드 만들기: 여러 회사에 낸 자소서를 한꺼번에 붙여 넣으면
 * 1. 회사, 문항, 답을 나눠 보관하고 (공고에 맞춰 고치기의 "다른 회사에 쓴 답"에서 다시 찾는다)
 * 2. 글에 실제로 적힌 경험만 골라 경험 카드 초안을 만든다. 같은 경험은 하나로 묶는다.
 * 판단(나누기, 묶기, 이미 있는 카드와 같은지)은 AI가 하고, 서버(apps/server/src/letterImport.ts)는
 * 글에 없는 인용, 숫자, 결과와 목록에 없는 카드 제목만 걸러 낸다.
 * 답 글은 AI가 옮겨 쓰지 않고 붙여 넣은 글에서 그대로 잘라 온다.
 */

// ───────── AI 응답 스키마 ─────────

export const LetterImport = z.object({
  letters: z
    .array(
      z.object({
        company: z.string().describe('이 답을 낸 회사 이름. 글에 적혀 있지 않으면 빈 문자열'),
        question: z.string().describe('문항. 글에 적힌 문항을 그대로, 문항이 안 보이면 답 내용으로 짐작한 짧은 문항 (예: "지원 동기")'),
        answerStart: z.string().describe('답의 첫 문장을 붙여 넣은 글에서 그대로 복사 (20자 안팎)'),
        answerEnd: z.string().describe('답의 마지막 문장을 붙여 넣은 글에서 그대로 복사 (20자 안팎)'),
      }),
    )
    .describe('붙여 넣은 글을 회사와 문항별 답으로 나눈 것. 글에 나오는 순서대로'),
  cards: z
    .array(
      z.object({
        title: z.string().describe('경험 이름 한 줄, 25자 안팎 (예: "카페 아르바이트 재고 정리 방식 바꾸기")'),
        org: z.string().describe('어디서 (학교, 동아리, 회사, 가게). 글에 없으면 빈 문자열'),
        period: z.string().describe('언제. 글에 적힌 대로, 없으면 빈 문자열'),
        situation: z.string().describe('어떤 상황이었는지 1~2문장. 글에 적힌 것만'),
        action: z.string().describe('내가 한 일 1~3문장. 글에 적힌 것만'),
        result: z.string().describe('결과 1~2문장. 글에 적힌 결과만, 없으면 빈 문자열'),
        skills: z.array(z.string()).describe('글에 나온 기술이나 도구 이름. 없으면 빈 배열'),
        quotes: z.array(z.string()).describe('이 경험이 나온 문장을 붙여 넣은 글에서 그대로 복사, 1~3개'),
        companies: z.array(z.string()).describe('이 경험을 쓴 자소서의 회사 이름들 (letters의 company 그대로)'),
        sameAs: z.string().describe('지원자의 기존 경험 카드와 같은 경험이면 그 카드 제목을 목록에서 그대로. 아니면 빈 문자열'),
      }),
    )
    .describe('글에 실제로 나온 경험. 같은 경험이 여러 자소서에 나오면 하나로 묶기'),
});
export type LetterImport = z.infer<typeof LetterImport>;
export type ImportedCardDraft = LetterImport['cards'][number] & {
  /** 글에 없는 숫자나 결과가 들어가 서버가 뺀 말 */
  dropped: string[];
};
export interface ImportedLetterDraft {
  company: string;
  question: string;
  text: string;
}
export interface LetterImportResult {
  letters: ImportedLetterDraft[];
  cards: ImportedCardDraft[];
}

// ───────── 보관 ─────────

/** 예전에 다른 회사에 낸 자소서 답. 프로필에 보관하고 공고에 맞춰 고치기에서 다시 찾는다 */
export interface PastLetter {
  id: string;
  company: string;
  question: string;
  text: string;
  importedAt: string;
}

const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’]/g, '');

/**
 * 붙여 넣은 글에서 시작 문장부터 끝 문장까지를 그대로 잘라 온다. 못 찾으면 null.
 * 끝 문장은 시작 문장 뒤에서 찾는다.
 */
export function sliceBetween(text: string, start: string, end: string): string | null {
  const a = locateQuote(text, start);
  if (!a) return null;
  const rest = text.slice(a.start);
  const b = end.trim() ? locateQuote(rest, end) : null;
  if (!b) return null;
  return rest.slice(0, b.end).trim();
}

/** 새로 넣은 답을 보관한 답에 더한다. 같은 글(띄어쓰기와 문장부호를 빼고 앞 80자)이 이미 있으면 넣지 않는다 */
export function addPastLetters(saved: PastLetter[], incoming: PastLetter[]): { list: PastLetter[]; added: number } {
  const seen = new Set(saved.map((l) => squash(l.text).slice(0, 80)));
  const fresh = incoming.filter((l) => {
    const key = squash(l.text).slice(0, 80);
    if (!l.text.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { list: [...fresh, ...saved], added: fresh.length };
}
