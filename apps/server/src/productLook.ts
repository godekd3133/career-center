import sharp from 'sharp';
import { z } from 'zod';
import type { PortfolioConcept } from '@cc/core';
import { safeFetch } from './safeFetch.ts';

/**
 * 맞춤 포트폴리오 1-2단계: 주력 상품 벤치마크.
 * 회사 분석(portfolioConcept.ts)이 찾은 상품 사이트와 앱 스토어 쪽을 직접 열어, 색과 실제 화면 그림을 모은다.
 * 그림은 AI가 보고(ProductLook) 디자인 코드(색, 모양, 화면 구성, 이 상품만의 요소)를 뽑고, 덱은 그걸 벤치마크해서 그린다.
 * 못 가져오면 그림 없이 넘어간다 (회사 분석만으로 그린다).
 */

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const MAX_PICS = 4;

export interface PageLook {
  url: string;
  title: string;
  colors: string[];
  pictures: string[];
}

const GRAYISH = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max - min < 24;
};

const full = (hex: string) => (hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex).toLowerCase();

/** HTML에서 색과 그림 주소를 뽑는다. 색은 theme-color 먼저, 그다음 많이 쓰인 회색 아닌 색 */
export function lookOfHtml(html: string, base: string): PageLook {
  const title = (/<title[^>]*>([^<]{1,120})/i.exec(html)?.[1] ?? '').trim();
  const count = new Map<string, number>();
  const theme = /<meta[^>]+name=["']theme-color["'][^>]+content=["'](#[0-9a-f]{3,6})["']/i.exec(html)?.[1];
  for (const m of html.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    const hex = full(`#${m[1]}`);
    if (GRAYISH(hex)) continue;
    count.set(hex, (count.get(hex) ?? 0) + 1);
  }
  const colors = [...new Set([...(theme ? [full(theme)] : []), ...[...count].sort((a, b) => b[1] - a[1]).map(([c]) => c)])].slice(0, 6);
  const abs = (u: string) => {
    try {
      return new URL(u.replace(/&amp;/g, '&'), base).href;
    } catch {
      return '';
    }
  };
  const og = [...html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']/gi)].map((m) => abs(m[1]));
  // 앱 스토어 화면 그림 (구글 플레이, 앱스토어)
  const store = [...html.matchAll(/https:\/\/(?:play-lh\.googleusercontent\.com\/[A-Za-z0-9_\-]+|is\d-ssl\.mzstatic\.com\/image\/thumb\/[^"'\s)]+?\.(?:png|jpg|webp)\/[^"'\s)]+)/g)].map((m) => m[0]);
  const imgs = [...html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map((m) => abs(m[1])).filter((u) => /\.(png|jpe?g|webp)(\?|$)/i.test(u) && !/(icon|logo|favicon|sprite|blank|pixel)/i.test(u));
  const pictures = [...new Set([...store.slice(0, 6), ...og, ...imgs.filter((u) => /(main|hero|visual|app|screen|service|product|mockup)/i.test(u)), ...imgs])].filter((u) => u.startsWith('https://')).slice(0, 8);
  return { url: base, title, colors, pictures };
}

async function fetchPage(url: string): Promise<PageLook | null> {
  try {
    const res = await safeFetch(url, { accept: 'text/html', maxBytes: 3_000_000, userAgent: UA, timeoutMs: 8000 });
    if (res.status < 200 || res.status >= 300 || !/html/i.test(res.type)) return null;
    return lookOfHtml(res.body.toString('utf8'), res.finalUrl || url);
  } catch {
    return null;
  }
}

async function fetchPicture(url: string): Promise<{ data: Buffer; mediaType: string } | null> {
  try {
    const res = await safeFetch(url, { accept: 'image/*', maxBytes: 4_000_000, userAgent: UA, timeoutMs: 8000 });
    if (res.status < 200 || res.status >= 300) return null;
    const img = sharp(res.body, { animated: false });
    const meta = await img.metadata();
    // 아이콘처럼 작은 그림은 화면을 알 수 없어 뺀다
    if (!meta.width || !meta.height || Math.max(meta.width, meta.height) < 300) return null;
    const data = await img.resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
    return { data, mediaType: 'image/jpeg' };
  } catch {
    return null;
  }
}

/** 상품 사이트, 앱 스토어 쪽 주소. 회사 분석이 준 주소 먼저, 출처 중 앱 스토어 쪽도 */
export function lookUrls(c: PortfolioConcept): string[] {
  const fromProducts = c.products.flatMap((p) => [p.app ?? '', p.site ?? '']);
  const stores = c.sources.filter((u) => /play\.google\.com\/store\/apps|apps\.apple\.com/.test(u));
  return [...new Set([...fromProducts, ...stores].filter((u) => /^https:\/\//.test(u)))].slice(0, 4);
}

/** 상품 쪽을 열어 색과 그림을 모은다 (12초 안에) */
export async function gatherLook(c: PortfolioConcept): Promise<{ pages: PageLook[]; images: { data: Buffer; mediaType: string }[] }> {
  const urls = lookUrls(c);
  if (!urls.length) return { pages: [], images: [] };
  const pages = (await Promise.all(urls.map(fetchPage))).filter((p): p is PageLook => !!p);
  const candidates = [...new Set(pages.flatMap((p) => p.pictures))].slice(0, 10);
  const images: { data: Buffer; mediaType: string }[] = [];
  for (const batch of [candidates.slice(0, 5), candidates.slice(5)]) {
    if (images.length >= MAX_PICS) break;
    for (const img of await Promise.all(batch.map(fetchPicture))) if (img && images.length < MAX_PICS) images.push(img);
  }
  return { pages, images };
}

export const ProductLook = z.object({
  colors: z.array(z.string()).describe('그림과 사이트에서 실제로 보이는 색 3~5개 (#rrggbb). 주색, 보조색, 바탕색, 강조색 순'),
  shapes: z.string().describe('모서리 둥글기, 카드, 버튼, 아이콘, 선 같은 모양 2~3문장'),
  screen: z.string().describe('화면 구성: 위에서 아래로 무엇이 어떤 모양으로 놓이는지 2~3문장'),
  type: z.string().describe('글자 느낌: 굵기, 큰 숫자 모양, 제목과 본문 크기 차이'),
  signature: z.array(z.string()).describe('이 상품만의 알아볼 수 있는 요소 3~5개 (예: 잔액을 크게 보여 주는 카드, 결제 바코드 화면)'),
  objects: z
    .array(z.object({ name: z.string(), parts: z.string() }))
    .describe('포트폴리오 장에 옮겨 그릴 이 상품의 화면이나 물건 3~4개와 생김새 (부분마다 위치, 색, 글자 자리)'),
  seen: z.boolean().describe('그림에서 실제 상품 화면을 봤으면 true, 상품과 상관없는 그림뿐이면 false'),
});

export function lookPrompt(c: PortfolioConcept, pages: PageLook[], company: string): string {
  return `${company}의 주력 상품을 벤치마크해서 포트폴리오 디자인을 만들려고 해요. 함께 보낸 그림은 이 상품의 사이트와 앱 스토어에서 가져온 실제 화면이에요.
그림과 사이트 색을 보고 이 상품의 디자인 코드를 뽑아 주세요. 그림에 보이는 것만 쓰고, 보이지 않는 건 짐작하지 마세요.

[주력 상품]
${c.products.map((p) => `- ${p.name}: ${p.what}${p.looks ? ` (${p.looks})` : ''}`).join('\n')}

[연 사이트]
${pages.map((p) => `- ${p.url}${p.title ? ` "${p.title}"` : ''} | 많이 쓴 색 ${p.colors.join(', ') || '(없음)'}`).join('\n') || '(없음)'}

정할 것:
- colors: 실제 화면의 색. 사이트 색과 그림 색이 다르면 그림을 따르세요.
- signature: 이 상품을 써 본 사람이 바로 알아볼 요소.
- objects: 포트폴리오 장으로 옮길 화면이나 물건. 그림의 실제 구성을 따라 부분마다 위치, 색, 글자 자리를 적으세요 (예: 위쪽 흰 바탕에 남은 식대를 큰 숫자로, 아래 둥근 초록 결제 버튼).`;
}

const hexes = (xs: unknown[]) => xs.map((x) => (typeof x === 'string' ? x.trim().toLowerCase() : '')).filter((x) => /^#[0-9a-f]{6}$/.test(x));

/** 벤치마크 결과를 회사 분석에 합친다. 실제 화면을 봤을 때만 물건과 색을 바꾼다 */
export function withLook(c: PortfolioConcept, look: z.infer<typeof ProductLook>, pages: PageLook[]): PortfolioConcept {
  if (!look.seen) return { ...c, colors: c.colors.length ? c.colors : hexes(pages.flatMap((p) => p.colors)).slice(0, 4) };
  const cut = (s: string, n: number) => s.trim().slice(0, n);
  return {
    ...c,
    colors: hexes(look.colors).slice(0, 5).length ? hexes(look.colors).slice(0, 5) : c.colors,
    objects: look.objects.filter((o) => o.name.trim()).slice(0, 4).map((o) => ({ name: cut(o.name, 60), parts: cut(o.parts, 400) })),
    look: {
      shapes: cut(look.shapes, 400),
      screen: cut(look.screen, 400),
      type: cut(look.type, 300),
      signature: look.signature.map((s) => cut(s, 120)).filter(Boolean).slice(0, 5),
      from: pages.map((p) => p.url).slice(0, 4),
    },
  };
}
