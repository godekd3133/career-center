import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 미리 받지 않는 묶음: 파일 읽기와 내보내기 때만 쓰고 합쳐 1MB 가까이 된다.
 * 처음 쓸 때 받아서 sw.js가 저장해 두므로, 두 번째부터는 오프라인에서도 열린다
 */
const ON_USE_CHUNKS = new Set(['pdf', 'resume-docx', 'html2canvas-pro.esm']);

/** 운영 빌드의 sw.js에 버전과 미리 받을 파일(앱 셸, JS, CSS, 아이콘)을 적어 넣는다. 글꼴과 그림은 쓰면서 모은다 */
function serviceWorkerBuild(): Plugin {
  let outDir = 'dist';
  return {
    name: 'cc-service-worker',
    apply: 'build',
    configResolved: (c) => void (outDir = c.build.outDir),
    writeBundle(_opts, bundle) {
      const built = Object.entries(bundle)
        .filter(([f, out]) => /\.(js|css|html)$/.test(f) && !(out.type === 'chunk' && out.isDynamicEntry && ON_USE_CHUNKS.has(out.name)))
        .map(([f]) => `/${f}`);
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

/** 목소리 감지(Silero VAD) 모델과 실행 파일을 /vad/ 아래로 낸다. 앱 안에 함께 실어 오프라인에서도 쓴다 */
function vadAssets(): Plugin {
  const root = fileURLToPath(new URL('../../node_modules/', import.meta.url));
  const files: Record<string, string> = {
    'vad.worklet.bundle.min.js': '@ricky0123/vad-web/dist/vad.worklet.bundle.min.js',
    'silero_vad_v5.onnx': '@ricky0123/vad-web/dist/silero_vad_v5.onnx',
    'ort-wasm-simd-threaded.mjs': 'onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',
    'ort-wasm-simd-threaded.wasm': 'onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
  };
  const types: Record<string, string> = { js: 'text/javascript', mjs: 'text/javascript', onnx: 'application/octet-stream', wasm: 'application/wasm' };
  return {
    name: 'cc-vad-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.match(/^\/vad\/([\w.-]+)/)?.[1];
        if (!name || !files[name]) return next();
        res.setHeader('Content-Type', types[name.split('.').pop()!]);
        res.end(readFileSync(join(root, files[name])));
      });
    },
    generateBundle() {
      for (const [name, src] of Object.entries(files)) this.emitFile({ type: 'asset', fileName: `vad/${name}`, source: readFileSync(join(root, src)) });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorkerBuild(), vadAssets()],
  // API 서버 포트를 바꿔 띄울 때(다른 체크아웃과 함께 띄우는 경우 등) CC_API_PORT로 맞춘다
  server: { proxy: { '/api': `http://127.0.0.1:${process.env.CC_API_PORT || 4411}` } },
});
