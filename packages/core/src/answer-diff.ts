import { diffWords } from 'diff';

/**
 * 같은 질문에 다시 답했을 때 무엇이 바뀌었는지 (jsdiff 낱말 비교).
 * 띄어쓰기 단위로 견주고, 빈칸 차이는 무시한다.
 */

export interface DiffPart {
  text: string;
  kind: 'same' | 'added' | 'removed';
}

export interface AnswerDiff {
  parts: DiffPart[];
  /** 새로 넣은 낱말과 뺀 낱말 수 */
  added: number;
  removed: number;
}

// 기본 낱말 나누기는 한글을 글자 사이에서도 끊어 "했습니다"와 "앞당겼습니다"의 "습니다"를 같은 말로 본다. 한국어 낱말 경계로 끊는다
const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('ko', { granularity: 'word' }) : null;

const wordCount = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

export function answerDiff(before: string, after: string): AnswerDiff {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  const changes = diffWords(norm(before), norm(after), { ignoreCase: true, ...(segmenter ? { intlSegmenter: segmenter } : {}) });
  const parts: DiffPart[] = [];
  let added = 0;
  let removed = 0;
  for (const c of changes) {
    const kind = c.added ? 'added' : c.removed ? 'removed' : 'same';
    if (kind === 'added') added += wordCount(c.value);
    if (kind === 'removed') removed += wordCount(c.value);
    const last = parts[parts.length - 1];
    // 빈칸만 바뀐 조각은 앞 조각에 붙여 같은 것으로 둔다
    if (kind !== 'same' && !c.value.trim()) {
      if (last) last.text += c.value;
      continue;
    }
    if (last && last.kind === kind) last.text += c.value;
    else parts.push({ text: c.value, kind });
  }
  return { parts, added, removed };
}

/** 견줄 만큼 바뀌었는지. 거의 같은 답이면 비교를 보여 주지 않는다 */
export const diffWorthShowing = (d: AnswerDiff) => d.added + d.removed >= 2;
