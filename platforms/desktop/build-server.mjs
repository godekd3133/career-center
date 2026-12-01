// API 서버(apps/server)를 한 파일(server-dist/index.mjs)로 묶는다.
// 앱은 이 파일을 Electron 안의 Node로 돌려서, 이 컴퓨터에 Node나 tsx가 없어도 서버가 뜬다.
// 네이티브 모듈(sharp, kiwi-nlp, sherpa-onnx-node)은 묶지 않고 실행할 때 node_modules에서 읽는다.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { build } = require('esbuild');
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

await build({
  entryPoints: [here('./server-entry.mjs')],
  outfile: here('./server-dist/index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['sharp', 'kiwi-nlp', 'sherpa-onnx-node'],
  // 묶인 CommonJS 의존성(express 등)이 require를 쓸 수 있게 한다
  banner: { js: "import { createRequire as __ccRequire } from 'node:module'; const require = __ccRequire(import.meta.url);" },
  logLevel: 'info',
});
