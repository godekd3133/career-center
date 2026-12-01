import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 미리 받지 않는 묶음: 파일 읽기와 내보내기 때만 쓰고 합쳐 1MB 가까이 된다.
 * 처음 쓸 때 받아서 sw.js가 저장해 두므로, 두 번째부터는 오프라인에서도 열린다
 */
// pdf.worker.min은 PDF 읽기 일꾼 주소, calendar-file은 일정 내보내기(.ics)라 쓸 때만 받는다
// faceTrack은 화상면접 연습(카메라 시선과 표정)에서 MediaPipe와 함께 카메라를 켤 때만 받는다
const ON_USE_CHUNKS = new Set(['pdf', 'pdf.worker.min', 'resume-docx', 'docx-lib', 'html2canvas-pro.esm', 'calendar-file', 'faceTrack']);

/** 운영 빌드의 sw.js에 버전과 미리 받을 파일(앱 셸, JS, CSS, 아이콘)을 적어 넣는다. 글꼴과 그림은 쓰면서 모은다 */
function serviceWorkerBuild(): Plugin {
  let outDir = 'dist';
  return {
    name: 'cc-service-worker',
    apply: 'build',
    configResolved: (c) => void (outDir = c.build.outDir),
    writeBundle(_opts, bundle) {
      const built = Object.entries(bundle)
        .filter(([f, out]) => /\.(js|css|html)$/.test(f) && !f.startsWith('mediapipe/') && !(out.type === 'chunk' && out.isDynamicEntry && ON_USE_CHUNKS.has(out.name)))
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

/**
 * 화상면접 연습의 얼굴 표지점 모델(MediaPipe Face Landmarker)과 실행 파일을 /mediapipe/<버전>/ 아래로 낸다.
 * - 0.10.35에 머문다: 1.0.0부터는 사용 통계를 Google(odml.pa.googleapis.com)로 보내고 끄는 설정이 없다. 올리기 전에 묶음에 바깥 주소가 없는지 확인한다 (apps/web/test/faceTrack.test.ts).
 * - 앱 안에 함께 실어 오프라인에서도 쓰고, 바깥 주소(CDN)에서 받지 않는다. 미리 받지는 않고(sw.js precache에 없음) 카메라를 켤 때 받아 sw.js가 저장해 둔다.
 * - 주소에 패키지 버전을 넣어, 버전이 바뀌면 저장본도 새로 받는다 (lib/faceTrack.ts의 MEDIAPIPE_DIR와 같아야 한다).
 * - wasm은 @mediapipe/tasks-vision 패키지의 SIMD판만 싣는다(iOS 16.4 이전처럼 wasm SIMD가 없으면 카메라 분석을 켜지 못한다). 모델(face_landmarker.task, float16 v1)은 vendor/mediapipe/에 넣어 둔 파일을 쓴다.
 *   모델 원본: https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
 *   SHA-256 64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff (3,758,596바이트, Apache-2.0)
 */
export const FACE_MODEL_SHA256 = '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff';
function mediapipeAssets(): Plugin {
  // 작업 공간에 따라 맨 위 node_modules나 apps/web/node_modules에 설치되므로 찾아서 쓴다
  const pkg = dirname(createRequire(import.meta.url).resolve('@mediapipe/tasks-vision'));
  const version = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version as string;
  const files: Record<string, string> = {
    'vision_wasm_internal.js': join(pkg, 'wasm/vision_wasm_internal.js'),
    'vision_wasm_internal.wasm': join(pkg, 'wasm/vision_wasm_internal.wasm'),
    'face_landmarker.task': fileURLToPath(new URL('./vendor/mediapipe/face_landmarker.task', import.meta.url)),
  };
  const types: Record<string, string> = { js: 'text/javascript', wasm: 'application/wasm', task: 'application/octet-stream' };
  const read = (name: string) => {
    const buf = readFileSync(files[name]);
    if (name === 'face_landmarker.task' && createHash('sha256').update(buf).digest('hex') !== FACE_MODEL_SHA256) throw new Error('face_landmarker.task가 고정해 둔 파일과 달라요');
    return buf;
  };
  return {
    name: 'cc-mediapipe-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = req.url?.match(/^\/mediapipe\/([\w.-]+)\/([\w.-]+)$/);
        if (!m || m[1] !== version || !files[m[2]]) return next();
        res.setHeader('Content-Type', types[m[2].split('.').pop()!]);
        res.end(read(m[2]));
      });
    },
    generateBundle() {
      for (const name of Object.keys(files)) this.emitFile({ type: 'asset', fileName: `mediapipe/${version}/${name}`, source: read(name) });
    },
  };
}

/**
 * PDF 읽기(pdf.js)에 쓰는 글자표(cmaps)와 기본 글꼴(standard_fonts)을 /pdfjs/ 아래로 낸다.
 * 한글 PDF는 글자표가 없으면 글자가 비어 나온다. 앱 안에 함께 실어 오프라인에서도 읽는다
 */
function pdfjsAssets(): Plugin {
  const root = fileURLToPath(new URL('../../node_modules/pdfjs-dist/', import.meta.url));
  const dirs = ['cmaps', 'standard_fonts'];
  const types: Record<string, string> = { bcmap: 'application/octet-stream', pfb: 'application/octet-stream', ttf: 'font/ttf' };
  return {
    name: 'cc-pdfjs-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = req.url?.match(/^\/pdfjs\/(cmaps|standard_fonts)\/([\w.-]+)$/);
        if (!m || !readdirSync(join(root, m[1])).includes(m[2])) return next();
        res.setHeader('Content-Type', types[m[2].split('.').pop()!] ?? 'application/octet-stream');
        res.end(readFileSync(join(root, m[1], m[2])));
      });
    },
    generateBundle() {
      for (const dir of dirs)
        for (const name of readdirSync(join(root, dir))) this.emitFile({ type: 'asset', fileName: `pdfjs/${dir}/${name}`, source: readFileSync(join(root, dir, name)) });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorkerBuild(), vadAssets(), pdfjsAssets(), mediapipeAssets()],
  // API 서버 포트를 바꿔 띄울 때(다른 체크아웃과 함께 띄우는 경우 등) CC_API_PORT로 맞춘다
  // docx 라이브러리는 lib/docx.ts와 lib/resume-docx.ts가 함께 쓰는 묶음으로 따로 떼어 이름을 붙인다 (ON_USE_CHUNKS)
  // 기기 안 형태소 분석 Worker(lib/morph.worker.ts)는 모듈 Worker로 묶는다 (kiwi-nlp가 ES 모듈이다)
  worker: { format: 'es' },
  build: { rollupOptions: { output: { manualChunks: (id) => (id.includes('/node_modules/docx/') ? 'docx-lib' : undefined) } } },
  server: { proxy: { '/api': `http://127.0.0.1:${process.env.CC_API_PORT || 4411}` } },
});
