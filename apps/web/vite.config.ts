import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** 운영 빌드의 sw.js에 버전과 미리 받을 파일(앱 셸, JS, CSS, 아이콘)을 적어 넣는다. 글꼴과 그림은 쓰면서 모은다 */
function serviceWorkerBuild(): Plugin {
  let outDir = 'dist';
  return {
    name: 'cc-service-worker',
    apply: 'build',
    configResolved: (c) => void (outDir = c.build.outDir),
    writeBundle(_opts, bundle) {
      const built = Object.keys(bundle)
        .filter((f) => /\.(js|css|html)$/.test(f))
        .map((f) => `/${f}`);
      const precache = [...new Set([...built, '/index.html', '/manifest.webmanifest', '/icon.svg', '/icons/any-192.png', '/icons/apple-touch-icon.png'])].sort();
      const file = join(outDir, 'sw.js');
      const src = readFileSync(file, 'utf8');
      const version = createHash('sha256').update(src).update(precache.join('\n')).digest('hex').slice(0, 10);
      const out = src.replace('/*__CC_BUILD__*/ null', JSON.stringify({ version, precache }));
      if (out === src) throw new Error('sw.js에 빌드 정보를 넣을 자리를 찾지 못했어요');
      writeFileSync(file, out);
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorkerBuild()],
  server: { proxy: { '/api': 'http://127.0.0.1:4411' } },
});
