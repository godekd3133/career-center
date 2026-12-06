/**
 * 회사 색으로 포트폴리오 칠하기. 서버가 찾은 회사 색 하나(#rrggbb)에서 화면에 쓸 색 몇 개를 만든다.
 * - brand: 회사 색 그대로 (띠, 숫자 카드 테두리, 굵은 줄)
 * - text: 흰 바탕 위 글자로 읽히게 4.5:1이 될 때까지 어둡게 한 색 (노랑 같은 밝은 회사 색 대비)
 * - soft: 회사 색을 흰색에 옅게 섞은 바탕
 * - onBrand: 회사 색 바탕 위 글자색 (흰색이나 진한 남색)
 */

export interface BrandColor {
  color: string;
  /** 어디서 찾았는지: 홈페이지 theme-color, 로고 그림, 사용자가 고름 */
  source: 'homepage' | 'logo' | 'user';
}

export interface BrandPalette {
  brand: string;
  text: string;
  soft: string;
  onBrand: string;
}

export function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

export const toHex = (rgb: [number, number, number]) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

function luminance([r, g, b]: [number, number, number]): number {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const WHITE: [number, number, number] = [255, 255, 255];
const NAVY: [number, number, number] = [29, 27, 44];
const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [0, 1, 2].map((i) => a[i] * (1 - t) + b[i] * t) as [number, number, number];

/** 회사 색이 너무 옅거나 회색이어서 포인트색으로 쓰기 어려운지 (흰색, 검정, 회색 아이콘) */
export function usableBrand(hex: string): boolean {
  const rgb = parseHex(hex);
  if (!rgb) return false;
  const max = Math.max(...rgb);
  const min = Math.min(...rgb);
  const sat = max === 0 ? 0 : (max - min) / max;
  return sat >= 0.25 && max >= 60;
}

export function brandPalette(hex: string): BrandPalette | null {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  let text = rgb;
  for (let i = 0; i < 20 && contrast(text, WHITE) < 4.5; i++) text = mix(text, [0, 0, 0], 0.08);
  return {
    brand: toHex(rgb),
    text: toHex(text),
    soft: toHex(mix(rgb, WHITE, 0.9)),
    onBrand: contrast(rgb, WHITE) >= 3 ? '#ffffff' : toHex(NAVY),
  };
}
