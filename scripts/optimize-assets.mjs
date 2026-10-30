// public/assets의 PNG 그림을 투명 배경을 살린 WebP로 바꾸고 화면에 맞게 줄인다.
// 사용: node scripts/optimize-assets.mjs [--keep]   (cwebp 필요: brew install webp)
// gen-assets.mjs로 새 그림(PNG)을 만든 뒤 이어서 돌린다. --keep을 주면 PNG를 지우지 않는다.
// 원본 PNG는 git 기록에 남아 있다 (예: git show 8dad4cd:apps/web/public/assets/avatar/a-0.png > a-0.png)
import { execFileSync } from 'node:child_process';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'apps/web/public/assets');
const keep = process.argv.includes('--keep');

// 긴 변 길이. 햄스터는 오늘 화면에서 320px 크기로 크게 보여서 원래 크기를 지킨다.
// 아이템은 햄스터 위에 입혀 200px 안팎, 코치는 124px 이하로 보인다. 화면의 2배쯤으로 맞춘다
const LONG_SIDE = { avatar: 512, item: 384, coach: 256 };

let before = 0;
let after = 0;
for (const [dir, side] of Object.entries(LONG_SIDE)) {
  for (const name of readdirSync(join(ASSETS, dir)).filter((f) => f.endsWith('.png'))) {
    const src = join(ASSETS, dir, name);
    const out = src.replace(/\.png$/, '.webp');
    const [w, h] = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', src], { encoding: 'utf8' })
      .match(/\d+$/gm)
      .map(Number);
    const scale = Math.min(1, side / Math.max(w, h));
    const resize = scale < 1 ? ['-resize', String(Math.round(w * scale)), String(Math.round(h * scale))] : [];
    execFileSync('cwebp', ['-quiet', '-q', '85', '-alpha_q', '100', '-m', '6', '-sharp_yuv', ...resize, src, '-o', out]);
    before += statSync(src).size;
    after += statSync(out).size;
    if (!keep) rmSync(src);
  }
}
const kb = (n) => `${Math.round(n / 1024)}KB`;
console.log(`PNG ${kb(before)} -> WebP ${kb(after)}`);
