import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSpeech, detectFillers, detectRepetitions, practiceQuestFor, updateWeaknessMap } from '../src/index.ts';

test('더듬음: 같은 말 되풀이와 음절 더듬음을 잡는다', () => {
  assert.deepEqual(detectRepetitions('저 저 저는 백엔드 지원자입니다'), ['저 저 저는']);
  assert.deepEqual(detectRepetitions('그 그 그러니까 저희 팀은'), ['그 그 그러니까']);
  assert.deepEqual(detectRepetitions('제가 데, 데이터베이스 설계를 맡았습니다'), ['데 → 데이터베이스']);
  assert.deepEqual(detectRepetitions('그 그러니까 제가 맡은 건'), ['그 → 그러니까']);
});

test('말 고침: "아니"로 고쳐 말한 곳', () => {
  assert.deepEqual(detectRepetitions('작년에, 아니 재작년에 했던 프로젝트입니다'), ['작년에 → 아니 재작년에']);
});

test('더듬음이 아닌 것: 강조 반복과 평범한 지시어', () => {
  assert.deepEqual(detectRepetitions('정말 정말 중요한 일이었고 하나 하나 확인했습니다'), []);
  assert.deepEqual(detectRepetitions('그 그룹에서 이 이슈를 맡았습니다'), [], '"그 그룹"은 정상 문장');
  assert.deepEqual(detectRepetitions('저는 동아리 예약 서비스에서 중복 예약 문제를 해결했습니다'), []);
});

test('말버릇: 더듬은 지시어는 말버릇으로 세지 않고, "에"와 길게 끈 소리는 센다', () => {
  const stutter = Object.fromEntries(detectFillers('저 저 저는 그 그 그러니까').map((h) => [h.word, h.count]));
  assert.equal(stutter['저'], undefined);
  assert.equal(stutter['그'], undefined);
  const drawl = Object.fromEntries(detectFillers('음~~ 그게 어... 저는 에 그 부분을 맡았습니다').map((h) => [h.word, h.count]));
  assert.equal(drawl['음'], 1);
  assert.equal(drawl['어'], 1);
  assert.equal(drawl['에'], 1);
});

test('침묵: 2.5초 넘으면 긴 멈춤, 1.2~2.5초는 짧은 머뭇거림으로 따로 센다', () => {
  const base = { transcript: '저는 예약 서비스에서 중복 예약 문제를 해결했고 그 결과 중복 예약이 없어졌습니다', durationMs: 60_000, timeLimitSec: 90 };
  const hesitant = analyzeSpeech({ ...base, pauses: [1500, 1800, 1400, 2000].map((d, i) => ({ startMs: 5000 + i * 10_000, durationMs: d })) });
  assert.equal(hesitant.shortPauses, 4);
  assert.equal(hesitant.longPauses, 0);
  assert.ok(hesitant.notes.some((n) => n.includes('머뭇거린')));
  const silent = analyzeSpeech({ ...base, pauses: [{ startMs: 5000, durationMs: 3500 }] });
  assert.equal(silent.longPauses, 1);
  assert.equal(silent.shortPauses, 0);
  const calm = analyzeSpeech({ ...base, pauses: [{ startMs: 20_000, durationMs: 1300 }] });
  assert.ok(!calm.notes.some((n) => n.includes('머뭇거린')), '한두 번 숨 고르는 건 지적하지 않는다');
});

test('흐린 말끝은 말버릇과 따로 센다', () => {
  const m = analyzeSpeech({ transcript: '도움이 됐던 것 같습니다. 잘한 것 같습니다', durationMs: 20_000, timeLimitSec: 60 });
  assert.equal(m.hedgeCount, 2);
  assert.equal(m.fillers.find((f) => f.word.includes('같습니다')), undefined);
});

test('교정 고리: 더듬음과 머뭇거림이 약점 지도에 쌓이고 연습 과제로 이어진다', () => {
  const m = analyzeSpeech({ transcript: '저 저 저는 그 그 그러니까 데, 데이터를 맡았습니다', durationMs: 60_000, timeLimitSec: 90, pauses: [1500, 1600, 1400, 1800].map((d, i) => ({ startMs: 3000 + i * 9000, durationMs: d })) });
  const a = { questionId: 'q', question: {} as never, transcript: '', rawTranscript: '', segments: [], pauses: [], durationMs: 60_000, metrics: m };
  const map = updateWeaknessMap({}, [a], '2026-10-01T00:00:00Z');
  assert.equal(map['speech:stutter'].severity, 100);
  assert.equal(map['speech:hesitate'].severity, 100);
  assert.match(practiceQuestFor(map['speech:stutter']).title, /한 박자/);
  // 다음 면접에서 매끄럽게 말하면 약해진다
  const smooth = analyzeSpeech({ transcript: '저는 데이터 정합성 문제를 맡아 해결했습니다', durationMs: 60_000, timeLimitSec: 90 });
  const next = updateWeaknessMap(map, [{ ...a, metrics: smooth }], '2026-10-02T00:00:00Z');
  assert.equal(next['speech:stutter'].severity, 50);
});
