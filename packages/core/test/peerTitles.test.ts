import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRENGTH_KEYS } from '../src/peerStrength.ts';
import { strengthChangeLine } from '../src/peerPosting.ts';
import { bestStrengthTitle, risenStrengths, STRENGTH_TITLES, strengthTitleNote, strengthTitles, TITLE_TOP_AT } from '../src/peerTitles.ts';

test('항목마다 서로 다른 햄스터 칭호가 있다', () => {
  const titles = STRENGTH_KEYS.map((k) => STRENGTH_TITLES[k]);
  assert.equal(new Set(titles).size, STRENGTH_KEYS.length);
  for (const t of titles) {
    assert.match(t, /햄스터$/);
    assert.doesNotMatch(t, /·|근거|증거|우세|합격/);
  }
});

test('상위 10% 안인 항목만 칭호를 받고, 앞선 순으로 놓인다', () => {
  const ts = strengthTitles({ timeOk: { top: 10 }, order: { top: 5 }, fillers: { top: 15 }, cards: { top: 30 } });
  assert.deepEqual(
    ts.map((t) => [t.key, t.top]),
    [
      ['order', 5],
      ['timeOk', 10],
    ],
  );
  assert.equal(ts[0].title, '결론부터 말하는 햄스터');
  assert.equal(ts[1].title, '시간을 지키는 햄스터');
});

test('같은 자리면 항목 순서대로, 없으면 null', () => {
  assert.equal(bestStrengthTitle({ fillers: { top: 5 }, answered: { top: 5 } })?.key, 'answered');
  assert.equal(bestStrengthTitle({}), null);
  assert.equal(bestStrengthTitle({ order: { top: TITLE_TOP_AT + 5 } }), null);
  assert.equal(bestStrengthTitle({ order: { top: Number.NaN } }), null);
});

test('칭호 설명은 누구와 견줬는지 말한다', () => {
  const t = bestStrengthTitle({ timeOk: { top: 5 } })!;
  assert.equal(strengthTitleNote(t), '나누기를 켠 다른 지원자 사이에서 상위 5% 안에 들어 받은 칭호예요');
});

test('올라온 항목만 고르고 뒤로 간 항목은 뺀다', () => {
  const risen = risenStrengths({
    timeOk: { from: 40, to: 25, days: 8, up: 15 },
    order: { from: 30, to: 25, days: 9, up: 5 },
    fillers: { from: 20, to: 35, days: 8, up: -15 },
    cards: { from: 50, to: 48, days: 8, up: 2 },
  });
  assert.deepEqual(
    risen.map((r) => r.key),
    ['timeOk', 'order'],
  );
  assert.equal(strengthChangeLine(risen[0].key, risen[0].change), '지난주보다 시간 안에 답하기가 다른 지원자 사이에서 15% 올라왔어요');
});
