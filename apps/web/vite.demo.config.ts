import { rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 포트폴리오에 싣는 체험판 빌드. 서버 없이 브라우저 안에서 돈다.
 * 일반 빌드(vite.config.ts)는 이 파일과 src/demo를 읽지 않는다.
 * 만들기: 저장소 맨 위에서 npm run demo:portfolio (scripts/build-demo.mjs)
 */
const here = dirname(fileURLToPath(import.meta.url));
const src = (p: string) => join(here, 'src', p);
const BASE = process.env.CC_DEMO_BASE || '/demos/career-center/';

/** 체험판에서 바꿔 끼우는 모듈 */
const SWAPS: Record<string, string> = {
  [src('lib/demoSlots.ts')]: src('demo/slots.tsx'),
  [src('lib/vad.ts')]: src('demo/noVad.ts'),
  [src('pages/Plan.tsx')]: src('demo/PlanGuide.tsx'),
  [src('pages/Legal.tsx')]: src('demo/LegalGuide.tsx'),
  [src('components/SyncNudge.tsx')]: src('demo/noNudge.tsx'),
  [src('components/InstallNudge.tsx')]: src('demo/noNudge.tsx'),
};

function demoBuild(): Plugin {
  let outDir = '';
  return {
    name: 'cc-demo',
    enforce: 'pre',
    configResolved: (c) => void (outDir = resolve(c.root, c.build.outDir)),
    resolveId(source, importer) {
      if (!importer || !source.startsWith('.')) return null;
      return SWAPS[resolve(dirname(importer.split('?')[0]), source)] ?? null;
    },
    transformIndexHtml: {
      // 앱 코드보다 먼저 묶이도록 빌드가 HTML을 읽기 전에 넣는다
      order: 'pre',
      handler(html) {
        const entry = '<script type="module" src="/src/main.tsx">';
        if (!html.includes(entry)) throw new Error('index.html에서 앱 시작 스크립트를 찾지 못했어요');
        return html
          .replace(/\s*<link rel="manifest"[^>]*>/, '')
          .replace(/\s*<link rel="apple-touch-icon"[^>]*>/, '')
          .replace(/\s*<meta name="apple-mobile-web-app-title"[^>]*>/, '')
          .replace('<title>커리어센터</title>', '<meta name="robots" content="noindex" />\n    <title>커리어센터 체험판</title>')
          .replace(entry, `<script type="module" src="/src/demo/install.ts"></script>\n    ${entry}`);
      },
    },
    closeBundle() {
      // public에서 온 파일 중 체험판에 필요 없는 것 (서비스 워커, 설치 정보, 실제 약관)
      for (const f of ['sw.js', 'manifest.webmanifest', 'privacy.html', 'terms.html', 'icons']) rmSync(join(outDir, f), { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  base: BASE,
  plugins: [demoBuild(), react()],
  define: { 'import.meta.env.VITE_CC_DEMO': JSON.stringify('1') },
  build: { outDir: 'dist-demo', sourcemap: false, emptyOutDir: true, chunkSizeWarningLimit: 4000 },
});
