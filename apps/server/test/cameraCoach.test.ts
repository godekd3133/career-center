import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePrompt } from '../src/prompts.ts';
import { MetricsInput } from '../src/routes/shared.ts';

const question = { id: 'q1', text: '지원 동기를 말해 주세요', category: 'motivation' as const, intent: '동기', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null };
const target = { company: '한빛정밀', role: '구매', jobPostingText: '', extraNotes: '', interviewType: 'mixed' as const, questionCount: 5 };
const insight = { talentTraits: [], roleExpectations: [] } as never;
const base = { durationSec: 60, timeLimitSec: 90, timeStatus: 'ok', overBySec: 0, charCount: 100, syllablesPerMin: 300, paceStatus: 'ok', fillers: [], fillerTotal: 0, fillerPerMin: 0, repetitions: [], longPauses: 0, deliveryScore: 70 };
const camera = { measuredSec: 60, calibrated: true, faceSec: 58, awaySec: 2, cameraRatio: 0.31, lowRatio: 0.55, sideRatio: 0.14, headDownSec: 12.4, longestHeadDownSec: 6, smileMean: 0.12, expressionRange: 0.08 };

test('MetricsInput: 카메라 값은 숫자만 받고, 흐름과 칸별 값은 버린다', () => {
  const m = MetricsInput.parse({ ...base, camera: { ...camera, timeline: { binMs: 2000, looking: [1, 0.5, null] }, landmarks: [[0.1, 0.2, 0.3]], frames: 300 } });
  assert.equal(m.camera?.cameraRatio, 0.31);
  assert.deepEqual(m.camera?.timeline, { binMs: 0, looking: [] });
  assert.equal('landmarks' in (m.camera ?? {}), false);
  // 모양이 틀린 카메라 값은 버리고 평가는 이어 간다
  assert.equal(MetricsInput.parse({ ...base, camera: { cameraRatio: 5 } }).camera, undefined);
  assert.equal(MetricsInput.parse(base).camera, undefined);
});

test('evaluatePrompt: 믿을 만한 카메라 값은 점수에 넣지 말라는 참고로만 넘긴다', () => {
  const metrics = MetricsInput.parse({ ...base, camera }) as never;
  const p = evaluatePrompt({ target, insight, question, transcript: '저는 구매 일을 오래 해 왔습니다.', metrics, profileDigest: '' });
  assert.match(p, /\(참고, 화상면접 연습 카메라\) 카메라를 본 비율 31%, 화면 아래를 본 비율 55%, 고개 숙인 시간 12.4초/);
  assert.match(p, /점수\(deliveryScore 포함\)에는 넣지 말고/);
  // 보정을 못 했으면 넘기지 않는다
  const uncal = MetricsInput.parse({ ...base, camera: { ...camera, calibrated: false } }) as never;
  assert.doesNotMatch(evaluatePrompt({ target, insight, question, transcript: '저는 구매 일을 오래 해 왔습니다.', metrics: uncal, profileDigest: '' }), /화상면접 연습 카메라/);
  assert.doesNotMatch(evaluatePrompt({ target, insight, question, transcript: '저는 구매 일을 오래 해 왔습니다.', metrics: base as never, profileDigest: '' }), /화상면접 연습 카메라/);
});
