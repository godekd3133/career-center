import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canStreamAudio, isAppleWebKit, liveSpeech, LIVE_SPEECH_WAIT_MS, within } from '../src/lib/voiceStream.ts';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  ipadDesktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  chrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  iosChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
};

test('애플 웹킷 가리기: 아이폰, 아이패드(데스크톱처럼 보여도), 맥 사파리는 MediaSource를 쓰지 않는다', () => {
  assert.equal(isAppleWebKit(UA.iphone, 5), true);
  assert.equal(isAppleWebKit(UA.iosChrome, 5), true, 'iOS 크롬도 웹킷');
  assert.equal(isAppleWebKit(UA.ipadDesktop, 5), true);
  assert.equal(isAppleWebKit(UA.macSafari, 0), true);
  assert.equal(isAppleWebKit(UA.chrome, 0), false);
  assert.equal(isAppleWebKit(UA.android, 5), false);
});

test('받는 대로 틀기: mp3이고 MediaSource가 mp3를 받을 때만, 애플 웹킷과 WAV는 다 받고 튼다', () => {
  const yes = { isTypeSupported: (t: string) => t === 'audio/mpeg' };
  const no = { isTypeSupported: () => false };
  assert.equal(canStreamAudio('audio/mpeg', { mse: yes, apple: false }), true);
  assert.equal(canStreamAudio('audio/mpeg', { mse: yes, apple: true }), false);
  assert.equal(canStreamAudio('audio/mpeg', { mse: null, apple: false }), false);
  assert.equal(canStreamAudio('audio/mpeg', { mse: no, apple: false }), false);
  assert.equal(canStreamAudio('audio/wav', { mse: yes, apple: false }), false, '구글 목소리 WAV');
  assert.equal(canStreamAudio(null, { mse: yes, apple: false }), false);
});

test('시간 한도: 한도 안에 오면 그 값, 넘으면 late. 한도가 없으면 끝까지 기다린다', async () => {
  const later = (ms: number, v: string) => new Promise<string>((r) => setTimeout(() => r(v), ms));
  assert.equal(await within(later(5, 'server'), 100), 'server');
  assert.equal(await within(later(80, 'server'), 10), 'late');
  assert.equal(await within(later(20, 'server')), 'server');
  await assert.rejects(within(Promise.reject(new Error('x')), 50));
});

test('꼬리질문만 시간 한도를 둔다', () => {
  assert.deepEqual(liveSpeech({ followUp: { quote: '87번' } }), { waitMs: LIVE_SPEECH_WAIT_MS });
  assert.equal(liveSpeech({}), undefined);
  assert.equal(LIVE_SPEECH_WAIT_MS, 2500);
});
