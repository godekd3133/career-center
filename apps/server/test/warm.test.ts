import { test } from 'node:test';
import assert from 'node:assert/strict';
import { budgetAllows, canStart, countCompany, emptyState, kstDay, parseState, pickCompanies, rollState, skipKey, userIdle, waitAfter, WarmQueue, warmEnabled, warmLimits } from '../src/warm/plan.ts';
import { noteSourceCall, runWarm, setWarmHooks, WarmBudgetError } from '../src/warm/scope.ts';

// 2026-10-20 14:30 (한국 시각)
const NOW = Date.UTC(2026, 9, 20, 5, 30);
const item = (key: string) => ({ key, name: key, location: '', url: '' });

test('큐: 같은 회사는 한 번만, 길이 상한을 넘으면 받지 않는다', () => {
  const q = new WarmQueue(2);
  assert.equal(q.add(item('a')), true);
  assert.equal(q.add(item('a')), false);
  assert.equal(q.add(item('b')), true);
  assert.equal(q.add(item('c')), false);
  assert.equal(q.take()?.key, 'a');
  // 꺼낸 뒤에는 다시 넣을 수 있다
  assert.equal(q.add(item('a')), true);
  assert.equal(q.size, 2);
});

test('목록에서 고르기: 위에서부터, 같은 회사 한 번, 한 글자 이름은 뺀다', () => {
  const key = (c: string) => c.replace(/\(주\)|\s/g, '').toLowerCase();
  const jobs = [{ company: '(주)베이글코드', location: '서울' }, { company: '베이글코드' }, { company: 'A' }, { company: '쿡앱스', url: 'https://x' }, { company: '넥슨' }];
  const got = pickCompanies(jobs, key, 2);
  assert.deepEqual(
    got.map((g) => [g.key, g.location, g.url]),
    [
      ['베이글코드', '서울', ''],
      ['쿡앱스', '', 'https://x'],
    ],
  );
});

test('켜기: CC_WARM=0이면 끔, 1이면 켬, 없으면 공개 서버에서만 (테스트 중에는 끔)', () => {
  assert.equal(warmEnabled({ CC_WARM: '0' }, true), false);
  assert.equal(warmEnabled({ CC_WARM: '1' }, false), true);
  assert.equal(warmEnabled({}, false), false);
  assert.equal(warmEnabled({}, true), true);
  assert.equal(warmEnabled({ NODE_TEST_CONTEXT: 'child' }, true), false);
});

test('한도 기본값과 환경 변수', () => {
  const d = warmLimits({});
  assert.equal(d.daily, 300);
  assert.equal(d.share, 0.3);
  const e = warmLimits({ CC_WARM_DAILY: '50', CC_WARM_SHARE: '2', CC_NPS_DAILY_LIMIT: '1000', CC_WARM_GAP_MS: '10' });
  assert.equal(e.daily, 50);
  // 1을 넘는 몫은 1로, 너무 짧은 간격은 기본값으로
  assert.equal(e.share, 1);
  assert.equal(e.gapMs, 1500);
  assert.equal(e.keyDaily.nps, 1000);
});

test('공공 API 예산: 데우기는 키 한도의 30%까지, 전체가 90%에 닿으면 멈춘다', () => {
  const limits = warmLimits({ CC_NPS_DAILY_LIMIT: '1000' });
  const s = emptyState(NOW);
  s.calls.nps = { all: 0, warm: 299 };
  assert.equal(budgetAllows(s, 'nps', limits), true);
  s.calls.nps.warm = 300;
  assert.equal(budgetAllows(s, 'nps', limits), false);
  // 사용자가 많이 쓴 날
  s.calls.nps = { all: 899, warm: 0 };
  assert.equal(budgetAllows(s, 'nps', limits), true);
  assert.equal(budgetAllows(s, 'nps', limits, 2), false);
});

test('시작해도 되는지: 하루 상한, 시간당 상한, 회사 하나 몫의 예산', () => {
  const limits = warmLimits({ CC_WARM_DAILY: '3', CC_WARM_HOURLY: '2', CC_NPS_DAILY_LIMIT: '1000' });
  let s = emptyState(NOW);
  assert.deepEqual(canStart(s, NOW, limits, ['nps', 'dart']), { ok: true });
  s = countCompany(countCompany(s, NOW), NOW);
  assert.deepEqual(canStart(s, NOW, limits, ['nps']), { ok: false, reason: 'hourly' });
  // 다음 시각에는 다시
  assert.deepEqual(canStart(s, NOW + 3600_000, limits, ['nps']), { ok: true });
  s = countCompany(s, NOW + 3600_000);
  assert.deepEqual(canStart(s, NOW + 7200_000, limits, ['nps']), { ok: false, reason: 'daily' });
  // 남은 예산이 회사 하나 몫(국민연금 40건)보다 적으면 시작하지 않는다
  const b = emptyState(NOW);
  b.calls.nps.warm = 261;
  assert.deepEqual(canStart(b, NOW, limits, ['nps']), { ok: false, reason: 'budget' });
  // 키가 없는 API는 보지 않는다
  assert.deepEqual(canStart(b, NOW, limits, ['dart']), { ok: true });
});

test('날이 바뀌면 (한국 자정) 하루 수를 새로 센다. 실패는 하루, 데운 것은 30일 기억한다', () => {
  let s = emptyState(NOW);
  s = countCompany(s, NOW);
  s.calls.dart = { all: 10, warm: 5 };
  s.failed.a = NOW;
  s.done.b = NOW;
  assert.equal(skipKey(s, 'a', NOW + 1000), 'failed');
  assert.equal(skipKey(s, 'b', NOW + 1000), 'done');
  assert.equal(skipKey(s, 'c', NOW), null);
  // 한국 시각 23:59와 다음 날 00:01
  const beforeMidnight = Date.UTC(2026, 9, 20, 14, 59);
  assert.equal(rollState(s, beforeMidnight).companies, 1);
  const next = rollState(s, beforeMidnight + 2 * 60_000);
  assert.equal(next.day, '2026-10-21');
  assert.equal(next.companies, 0);
  assert.equal(next.calls.dart.warm, 0);
  const later = rollState(s, NOW + 25 * 3600_000);
  assert.equal(skipKey(later, 'a', NOW + 25 * 3600_000), null);
  assert.equal(skipKey(later, 'b', NOW + 25 * 3600_000), 'done');
  assert.equal(skipKey(rollState(s, NOW + 31 * 86400_000), 'b', NOW + 31 * 86400_000), null);
});

test('저장된 상태 읽기: 깨진 값은 버리고, 지난 날짜면 새로', () => {
  assert.equal(parseState(null, NOW).day, kstDay(NOW));
  const s = parseState({ day: kstDay(NOW), companies: 7, calls: { nps: { all: 'x', warm: 3 } }, failed: { a: 'bad', b: NOW }, done: [] }, NOW);
  assert.equal(s.companies, 7);
  assert.deepEqual(s.calls.nps, { all: 0, warm: 3 });
  assert.deepEqual(Object.keys(s.failed), ['b']);
  assert.equal(parseState({ day: '2026-10-19', companies: 7 }, NOW).companies, 0);
});

test('사용자 먼저: 요청이 있거나 막 끝났으면 기다린다', () => {
  assert.equal(userIdle(1, 0, NOW, 2000), false);
  assert.equal(userIdle(0, NOW - 1000, NOW, 2000), false);
  assert.equal(userIdle(0, NOW - 2000, NOW, 2000), true);
});

test('기다릴 시간: 시간당이면 다음 시각, 하루 상한이면 한국 자정까지', () => {
  assert.equal(waitAfter({ ok: true }, NOW, 1500), 1500);
  // 14:30 → 15:00
  assert.equal(waitAfter({ ok: false, reason: 'hourly' }, NOW, 1500), 30 * 60_000 + 1000);
  // 14:30 → 다음 날 00:00
  assert.equal(waitAfter({ ok: false, reason: 'daily' }, NOW, 1500), (9 * 60 + 30) * 60_000 + 1000);
});

test('예산 훅: 데우기 작업 안의 호출만 막고, 사용자 호출은 세기만 한다', async () => {
  const seen: [string, boolean][] = [];
  let left = 1;
  setWarmHooks({
    onCall(source, warm) {
      seen.push([source, warm]);
      if (warm && left-- <= 0) throw new WarmBudgetError(source);
    },
    waitTurn: async () => undefined,
  });
  try {
    noteSourceCall('nps');
    const run = await runWarm(async () => {
      noteSourceCall('nps');
      assert.throws(() => noteSourceCall('dart'), WarmBudgetError);
      return 'ok';
    });
    assert.deepEqual(run, { value: 'ok', budgetHit: true, failed: false });
    assert.deepEqual(seen, [
      ['nps', false],
      ['nps', true],
      ['dart', true],
    ]);
  } finally {
    setWarmHooks(null);
  }
});
