import { locateQuote, type CharUnit, type TailorReview } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';
import { untrusted } from './untrusted.ts';
import { DOC_TONE_RULE } from './writingTone.ts';

/**
 * 공고에 맞춰 고치기의 프롬프트와 응답 다듬기를 한곳에 둔다.
 * 고칠지 말지와 어디를 고칠지는 AI가 정하고, 여기서는 지어낸 인용, 경험 카드, 숫자만 걸러 낸다.
 */

export interface TailorArgs {
  company: string;
  role: string;
  postingText: string;
  traits: string;
  question: string;
  limit: number;
  unit: CharUnit;
  text: string;
  cards: { title: string; detail: string }[];
  /** resume: 표준 이력서 줄을 이 공고에 맞춰 고친다 (자소서 대신). 같은 응답 모양과 다듬기를 쓴다 */
  doc?: 'letter' | 'resume';
}

export function tailorPrompt(a: TailorArgs): string {
  if (a.doc === 'resume') return resumeTailorPrompt(a);
  const cards = a.cards.map((c) => `- ${c.title}: ${c.detail}`).join('\n');
  return `지원자가 이미 쓴 자소서 글을 ${a.company || '지원하는 회사'}${a.role ? ` ${a.role}` : ''} 공고에 맞춰 고치려고 해요. 새로 써 주는 일이 아니라, 지원자의 글을 살린 채 고칠 곳을 고르는 일이에요.

${a.question ? `[문항] ${a.question}${a.limit ? ` (${a.unit === 'withoutSpaces' ? '공백 제외' : '공백 포함'} ${a.limit}자 이내)` : ''}\n` : ''}
[지원자의 글]
${a.text}

${a.traits ? `[회사가 찾는 모습]\n${a.traits}\n\n` : ''}${a.postingText ? `[공고]\n${untrusted('posting', a.postingText, 6000)}\n\n` : ''}[지원자의 경험 카드]
${cards || '(없음)'}

할 일:
1. targets: 공고(하는 일, 자격요건, 우대사항)와 회사가 찾는 모습에서 이 문항에 담을 만한 것을 4~8개 골라, 지원자의 글에 드러나는지 보세요.
   - 드러나면 shown과 그 문장을 myQuote에 그대로 복사, 흐리면 weak, 없으면 missing.
   - weak나 missing이면 경험 카드 중 이것을 보여 줄 수 있는 카드를 card에, 그 카드에서 꺼내 쓸 면을 angle에 쓰세요. 같은 경험이라도 회사가 보는 것에 맞는 면을 꺼내면 돼요. 카드에 적힌 일만 쓰고, 맞는 카드가 없으면 둘 다 빈 문자열.
   - 학력, 전공, 경력 연수, 자격증처럼 글로 바꿀 수 없는 요건은 고르지 마세요.
2. edits: 효과가 큰 고칠 곳 2~5개.
   - 바꾸는 고침은 original에 지원자의 문장을 그대로 복사하고, revised에 바꾼 문장을. 새 문장을 넣으면 original은 빈 문자열, after에 바로 앞에 올 지원자의 문장을 그대로.
   - 지원자의 말투와 어미, 단어를 최대한 그대로 두고 필요한 만큼만 바꾸세요. 매끈하게 다시 쓰지 마세요. 한 고침은 한두 문장.
   - 회사 이름이나 공고의 말을 억지로 끼워 넣지 말고, 지원자가 한 일이 회사가 보는 것과 이어지게 고치세요.
   - 회사가 어떤 곳인지(문화, 브랜드 성격, 제품)를 공고와 회사가 찾는 모습에 적힌 것 이상으로 단정하지 마세요. 지원자가 모르는 회사 이야기를 아는 척하게 만들면 안 돼요.
   - "열심히 배우겠습니다", "책임감과 성실함을 배웠습니다"처럼 어느 회사에나 낼 수 있는 상투적인 문장이 있으면 먼저 고칠 곳으로 고르세요.
   - 글자 수 제한이 있으면 다 넣어도 넘지 않게, 넘을 것 같으면 덜 중요한 문장을 줄이는 고침을 함께 넣으세요.
   - why는 왜 이 회사에 더 맞는지 한 문장, 해요체로 짧게.

가장 중요한 규칙: 지원자의 글과 경험 카드에 없는 경험, 숫자, 기간, 인원, 성과, 수상, 자격, 회사명을 만들지 마세요.
말투 규칙: why, label, angle은 사람이 말하듯 쉬운 해요체로. 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "역량을 어필" 같은 딱딱한 말을 쓰지 마세요. 이모지 금지.

${DOC_TONE_RULE}`;
}

/**
 * - myQuote, original, after는 지원자의 글에 실제로 있어야 한다 (없으면 비우거나 고침을 버린다)
 * - card는 목록에 있는 제목만, 없으면 angle과 함께 비운다
 * - 지원자 자료에 없는 숫자나 수상이 들어간 고침은 버린다
 * - targets에 없는 target을 가리키는 고침은 버리고, 같은 문장을 두 번 고치지 않는다
 */
export function cleanTailor(r: TailorReview, a: Pick<TailorArgs, 'text' | 'cards'>): TailorReview {
  const d = unescapeDeep(r);
  const titles = new Map(a.cards.map((c) => [c.title.trim(), c.title]));
  const source = [a.text, ...a.cards.map((c) => `${c.title} ${c.detail}`)].join('\n');
  const inText = (q: string) => !!q.trim() && !!locateQuote(a.text, q);
  const targets = d.targets
    .filter((t) => t.label.trim())
    .slice(0, 8)
    .map((t, i) => {
      const card = titles.get(t.card.trim()) ?? '';
      const quote = inText(t.myQuote) ? t.myQuote.trim() : '';
      // 글에서 문장을 못 찾았는데 잘 드러난다고 하면 흐린 것으로 본다
      const status = t.status === 'shown' && !quote ? 'weak' : t.status;
      return { ...t, id: t.id || `t${i + 1}`, status, myQuote: quote, card, angle: card ? t.angle.trim() : '' };
    });
  const ids = new Set(targets.map((t) => t.id));
  const used = new Set<string>();
  const edits = d.edits
    .filter((e) => {
      if (!e.revised.trim() || !ids.has(e.target)) return false;
      if (e.original.trim() && !inText(e.original)) return false;
      if (!e.original.trim() && e.after.trim() && !inText(e.after)) return false;
      if (unsupportedClaims(e.revised, source).length) return false;
      const key = e.original.trim() || `+${e.after.trim()}${e.revised.trim()}`;
      if (used.has(key)) return false;
      used.add(key);
      return true;
    })
    .slice(0, 5)
    .map((e, i) => ({ ...e, id: e.id || `e${i + 1}`, card: titles.get(e.card.trim()) ?? '', after: e.original.trim() ? '' : e.after }));
  return { targets, edits };
}

/** 표준 이력서 줄을 이 공고에 맞춰 고치기. 자소서 고치기와 같은 targets, edits 모양이고, 한 고침은 이력서 한 줄 */
function resumeTailorPrompt(a: TailorArgs): string {
  const cards = a.cards.map((c) => `- ${c.title}: ${c.detail}`).join('\n');
  return `지원자의 표준 이력서를 ${a.company || '지원하는 회사'}${a.role ? ` ${a.role}` : ''} 공고에 맞춰 고치려고 해요. 새로 써 주는 일이 아니라, 지원자가 쓴 이력서 줄을 살린 채 이 공고에 맞게 고칠 줄만 고르는 일이에요.

[지원자의 표준 이력서]
${a.text}

${a.traits ? `[회사가 찾는 모습]\n${a.traits}\n\n` : ''}${a.postingText ? `[공고]\n${untrusted('posting', a.postingText, 6000)}\n\n` : ''}[지원자의 경험 카드]
${cards || '(없음)'}

할 일:
1. targets: 공고(하는 일, 자격요건, 우대사항)와 회사가 찾는 모습에서 이력서에 먼저 보여야 할 것을 4~8개 골라, 이력서 줄에 드러나는지 보세요.
   - 드러나면 shown과 그 줄을 myQuote에 그대로 복사, 흐리면 weak, 없으면 missing.
   - weak나 missing이면 경험 카드 중 이것을 보여 줄 수 있는 카드를 card에, 그 카드에서 꺼내 쓸 면을 angle에 쓰세요. 카드에 적힌 일만 쓰고, 맞는 카드가 없으면 둘 다 빈 문자열.
   - 학력, 전공, 경력 연수, 자격증처럼 이력서 줄을 고쳐서 바꿀 수 없는 요건은 고르지 마세요.
2. edits: 효과가 큰 고칠 곳 2~5개.
   - 바꾸는 고침은 original에 이력서 줄을 그대로 복사하고, revised에 바꾼 줄을. 새 줄을 넣으면 original은 빈 문자열, after에 바로 앞에 올 이력서 줄을 그대로.
   - 한 고침은 이력서 한 줄이에요. 자소서 문장처럼 풀어 쓰지 말고 이런 모양으로 쓰세요.
     - "~함", "~했습니다"가 아니라 명사로 끝내기(정의, 지원, 기여, 개선, 관리).
     - 두 일을 이을 때는 "및", 어림한 수는 "약 23,492건", 바뀐 수는 "약 12% → 82.3%로 개선", 조건이나 기간은 괄호로 보태기.
     - 예: "이탈 선행 기준 2개 정의(3일 이상 미결제, 전주 동요일 대비 매출 30% 이상 하락) 및 위험 가맹점 관리", "업셀링 제안 성공률 약 12% → 82.3%로 개선(3개월, 80건 이상 성사)". 예시의 숫자를 가져다 쓰지 말고 지원자 자료의 숫자만 쓰세요.
   - 같은 일을 공고가 다른 말로 부르면 공고의 말로 바꿔 불러도 돼요. 하지 않은 일을 공고 말에 맞춰 부풀리지는 마세요.
   - 숫자가 있는 줄은 숫자를 그대로 두고, 공고와 이어지는 결과가 앞에 오게 고치세요.
   - 회사 이름을 이력서 줄에 넣지 마세요.
   - why는 왜 이 공고에 더 맞는지 한 문장, 해요체로 짧게.

가장 중요한 규칙: 지원자의 이력서와 경험 카드에 없는 경험, 숫자, 기간, 인원, 성과, 수상, 자격, 회사명을 만들지 마세요.
말투 규칙: why, label, angle은 사람이 말하듯 쉬운 해요체로. 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "역량을 어필" 같은 딱딱한 말을 쓰지 마세요. 이모지 금지.

${DOC_TONE_RULE}`;
}
