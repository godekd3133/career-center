import type { FillerHit } from './speech.ts';

/**
 * 받아 적은 답변의 문장 습관. 형태소 분석기(Kiwi, 서버)가 나눈 낱말 조각과 품사로 센다.
 * 띄어쓰기가 틀린 받아쓰기("것같습니다")나 입말("거 같아요")도 품사로 보면 같은 말로 잡힌다.
 */

export interface Morph {
  form: string;
  /** 세종 품사 기호 (NNB 의존명사, VA 형용사, EC 연결어미, MAJ 접속부사 등) */
  tag: string;
  /** 몇 번째 문장인지 */
  sent: number;
}

export interface LanguageMetrics {
  sentences: number;
  /** 끝맺지 않고 연결어미로 세 번 넘게 이어 간 문장 */
  longSentences: number;
  conjunctions: FillerHit[];
  conjunctionTotal: number;
  hedgeCount: number;
}

/** 길게 이어 붙였다고 볼 연결어미 수 */
const LONG_SENTENCE_LINKS = 3;
/** 흐린 말끝으로 보는 부사 */
const HEDGE_ADVERBS = new Set(['아마', '아마도', '어쩌면', '나름']);

const isPunct = (m: Morph) => m.tag.startsWith('S');

export function analyzeLanguage(morphs: Morph[]): LanguageMetrics {
  const sents = new Map<number, Morph[]>();
  for (const m of morphs) if (!isPunct(m)) sents.set(m.sent, [...(sents.get(m.sent) ?? []), m]);

  let longSentences = 0;
  for (const ms of sents.values()) {
    // "하게 되다", "하지 않다"처럼 보조용언으로 이어지는 연결어미와, 문장 맨 끝의 연결어미("맡았는데요")는 뺀다
    const links = ms.filter((m, i) => m.tag === 'EC' && ms[i + 1]?.tag !== 'VX' && ms.slice(i + 1).some((x) => /^[NVM]/.test(x.tag))).length;
    if (links >= LONG_SENTENCE_LINKS) longSentences += 1;
  }

  const conj = new Map<string, number>();
  for (const m of morphs) if (m.tag === 'MAJ') conj.set(m.form, (conj.get(m.form) ?? 0) + 1);
  const conjunctions = [...conj].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count);

  let hedgeCount = 0;
  morphs.forEach((m, i) => {
    const next = morphs[i + 1];
    // "것 같습니다", "거 같아요", "것같다고"
    if (m.tag === 'NNB' && (m.form === '것' || m.form === '거') && next?.tag === 'VA' && next.form === '같') hedgeCount += 1;
    // "~한 듯해요", "~ㄹ까 싶어요"
    else if (m.tag === 'NNB' && m.form === '듯' && next && ['하', '싶'].includes(next.form)) hedgeCount += 1;
    else if (m.tag === 'EC' && m.form.endsWith('까') && next?.tag === 'VX' && next.form === '싶') hedgeCount += 1;
    else if (m.tag === 'MAG' && HEDGE_ADVERBS.has(m.form)) hedgeCount += 1;
    // "잘 모르겠지만", "일단은"
    else if (m.tag === 'MAG' && m.form === '잘' && next?.form === '모르') hedgeCount += 1;
    else if (m.tag === 'MAG' && m.form === '일단' && next?.tag === 'JX' && next.form === '은') hedgeCount += 1;
  });

  return {
    sentences: sents.size,
    longSentences,
    conjunctions,
    conjunctionTotal: conjunctions.reduce((s, c) => s + c.count, 0),
    hedgeCount,
  };
}

/** 접속부사로 이어 붙인 게 많다고 볼지: 네 번 이상이고 문장 수만큼 이상 */
export const tooManyConjunctions = (l: LanguageMetrics) => l.conjunctionTotal >= 4 && l.conjunctionTotal >= l.sentences;
