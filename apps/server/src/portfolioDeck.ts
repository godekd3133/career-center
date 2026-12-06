import { z } from 'zod';
import type { PortfolioDeck, PortfolioDraft } from '@cc/core';
import { unsupportedClaims } from './postprocess.ts';
import { untrusted } from './untrusted.ts';

/**
 * 맞춤 포트폴리오의 회사 컨셉 덱.
 * 마스터를 바탕으로 다시 짠 내용(PortfolioDraft)을 받아, 회사마다 다른 컨셉으로 장 구성과 배치까지 AI가 새로 짠다.
 * 지원자가 손으로 만든 신성통상 포트폴리오는 의류 회사라서 장 머리를 옷 안쪽 라벨로, 쪽 번호를 행택으로, 바닥 줄을 케어 라벨로 만들었다.
 *
 * 1. 컨셉: 회사의 디자인 코드와 장 구성(몇 장, 장마다 어떤 내용과 배치)과 공통 CSS
 * 2. 장: 장마다 HTML을 따로 그린다 (동시에)
 * 3. 거르기: 스크립트, 바깥 요청이 될 수 있는 것을 지우고, 자료에 없는 숫자가 든 장은 한 번 다시 그린다. 그래도 남으면 덱을 쓰지 않는다 (앱의 기본 모양으로)
 */

/** 앱이 보내는 지원자 사실 (이름, 연락처, 학력, 자격, 경력 연표) */
export const DeckFacts = z.object({
  name: z.string().max(60),
  role: z.string().max(120).default(''),
  contacts: z.array(z.string().max(120)).max(4).default([]),
  education: z.array(z.string().max(160)).max(6).default([]),
  certs: z.array(z.string().max(120)).max(20).default([]),
  timeline: z.array(z.object({ id: z.string().max(80).default(''), period: z.string().max(60), org: z.string().max(120), role: z.string().max(120).default(''), title: z.string().max(200).default('') })).max(40).default([]),
  hasPhoto: z.boolean().default(false),
});
export type DeckFacts = z.infer<typeof DeckFacts>;

export const DeckPlan = z.object({
  motif: z.string().describe('이 회사에서 가져온 컨셉 한 줄 (예: "모바일 상품권 카드와 바코드, 선물함")'),
  css: z.string().describe('모든 장이 같이 쓰는 CSS. 선택자는 .deck으로 시작. 장 하나는 .page (1123px x 794px)'),
  pages: z
    .array(
      z.object({
        title: z.string().describe('장 이름 (예: "표지", "지원동기", "쿠팡이츠 협력사 관리")'),
        blocks: z.array(z.string()).describe('이 장에 넣을 자료 열쇠들 (예: "cover", "case:2", "org:쿠팡(쿠팡이츠)")'),
        layout: z.string().describe('이 장의 배치를 구체적으로 2~4문장 (어디에 무엇을 어떤 모양으로)'),
      }),
    )
    .describe('장 구성. 6~12장'),
});
export type DeckPlan = z.infer<typeof DeckPlan>;

export const DeckPage = z.object({ html: z.string().describe('<section class="page">로 시작하는 이 장 하나의 HTML') });

export interface DeckArgs {
  company: string;
  role: string;
  postingText: string;
  research: string;
  brand: string;
  draft: PortfolioDraft;
  facts: DeckFacts;
  feedback?: string;
  previous?: Pick<PortfolioDeck, 'motif' | 'css'>;
}

const two = (n: number) => String(n).padStart(2, '0');

/** 자료 묶음: 열쇠마다 장에 넣을 글. AI는 이 글만 쓴다 */
export function deckBlocks(a: DeckArgs): Map<string, string> {
  const d = a.draft;
  const f = a.facts;
  const blocks = new Map<string, string>();
  blocks.set(
    'cover',
    [`이름: ${f.name}`, `지원: ${a.company} ${a.role}`.trim(), d.claim && `표지 꾸밈말: ${d.claim} ${a.role || f.role} 지원자, ${f.name}입니다`, f.contacts.length ? `연락처: ${f.contacts.join(', ')}` : '', f.hasPhoto ? '사진 있음: <img data-slot="photo">' : '', '회사 로고: <img data-slot="logo">'].filter(Boolean).join('\n'),
  );
  if (d.keyNumbers.length) blocks.set('keyNumbers', d.keyNumbers.map((k) => `${k.value} | ${k.label}`).join('\n'));
  blocks.set(
    'profile',
    [f.education.length ? `학력: ${f.education.join(' / ')}` : '', f.certs.length ? `자격: ${f.certs.join(' / ')}` : '', f.timeline.length ? `경력과 활동 연표:\n${f.timeline.map((t) => `- ${t.period} | ${t.org}${t.role ? ` | ${t.role}` : ''}${t.title ? ` | ${t.title}` : ''}`).join('\n')}` : ''].filter(Boolean).join('\n'),
  );
  const w = d.motive.why;
  if (d.headlines.motive || w?.company || w?.role || w?.me || d.motive.facts.length)
    blocks.set(
      'motive',
      [
        d.headlines.motive && `머리 문장: ${d.headlines.motive}`,
        d.motive.facts.length ? `회사 숫자:\n${d.motive.facts.map((x) => `- ${x.value} | ${x.label} | 출처 ${x.source}`).join('\n')}` : '',
        w?.company && `왜 ${a.company}인가: ${w.company}`,
        w?.role && `왜 ${a.role || '이 직무'}인가: ${w.role}`,
        w?.me && `왜 ${f.name}인가: ${w.me}`,
      ]
        .filter(Boolean)
        .join('\n'),
    );
  for (const p of d.profile) {
    const lines = [p.intro && `소개: ${p.intro}`, p.duties.length ? `한 일: ${p.duties.join(', ')}` : '', p.work.length ? `업무 흐름: ${p.work.map((x) => `${x.name}(${x.text})`).join(', ')}` : ''].filter(Boolean);
    const t = f.timeline.find((x) => x.org.trim() === p.org.trim());
    if (t) lines.unshift(`기간과 직함: ${t.period}${t.role ? ` | ${t.role}` : ''}`);
    blocks.set(`org:${p.org}`, lines.join('\n'));
  }
  d.cases.forEach((c, i) => {
    const pic =
      c.visual === 'beforeAfter'
        ? `전후: ${c.before.kicker} ${c.before.value} (${c.before.label}) → ${c.after.kicker} ${c.after.value} (${c.after.label})`
        : c.visual === 'numbers'
          ? `큰 숫자: ${c.numbers.map((n) => `${n.value} ${n.label}`).join(', ')}`
          : `${c.visual === 'steps' ? '단계' : '항목'}: ${c.steps.join(' > ')}`;
    const org = f.timeline.find((t) => t.id && t.id === c.cardId)?.org;
    blocks.set(
      `case:${i + 1}`,
      [
        `제목: ${c.title}`,
        org ? `회사: ${org}` : '',
        pic,
        ...c.rows.map((r) => `${r.label ? `[${r.label}] ` : '[꼬리표 없음] '}${r.text}`),
        c.table.head.length ? `표: ${[c.table.head, ...c.table.rows].map((r) => r.join(' | ')).join(' / ')}` : '',
        c.examples.length ? `실제 사례: ${c.examples.join(' / ')}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    );
  });
  blocks.set('closing', `감사합니다\n${f.name}${f.contacts.length ? `\n${f.contacts.join(', ')}` : ''}`);
  return blocks;
}

const blocksText = (blocks: Map<string, string>) => [...blocks].map(([k, v]) => `[${k}]\n${v}`).join('\n\n');

export function deckPlanPrompt(a: DeckArgs, caseOrgs: string[]): string {
  const co = a.company || '지원하는 회사';
  return `${co}${a.role ? ` ${a.role}` : ''}에 내는 포트폴리오를 ${co}에 맞춘 컨셉 디자인으로 기획해 주세요. 내용은 아래 자료 묶음에 다 있어요. 장 구성과 배치, 디자인을 이 회사만의 것으로 새로 짜는 일이에요.

컨셉 예: 지원자가 의류 회사(신성통상)에 낸 포트폴리오는 장 머리를 옷 안쪽 직조 라벨로, 쪽 번호를 행택으로, 바닥 줄을 케어 라벨로, 표지 사진 카드를 행택으로 만들었어요.
모바일 상품권 회사면 표지를 선물 받은 모바일 상품권 화면으로, 사례를 상품권 카드와 바코드로, 목차를 선물함 목록으로. 여행사면 표지를 탑승권으로, 경력을 여정과 경유지로, 사례를 수하물 꼬리표로. 배달 앱이면 주문 내역과 영수증, 결제 앱이면 결제 화면과 영수증처럼 회사가 파는 것과 서비스 화면에서 모양과 구성을 가져오세요.
다른 회사와 같은 틀(크림 바탕, 왼쪽 번호 띠, 세 칸 카드)을 되풀이하지 말고, 장 구성과 배치부터 이 회사 컨셉에서 나오게 하세요.

[회사]
${co}${a.brand ? ` (로고와 홈페이지에서 찾은 색 ${a.brand})` : ''}${a.draft.design?.brand ? ` (회사 색 ${a.draft.design.brand}${a.draft.design.accent ? `, ${a.draft.design.accent}` : ''})` : ''}

[회사 자료]
${a.research ? untrusted('company_facts', a.research, 3000) : '(없음)'}

[공고]
${a.postingText ? untrusted('posting', a.postingText, 2500) : '(없음)'}

[자료 묶음]
${blocksText(deckBlocks(a))}

[사례가 나온 회사]
${caseOrgs.join(', ') || '(없음)'}
${
  a.previous
    ? `
[지금 컨셉]
${a.previous.motif}
[지금 CSS]
${a.previous.css.slice(0, 6000)}

[지원자 피드백]
${a.feedback ?? ''}
피드백이 디자인(컨셉, 모양, 색, 배치)을 말하면 그대로 바꾸고, 말하지 않으면 지금 컨셉과 CSS를 거의 그대로 두고 장 구성만 내용에 맞추세요.
`
    : ''
}
정할 것:
1. motif: 이 회사에서 가져온 컨셉 한 줄.
2. pages: 6~12장. 표지와 마무리는 꼭 넣고, 자료 묶음의 열쇠는 하나도 빠짐없이 어느 장엔가 넣으세요 (cover, profile, motive, org:회사, case:번호, closing, keyNumbers가 있으면 그것도). 한 장에 사례는 3개까지. 장 순서와 묶음은 이 회사 컨셉에 맞게 정하세요. layout에는 그 장의 배치를 구체적으로 쓰세요.
3. css: 모든 장이 같이 쓸 CSS. 장 하나는 .page이고 크기는 1123px x 794px로 정해져 있어요 (바꾸지 마세요). 선택자는 모두 .deck으로 시작하세요 (예: .deck .page, .deck .ticket). 쓸 class 이름을 정해 두고 장마다 그 이름을 쓰게 돼요. 글꼴은 font-family: 'Pretendard', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif. 본문 글자는 13px 이상, 장 이름 22px 이상.
   쓰면 안 되는 것: @로 시작하는 규칙, url(), 바깥 글꼴, position fixed. 그림은 linear-gradient, radial-gradient, repeating-linear-gradient, border, box-shadow, clip-path, 인라인 svg로.`;
}

export function deckPagePrompt(a: DeckArgs, plan: DeckPlan, page: DeckPlan['pages'][number], no: number, blocks: Map<string, string>, retryNote = ''): string {
  const co = a.company || '지원하는 회사';
  const mine = page.blocks.map((k) => (blocks.has(k) ? `[${k}]\n${blocks.get(k)}` : '')).filter(Boolean).join('\n\n');
  return `${co} 맞춤 포트폴리오의 ${no}번째 장 "${page.title}"의 HTML을 써 주세요. 전체 ${plan.pages.length}장이에요.

[컨셉]
${plan.motif}

[공통 CSS] (이미 들어가 있어요. 여기 class를 쓰세요)
${plan.css.slice(0, 9000)}

[장 구성]
${plan.pages.map((p, i) => `${two(i + 1)} ${p.title}`).join('\n')}

[이 장의 배치]
${page.layout}

[이 장에 넣을 자료]
${mine || '(없음)'}
${retryNote}
규칙:
- <section class="page">...</section> 하나만 쓰세요. 크기는 1123px x 794px이고 넘치는 글은 잘려요. 글이 넘치지 않게 배치와 글자 크기를 맞추세요 (본문 13px 이상).
- 글은 [이 장에 넣을 자료]에 있는 글만 쓰세요. 문장을 짧게 줄이거나 나누는 건 괜찮지만, 자료에 없는 숫자, 회사 이름, 성과, 사실을 쓰지 마세요. 장 이름, "지원동기", "경력" 같은 짧은 제목과 장 번호는 써도 돼요.
- [꼬리표] 줄은 꼬리표를 붙여 보여 주고, [꼬리표 없음] 줄은 꼬리표 없이 쓰세요.
- 사진과 로고는 자료에 적힌 <img data-slot="photo">, <img data-slot="logo">를 그대로 쓰고 다른 img는 쓰지 마세요. 크기는 style로.
- 이 장에서만 쓰는 모양은 style 속성으로 써도 돼요. <style>, <script>, 링크, 폼, url()은 쓰지 마세요. 숫자 그래프나 바코드는 div나 인라인 svg로 그리세요.`;
}

const MAX_CSS = 20000;
const MAX_PAGE = 24000;
const BANNED_CSS = /url\s*\(|@|expression\s*\(|javascript:|behavior\s*:|-moz-binding|<|\\|position\s*:\s*fixed|image-set/i;

/** 공통 CSS: .deck 안 규칙만, 바깥 요청이 될 수 있는 것은 버린다 */
export function cleanDeckCss(css: string): string {
  const src = (css ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
  const out: string[] = [];
  for (const m of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim();
    const body = m[2].trim();
    if (!selector || !body || BANNED_CSS.test(selector) || BANNED_CSS.test(body)) continue;
    if (!selector.split(',').every((x) => x.trim().startsWith('.deck'))) continue;
    out.push(`${selector} { ${body} }`);
  }
  return out.join('\n').slice(0, MAX_CSS);
}

const DROP_TAGS = ['script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'form', 'input', 'button', 'textarea', 'select', 'foreignObject', 'video', 'audio', 'source', 'template', 'noscript'];

/** 장 HTML: 위험한 태그와 속성을 지우고, img는 사진과 로고 자리만 남긴다 */
export function cleanDeckHtml(html: string): string {
  let h = (html ?? '').slice(0, MAX_PAGE * 2).replace(/<!--[\s\S]*?-->/g, '');
  for (const t of DROP_TAGS) h = h.replace(new RegExp(`<${t}\\b[\\s\\S]*?(</${t}\\s*>|/>|$)`, 'gi'), '');
  // on으로 시작하는 속성, 주소 속성, srcset
  h = h.replace(/\s(on[a-z]+|href|xlink:href|src|srcset|action|formaction|background|poster|ping)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // style 속성 안 url()과 바깥 요청
  h = h.replace(/style\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, _q, a, b) => (/url\s*\(|expression|javascript:|image-set|@import|position\s*:\s*fixed/i.test(a ?? b ?? '') ? '' : m));
  // img는 사진과 로고 자리만
  h = h.replace(/<img\b[^>]*>/gi, (tag) => {
    const slot = /data-slot\s*=\s*["']?(photo|logo)/i.exec(tag)?.[1];
    if (!slot) return '';
    const style = /style\s*=\s*("[^"]*"|'[^']*')/i.exec(tag)?.[1] ?? '""';
    const cls = /class\s*=\s*("[^"]*"|'[^']*')/i.exec(tag)?.[1];
    return `<img data-slot="${slot.toLowerCase()}" alt="" style=${style}${cls ? ` class=${cls}` : ''}>`;
  });
  h = h.trim();
  if (!/^<section\b[^>]*class\s*=\s*["'][^"']*\bpage\b/i.test(h)) h = `<section class="page">${h}</section>`;
  return h.slice(0, MAX_PAGE);
}

/** 장에 보이는 글 (사실 검사용) */
export function htmlText(html: string): string {
  return html
    .replace(/<svg[\s\S]*?<\/svg>/gi, (m) => ` ${m.replace(/<[^>]+>/g, ' ')} `)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

/** 장 글에 자료에 없는 숫자가 있으면 그 숫자들 (장 번호 같은 두 자리 이하 숫자는 넘긴다) */
export function pageClaims(html: string, source: string, pages: number): string[] {
  const text = htmlText(html).replace(/(^|\s)0?\d{1,2}(?=\s|$|[./])/g, ' ');
  return unsupportedClaims(text, `${source}\n${Array.from({ length: pages + 1 }, (_, i) => `${i} ${two(i)}`).join(' ')}`);
}

/** 사실 검사에 쓰는 자료 전체 */
export function deckSource(a: DeckArgs): string {
  return [blocksText(deckBlocks(a)), a.research, a.postingText, a.company, a.role].join('\n');
}

const MAX_PAGES = 14;

/**
 * 컨셉을 잡고 장을 동시에 그린다. 장 하나라도 자료에 없는 숫자가 다시 그려도 남으면 덱을 버린다 (앱은 기본 모양으로 보여 준다)
 */
export async function buildDeck(a: DeckArgs, run: <T>(prompt: string, schema: z.ZodType<T>) => Promise<T>): Promise<PortfolioDeck | undefined> {
  const blocks = deckBlocks(a);
  const orgs = [...new Set(a.draft.cases.map((c) => a.facts.timeline.find((t) => t.id === c.cardId)?.org).filter((x): x is string => !!x))];
  const plan = await run(deckPlanPrompt(a, orgs), DeckPlan);
  const css = cleanDeckCss(plan.css);
  if (!css || !plan.pages.length) return undefined;
  // 자료 열쇠가 빠졌으면 마무리 앞에 한 장 더 둔다
  const used = new Set(plan.pages.flatMap((p) => p.blocks));
  const missing = [...blocks.keys()].filter((k) => !used.has(k));
  const pages = plan.pages.slice(0, MAX_PAGES);
  if (missing.length) {
    const at = Math.max(0, pages.findIndex((p) => p.blocks.includes('closing')));
    pages.splice(at || pages.length, 0, { title: '이어서', blocks: missing, layout: '앞 장들과 같은 모양으로 남은 자료를 담는다' });
  }
  const full = { ...plan, css, pages };
  const source = deckSource(a);
  const html = await Promise.all(
    pages.map(async (page, i) => {
      const first = cleanDeckHtml((await run(deckPagePrompt(a, full, page, i + 1, blocks), DeckPage)).html);
      const bad = pageClaims(first, source, pages.length);
      if (!bad.length) return first;
      const note = `\n[고칠 것]\n앞서 그린 장에 자료에 없는 숫자(${bad.join(', ')})가 있었어요. 자료에 있는 숫자만 쓰세요.\n`;
      const again = cleanDeckHtml((await run(deckPagePrompt(a, full, page, i + 1, blocks, note), DeckPage)).html);
      if (pageClaims(again, source, pages.length).length) throw new Error(`deck page ${i + 1} has unsupported numbers`);
      return again;
    }),
  );
  return { motif: plan.motif.trim().slice(0, 120), css, pages: html };
}
