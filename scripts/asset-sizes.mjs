// 햄스터, 아이템, 코치 그림의 작은 판을 만든다 (예: avatar/a-0.webp → avatar/a-0.w171.webp).
// 사용: node scripts/asset-sizes.mjs   (cwebp 필요: brew install webp)
// 왜: 원본(긴 변 512px)을 80px로 보이면 4배 넘게 줄어든다. 햄스터는 늘 움직여서 브라우저가 거칠게 줄이고
// 굵은 테두리가 계단처럼 깨져 보인다. 미리 곱게 줄인 판을 두고, 화면에서 크기에 맞는 것을 고른다
// (apps/web/src/components/Character.tsx assetSrcSet). gen-assets.mjs나 optimize-assets.mjs 뒤에 다시 돌린다.
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'apps/web/public/assets');

// 만들 가로 폭. Character.tsx의 ASSET_WIDTHS와 같아야 한다
export const WIDTHS = { avatar: [86, 171], item: [96, 192], coach: [86] };

let made = 0;
let bytes = 0;
for (const [dir, widths] of Object.entries(WIDTHS)) {
  for (const name of readdirSync(join(ASSETS, dir)).filter((f) => /^[^.]+\.webp$/.test(f))) {
    const src = join(ASSETS, dir, name);
    const [w] = execFileSync('sips', ['-g', 'pixelWidth', src], { encoding: 'utf8' }).match(/\d+$/gm).map(Number);
    for (const width of widths) {
      if (width >= w) continue;
      const out = src.replace(/\.webp$/, `.w${width}.webp`);
      execFileSync('cwebp', ['-quiet', '-q', '90', '-alpha_q', '100', '-m', '6', '-sharp_yuv', '-resize', String(width), '0', src, '-o', out]);
      made++;
      bytes += statSync(out).size;
    }
  }
}
console.log(`작은 판 ${made}개, ${(bytes / 1024).toFixed(0)}KB`);
