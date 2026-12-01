import { test } from 'node:test';
import assert from 'node:assert/strict';

// 이 기기 저장소를 흉내 낸다 (답하기 설정은 localStorage에만 둔다)
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};
store.set('cc.thinkFirst', '1');
store.set('cc.answerPrefs', JSON.stringify({ answerTime: 'forever', thinkSec: 12 }));

const { DEFAULT_ANSWER_PREFS, readAnswerPrefs, writeAnswerPrefs } = await import('../src/lib/answerPrefs.ts');

test('답하기 설정 기본값: 질문 듣기만 하기와 말 막힘 빼기는 꺼짐, 답 시간 보통, 생각할 시간 5초', () => {
  assert.equal(DEFAULT_ANSWER_PREFS.listenOnly, false);
  assert.equal(DEFAULT_ANSWER_PREFS.fluencyExempt, false);
  assert.equal(DEFAULT_ANSWER_PREFS.answerTime, 'normal');
  assert.equal(DEFAULT_ANSWER_PREFS.thinkSec, 5);
  assert.equal(DEFAULT_ANSWER_PREFS.keepSilenceStop, true);
});

test('예전 생각할 시간 켜기를 이어 읽고, 깨진 값은 기본값으로 읽는다', () => {
  const p = readAnswerPrefs();
  assert.equal(p.thinkFirst, true);
  assert.equal(p.answerTime, 'normal');
  assert.equal(p.thinkSec, 5);
});

test('바꾼 설정은 이 기기에 저장하고, 생각할 시간 켜기는 예전 이름으로 남긴다', () => {
  writeAnswerPrefs({ answerTime: 'off', thinkSec: 30, thinkFirst: false, listenOnly: true });
  const saved = JSON.parse(store.get('cc.answerPrefs')!);
  assert.equal(saved.answerTime, 'off');
  assert.equal(saved.thinkSec, 30);
  assert.equal(saved.listenOnly, true);
  assert.equal('thinkFirst' in saved, false);
  assert.equal(store.has('cc.thinkFirst'), false);
  assert.equal(readAnswerPrefs().answerTime, 'off');
});
