import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeLanguage, type Morph } from '@cc/core';
import { analyzeOnDevice, canAutoDownload, downloadAsk, KIWI_FILES, modelReady, onCellular, pickMorphs, toMorphs, type DeviceEnv } from '../src/lib/morph.ts';
import { KIWI_DEVICE_FILES } from '../../server/src/local-speech.ts';

// "거 같아요 사실 좀 어려웠던 것 같습니다." 를 Kiwi(0.24.0, 기기 구성)가 나눈 결과
const KIWI_TOKENS = [
  { str: '거', tag: 'NNB', start: 0, len: 1, sentPosition: 0, wordPosition: 0, lineNumber: 0, score: 0 },
  { str: '같', tag: 'VA', sentPosition: 0 },
  { str: '어요', tag: 'EF', sentPosition: 0 },
  { str: '사실', tag: 'MAG', sentPosition: 1 },
  { str: '좀', tag: 'MAG', sentPosition: 1 },
  { str: '어렵', tag: 'VA-I', sentPosition: 1 },
  { str: '었', tag: 'EP', sentPosition: 1 },
  { str: '던', tag: 'ETM', sentPosition: 1 },
  { str: '것', tag: 'NNB', sentPosition: 1 },
  { str: '같', tag: 'VA', sentPosition: 1 },
  { str: '습니다', tag: 'EF', sentPosition: 1 },
  { str: '.', tag: 'SF', sentPosition: 1 },
];

test('toMorphs: Kiwi 토큰을 서버 /api/speech/morphs와 같은 모양으로 바꾼다', () => {
  const morphs = toMorphs(KIWI_TOKENS);
  assert.deepEqual(morphs[0], { form: '거', tag: 'NNB', sent: 0 });
  assert.deepEqual(Object.keys(morphs[0]).sort(), ['form', 'sent', 'tag']);
  assert.equal(morphs.length, KIWI_TOKENS.length);
  // core 분석이 그대로 받는다: "거 같아요", "것 같습니다" 두 번 흐린 말끝
  const lang = analyzeLanguage(morphs);
  assert.equal(lang.sentences, 2);
  assert.equal(lang.hedgeCount, 2);
});

const SERVER: Morph[] = [{ form: '서버', tag: 'NNG', sent: 0 }];
const DEVICE: Morph[] = [{ form: '기기', tag: 'NNG', sent: 0 }];

test('pickMorphs: 서버 결과가 있으면 서버 것을 쓴다', async () => {
  let deviceCalled = false;
  const got = await pickMorphs({ server: async () => SERVER, device: async () => ((deviceCalled = true), DEVICE) });
  assert.equal(got, SERVER);
  assert.equal(deviceCalled, false);
});

test('pickMorphs: 서버가 없거나 실패하면 기기 안 결과', async () => {
  assert.equal(await pickMorphs({ server: async () => null, device: async () => DEVICE }), DEVICE);
  assert.equal(await pickMorphs({ server: () => Promise.reject(new Error('연결 끊김')), device: async () => DEVICE }), DEVICE);
  assert.equal(await pickMorphs({ server: async () => [], device: async () => DEVICE }), DEVICE);
});

test('pickMorphs: 둘 다 없으면 null (규칙으로 센다)', async () => {
  assert.equal(await pickMorphs({ server: async () => null, device: async () => null }), null);
  assert.equal(await pickMorphs({ server: async () => null, device: () => Promise.reject(new Error('메모리 부족')) }), null);
});

test('모델이 없는 곳(IndexedDB, Worker 없음)에서는 기기 분석이 조용히 null', async () => {
  assert.equal(await modelReady(), false);
  assert.equal(await analyzeOnDevice('아마 그런 것 같습니다'), null);
  assert.equal(await pickMorphs({ server: async () => null, device: () => analyzeOnDevice('아마 그런 것 같습니다') }), null);
});

const DESKTOP: DeviceEnv = { native: false, mobile: false };

test('canAutoDownload: 설정에서 고른 값이 먼저', () => {
  assert.equal(canAutoDownload('on', { native: true, mobile: true, connectionType: 'cellular' }), true);
  assert.equal(canAutoDownload('off', DESKTOP), false);
});

test('canAutoDownload: 고르지 않았으면 컴퓨터 브라우저에서 데이터 걱정이 없을 때만', () => {
  assert.equal(canAutoDownload('auto', DESKTOP), true);
  assert.equal(canAutoDownload('auto', { ...DESKTOP, deviceMemory: 8, effectiveType: '4g' }), true);
  assert.equal(canAutoDownload('auto', { ...DESKTOP, native: true }), false);
  assert.equal(canAutoDownload('auto', { ...DESKTOP, mobile: true }), false);
  assert.equal(canAutoDownload('auto', { ...DESKTOP, saveData: true }), false);
  assert.equal(canAutoDownload('auto', { ...DESKTOP, connectionType: 'cellular' }), false);
  assert.equal(canAutoDownload('auto', { ...DESKTOP, effectiveType: '3g' }), false);
  assert.equal(canAutoDownload('auto', { ...DESKTOP, effectiveType: 'slow-2g' }), false);
  assert.equal(canAutoDownload('auto', { ...DESKTOP, deviceMemory: 2 }), false);
});

test('onCellular: 모바일 데이터라고 알려 줄 때만 묻는다', () => {
  assert.equal(onCellular({ connectionType: 'cellular' }), true);
  assert.equal(onCellular({ connectionType: 'wifi' }), false);
  assert.equal(onCellular({}), false);
});

test('기기가 받는 모델 파일 목록이 서버가 내주는 목록과 같다', () => {
  assert.deepEqual([...KIWI_FILES], [...KIWI_DEVICE_FILES]);
});

test('downloadAsk: 휴대폰에서 연결 종류를 모르면 받기 전에 묻는다', () => {
  assert.match(downloadAsk({ native: false, mobile: false, connectionType: 'cellular' }, 84) ?? '', /데이터로 84MB/);
  assert.match(downloadAsk({ native: true, mobile: true }, 84) ?? '', /와이파이가 아니면/);
  assert.equal(downloadAsk({ native: true, mobile: true, connectionType: 'wifi' }, 84), null);
  assert.equal(downloadAsk({ native: false, mobile: false }, 84), null);
});
