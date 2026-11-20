import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phraseStretch, rehearsedFindings, repeatedPhrases, smoothestStretch } from '../src/rehearsed.ts';
import { debateHabitOf, isPublicOrg } from '../src/publicInterview.ts';
import type { PauseSpan, TimedSegment } from '../src/types.ts';

const A1 = '민원인이 화를 내셨을 때 끝까지 들어 드렸습니다. 그것이 공공기관 직원으로서 신뢰를 주는 길이라고 생각했습니다.';
const A2 = '규정을 먼저 확인하고 팀장님께 말씀드렸어요. 결국 신뢰를 주는 길이라고 생각했습니다.';
const A3 = '봉사 동아리에서 회계를 맡았습니다, 영수증을 하나하나 맞췄고 그게 신뢰를 주는 길이라고 생각했습니다!';

test('세 답에 똑같이 나온 말을 찾고 몇 번 답인지 알려 준다', () => {
  const out = repeatedPhrases([
    { n: 1, text: A1 },
    { n: 2, text: A2 },
    { n: 3, text: A3 },
  ]);
  assert.equal(out[0].phrase, '신뢰를 주는 길이라고 생각했습니다');
  assert.deepEqual(out[0].answers, [1, 2, 3]);
});

test('한 답 안에서만 되풀이했거나 누구나 쓰는 짧은 말은 잡지 않는다', () => {
  const out = repeatedPhrases([
    { n: 1, text: '제가 할 수 있는 일을 했습니다. 제가 할 수 있는 일을 했습니다. 정말 오래 걸린 회계 정리 작업이었습니다.' },
    { n: 2, text: '그때도 할 수 있는 일을 했어요.' },
  ]);
  assert.deepEqual(out, []);
});

test('긴 말 안에 든 짧은 말은 더 많은 답에 나왔을 때만 따로 남긴다', () => {
  const long = '고객 입장에서 한 번 더 생각하는 것이 중요하다고 배웠습니다';
  const out = repeatedPhrases([
    { n: 1, text: `처음엔 몰랐지만 ${long}.` },
    { n: 2, text: `그 일로 ${long}.` },
    { n: 3, text: '역시 한 번 더 생각하는 것이 중요하다고 배웠습니다.' },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].phrase, '한 번 더 생각하는 것이 중요하다고 배웠습니다');
  assert.deepEqual(out[0].answers, [1, 2, 3]);
});

// 앞은 천천히 끊어 가며, 외운 문장 구간은 빠르고 끊김 없이
const segs: TimedSegment[] = [
  { text: '음 그때 저는', startMs: 0, endMs: 2000 },
  { text: '민원 창구에서 일했는데요', startMs: 4500, endMs: 7500 },
  { text: '어르신이 서류를 못 찾으셔서', startMs: 9500, endMs: 12500 },
  { text: '공공기관 직원으로서 신뢰를 주는 길이라고 생각했습니다', startMs: 12600, endMs: 15600 },
  { text: '그래서 같이 찾아 드렸어요', startMs: 18000, endMs: 21000 },
];
const pauses: PauseSpan[] = [
  { startMs: 2000, durationMs: 2500 },
  { startMs: 7500, durationMs: 2000 },
  { startMs: 15600, durationMs: 2400 },
];

test('되풀이된 말이 나온 구간만 빨라지고 끊김이 없어졌는지 잰다', () => {
  const m = phraseStretch(segs, pauses, '신뢰를 주는 길이라고 생각했습니다');
  assert.ok(m);
  assert.equal(m.pausesInside, 0);
  assert.equal(m.pausesElsewhere, 3);
  assert.ok(m.paceInside > m.paceElsewhere * 1.2, `${m.paceInside} vs ${m.paceElsewhere}`);
  assert.equal(m.smoother, true);
  assert.equal(m.startSec, 13);
});

test('시간 정보가 없거나 말을 못 찾으면 재지 않는다', () => {
  assert.equal(phraseStretch([], [], '신뢰를 주는 길'), null);
  assert.equal(phraseStretch(segs, pauses, '전혀 없는 말입니다'), null);
});

test('되풀이와 상관없이 확 빨라진 6초 넘는 구간을 찾는다', () => {
  const fast: TimedSegment[] = [
    { text: '그때 저는', startMs: 0, endMs: 2000 },
    { text: '음 창구에서', startMs: 4000, endMs: 6000 },
    { text: '공정하고 투명한 업무 처리로 국민에게 신뢰받는 공공기관을 만드는 데', startMs: 6100, endMs: 10100 },
    { text: '기여하는 인재가 되고자 끊임없이 노력해 왔습니다', startMs: 10100, endMs: 13100 },
    { text: '네 그랬어요', startMs: 16000, endMs: 18000 },
  ];
  const m = smoothestStretch(fast, [
    { startMs: 2000, durationMs: 2000 },
    { startMs: 13100, durationMs: 2900 },
  ]);
  assert.ok(m);
  assert.match(m.text, /공정하고 투명한/);
  assert.equal(m.pausesInside, 0);
});

test('글로 쓴 답은 구간을 재지 않고 되풀이만 알려 준다', () => {
  const out = rehearsedFindings([
    { n: 1, text: A1, segments: segs, pauses },
    { n: 2, text: A2, typed: true },
  ]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].answers, [1, 2]);
  assert.deepEqual(
    out[0].stretches.map((s) => s.n),
    [1],
  );
});

test('공공기관 이름 가리기와 토론 참가자 버릇', () => {
  assert.equal(isPublicOrg('한국전력공사'), true);
  assert.equal(isPublicOrg('국민건강보험공단'), true);
  assert.equal(isPublicOrg('카카오'), false);
  assert.deepEqual([0, 1, 2, 3].map(debateHabitOf), ['interrupter', 'quiet', 'rambler', 'interrupter']);
});
