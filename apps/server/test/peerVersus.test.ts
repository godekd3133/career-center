import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  companyStandingLine,
  nextTier,
  nextTierLine,
  nextTierPick,
  overallLine,
  paceCurveLine,
  passedRankLine,
  rivalHeadline,
  rivalItems,
  rivalPrepLine,
  strengthEdge,
  topPercent,
  versusLine,
  versusRows,
  type PrepCounts,
  type StrengthValues,
} from '@cc/core';

const home = await mkdtemp(join(tmpdir(), 'cc-peer-versus-'));
process.env.CC_DATA_HOME = home;
process.env.PEER_DEVICES_PER_IP_DAY = '1000';
process.env.PEER_WRITES_PER_DAY = '1000';
const { resetPeerForTest, submitPrep, submitStrength } = await import('../src/peerQuestions.ts');

async function fresh() {
  resetPeerForTest();
  await rm(join(home, 'peer', 'rows.json'), { force: true });
}
const person = (i: number) => ({ device: `device-${i}-xxxxxxxxxxxx`, ip: `10.3.${Math.floor(i / 200)}.${i % 200}` });
const counts = (interviews: number, retries = 0, quests = 0, doc = false): PrepCounts => ({ interviews, retries, quests, doc });
const BANNED = /·|기준|근거|증거|우세|합격 가능성|경쟁력/;

test('한 칸 위는 5, 10, 20, 30, 50 중 지금보다 바로 위 칸', () => {
  assert.equal(nextTier(17), 10);
  assert.equal(nextTier(20), 10);
  assert.equal(nextTier(5), null);
  assert.equal(nextTier(70), 50);
});

test('다음 칸에 필요한 값으로 바꾸면 정말 그 칸에 든다', () => {
  const others = Array.from({ length: 99 }, (_, i) => Math.round((i / 33) * 10) / 10);
  for (const mine of [0.5, 1.2, 2.0, 2.6]) {
    const top = topPercent(mine, others);
    const e = strengthEdge('result', top, others);
    if (!e.next) continue;
    assert.ok(topPercent(e.next.need, others) <= e.next.top, `${mine} -> ${e.next.need}`);
    assert.ok(e.next.need > mine);
  }
  // 낮을수록 좋은 항목은 줄여야 한다
  const fillers = Array.from({ length: 50 }, (_, i) => i * 0.5);
  const e = strengthEdge('fillers', topPercent(-10, fillers.map((x) => -x)), fillers);
  assert.ok(e.next && e.next.need < 10);
  assert.ok(e.top10 <= 2.5);
});

test('상위 10%와 나란히 놓고, 가장 적게 올려도 되는 항목 하나를 고른다', () => {
  const values: StrengthValues = { result: 1.5, order: 2.4, fillers: 6 };
  const ranks = {
    result: { top: 60, people: 40, avg: 1.8, top10: 2.7, next: { top: 50, need: 1.9 } },
    order: { top: 25, people: 40, avg: 2.0, top10: 2.6, next: { top: 20, need: 2.5 } },
    fillers: { top: 40, people: 40, avg: 5, top10: 1.5, next: { top: 30, need: 4 } },
  };
  const rows = versusRows(values, ranks);
  assert.equal(rows[0].key, 'result');
  assert.equal(versusLine(rows.find((r) => r.key === 'result')!), '상위 10%는 2.7점, 나는 1.5점이에요');
  const pick = nextTierPick(values, ranks)!;
  assert.equal(pick.key, 'order');
  assert.equal(nextTierLine({ key: 'fillers', mine: 1.5, need: 1, from: 20, to: 10 }), '말버릇 적게 쓰기를 1분에 1.5번에서 1번으로 줄이면 상위 20%에서 10%로 올라가요');
  assert.equal(nextTierLine(pick), '결론부터 말하기를 2.4점에서 2.5점으로 올리면 상위 30%에서 20%로 올라가요');
  for (const r of rows) assert.doesNotMatch(versusLine(r), BANNED);
});

test('자리가 비슷한 지원자는 여러 명의 평균으로만 보여 준다', () => {
  const rival = { people: 5, values: { result: 2, order: 2, fillers: 4 } as StrengthValues, prep: { interviews: 6, retries: 3 }, myPrep: { interviews: 2, retries: 1 } };
  const items = rivalItems({ result: 2.4, order: 1.5, fillers: 3 }, rival);
  assert.equal(rivalHeadline(items, rival), '나와 자리가 비슷한 지원자 5명과 견주면 3개 항목 중 2개에서 앞서고 1개에서 뒤처져요');
  assert.equal(
    rivalHeadline(rivalItems({ result: 2.4, order: 2, fillers: 4 }, rival), rival),
    '나와 자리가 비슷한 지원자 5명과 견주면 3개 항목 중 1개에서 앞서고 2개는 비슷해요',
  );
  const prep = rivalPrepLine(rival)!;
  assert.equal(prep.behind, true);
  assert.match(prep.text, /평균 6번/);
  assert.equal(rivalPrepLine({ ...rival, prep: null }), null);
});

test('50% 밖이어도 자리를 그대로 말한다', () => {
  assert.equal(overallLine({ people: 32, top: 70, lag: 'prep' }), '이 공고를 준비한 32명 중 앞쪽 70%예요. 모의면접을 한 번 더 봐 볼까요?');
  assert.equal(companyStandingLine('토스', { people: 132, top: 15 }), '토스를 준비한 132명 중 상위 20%예요');
  assert.equal(companyStandingLine('토스', { people: 132, top: 65 }), '토스를 준비한 132명 중 상위 65%예요');
  assert.equal(companyStandingLine('CJ제일제당', { people: 387, top: 45 }), 'CJ제일제당을 준비한 387명 중 상위 50%예요');
  assert.equal(passedRankLine(12, 4), '붙은 12명 중 4명보다 지금 내가 준비를 많이 했어요');
  assert.equal(passedRankLine(12, 0), '붙은 12명 모두 지금의 나보다 준비를 많이 했어요');
  assert.equal(
    paceCurveLine({ points: [{ days: 7, people: 30, avgInterviews: 3.5, avgRetries: 2 }], mine: { days: 5, interviews: 2, retries: 0 } })?.text,
    '면접까지 7일 안쪽으로 남은 지원자 30명은 모의면접을 평균 3.5번 봤어요. 나는 5일 남기고 2번이에요',
  );
});

test('서버: 강점 순위에 상위 10% 평균, 다음 칸, 자리가 비슷한 지원자를 함께 준다', async () => {
  await fresh();
  const now = Date.parse('2026-12-02T03:00:00Z');
  for (let i = 0; i < 40; i++) {
    const v = (i % 30) / 10;
    await submitStrength(person(i), { family: null, values: { result: v, order: v, answered: 3 - v, timeOk: (i % 20) / 20 } }, now);
    await submitPrep(person(i), { company: '토스', role: '백엔드', counts: counts(i % 7, i % 4) }, now);
  }
  const r = await submitStrength(person(999), { family: null, values: { result: 1.5, order: 1.4, answered: 1.6, timeOk: 0.5 } }, now);
  assert.equal(typeof r.ranks.result?.top10, 'number');
  assert.ok(r.ranks.result!.top10! >= 2.6);
  assert.ok(r.ranks.result?.next && r.ranks.result.next.need > 1.5);
  assert.ok(r.rival, '자리가 비슷한 지원자');
  assert.equal(r.rival!.people, 5);
  assert.ok(r.rival!.prep);
  assert.equal(r.rival!.myPrep, null);
});

test('서버: 회사 전체 자리, 남은 날 곡선, 붙은 사람 중 나보다 덜 한 사람 수', async () => {
  await fresh();
  const now = Date.parse('2026-12-02T03:00:00Z');
  const day = (d: number) => new Date(now + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
  for (let i = 0; i < 120; i++) {
    const role = i % 2 ? '백엔드' : '프론트엔드';
    const left = [1, 3, 7, 14][i % 4];
    await submitPrep(
      person(i),
      { company: '토스', role, counts: counts(i % 9, i % 3), interviewDate: day(left), outcome: i % 5 === 0 ? { round: '1차 면접', result: 'pass' } : null },
      now,
    );
  }
  const r = await submitPrep(person(999), { company: '토스', role: '백엔드', counts: counts(3, 1), interviewDate: day(5) }, now);
  assert.ok(r.company, '회사 전체 자리');
  assert.ok(r.company!.people > (r.overall?.people ?? 0));
  assert.ok(r.paceCurve && r.paceCurve.points.length >= 2);
  assert.deepEqual(
    r.paceCurve!.points.map((p) => p.days),
    [14, 7, 3, 1],
  );
  assert.equal(r.paceCurve!.mine.days, 5);
  assert.ok(paceCurveLine(r.paceCurve!));
  assert.ok(r.passed && typeof r.passed.behindMe === 'number');
  assert.doesNotMatch(passedRankLine(r.passed!.people, r.passed!.behindMe)!, BANNED);
  await rm(home, { recursive: true, force: true });
});
