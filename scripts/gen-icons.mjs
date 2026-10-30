// 앱 아이콘(icon.svg)으로 홈 화면용 PNG를 만든다.
// 사용: npx -p sharp node scripts/gen-icons.mjs   (sharp는 이 스크립트를 돌릴 때만 필요)
// 결과: apps/web/public/icons/{any,maskable}-{192,512}.png, apple-touch-icon.png(180)
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'apps/web/public');
const OUT = join(PUBLIC, 'icons');
const sharp = createRequire(process.env.SHARP_FROM ?? import.meta.url)('sharp');

const svg = readFileSync(join(PUBLIC, 'icon.svg'), 'utf8');
const BG = svg.match(/<rect[^>]*fill="([^"]+)"/)[1];
// 둥근 배경을 뺀 얼굴 부분
const face = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<rect[^>]*\/>/, '');

/** 꽉 찬 정사각 배경 위에 얼굴을 scale 비율로 가운데 둔다 (maskable, iOS는 모서리를 기기가 자른다) */
const fullBleed = (scale) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${BG}"/>` +
  `<g transform="translate(${32 - 32 * scale} ${32 - 32 * scale}) scale(${scale})">${face}</g></svg>`;

const render = (src, size, file) =>
  sharp(Buffer.from(src), { density: (72 * size) / 64 }).resize(size, size).png({ compressionLevel: 9 }).toFile(join(OUT, file));

mkdirSync(OUT, { recursive: true });
await Promise.all([
  ...[192, 512].map((s) => render(svg, s, `any-${s}.png`)),
  // maskable은 가운데 80% 원 안이 안전 영역이라 얼굴을 줄여 둔다
  ...[192, 512].map((s) => render(fullBleed(0.72), s, `maskable-${s}.png`)),
  render(fullBleed(0.86), 180, 'apple-touch-icon.png'),
]);
console.log('아이콘을 만들었어요:', OUT);
