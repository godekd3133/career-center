import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraForCoach, cameraTrusted } from '../src/cameraCoach.ts';
import { cameraNotes } from '../src/cameraNotes.ts';
import {
  analyzeCamera,
  cameraBaseline,
  classifyFrame,
  faceSignals,
  headAngles,
  CAMERA_TIMELINE_POINTS,
  type CameraBaseline,
  type FaceFrame,
} from '../src/cameraData.ts';

/** x축(고개 숙임)으로 a도, y축(좌우)으로 b도 돌린 얼굴 변환 행렬 (열 우선) */
function matrix(pitchDeg: number, yawDeg = 0): number[] {
  const p = (pitchDeg * Math.PI) / 180;
  const y = (yawDeg * Math.PI) / 180;
  // 앞쪽 방향 = Ry(yaw) * Rx(pitch) * (0,0,1). 숙이면 앞쪽이 아래(-y)로 간다
  const f = [Math.sin(y) * Math.cos(p), -Math.sin(p), Math.cos(y) * Math.cos(p)];
  return [1, 0, 0, 0, 0, 1, 0, 0, f[0], f[1], f[2], 0, 0, 0, -40, 1];
}

const front: FaceFrame = { face: true, yaw: 0, pitch: 0, gazeX: 0, gazeY: 0, smile: 0.2 };
const many = (f: FaceFrame, k: number) => Array.from({ length: k }, () => ({ ...f }));
const base: CameraBaseline = { yaw: 0, pitch: 0, gazeX: 0, gazeY: 0 };

test('headAngles: 정면은 0, 숙이면 위아래가 양수, 좌우는 돈 만큼', () => {
  assert.deepEqual(headAngles(matrix(0)), { yaw: 0, pitch: 0 });
  assert.equal(headAngles(matrix(20))!.pitch, 20);
  assert.equal(headAngles(matrix(-10))!.pitch, -10);
  assert.equal(Math.abs(headAngles(matrix(0, 30))!.yaw), 30);
  assert.equal(headAngles([1, 2, 3]), null);
});

test('faceSignals: 눈동자 방향과 웃음, 눈을 감으면 눈동자는 비운다', () => {
  const down = faceSignals({ eyeLookDownLeft: 0.6, eyeLookDownRight: 0.6, mouthSmileLeft: 0.5, mouthSmileRight: 0.3 });
  assert.equal(down.gazeY, -0.6);
  assert.equal(down.gazeX, 0);
  assert.equal(down.smile, 0.4);
  // 왼쪽 눈 바깥과 오른쪽 눈 안쪽은 같은 쪽
  const side = faceSignals({ eyeLookOutLeft: 0.5, eyeLookInRight: 0.5 });
  assert.equal(side.gazeX, 0.5);
  const blink = faceSignals({ eyeBlinkLeft: 0.9, eyeBlinkRight: 0.8, eyeLookDownLeft: 0.7, eyeLookDownRight: 0.7 });
  assert.equal(blink.gazeY, undefined);
  assert.equal(blink.gazeX, undefined);
});

test('cameraBaseline: 카메라를 볼 때의 가운데 값, 얼굴이 잘 안 잡히면 null', () => {
  // 노트북 카메라처럼 카메라가 화면 위에 있어 살짝 든 자세가 기준이 된다
  const b = cameraBaseline([...many({ face: true, yaw: 4, pitch: -8, gazeX: 0.1, gazeY: 0.2 }, 12), { face: false }]);
  assert.deepEqual(b, { yaw: 4, pitch: -8, gazeX: 0.1, gazeY: 0.2 });
  assert.equal(cameraBaseline([...many(front, 5), ...many({ face: false }, 10)]), null);
  assert.equal(cameraBaseline(many({ ...front, yaw: 50 }, 15)), null);
});

test('classifyFrame: 보정값에서 벗어난 만큼으로 가른다', () => {
  const b = { yaw: 0, pitch: -8, gazeX: 0, gazeY: 0.2 };
  // 보정할 때와 같은 자세는 카메라를 본 것
  assert.equal(classifyFrame({ face: true, yaw: 0, pitch: -8, gazeX: 0, gazeY: 0.2 }, b)!.looking, true);
  // 화면 가운데(카메라보다 아래)를 보면 눈만 내려가도 아래를 본 것
  const screen = classifyFrame({ face: true, yaw: 0, pitch: -6, gazeX: 0, gazeY: -0.2 }, b)!;
  assert.equal(screen.looking, false);
  assert.equal(screen.low, true);
  const bow = classifyFrame({ face: true, yaw: 0, pitch: 12, gazeX: 0, gazeY: 0.2 }, b)!;
  assert.equal(bow.headDown, true);
  assert.equal(classifyFrame({ face: true, yaw: 25, pitch: -8 }, b)!.side, true);
  assert.equal(classifyFrame({ face: false }, b), null);
});

test('analyzeCamera: 3초가 안 되면 없다', () => {
  assert.equal(analyzeCamera({ intervalMs: 200, frames: many(front, 14) }, base), undefined);
});

test('analyzeCamera: 본 비율, 아래, 고개 숙임, 벗어난 시간, 표정 변화', () => {
  // 10초 카메라, 6초 고개 숙임, 2초 얼굴 없음 (0.2초 칸)
  const frames = [...many(front, 50), ...many({ face: true, yaw: 0, pitch: 20, gazeX: 0, gazeY: -0.4, smile: 0.2 }, 30), ...many({ face: false }, 10)];
  const c = analyzeCamera({ intervalMs: 200, frames }, base)!;
  assert.equal(c.measuredSec, 18);
  assert.equal(c.faceSec, 16);
  assert.equal(c.awaySec, 2);
  assert.equal(c.cameraRatio, 0.63);
  assert.equal(c.lowRatio, 0.38);
  assert.equal(c.headDownSec, 6);
  assert.equal(c.longestHeadDownSec, 6);
  assert.equal(c.smileMean, 0.2);
  assert.equal(c.expressionRange, 0);
  assert.equal(c.calibrated, true);
  assert.equal(c.timeline.looking.length, CAMERA_TIMELINE_POINTS);
  assert.equal(c.timeline.looking[0], 1);
  assert.equal(c.timeline.looking.at(-1), null);
});

test('analyzeCamera: 고개 숙인 구간은 얼굴이 한 칸 빠져도 이어 센다', () => {
  const down: FaceFrame = { face: true, yaw: 0, pitch: 25 };
  const c = analyzeCamera({ intervalMs: 200, frames: [...many(down, 10), { face: false }, ...many(down, 10), ...many(front, 10)] }, base)!;
  assert.equal(c.longestHeadDownSec, 4.2);
  assert.equal(c.headDownSec, 4);
});

test('cameraNotes: 화면 아래를 오래 보면 카메라 옆에 질문을 두라고 한다', () => {
  const frames = [...many(front, 20), ...many({ face: true, yaw: 0, pitch: 4, gazeX: 0, gazeY: -0.5, smile: 0.3 }, 40)];
  const notes = cameraNotes(analyzeCamera({ intervalMs: 200, frames }, base)!);
  assert.equal(notes.length >= 1, true);
  assert.match(notes[0], /화면 아래를 오래 봤어요\(67%\)/);
  for (const n of notes) assert.doesNotMatch(n, /·|기준|근거|증거/);
});

test('cameraNotes: 표정이 그대로면 한 줄, 잘 보고 답했으면 말하지 않는다', () => {
  const flat = analyzeCamera({ intervalMs: 200, frames: many({ ...front, smile: 0.02 }, 75) }, base)!;
  assert.deepEqual(cameraNotes(flat), ['답하는 동안 표정이 거의 그대로였어요. 첫 문장과 마지막 문장에서 입꼬리를 살짝 올려 보세요.']);
  const lively = analyzeCamera({ intervalMs: 200, frames: [...many({ ...front, smile: 0.1 }, 40), ...many({ ...front, smile: 0.6 }, 35)] }, base)!;
  assert.deepEqual(cameraNotes(lively), []);
});

test('cameraNotes: 보정을 못 했거나 얼굴이 자주 빠지면 시선은 말하지 않는다', () => {
  const low = [...many(front, 15), ...many({ face: true, yaw: 0, pitch: 4, gazeX: 0, gazeY: -0.5 }, 45)];
  const uncal = analyzeCamera({ intervalMs: 200, frames: low }, null)!;
  assert.equal(uncal.calibrated, false);
  assert.equal(cameraTrusted(uncal), false);
  assert.deepEqual(cameraNotes(uncal), []);
  const away = analyzeCamera({ intervalMs: 200, frames: [...low.slice(0, 20), ...many({ face: false }, 40)] }, base)!;
  const notes = cameraNotes(away);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /벗어난 시간이 8초/);
});

test('cameraForCoach: 믿을 수 있을 때만, 흐름과 칸 수는 빼고 숫자만', () => {
  const c = analyzeCamera({ intervalMs: 200, frames: many(front, 30) }, base)!;
  const out = cameraForCoach(c)!;
  assert.equal('timeline' in out, false);
  assert.equal('frames' in out, false);
  assert.equal(out.cameraRatio, 1);
  assert.equal(cameraForCoach(analyzeCamera({ intervalMs: 200, frames: many(front, 30) }, null)), undefined);
  assert.equal(cameraForCoach(undefined), undefined);
});
