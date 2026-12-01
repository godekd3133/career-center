import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  APTITUDE_LABEL,
  DIAGRAM_RULES,
  EXAM_FORMATS,
  applyChain,
  aptitudeDrillHref,
  cellsKey,
  checkMemory,
  emotionTrials,
  examForCompany,
  generateDrill,
  generateExam,
  generateMixedSet,
  isAsymmetric,
  isGoodDeck,
  memoryRound,
  mirrorX,
  nextMemoryLevel,
  practiceQuestFor,
  rewardGame,
  rotateCW,
  rotateTimes,
  scoreEmotion,
  scoreExam,
  scoreMemory,
  scoreReward,
  scoreSwitch,
  switchAnswer,
  switchTrials,
  todayTasks,
  topWeaknesses,
  updateWeaknessFromAptitude,
  type AptitudeKind,
  type AptitudeQuestion,
  type Glyph,
  type ExamPicks,
} from '../src/index.ts';

const KINDS = Object.keys(APTITUDE_LABEL) as AptitudeKind[];

function checkQuestion(q: AptitudeQuestion) {
  assert.ok(q.answerIndex >= 0 && q.answerIndex < q.choices.length, `${q.id} 정답 위치`);
  assert.equal(new Set(q.choices).size, q.choices.length, `${q.id} 보기가 겹치면 안 돼요: ${q.choices.join(' | ')}`);
  if (q.choiceVisuals) {
    assert.equal(q.choiceVisuals.length, q.choices.length);
    const keys = q.choiceVisuals.map((v) => JSON.stringify(v.type === 'shape' ? cellsKey(v.shape.cells) : v.glyph));
    assert.equal(new Set(keys).size, keys.length, `${q.id} 그림 보기가 겹치면 안 돼요`);
  }
}

test('모든 유형: 여러 시드에서 보기 5개, 정답 하나, 겹치는 보기 없음', () => {
  for (let seed = 1; seed <= 60; seed++) {
    for (const q of generateMixedSet(seed, KINDS, KINDS.length * 2)) {
      assert.equal(q.choices.length, 5, `${q.kind} 보기 수`);
      checkQuestion(q);
    }
  }
});

test('같은 시드면 같은 문제, 다른 시드면 다른 문제', () => {
  const a = generateMixedSet(7, ['figure', 'spatial', 'diagram'], 6);
  const b = generateMixedSet(7, ['figure', 'spatial', 'diagram'], 6);
  const c = generateMixedSet(8, ['figure', 'spatial', 'diagram'], 6);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('공간 지각: 회전과 뒤집기 계산', () => {
  const L: [number, number][] = [[0, 0], [0, 1], [0, 2], [1, 2]];
  // 시계 방향 90도: 세로 L이 누운 모양이 된다
  assert.equal(cellsKey(rotateCW(L)), cellsKey([[0, 0], [1, 0], [2, 0], [0, 1]]));
  assert.equal(cellsKey(rotateTimes(L, 4)), cellsKey(L));
  assert.equal(cellsKey(mirrorX(mirrorX(L))), cellsKey(L));
  assert.ok(isAsymmetric(L));
  assert.ok(!isAsymmetric([[0, 0], [1, 0], [0, 1], [1, 1]]), '정사각형은 돌려도 같다');
});

test('공간 지각: 정답 보기는 문제의 변환 결과와 같다', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const [q] = generateMixedSet(seed, ['spatial'], 1);
    assert.equal(q.visual?.type, 'shape');
    if (q.visual?.type !== 'shape') continue;
    const piece = q.visual.shape.cells;
    const answer = q.choiceVisuals![q.answerIndex];
    assert.equal(answer.type, 'shape');
    if (answer.type !== 'shape') continue;
    const expected =
      q.prompt.includes('뒤집은 뒤') ? rotateTimes(mirrorX(piece), 1)
      : q.prompt.includes('좌우로 뒤집은') ? mirrorX(piece)
      : q.prompt.includes('반대 방향') ? rotateTimes(piece, 3)
      : q.prompt.includes('180도') ? rotateTimes(piece, 2)
      : rotateTimes(piece, 1);
    assert.equal(cellsKey(answer.shape.cells), cellsKey(expected), q.prompt);
  }
});

test('도형 추리: 정답이 빈칸 규칙과 맞다 (줄마다 모양 같음)', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const [q] = generateMixedSet(seed, ['figure'], 1);
    if (q.visual?.type !== 'matrix') assert.fail('행렬 그림이 있어야 해요');
    const cells = q.visual.cells;
    assert.equal(cells.length, 9);
    assert.equal(cells[8], null);
    const answer = q.choiceVisuals![q.answerIndex];
    if (answer.type !== 'glyph') assert.fail('보기는 도형');
    const row = [cells[6], cells[7]] as Glyph[];
    assert.ok(row.every((g) => g.shape === answer.glyph.shape), '마지막 줄과 같은 모양');
  }
});

test('도식 추리: 규칙을 차례로 적용한 답이 정답', () => {
  const rule = (id: string) => DIAGRAM_RULES.find((r) => r.id === id)!;
  assert.equal(applyChain('CDEF', [rule('swap12')]), 'DCEF');
  assert.equal(applyChain('CDEF', [rule('reverse'), rule('plus1')]), 'GFED');
  assert.equal(applyChain('CDEF', [rule('rotl'), rule('odd1')]), 'EEGC');
  for (let seed = 1; seed <= 30; seed++) {
    const [q] = generateMixedSet(seed, ['diagram'], 1);
    if (q.visual?.type !== 'diagram') assert.fail('도식 그림');
    for (const ex of q.visual.examples) assert.equal(ex.output.length, 4);
    assert.match(q.choices[q.answerIndex], /^[A-Z]{4}$/);
  }
});

test('기업형 모의검사: 영역별 문항 수와 시간이 형식대로', () => {
  for (const f of EXAM_FORMATS) {
    const exam = generateExam(f, 123);
    assert.equal(exam.sections.length, f.sections.length);
    exam.sections.forEach((s, i) => {
      assert.equal(s.questions.length, f.sections[i].count);
      assert.ok(s.questions.every((q) => f.sections[i].kinds.includes(q.kind)), `${f.id} ${s.title} 유형`);
      s.questions.forEach(checkQuestion);
    });
    const ids = exam.sections.flatMap((s) => s.questions.map((q) => q.id));
    assert.equal(new Set(ids).size, ids.length, `${f.id} 문제 id가 겹치면 안 돼요`);
  }
});

test('회사 이름과 공고로 형식 찾기', () => {
  assert.equal(examForCompany('삼성전자')?.id, 'gsat');
  assert.equal(examForCompany('SK하이닉스')?.id, 'skct');
  assert.equal(examForCompany('LG에너지솔루션')?.id, 'lg');
  assert.equal(examForCompany('롯데칠성음료')?.id, 'ltab');
  assert.equal(examForCompany('토스'), null);
  assert.equal(examForCompany('어떤회사', '전형: 서류 → SKCT → 면접')?.id, 'skct');
  assert.equal(examForCompany('SKT 아닌 회사', '인적성 GSAT')?.id, 'gsat', '공고에 적힌 검사 이름이 먼저');
});

test('채점: 영역별 점수와 틀린 유형', () => {
  const exam = generateExam(EXAM_FORMATS[0], 5);
  const picks: ExamPicks = {};
  for (const s of exam.sections)
    for (const q of s.questions) picks[q.id] = { choice: q.kind === 'diagram' ? (q.answerIndex + 1) % 5 : q.answerIndex, ms: 1000 };
  const r = scoreExam(exam, picks);
  assert.equal(r.total, 25);
  assert.equal(r.sections[0].correct, 10);
  assert.deepEqual(r.missedKinds, ['diagram']);
  assert.ok(r.sections[1].correct < 15);
});

test('틀린 유형 다시 풀기: 고른 유형만 나온다', () => {
  const d = generateDrill(['figure', 'logic'], 9);
  const qs = d.sections[0].questions;
  assert.equal(qs.length, 6);
  assert.ok(qs.every((q) => q.kind === 'figure' || q.kind === 'logic'));
  assert.equal(generateDrill(['spatial'], 1).sections[0].title, '공간 지각 다시 풀기');
  assert.ok(generateDrill(['없는유형' as AptitudeKind], 1).sections[0].questions.length > 0, '이상한 값이 와도 멈추지 않는다');
});

test('약점 지도: 자주 틀리는 유형이 쌓이고 연습 과제로 이어진다', () => {
  const bad = { correct: 1, total: 5, byKind: [{ kind: 'figure' as const, label: '도형 추리', correct: 1, total: 5, avgSec: 30 }, { kind: 'logic' as const, label: '언어 추리', correct: 5, total: 5, avgSec: 20 }, { kind: 'data' as const, label: '자료 해석', correct: 0, total: 1, avgSec: 20 }] };
  let map = updateWeaknessFromAptitude({}, bad, '2026-10-01T00:00:00.000Z');
  map = updateWeaknessFromAptitude(map, bad, '2026-10-02T00:00:00.000Z');
  assert.equal(map['aptitude:figure'].severity, 100);
  assert.equal(map['aptitude:logic'].severity, 0);
  assert.equal(map['aptitude:data'], undefined, '한 문제만 푼 유형은 아직 판단하지 않는다');
  assert.equal(topWeaknesses(map, 1).length, 0, '두 번 본 것으로는 상위 약점에 올리지 않는다');
  map = updateWeaknessFromAptitude(map, bad, '2026-10-03T00:00:00.000Z');
  const top = topWeaknesses(map, 1)[0];
  assert.equal(top.key, 'aptitude:figure');
  const quest = practiceQuestFor(top);
  assert.match(quest.title, /도형 추리/);
  assert.equal(quest.category, 'practice');
  const tasks = todayTasks({ goals: [], cards: [], quests: [], sessions: [], weakness: map });
  assert.equal(tasks.find((t) => t.kind === 'practice')?.href, aptitudeDrillHref(['figure']));
  // 맞히기 시작하면 줄어든다
  const good = { ...bad, byKind: [{ ...bad.byKind[0], correct: 5 }] };
  for (let i = 0; i < 6; i++) map = updateWeaknessFromAptitude(map, good);
  assert.ok(map['aptitude:figure'].severity < 34);
});

test('도형 위치 기억: 칸이 겹치지 않고, 정확히 눌러야 통과', () => {
  const r = memoryRound(1, 0, 5);
  assert.equal(r.cells.length, 5);
  assert.equal(new Set(r.cells).size, 5);
  assert.ok(r.cells.every((c) => c >= 0 && c < r.size * r.size));
  assert.equal(memoryRound(1, 0, 8).size, 5, '많아지면 판이 커진다');
  assert.ok(checkMemory([1, 5, 9], [9, 1, 5]).ok);
  assert.ok(!checkMemory([1, 5, 9], [1, 5]).ok);
  assert.ok(!checkMemory([1, 5], [1, 5, 6]).ok);
  assert.equal(nextMemoryLevel(3, true), 4);
  assert.equal(nextMemoryLevel(2, false), 2);
  const s = scoreMemory([{ level: 3, ok: true }, { level: 4, ok: true }, { level: 5, ok: false }, { level: 4, ok: true }]);
  assert.equal(s.best, 4);
  assert.equal(s.accuracy, 75);
});

test('규칙 바꾸기: 정답 판정과 전환 비용', () => {
  assert.equal(switchAnswer({ digit: 3, rule: 'parity', switched: false }), 'left');
  assert.equal(switchAnswer({ digit: 8, rule: 'parity', switched: false }), 'right');
  assert.equal(switchAnswer({ digit: 3, rule: 'size', switched: false }), 'left');
  assert.equal(switchAnswer({ digit: 7, rule: 'size', switched: false }), 'right');
  const trials = switchTrials(4);
  assert.equal(trials.length, 20);
  assert.ok(!trials[0].switched && !trials[1].switched);
  assert.ok(trials.some((t) => t.switched));
  assert.ok(trials.every((t) => t.digit !== 5));
  const res = trials.map((t) => ({ side: switchAnswer(t), ms: t.switched ? 900 : 600 }));
  const s = scoreSwitch(trials, res);
  assert.equal(s.accuracy, 100);
  assert.equal(s.switchCost, 300);
});

test('감정 맞히기: 보기에 정답이 있고 상황 문제가 섞인다', () => {
  const trials = emotionTrials(3);
  assert.equal(trials.length, 12);
  assert.ok(trials.some((t) => t.kind === 'story'));
  assert.ok(trials.every((t) => t.choices.includes(t.emotion) && new Set(t.choices).size === 4));
  const s = scoreEmotion(trials, trials.map((t, i) => ({ emotion: i === 0 ? t.choices.find((c) => c !== t.emotion)! : t.emotion, ms: 1500 })));
  assert.equal(s.correct, 11);
  assert.deepEqual(s.missed, [trials[0].emotion]);
});

test('보상 고르기: 꾸준한 상자는 남고 큰 상자는 잃는다', () => {
  const g = rewardGame(11);
  const good = [0, 1, 2, 3].filter((d) => isGoodDeck(g, d));
  const bad = [0, 1, 2, 3].filter((d) => !isGoodDeck(g, d));
  assert.equal(good.length, 2);
  const allGood = scoreReward(g, Array.from({ length: 30 }, (_, i) => good[i % 2]));
  const allBad = scoreReward(g, Array.from({ length: 30 }, (_, i) => bad[i % 2]));
  assert.ok(allGood.gained > 0, `꾸준한 상자 ${allGood.gained}`);
  assert.ok(allBad.gained < 0, `큰 상자 ${allBad.gained}`);
  const learner = scoreReward(g, [...Array.from({ length: 10 }, () => bad[0]), ...Array.from({ length: 20 }, () => good[0])]);
  assert.equal(learner.early, 0);
  assert.equal(learner.late, 100);
  assert.ok(learner.score > allBad.score);
});
