import { z } from 'zod';
import { noDot, unsupportedClaims } from './postprocess.ts';

/**
 * 지원자 서류(자소서, 이력서, 포트폴리오) 글에서 AI가 쓴 티가 나는 말투를 막는다.
 * 발표 자료를 고치며 받은 피드백(2026-12-06)을 서류 글에도 똑같이 쓴다.
 * - DOC_TONE_RULE: 서류를 쓰거나 고치는 프롬프트 끝에 붙인다
 * - docToneHits: 만든 글에서 걸리는 말을 찾는다. 지원자 자료에 원래 있던 말은 지원자의 말이라 세지 않는다
 * - fixDocTone: 걸린 문장만 AI에게 한 번 다시 쓰게 하고, 다시 쓴 문장도 걸리거나 사실이 늘면 원래 문장을 둔다. 교훈이나 개수 소개만 하던 문장은 뺄 수 있다
 */

export const DOC_TONE_RULE = `서류 글 말투 규칙 (사람이 직접 쓴 글처럼):
- 첫 문장에 결론을 쓰세요. "~라고 판단했습니다. 그래서 ~했습니다"처럼 앞에서 깔고 뒤에서 푸는 전개를 쓰지 마세요.
- "단순히 A가 아니라 B", "A뿐만 아니라 B" 같은 뒤집기 대구를 쓰지 마세요.
- "기준이 있어야 속도가 납니다" 같은 격언형 문장을 쓰지 마세요.
- 버릇처럼 셋을 묶거나 "A, B, 그리고 C"로 끝내지 마세요. 자료에 있는 개수만큼만 쓰세요.
- "세 가지 강점이 있습니다", "첫째, 둘째"처럼 개수로 먼저 소개하지 마세요.
- 문단 끝을 "~의 중요성을 깨달았습니다", "~라는 교훈을 얻었습니다" 같은 교훈으로 닫지 마세요. 한 일과 결과에서 끝내세요.
- 소제목은 그 문단 경험의 결과를 말하는 한 문장으로 쓰세요. 앞에 한 일, 뒤에 결과를 두고 쉼표로 나눠도 돼요("제안 방식을 바꾸자, 12%가 82.3%가 됐습니다", "12%였던 제안 성공률이 82.3%가 되기까지"). 세 가지를 쉼표로 늘어놓은 제목, "고객을 찾는 마케터"처럼 나를 꾸미는 제목, 격언 같은 제목은 쓰지 마세요.
- 한 문단에는 경험 하나만 쓰세요. 이어지지 않는 경험을 한 문단에 몰아넣지 마세요.
- "끝까지 이끌겠습니다", "힘을 보태겠습니다"처럼 어느 회사에나 낼 다짐으로 끝내지 말고, 공고에 적힌 일 하나를 짚어 무엇을 하고 싶은지 쓰세요.
- "인사이트", "시너지", "리스크", "병목", "검증", "자산", "프레이밍", "역량을 어필", "~라고 봅니다", "~라고 봤습니다" 같은 말과 가운뎃점(·)을 쓰지 마세요. "~하고 있어서" 같은 연결 어미도 쓰지 마세요.
- 자소서 문장 끝은 지나간 일은 "~했습니다", 지금 하는 일은 "~하고 있습니다", 입사 뒤 다짐만 "~하겠습니다"로 쓰세요. "~합니다", "~입니다" 현재형으로 끝내지 마세요. 같은 어미를 잇달아 되풀이하지 마세요.
- 맡아 본 일을 "운영"처럼 부풀리지 말고, 자료에 없는 퍼센트("120%의 실행력")나 하지 않은 일을 쓰지 마세요.
- "해석은 지원자 의견", "각 사례는 ~ 순서로 적었습니다" 같은 읽는 법 안내나 메타 문구를 넣지 마세요.
- 같은 모양 문장을 잇달아 쓰지 말고, 문장을 너무 짧게 끊지도 억지로 길게 잇지도 마세요.
- 지원자가 쓴 단어와 말투가 있으면 그것을 살리세요.`;

export type DocToneHit = 'contrast' | 'lesson' | 'countIntro' | 'word' | 'triad';

const RULES: { kind: DocToneHit; re: RegExp }[] = [
  { kind: 'contrast', re: /(이|가)\s+아니라[,\s]|뿐만\s*아니라/g },
  { kind: 'lesson', re: /중요성을\s*(깨달|배웠|알게|느꼈)|교훈을\s*(얻|배웠|남)|깨달았습니다|깨닫게\s*되었습니다/g },
  { kind: 'countIntro', re: /(두|세|네|다섯)\s*가지\s*(강점|역량|이유|경험|측면|교훈|가치|원칙)|첫째\s*,/g },
  { kind: 'word', re: /인사이트|시너지|리스크|병목|프레이밍|역량을\s*어필|[라다]고\s*(봅니다|봤습니다)|고\s*있어서|·/g },
  // 읽는 법 안내 같은 메타 문구
  { kind: 'word', re: /지원자\s*의견|순서로\s*적었습니다/g },
  // "1,200명"처럼 숫자 속 쉼표는 세지 않는다
  { kind: 'triad', re: /[^,\n]+,(?!\d)\s*[^,\n]+,(?!\d)\s*그리고\s/g },
  // 소제목에 세 가지를 쉼표로 늘어놓기 ("[A, B, C]"). 쉼표 하나로 한 일과 결과를 나눈 제목은 괜찮다
  { kind: 'triad', re: /^\[[^\]\n]*?,(?!\d)[^\]\n]*?,(?!\d)[^\]\n]*\]/gm },
];

const squash = (s: string) => s.replace(/\s+/g, '');

/** 글에서 걸리는 말투 종류. source에 같은 말이 있으면 지원자가 쓴 말이라 넘어간다 */
export function docToneHits(text: string, source = ''): DocToneHit[] {
  const src = squash(source);
  const hits = new Set<DocToneHit>();
  for (const { kind, re } of RULES) {
    for (const m of text.matchAll(re)) {
      if (!src.includes(squash(m[0]))) hits.add(kind);
    }
  }
  return [...hits];
}

/** 문장으로 자른다. 원래 글에서 그 문장만 바꿔 끼우려고 앞뒤 공백은 그대로 둔다 */
export function docSentences(text: string): string[] {
  // "82.3%"처럼 숫자 사이 점에서는 자르지 않는다
  return (text.match(/(?:[^.!?。\n]|\.(?=\d))+[.!?。]*/g) ?? []).map((s) => s.trim()).filter((s) => s.length >= 4);
}

const HIT_TEXT: Record<DocToneHit, string> = {
  contrast: '"A가 아니라 B" 같은 뒤집기 대구',
  lesson: '교훈으로 닫는 끝맺음',
  countIntro: '개수로 먼저 소개하기',
  word: '딱딱한 말이나 가운뎃점',
  triad: '"A, B, 그리고 C" 셋 묶기',
};

export const ToneRewrite = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      text: z.string().describe('다시 쓴 문장. 사실과 숫자는 그대로, 말투만 고친 것'),
    }),
  ),
});
export type ToneRewrite = z.infer<typeof ToneRewrite>;

export function toneRewritePrompt(items: { id: string; sentence: string; hits: DocToneHit[] }[], doc: 'letter' | 'resume'): string {
  return `${doc === 'resume' ? '이력서 줄' : '자기소개서 문장'} 중 AI가 쓴 티가 나는 것을 사람이 쓴 것처럼 다시 써 주세요.

${items.map((x) => `- id=${x.id}\n  문장: ${x.sentence}\n  고칠 점: ${x.hits.map((h) => HIT_TEXT[h]).join(', ')}`).join('\n')}

쓰는 법:
- 고칠 점만 고치고, 문장에 든 사실(한 일, 숫자, 이름, 기간)은 하나도 빼거나 보태지 마세요.
- 뒤집기 대구는 B만 바로 말하세요.
- 교훈 끝맺음이나 개수 소개만 하는 문장은 다른 말로 바꾸지 말고 빈 문자열로 돌려주세요. 그 문장을 뺄게요. 다른 내용이 함께 든 문장이면 그 부분만 지우세요.
- 셋 묶기는 자료에 꼭 필요한 것만 남기거나 "A와 B, C"처럼 평범하게 이으세요.
- 대괄호로 감싼 소제목은 대괄호를 지키고, 그 문단 경험의 결과를 말하는 한 문장으로 바꾸세요("[제안 방식을 바꾸자, 성공률이 올랐습니다]" 모양).
- ${doc === 'resume' ? '이력서 줄 모양(짧은 끝맺음, 길이)을 그대로 지키세요.' : '"~습니다"체를 지키고, 원래 문장 길이와 비슷하게 쓰세요.'}
- 받은 id 그대로, 받은 문장 모두를 돌려주세요.`;
}

/**
 * 여러 글에서 말투가 걸린 문장만 골라 한 번에 다시 쓰게 한다. 걸린 것이 없으면 AI를 부르지 않는다.
 * 다시 쓴 문장이 비었거나, 아직 걸리거나, 자료에 없는 숫자나 수상이 생기면 원래 문장을 둔다 (가운뎃점은 쉼표로 푼다).
 * 다시 쓰기가 실패해도 글은 그대로 돌려준다.
 */
export async function fixDocTone(
  texts: string[],
  source: string,
  rewrite: (prompt: string) => Promise<ToneRewrite>,
  doc: 'letter' | 'resume' = 'letter',
): Promise<string[]> {
  const items: { id: string; at: number; sentence: string; hits: DocToneHit[] }[] = [];
  texts.forEach((t, at) => {
    for (const sentence of docSentences(t)) {
      const hits = docToneHits(sentence, source);
      if (hits.length && items.length < 12) items.push({ id: `s${items.length + 1}`, at, sentence, hits });
    }
  });
  if (!items.length) return texts;
  const out = await rewrite(toneRewritePrompt(items, doc)).catch((err) => {
    console.warn('[tone] rewrite', (err as Error).message);
    return null;
  });
  const byId = new Map((out?.items ?? []).map((r) => [r.id, r.text.trim()]));
  const next = [...texts];
  for (const x of items) {
    const got = byId.get(x.id);
    // 교훈 끝맺음이나 개수 소개만 하던 문장은 빈 문자열이 오면 뺀다
    if (got === '' && x.hits.every((h) => h === 'lesson' || h === 'countIntro')) {
      next[x.at] = next[x.at].replace(x.sentence, '').replace(/ {2,}/g, ' ').replace(/^ +| +$/gm, '');
      continue;
    }
    const ok = got && !docToneHits(got, source).length && !unsupportedClaims(got, source).length && got.length <= x.sentence.length * 1.4 + 10;
    next[x.at] = next[x.at].replace(x.sentence, ok ? got : noDot(x.sentence));
  }
  return next;
}
