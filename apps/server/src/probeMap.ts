import { letterSentences, numberConflict, PROBE_KINDS, type Probe, type ProbeKind, type ProbeMapAi, type ProbeSource } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';
import { untrusted } from './untrusted.ts';

/**
 * 면접관이 찌를 곳 지도의 프롬프트와 응답 다듬기.
 * 자소서 예상 꼬리질문(prompts.ts docFollowUpsPrompt)을 넓혀서, 문장마다 왜 파고드는지와 내 다른 자료와 어긋나는 곳까지 본다.
 * 규칙으로 이미 잡은 곳(core probeMap.ts ruleProbes)은 받아서 질문만 더 날카롭게 하고, 어긋남과 꼬리질문은 AI가 고른다.
 * 고친 문장은 쓰지 않는다. 나중에 Decision AI로 옮길 때 이 파일을 옮긴다.
 */

export interface ProbeMapArgs {
  company: string;
  role: string;
  postingText: string;
  requirements: string[];
  question: string;
  text: string;
  /** 같은 회사에 쓴 다른 자소서 (다른 문장과 어긋나는지 볼 때) */
  otherLetters: string[];
  cards: { title: string; detail: string }[];
  resume: string;
  /** 규칙으로 이미 잡은 곳 */
  rules: { quote: string; kind: ProbeKind }[];
}

const KIND_GUIDE = `- number: 성과 숫자인데 어떻게 쟀는지 없거나, "크게", "많은"처럼 양이 흐린 곳
- mismatch: 같은 것을 센 숫자(팔로워 수, 쿠폰 쓴 횟수, 기간 개월 수 등)가 다른 자소서, 표준 이력서, 경험 카드에 다른 숫자로 적힌 곳. 숫자가 다를 때만 써요
- bigWord: "주도했다", "혁신", "리더십", "성공적으로"처럼 큰 말을 쓰고 뒷받침이 없는 곳
- we: "우리가 했다", "팀이 했다"처럼 내 몫이 흐린 곳
- thin: 공고 자격요건과 이어지는 말인데 언제 어디서 무엇을 했는지가 얇은 곳`;

export function probeMapPrompt(a: ProbeMapArgs): string {
  const cards = a.cards.map((c) => `- ${c.title}: ${c.detail}`).join('\n');
  const rules = a.rules.map((r) => `- [${r.kind}] ${r.quote}`).join('\n');
  const others = a.otherLetters.filter(Boolean).map((t, i) => `(${i + 1}) ${t.slice(0, 2500)}`).join('\n\n');
  return `${a.company || '지원하는 회사'}${a.role ? ` ${a.role}` : ''} 면접관이 지원자의 자소서를 읽으며 면접에서 파고들 문장을 표시하려고 해요.

${a.question ? `[문항] ${a.question}\n\n` : ''}[이번에 볼 자소서]
${a.text}

${others ? `[같은 회사에 낸 다른 자소서]\n${others}\n\n` : ''}${a.resume ? `[지원자의 표준 이력서]\n${a.resume.slice(0, 6000)}\n\n` : ''}[지원자의 경험 카드]
${cards || '(없음)'}

${a.requirements.length ? `[공고 자격요건과 기술]\n${a.requirements.map((r) => `- ${r}`).join('\n')}\n\n` : ''}${a.postingText ? `[공고]\n${untrusted('posting', a.postingText, 5000)}\n\n` : ''}${rules ? `[이미 표시한 곳]\n${rules}\n\n` : ''}할 일: 이번에 볼 자소서에서 면접관이 정말 파고들 곳만 고르세요. 많아야 10개예요. 잘 쓴 글이면 1~2개만, 파고들 곳이 없으면 빈 배열이어도 괜찮아요. 개수를 채우려고 고르지 마세요.
- quote에는 자소서의 문장을 한 글자도 바꾸지 말고 그대로 복사하세요.
- kind는 아래 중 하나예요.
${KIND_GUIDE}
- mismatch는 다른 자료에 같은 것을 센 숫자가 다르게 적혀 있을 때만 쓰세요(예: 자소서 "쿠폰 120번", 경험 카드 "쿠폰 87번"). reason에는 어느 자료에 어떤 숫자로 적혀 있는지 쓰세요.
- 이런 것은 mismatch가 아니에요: 자료에 없는 말을 더 쓴 것, 자료보다 표현이 큰 것("가장", "혁신적으로"는 bigWord), 맡은 몫이 흐린 것(we), 자료에 적힌 내용을 빠뜨린 것. 이때는 맞는 다른 종류로 쓰거나 짚지 마세요.
- 확신이 없으면 짚지 마세요. 틀린 지적 하나가 지원자에게는 열 개 맞는 지적보다 크게 남아요.
- 이미 표시한 곳도 다시 넣어도 돼요. 그때는 그 문장에 맞춘 더 날카로운 질문을 주세요.
- mark에는 밑줄 칠 짧은 말을 문장에서 그대로 복사하세요. 문장 전체면 빈 문자열.
- reason은 면접관이 왜 여기를 파고드는지 해요체 한 문장으로.
- questions는 면접관이 실제로 물을 꼬리질문 1~2개. 이 문장의 구체적인 말을 짚어서, 실제 면접에서 들을 법한 말투로.

가장 중요한 규칙:
- 고친 문장이나 모범 답을 쓰지 마세요. 질문과 이유만 써요.
- 지원자 자료에 없는 경험, 숫자, 기간, 성과를 질문에 넣지 마세요.
- 좋은 문장을 억지로 고르지 마세요. 이미 숫자, 기간, 내 몫이 분명한 문장은 짚지 않아요.
말투 규칙: 쉬운 해요체. 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거", "추정" 같은 말을 쓰지 마세요. 이모지 금지.`;
}

/** 화면에 띄우지 않는 말 (내부 판단 꼬리표, 딱딱한 라벨) */
const BANNED = /추정|근거|증거|확인 못|모르겠|·/;
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/**
 * - quote는 자소서 문장이어야 한다 (글에 없으면 버린다). 화면이 문장 단위로 밑줄을 치므로 그 문장 전체로 바꾼다
 * - mark는 문장 안에 있을 때만
 * - 지원자 자료에 없는 숫자가 든 질문은 버리고, 질문이 남지 않으면 그 곳을 버린다
 * - 고친 문장처럼 보이는 것(질문이 아닌 것)은 버린다
 * - 어긋남(mismatch)은 같은 것을 센 숫자가 경험 카드, 표준 이력서, 다른 자소서에 다르게 적혀 있을 때만 남긴다 (core numberConflict).
 *   규칙 쪽 mismatchProbe와 같은 잣대. 숫자로 확인되지 않는 어긋남(역할, 표현 크기, 빠뜨림)은 틀린 지적일 때가 많아 버린다
 * - 같은 문장 같은 종류는 한 번만, 10개까지
 */
export function cleanProbeMap(r: ProbeMapAi, a: Pick<ProbeMapArgs, 'text' | 'cards' | 'resume' | 'otherLetters'>): { probes: Probe[] } {
  const d = unescapeDeep(r);
  const sentences = letterSentences(a.text);
  const flat = (s: string) => s.replace(/[\s.,!?…~"'“”‘’]/g, '');
  const source = [a.text, a.resume, ...a.otherLetters, ...a.cards.map((c) => `${c.title} ${c.detail}`)].join('\n');
  const sources: ProbeSource[] = [
    ...a.cards.map((c) => ({ kind: 'card' as const, title: c.title, text: c.detail })),
    ...(a.resume ? [{ kind: 'resume' as const, title: '', text: a.resume }] : []),
    // 같은 회사에 쓴 다른 자소서는 자소서로 (이력서로 두면 어긋남 출처가 '표준 이력서'로 잘못 적힌다)
    ...a.otherLetters.filter(Boolean).map((t) => ({ kind: 'letter' as const, title: '', text: t })),
  ];
  const seen = new Set<string>();
  const out: Probe[] = [];
  for (const p of d.probes ?? []) {
    if (!PROBE_KINDS.includes(p.kind)) continue;
    const q = flat(p.quote);
    if (q.length < 4) continue;
    const s = sentences.find((x) => flat(x.text).includes(q) || (q.includes(flat(x.text)) && flat(x.text).length >= 8));
    if (!s) continue;
    // AI가 이미 어긋남이라고 짚은 문장이라 같은 이야기인지는 낱말 하나만 겹쳐도 본다
    const conflict = p.kind === 'mismatch' ? numberConflict(s.text, sources, 1) : null;
    if (p.kind === 'mismatch' && !conflict) continue;
    const key = `${s.text}|${p.kind}`;
    if (seen.has(key)) continue;
    const reason = p.reason.trim();
    if (!reason || BANNED.test(reason)) continue;
    const questions = p.questions
      .map((x) => x.trim())
      .filter((x) => x && /[?？]$|까요$|나요$|세요$|어요$/.test(x) && !BANNED.test(x) && !unsupportedClaims(x, source).length)
      .slice(0, 2)
      .map((x) => clip(x, 160));
    if (!questions.length) continue;
    seen.add(key);
    const mark = p.mark.trim();
    const markIn = mark && s.text.includes(mark) ? mark : '';
    out.push({ kind: p.kind, quote: s.text, mark: conflict ? conflict.mine : markIn, reason: clip(reason, 160), questions, from: 'ai' });
    if (out.length >= 10) break;
  }
  return { probes: out };
}
