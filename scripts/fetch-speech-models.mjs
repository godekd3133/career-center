// 서버 안에서 돌리는 음성 모델을 받는다 (apps/server/src/local-speech.ts).
// - 한국어 받아쓰기: Whisper large-v3-turbo (sherpa-onnx 변환본 int8, 약 1GB, MIT). 있으면 서버가 이것을 먼저 쓴다.
//   메모리를 약 1.8GB 써서 1GB 운영 서버에는 올리지 않는다 (scripts/deploy-oracle.sh는 zipformer만 올린다)
// - 한국어 받아쓰기: sherpa-onnx zipformer-korean (int8만 남겨 약 76MB). Whisper가 없을 때 쓰는 작은 모델
// - 말소리 구간 찾기: Silero VAD (긴 답변을 말이 끊긴 곳에서 나눠 받아쓴다. 없으면 통째로 받아쓴다)
// - 형태소 분석: Kiwi base 모델 (약 100MB)
// - (고를 때만) 받아쓰기 SenseVoice-Small: 한국어, 영어, 일본어, 중국어를 한 모델로. 감정과 소리 사건 표시를 함께 낸다 (int8 약 230MB).
//   CC_STT_MODEL=sensevoice로 고른다. 받아쓰기 비교 시험(scripts/stt-bench)과 docs/audits/받아쓰기-엔진-비교-2026-12-01.md 참고.
//   모델 라이선스(FunASR Model License)가 상업적 이용을 분명히 허락하지 않아 기본으로 받지 않는다
// 받는 곳: CC_MODELS_DIR, 없으면 .cache/models. 이미 있으면 건너뛴다.
// 받은 파일은 풀기 전에 SHA-256(고정해 둔 값)과 크기를 확인한다. 다르면 지우고 멈춘다.
// 쓰기: npm run models (기본 모델만), npm run models -- sensevoice (이름을 주면 그 모델만), npm run models -- sherpa-ko vad kiwi (Whisper 빼고)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const root = resolve(process.env.CC_MODELS_DIR || '.cache/models');
const downloads = join(root, '_downloads');

const MODELS = [
  {
    name: 'whisper-turbo',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-turbo.tar.bz2',
    file: 'sherpa-onnx-whisper-turbo.tar.bz2',
    // 2026-12-06에 처음 받아 잰 값 (k2-fsa가 따로 해시를 내지 않아 이 값으로 고정한다)
    sha256: 'b11acbbcd660b44a8e0df33724feb5aaa709cf65668f2823d59f656312544f22',
    size: 563790207,
    pick: {
      'sherpa-onnx-whisper-turbo/turbo-encoder.int8.onnx': 'encoder.int8.onnx',
      'sherpa-onnx-whisper-turbo/turbo-decoder.int8.onnx': 'decoder.int8.onnx',
      'sherpa-onnx-whisper-turbo/turbo-tokens.txt': 'tokens.txt',
    },
  },
  {
    name: 'sherpa-ko',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-zipformer-korean-2024-06-24.tar.bz2',
    file: 'sherpa-onnx-zipformer-korean-2024-06-24.tar.bz2',
    sha256: '24bd409318f389cd2de0e295eb1acf91f4e8dfcc0d650490dd2a01f5b50d2c77',
    size: 329740690,
    // 압축을 푼 폴더 안에서 가져올 파일과 새 이름
    pick: {
      'sherpa-onnx-zipformer-korean-2024-06-24/encoder-epoch-99-avg-1.int8.onnx': 'encoder.int8.onnx',
      'sherpa-onnx-zipformer-korean-2024-06-24/decoder-epoch-99-avg-1.int8.onnx': 'decoder.int8.onnx',
      'sherpa-onnx-zipformer-korean-2024-06-24/joiner-epoch-99-avg-1.int8.onnx': 'joiner.int8.onnx',
      'sherpa-onnx-zipformer-korean-2024-06-24/tokens.txt': 'tokens.txt',
    },
  },
  {
    name: 'vad',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
    file: 'silero_vad.onnx',
    // 2026-12-01 받아쓰기 비교 시험 때 처음 받아 잰 값으로 고정했다
    sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
    size: 643854,
    // 압축 파일이 아니라 그대로 쓴다
    single: 'silero_vad.onnx',
  },
  {
    name: 'kiwi',
    url: 'https://github.com/bab2min/Kiwi/releases/download/v0.24.0/kiwi_model_v0.24.0_base.tgz',
    file: 'kiwi_model_v0.24.0_base.tgz',
    sha256: '33188ba932bba4717bad5244bbec0ef8b1c9cbb47e26e68394a7976d8d779083',
    size: 87967233,
    pickDir: 'models/cong/base',
  },
  {
    name: 'sensevoice',
    // 이름을 줘서 받을 때만 받는다 (기본 묶음에 넣지 않는다)
    optional: true,
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2',
    file: 'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2',
    // 2026-12-01에 처음 받아 잰 값 (k2-fsa가 따로 해시를 내지 않아 이 값으로 고정한다)
    sha256: '7d1efa2138a65b0b488df37f8b89e3d91a60676e416f515b952358d83dfd347e',
    size: 163002883,
    pick: {
      'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17/model.int8.onnx': 'model.int8.onnx',
      'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17/tokens.txt': 'tokens.txt',
    },
  },
];

// 이름을 주면 그 모델만, 안 주면 optional이 아닌 모델만 받는다
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const unknown = wanted.filter((n) => !MODELS.some((m) => m.name === n));
if (unknown.length) {
  console.error(`모르는 모델 이름이에요: ${unknown.join(', ')} (있는 이름: ${MODELS.map((m) => m.name).join(', ')})`);
  process.exit(1);
}
const selected = wanted.length ? MODELS.filter((m) => wanted.includes(m.name)) : MODELS.filter((m) => !m.optional);

async function download(url, to) {
  console.log(`받는 중: ${url}`);
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`받지 못했어요 (${res.status}): ${url}`);
  const tmp = `${to}.part`;
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  renameSync(tmp, to);
}

async function sha256Of(file) {
  const h = createHash('sha256');
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
}

/** 받은 파일이 고정해 둔 것과 같은지. 다르면 지워서 다음에 새로 받게 한다 */
async function verify(m, file) {
  const size = statSync(file).size;
  const fail = (why) => {
    rmSync(file, { force: true });
    throw new Error(`${m.file}: ${why}. 받은 파일을 지웠어요. 다시 실행해 주세요 (계속 이러면 받는 주소가 바뀌었는지 확인해 주세요).`);
  };
  if (m.size != null && size !== m.size) fail(`크기가 달라요 (${size} != ${m.size})`);
  if (m.sizeRange && (size < m.sizeRange[0] || size > m.sizeRange[1])) fail(`크기가 예상 밖이에요 (${size})`);
  const got = await sha256Of(file);
  if (m.sha256 && got !== m.sha256) fail(`SHA-256이 달라요 (${got})`);
  if (!m.sha256) console.warn(`${m.file}: 고정한 SHA-256이 없어 크기만 확인했어요. 이 값을 스크립트에 적어 두세요 → sha256: '${got}', size: ${size}`);
}

for (const m of selected) {
  const dir = join(root, m.name);
  if (existsSync(dir) && readdirSync(dir).length) {
    console.log(`${m.name}: 이미 있어요 (${dir})`);
    continue;
  }
  mkdirSync(downloads, { recursive: true });
  const archive = join(downloads, m.file);
  if (!existsSync(archive)) await download(m.url, archive);
  // 예전에 받아 둔 파일도 풀기 전에 확인한다
  await verify(m, archive);
  mkdirSync(dir, { recursive: true });
  if (m.single) {
    renameSync(archive, join(dir, m.single));
    console.log(`${m.name}: 준비됐어요 (${dir})`);
    continue;
  }
  const work = join(downloads, `${m.name}-x`);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  execFileSync('tar', ['xf', archive, '-C', work], { stdio: 'inherit' });
  if (m.pick) for (const [from, to] of Object.entries(m.pick)) renameSync(join(work, from), join(dir, to));
  else for (const f of readdirSync(join(work, m.pickDir))) renameSync(join(work, m.pickDir, f), join(dir, f));
  rmSync(work, { recursive: true, force: true });
  console.log(`${m.name}: 준비됐어요 (${dir})`);
}
console.log('받은 압축 파일은 지워도 돼요:', downloads);
