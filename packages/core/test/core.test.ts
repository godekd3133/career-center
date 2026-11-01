import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSpeech, detectFillers, detectRepetitions, detectPauses, generateAptitudeSet, scoreAptitude, scorePersonality, PERSONALITY_ITEMS, jsonSchemaOf, AnswerFeedback } from '../src/index.ts';

test('필러워드: 음/어와 반복된 약한 필러만 센다', () => {
  const hits = detectFillers('음 저는 어 그 프로젝트에서 약간 막 약간 성능을 개선했습니다');
  const map = Object.fromEntries(hits.map((h) => [h.word, h.count]));
  assert.equal(map['음'], 1);
  assert.equal(map['어'], 1);
  assert.equal(map['약간'], 2);
  assert.equal(map['그'], undefined, '한 번 나온 "그"는 지시어일 수 있어 제외');
});

test('반복/말 고침 감지', () => {
  const reps = detectRepetitions('제가 제가 맡은 역할은 개발을, 개발자로서');
  assert.ok(reps.includes('제가 제가'));
  assert.ok(reps.some((r) => r.includes('→')));
});

test('침묵 구간: 끝의 침묵은 제외', () => {
  const levels = [5, 5, 0, 0, 0, 0, 5, 5, 0, 0, 0, 0, 0];
  const pauses = detectPauses(levels, 500, 1);
  assert.deepEqual(pauses, [{ startMs: 1000, durationMs: 2000 }]);
});

test('analyzeSpeech: 시간 초과와 중간결과 필러 반영', () => {
  const m = analyzeSpeech({
    transcript: '저는 백엔드 개발자로서 결제 시스템을 개선했습니다',
    rawTranscript: '음 저는 어 백엔드 개발자로서 음 결제 시스템을 개선했습니다',
    durationMs: 130_000,
    timeLimitSec: 90,
    pauses: [{ startMs: 20_000, durationMs: 4000 }],
    verbatim: true,
  });
  assert.equal(m.timeStatus, 'over');
  assert.equal(m.overBySec, 40);
  assert.equal(m.fillerTotal, 3);
  assert.equal(m.longPauses, 1);
  assert.ok(m.deliveryScore < 90);
});

test('적성검사: 시드가 같으면 같은 문제, 정답 인덱스 유효', () => {
  const a = generateAptitudeSet(42, 2);
  const b = generateAptitudeSet(42, 2);
  assert.deepEqual(a, b);
  for (const q of a) {
    assert.equal(q.choices.length, 5);
    assert.equal(new Set(q.choices).size, 5, `중복 보기: ${q.prompt}`);
    assert.ok(q.answerIndex >= 0 && q.answerIndex < 5);
  }
  const picks = Object.fromEntries(a.map((q) => [q.id, { choice: q.answerIndex, ms: 1000 }]));
  assert.equal(scoreAptitude(a, picks).correct, a.length);
});

test('적성검사: 여러 시드에서 보기 중복 없음', () => {
  for (let s = 1; s < 200; s++) for (const q of generateAptitudeSet(s, 3)) assert.equal(new Set(q.choices).size, 5, `seed ${s}: ${q.prompt} ${q.choices}`);
});

test('인성검사: 일관성·과장응답 경고', () => {
  const answers: Record<string, number> = {};
  for (const i of PERSONALITY_ITEMS) answers[i.id] = 5;
  const r = scorePersonality(answers, PERSONALITY_ITEMS.length * 3000);
  assert.ok(r.lieScore === 100);
  assert.ok(r.warnings.some((w) => w.includes('좋게만 보이려는')));
});

test('구조화 출력 JSON Schema 생성', () => {
  const s = jsonSchemaOf(AnswerFeedback) as { type: string; required: string[] };
  assert.equal(s.type, 'object');
  assert.ok(s.required.includes('followUpQuestion'));
});
