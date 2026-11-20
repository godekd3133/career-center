import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installBrowser, installNudgeDue, installSteps } from '../src/installNudge.ts';

const GALAXY_CHROME = 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36';
const GALAXY_SAMSUNG = 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36';
const KAKAO = 'Mozilla/5.0 (Linux; Android 14; SM-S921N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/129.0.0.0 Mobile Safari/537.36 KAKAOTALK 10.8.0';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36';

test('홈 화면 안내: 안드로이드 브라우저에서 처음 한 번만', () => {
  const base = { userAgent: GALAXY_CHROME, standalone: false, native: false, seen: false };
  assert.equal(installNudgeDue(base), true);
  assert.equal(installNudgeDue({ ...base, seen: true }), false);
  assert.equal(installNudgeDue({ ...base, standalone: true }), false);
  assert.equal(installNudgeDue({ ...base, native: true }), false);
  assert.equal(installNudgeDue({ ...base, userAgent: IPHONE }), false);
  assert.equal(installNudgeDue({ ...base, userAgent: MAC }), false);
});

test('홈 화면 안내: 브라우저마다 누를 곳이 다르다', () => {
  assert.equal(installBrowser(GALAXY_CHROME), 'chrome');
  assert.equal(installBrowser(GALAXY_SAMSUNG), 'samsung');
  assert.equal(installBrowser(KAKAO), 'in-app');
  assert.match(installSteps('samsung'), /현재 페이지 추가/);
  assert.match(installSteps('in-app'), /다른 브라우저로 열기/);
  for (const b of ['chrome', 'samsung', 'in-app', 'other'] as const) assert.doesNotMatch(installSteps(b), /·/);
});
