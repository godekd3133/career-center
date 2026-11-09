// 서버 안에서 돌리는 음성 모델을 받는다 (apps/server/src/local-speech.ts).
// - 한국어 받아쓰기: sherpa-onnx zipformer-korean (int8만 남겨 약 76MB)
// - 형태소 분석: Kiwi base 모델 (약 100MB)
// 받는 곳: CC_MODELS_DIR, 없으면 .cache/models. 이미 있으면 건너뛴다.
// 쓰기: npm run models
import { execFileSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const root = resolve(process.env.CC_MODELS_DIR || '.cache/models');
const downloads = join(root, '_downloads');

const MODELS = [
  {
    name: 'sherpa-ko',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-zipformer-korean-2024-06-24.tar.bz2',
    file: 'sherpa-onnx-zipformer-korean-2024-06-24.tar.bz2',
    // 압축을 푼 폴더 안에서 가져올 파일과 새 이름
    pick: {
      'sherpa-onnx-zipformer-korean-2024-06-24/encoder-epoch-99-avg-1.int8.onnx': 'encoder.int8.onnx',
      'sherpa-onnx-zipformer-korean-2024-06-24/decoder-epoch-99-avg-1.int8.onnx': 'decoder.int8.onnx',
      'sherpa-onnx-zipformer-korean-2024-06-24/joiner-epoch-99-avg-1.int8.onnx': 'joiner.int8.onnx',
      'sherpa-onnx-zipformer-korean-2024-06-24/tokens.txt': 'tokens.txt',
    },
  },
  {
    name: 'kiwi',
    url: 'https://github.com/bab2min/Kiwi/releases/download/v0.24.0/kiwi_model_v0.24.0_base.tgz',
    file: 'kiwi_model_v0.24.0_base.tgz',
    pickDir: 'models/cong/base',
  },
];

async function download(url, to) {
  console.log(`받는 중: ${url}`);
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`받지 못했어요 (${res.status}): ${url}`);
  const tmp = `${to}.part`;
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  renameSync(tmp, to);
}

for (const m of MODELS) {
  const dir = join(root, m.name);
  if (existsSync(dir) && readdirSync(dir).length) {
    console.log(`${m.name}: 이미 있어요 (${dir})`);
    continue;
  }
  mkdirSync(downloads, { recursive: true });
  const archive = join(downloads, m.file);
  if (!existsSync(archive)) await download(m.url, archive);
  const work = join(downloads, `${m.name}-x`);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  execFileSync('tar', ['xf', archive, '-C', work], { stdio: 'inherit' });
  mkdirSync(dir, { recursive: true });
  if (m.pick) for (const [from, to] of Object.entries(m.pick)) renameSync(join(work, from), join(dir, to));
  else for (const f of readdirSync(join(work, m.pickDir))) renameSync(join(work, m.pickDir, f), join(dir, f));
  rmSync(work, { recursive: true, force: true });
  console.log(`${m.name}: 준비됐어요 (${dir})`);
}
console.log('받은 압축 파일은 지워도 돼요:', downloads);
