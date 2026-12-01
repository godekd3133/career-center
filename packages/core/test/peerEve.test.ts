import { test } from 'node:test';
import assert from 'node:assert/strict';
import { peerEveLines, peerEveReqLine, peerEveStrengthLine, requirementKey, type PeerEveInput, type StrengthBasis } from '../src/index.ts';

const basis: StrengthBasis = { rubricAnswers: 12, spoken: 10, inTime: 8, wordAnswers: 6, cards: 5, numbered: 2 };
const base = (patch: Partial<PeerEveInput> = {}): PeerEveInput => ({
  values: { order: 2.6, cards: 20, fillers: 6 },
  basis,
  strength: { scope: 'family', ranks: { order: { top: 10, people: 23, avg: 1.8 }, cards: { top: 5, people: 23, avg: 8 }, fillers: { top: 70, people: 23, avg: 4 } } },
  familyLabel: '개발과 IT',
  ...patch,
});

const BANNED = [/·/, /기준/, /근거/, /증거/, /우세/, /합격/];
const clean = (s: string) => BANNED.forEach((re) => assert.doesNotMatch(s, re, s));

test('강점 줄: 같은 직군과 견줘 가장 앞선 습관을 내 기록과 함께', () => {
  const l = peerEveStrengthLine(base())!;
  assert.equal(l.text, '같은 직군 지원자보다 결론부터 말하기가 강해요. 내일 첫 답에서 보여 주세요.');
  assert.match(l.detail, /최근 답 12개/);
  assert.match(l.detail, /개발과 IT 지원자 24명 중 상위 10%예요\./);
  clean(l.text);
  clean(l.detail);
});

test('강점 줄: 모아 둔 카드 수는 내일 보여 줄 습관이 아니라 건너뛴다', () => {
  const l = peerEveStrengthLine(base())!;
  assert.notEqual(l.text.includes('경험 많이'), true);
});

test('강점 줄: 직군 사람이 모자라 전체와 견줬으면 그렇게 말한다', () => {
  const l = peerEveStrengthLine(base({ strength: { scope: 'all', ranks: { order: { top: 20, people: 40, avg: 1.8 } } } }))!;
  assert.match(l.text, /^나누기를 켠 다른 지원자보다/);
  assert.match(l.detail, /다른 지원자 41명 중 상위 20%/);
});

test('순위가 없거나 앞선 게 없으면 아무것도 보여 주지 않는다', () => {
  assert.deepEqual(peerEveLines(base({ strength: null })), []);
  assert.deepEqual(peerEveLines(base({ strength: { scope: 'family', ranks: {} } })), []);
  assert.deepEqual(peerEveLines(base({ strength: { scope: 'family', ranks: { fillers: { top: 70, people: 23, avg: 4 } } } })), []);
});

test('차별점 줄: 다른 사람 대부분이 못 채운 요건을 내가 채웠으면', () => {
  const mine = [
    { text: 'SQL로 데이터 분석', tier: 'required' as const, state: 'filled' as const },
    { text: 'A/B 테스트 경험', tier: 'recommended' as const, state: 'filled' as const },
  ];
  const shares = [
    { key: requirementKey('SQL로 데이터 분석'), people: 30, filled: 80 },
    { key: requirementKey('A/B 테스트 경험'), people: 30, filled: 20 },
  ];
  const l = peerEveReqLine({ mine, shares })!;
  assert.equal(l.text, "이 공고 지원자 대부분이 비워 둔 'A/B 테스트 경험'을 나는 채웠어요. 내일 꼭 꺼내 보세요.");
  assert.equal(l.detail, '이 공고를 준비한 30명 중 20%만 서류에 채운 요건이에요.');
  clean(l.text);

  const lines = peerEveLines(base({ reqs: { mine, shares } }));
  assert.deepEqual(
    lines.map((x) => x.kind),
    ['strength', 'req'],
  );
  assert.equal(peerEveReqLine(null), null);
  assert.equal(peerEveReqLine({ mine, shares: [] }), null);
});

test('당일 아침과 면접 보기 화면에서는 내일이라고 하지 않는다', async () => {
  const { peerEveStrengthLine, peerEveReqLine, PEER_EVE_TITLE } = await import('../src/peerEve.ts');
  const strength = { scope: 'all' as const, ranks: { timeOk: { top: 5, people: 30, avg: 0.5 }, order: { top: 10, people: 30, avg: 1.5 } } };
  const basis = { rubricAnswers: 10, spoken: 10, inTime: 9, wordAnswers: 10, cards: 3, numbered: 1 };
  for (const when of ['today', 'interview'] as const) {
    const line = peerEveStrengthLine({ values: { timeOk: 0.9, order: 2.8 }, basis, strength, familyLabel: null, when });
    assert.ok(line);
    assert.doesNotMatch(line.text + PEER_EVE_TITLE[when], /내일/);
    const req = peerEveReqLine({ mine: [{ text: 'SQL 활용 능력', tier: 'required', state: 'filled' }], shares: [{ key: 'sql', people: 40, filled: 20 }] }, when);
    if (req) assert.doesNotMatch(req.text, /내일/);
  }
});
