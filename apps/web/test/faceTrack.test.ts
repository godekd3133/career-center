import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { cameraErrorMessage, FRAME_MS, MEDIAPIPE_DIR } from '../src/lib/faceTrack.ts';

const root = new URL('../../../', import.meta.url);
/** 설치된 @mediapipe/tasks-vision 폴더 (맨 위나 apps/web 아래) */
const mpDir = dirname(createRequire(new URL('apps/web/package.json', root)).resolve('@mediapipe/tasks-vision'));

test('faceTrack: 모델 자리가 설치한 @mediapipe/tasks-vision 버전과 같다 (vite.config.ts의 mediapipeAssets)', () => {
  const pkg = JSON.parse(readFileSync(join(mpDir, 'package.json'), 'utf8'));
  assert.equal(MEDIAPIPE_DIR, `/mediapipe/${pkg.version}`);
  const web = JSON.parse(readFileSync(new URL('apps/web/package.json', root), 'utf8'));
  // 버전을 고정해 둬야 주소와 저장본이 어긋나지 않는다
  assert.equal(web.dependencies['@mediapipe/tasks-vision'], pkg.version);
});

test('faceTrack: 앱에 실은 얼굴 모델이 고정해 둔 파일이다', () => {
  const config = readFileSync(new URL('apps/web/vite.config.ts', root), 'utf8');
  const pinned = config.match(/FACE_MODEL_SHA256 = '([0-9a-f]{64})'/)?.[1];
  const model = readFileSync(new URL('apps/web/vendor/mediapipe/face_landmarker.task', root));
  assert.equal(createHash('sha256').update(model).digest('hex'), pinned);
});

test('faceTrack: 0.2초마다 재고, sw.js는 모델을 미리 받지 않고 쓰면서 저장한다', () => {
  assert.equal(FRAME_MS, 200);
  const sw = readFileSync(new URL('apps/web/public/sw.js', root), 'utf8');
  assert.match(sw, /startsWith\('\/mediapipe\/'\)/);
  const config = readFileSync(new URL('apps/web/vite.config.ts', root), 'utf8');
  assert.match(config, /ON_USE_CHUNKS = new Set\([^)]*'faceTrack'/);
});

test('cameraErrorMessage: 권한, 기기 없음, 다른 앱이 쓰는 중을 쉬운 말로', () => {
  assert.match(cameraErrorMessage({ name: 'NotAllowedError' }), /카메라 권한이 꺼져 있어요/);
  assert.match(cameraErrorMessage({ name: 'NotFoundError' }), /찾지 못했어요/);
  assert.match(cameraErrorMessage({ name: 'NotReadableError' }), /다른 앱이/);
  for (const name of ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'X']) assert.doesNotMatch(cameraErrorMessage({ name }), /·|기준|근거|증거/);
});

test('faceTrack: 싣는 MediaPipe 묶음은 바깥으로 사용 통계를 보내지 않는다 (1.0.0부터 odml.pa.googleapis.com으로 보냄)', () => {
  for (const f of ['vision_bundle.mjs', 'wasm/vision_wasm_internal.js']) {
    const src = readFileSync(join(mpDir, f), 'utf8');
    assert.doesNotMatch(src, /odml\.pa\.googleapis|\/v1\/log/, f);
  }
});
