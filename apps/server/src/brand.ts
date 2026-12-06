import sharp from 'sharp';
import { toHex, usableBrand, type BrandColor } from '@cc/core';
import { companyChecked, homepageFor, homepageOrigin, logoFor } from './logos.ts';
import { learnLogo } from './yio.ts';
import { safeFetch } from './safeFetch.ts';

/**
 * 회사 색 찾기 (맞춤 포트폴리오를 회사 색으로 칠한다).
 *   1) 회사 홈페이지의 <meta name="theme-color">
 *   2) 회사 로고 그림에서 가장 넓게 쓰인 진한 색 (흰색, 검정, 회색은 뺀다)
 * 못 찾으면 null이고 화면은 앱 색을 쓴다. 사용자가 화면에서 직접 고를 수도 있다.
 */

const UA = 'CareerCenterBot/0.1 (+company brand color for portfolio)';
const memo = new Map<string, { at: number; brand: BrandColor | null }>();

/** HTML의 theme-color (쓸 만한 색만) */
export function themeColorOf(html: string): string | null {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/name=["']theme-color["']/i.test(tag)) continue;
    const color = tag.match(/content=["'](#[0-9a-f]{3,6})["']/i)?.[1];
    if (color && usableBrand(color)) return color.length === 4 ? `#${[...color.slice(1)].map((c) => c + c).join('')}`.toLowerCase() : color.toLowerCase();
  }
  return null;
}

/**
 * ICO 파일에서 가장 큰 그림을 꺼낸다. 안에 PNG가 있으면 그대로, BMP면 RGBA 픽셀로 (sharp는 ICO를 못 읽는다)
 */
export function icoImage(data: Buffer): { png: Buffer } | { raw: Buffer; width: number; height: number } | null {
  if (data.length < 6 || data.readUInt16LE(0) !== 0 || data.readUInt16LE(2) !== 1) return null;
  const count = data.readUInt16LE(4);
  let best: { w: number; size: number; offset: number } | null = null;
  for (let i = 0; i < count && 6 + i * 16 + 16 <= data.length; i++) {
    const e = 6 + i * 16;
    const w = data[e] || 256;
    const size = data.readUInt32LE(e + 8);
    const offset = data.readUInt32LE(e + 12);
    if (offset + size > data.length) continue;
    if (!best || w > best.w) best = { w, size, offset };
  }
  if (!best) return null;
  const img = data.subarray(best.offset, best.offset + best.size);
  if (img.length > 8 && img.readUInt32BE(0) === 0x89504e47) return { png: img };
  if (img.length < 40) return null;
  const headerSize = img.readUInt32LE(0);
  const width = img.readInt32LE(4);
  const height = Math.abs(img.readInt32LE(8)) / 2;
  const bpp = img.readUInt16LE(14);
  if ((bpp !== 32 && bpp !== 24) || width <= 0 || height <= 0 || width > 256) return null;
  const stride = Math.ceil((width * bpp) / 32) * 4;
  const maskStride = Math.ceil(width / 32) * 4;
  const maskStart = headerSize + stride * height;
  if (img.length < maskStart) return null;
  const raw = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = headerSize + (height - 1 - y) * stride;
    const maskRow = maskStart + (height - 1 - y) * maskStride;
    for (let x = 0; x < width; x++) {
      const s = row + x * (bpp / 8);
      const d = (y * width + x) * 4;
      raw[d] = img[s + 2];
      raw[d + 1] = img[s + 1];
      raw[d + 2] = img[s];
      if (bpp === 32) raw[d + 3] = img[s + 3];
      else raw[d + 3] = maskRow + (x >> 3) < img.length && img[maskRow + (x >> 3)] & (0x80 >> (x & 7)) ? 0 : 255;
    }
  }
  return { raw, width, height };
}

function imageInput(data: Buffer) {
  const ico = icoImage(data);
  if (!ico) return sharp(data, { animated: false });
  if ('png' in ico) return sharp(ico.png);
  return sharp(ico.raw, { raw: { width: ico.width, height: ico.height, channels: 4 } });
}

/** 로고에서 가장 넓게 쓰인 진한 색. 색상(hue)을 24칸으로 나눠 가장 많은 칸의 평균 */
export async function logoColorOf(data: Buffer): Promise<string | null> {
  try {
    const { data: px, info } = await imageInput(data).ensureAlpha().resize(48, 48, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true });
    const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
    for (let i = 0; i < px.length; i += info.channels) {
      const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
      if (a < 200) continue;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max < 60 || (max - min) / max < 0.3) continue;
      const hue = max === min ? 0 : max === r ? ((g - b) / (max - min) + 6) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
      const k = Math.floor((hue / 6) * 24) % 24;
      const bin = bins.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
      bin.n++;
      bin.r += r;
      bin.g += g;
      bin.b += b;
      bins.set(k, bin);
    }
    const best = [...bins.values()].sort((x, y) => y.n - x.n)[0];
    // 진한 색이 로고의 아주 작은 점뿐이면 쓰지 않는다
    if (!best || best.n < 20) return null;
    const hex = toHex([best.r / best.n, best.g / best.n, best.b / best.n]);
    return usableBrand(hex) ? hex : null;
  } catch {
    return null;
  }
}

async function homepageTheme(company: string): Promise<string | null> {
  const stored = await homepageFor(company);
  const homepage = stored ? homepageOrigin(stored) : null;
  if (!homepage) return null;
  try {
    const res = await safeFetch(homepage, { accept: 'text/html', maxBytes: 3_000_000, userAgent: UA, timeoutMs: 8000 });
    if (res.status < 200 || res.status >= 300) return null;
    return themeColorOf(res.body.toString('utf8'));
  } catch {
    return null;
  }
}

/** 아직 알아보지 않은 회사면 로고처럼 홈페이지부터 알아본 뒤(8초까지만 기다림) 회사 색을 찾는다 */
export async function findBrand(company: string, postingUrl = ''): Promise<BrandColor | null> {
  if (!(await companyChecked(company))) await Promise.race([learnLogo(company, postingUrl), new Promise((r) => setTimeout(r, 8000))]);
  return brandFor(company);
}

export async function brandFor(company: string): Promise<BrandColor | null> {
  const hit = memo.get(company);
  // 못 찾은 회사는 홈페이지를 아직 알아보는 중일 수 있어 10분만 기억한다
  if (hit && Date.now() - hit.at < (hit.brand ? 86400_000 : 600_000)) return hit.brand;
  const theme = await homepageTheme(company);
  let brand: BrandColor | null = theme ? { color: theme, source: 'homepage' } : null;
  if (!brand) {
    const logo = await logoFor(company);
    const color = logo ? await logoColorOf(logo.data) : null;
    brand = color ? { color, source: 'logo' } : null;
  }
  memo.set(company, { at: Date.now(), brand });
  return brand;
}
