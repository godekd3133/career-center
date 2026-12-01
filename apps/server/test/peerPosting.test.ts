import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cleanRequirement,
  habitIndex,
  latestPeerOutcome,
  OVERALL_NOTE,
  overallChangeLine,
  overallLine,
  overallScore,
  PASSED_NOTE,
  PASSED_TITLE,
  passedLines,
  passedNext,
  peerReqRows,
  pickReqEdges,
  pushRankSnap,
  rankChange,
  rankChangeLine,
  rankOverall,
  reqEdgeLine,
  reqGapLine,
  reqShareNote,
  requirementKey,
  ROLE_FAMILIES,
  strengthChangeLine,
  summarizePassed,
  type Goal,
  type PeerReqRow,
  type PrepCounts,
} from '@cc/core';

const home = await mkdtemp(join(tmpdir(), 'cc-peer-posting-'));
process.env.CC_DATA_HOME = home;
process.env.PEER_DEVICES_PER_IP_DAY = '1000';
process.env.PEER_WRITES_PER_DAY = '1000';
const { forgetDevice, removeDemoRows, replaceDemoRows, resetPeerForTest, submitPrep, submitStrength } = await import('../src/peerQuestions.ts');
const { buildSeedRows, SEED_COMPANIES, SEED_GROUPS } = await import('../../../scripts/seed-peers.ts');
const { companyKey, roleKey } = await import('../src/peerQuestions.ts');

const repo = fileURLToPath(new URL('../../../', import.meta.url));

async function fresh() {
  resetPeerForTest();
  await rm(join(home, 'peer', 'rows.json'), { force: true });
}
const person = (i: number) => ({ device: `device-${i}-xxxxxxxxxxxx`, ip: `10.1.${Math.floor(i / 200)}.${i % 200}` });
const counts = (interviews: number, retries = 0, quests = 0, doc = false): PrepCounts => ({ interviews, retries, quests, doc });
const req = (text: string, state: PeerReqRow['state'], tier: PeerReqRow['tier'] = 'required'): PeerReqRow => ({ text, tier, state });
const ALL_COPY_BANNED = /·|기준|근거|증거|우세|합격 가능성|경쟁력/;

// ───────── 요건 열쇠와 다듬기 ─────────

test('사람마다 조금 다르게 뽑힌 요건을 한 열쇠로 묶는다', () => {
  assert.equal(requirementKey('SQL 활용 능력'), requirementKey('SQL 사용 경험'));
  assert.equal(requirementKey('SQL 활용 능력'), 'sql');
  assert.equal(requirementKey('데이터 분석 경험 우대'), requirementKey('데이터분석 경험'));
  assert.equal(requirementKey('C++ 개발 경험'), 'c++개발');
  assert.notEqual(requirementKey('C++ 개발 경험'), requirementKey('C# 개발 경험'));
  // 너무 짧아지면 떼지 않는다
  assert.ok(requirementKey('경험').length >= 2);
});

test('요건 문장은 60자로 자르고 연락처나 주소가 섞이면 버린다', () => {
  assert.equal(cleanRequirement('문의 hr@example.com'), null);
  assert.equal(cleanRequirement('지원은 https://careers.example.com'), null);
  assert.equal(cleanRequirement('   '), null);
  assert.equal(cleanRequirement('가'.repeat(80))!.length, 60);
  const rows = peerReqRows({
    rows: [
      { target: 'SQL 활용 능력', tier: 'required', state: 'filled' },
      { target: 'SQL 사용 경험', tier: 'recommended', state: 'empty' },
      ...Array.from({ length: 20 }, (_, i) => ({ target: `요건 ${String.fromCharCode(0xac00 + i * 30)}${String.fromCharCode(0xac00 + i * 7)}`, tier: 'recommended' as const, state: 'weak' as const })),
    ],
  });
  assert.equal(rows.length, 15);
  assert.equal(rows.filter((r) => requirementKey(r.text) === 'sql').length, 1);
  assert.deepEqual(peerReqRows(null), []);
});

test('차별점: 내가 채웠고 다른 사람은 적게 채운 요건, 내가 비웠고 많이 채운 요건', () => {
  const mine = [req('Kafka 운영 경험', 'filled'), req('SQL 활용 능력', 'filled'), req('AWS 배포 경험', 'empty'), req('영어 회화', 'empty', 'recommended')];
  const shares = [
    { key: requirementKey('Kafka 운영 경험'), people: 32, filled: 20 },
    { key: requirementKey('SQL 활용 능력'), people: 32, filled: 80 },
    { key: requirementKey('AWS 배포 경험'), people: 30, filled: 75 },
    { key: requirementKey('영어 회화'), people: 25, filled: 30 },
  ];
  const { edges, gap } = pickReqEdges(mine, shares);
  assert.deepEqual(edges.map((e) => e.row.text), ['Kafka 운영 경험']);
  assert.equal(gap?.row.text, 'AWS 배포 경험');
  assert.match(reqEdgeLine(edges[0]), /이 공고를 준비한 32명 중 20%만/);
  assert.match(reqGapLine(gap!), /이 공고를 준비한 30명 중 75%가/);
  // 다른 사람이 적게 채운 요건만 비었으면 짚지 않는다
  assert.equal(pickReqEdges([req('영어 회화', 'empty')], shares).gap, null);
});

// ───────── 종합 ─────────

test('종합 점수: 없는 몫은 빼고 남은 몫끼리 나눈다', () => {
  assert.equal(habitIndex({}), null);
  assert.equal(habitIndex({ result: 3, fillers: 0 }), 100);
  assert.equal(habitIndex({ result: 0, fillers: 10 }), 0);
  // 서류 100, 준비 100 (점수 100 이상), 습관 없음 → 100
  assert.equal(overallScore({ docFit: 100, counts: counts(30, 100, 20, true), strength: null }), 100);
  // 서류 0, 준비 0, 습관 100 → 25
  assert.equal(overallScore({ docFit: 0, counts: counts(0), strength: { result: 3 } }), 25);
  const others = Array.from({ length: 20 }, (_, i) => ({ docFit: 80, counts: counts(10, 20, 5, true), strength: { result: 2 + (i % 2) * 0.5 } }));
  const low = rankOverall({ docFit: 20, counts: counts(10, 20, 5, true), strength: { result: 2 } }, others);
  assert.equal(low.lag, 'doc');
  assert.equal(low.top, 100);
  const high = rankOverall({ docFit: 100, counts: counts(20, 40, 10, true), strength: { result: 3 } }, others);
  assert.equal(high.top, 5);
});

// ───────── 붙은 사람들 ─────────

test('붙은 사람들의 평균과 내 값을 나란히 보여 주고, 가장 크게 차이 나는 것 하나를 고른다', () => {
  const p = summarizePassed(
    Array.from({ length: 6 }, (_, i) => ({ counts: counts(8, 20, 4, i < 3), docFit: 70 + i })),
    6,
    'company',
  );
  assert.deepEqual(p.avg, { interviews: 8, retries: 20, quests: 4 });
  assert.equal(p.docShare, 50);
  assert.equal(p.docFitAvg, 73);
  const lines = passedLines(p, counts(2, 18, 4, true), 60);
  assert.match(lines[0].line, /^이 회사에 붙었다고 알려 준 6명은 모의면접을 평균 8번 봤어요\. 나는 2번이에요$/);
  assert.equal(passedNext(p, counts(2, 18, 4, true), 60)?.key, 'interviews');
  assert.equal(passedNext(p, counts(30, 100, 20, true), 100), null);
  assert.deepEqual(passedLines({ ...p, people: 4 }, counts(0), null), []);
});

test('가장 최근 복기의 전형과 결과', () => {
  const goal = { debriefs: [{ date: '2026-11-01', round: '서류', outcome: 'pass' }, { date: '2026-11-20', round: '1차 면접', outcome: 'waiting' }] } as unknown as Goal;
  assert.deepEqual(latestPeerOutcome(goal), { round: '1차 면접', result: 'waiting' });
  assert.equal(latestPeerOutcome({ debriefs: [] }), null);
});

// ───────── 순위 변화 ─────────

test('7일 넘게 지난 기록과 견준 순위 변화', () => {
  let h = pushRankSnap([], { day: '2026-11-20', top: 40 });
  h = pushRankSnap(h, { day: '2026-11-25', top: 35 });
  assert.equal(rankChange(h), null);
  h = pushRankSnap(h, { day: '2026-11-28', top: 30 });
  h = pushRankSnap(h, { day: '2026-11-28', top: 25 });
  assert.equal(h.length, 3);
  const c = rankChange(h)!;
  assert.deepEqual(c, { from: 40, to: 25, days: 8, up: 15 });
  assert.equal(strengthChangeLine('timeOk', c), '지난주보다 시간 안에 답하기가 다른 지원자 사이에서 15% 올라왔어요');
  assert.equal(rankChangeLine('결론부터 말하기', { from: 30, to: 32, days: 7, up: -2 }), null);
  assert.match(rankChangeLine('서류 채움', { from: 20, to: 40, days: 21, up: -20 })!, /^3주 전보다 서류 채움이 .* 20% 내려왔어요/);
  assert.match(overallChangeLine({ from: 50, to: 35, days: 9, up: 15 })!, /이 공고를 준비한 사람 사이에서 15% 앞으로/);
  // 오래된 기록은 지우고, 넘쳐도 가장 오래된 하나는 남긴다
  let many = Array.from({ length: 30 }, (_, i) => ({ day: `2026-10-${String(i + 1).padStart(2, '0')}`, top: 50 }));
  many = pushRankSnap(many, { day: '2026-11-01', top: 10 });
  assert.equal(many.length, 20);
  assert.equal(many[0].day, '2026-10-01');
  assert.equal(pushRankSnap(many, { day: '2027-06-01', top: 10 }).length, 1);
});

test('문구는 누구와 견줬는지 말하고, 금지한 말을 쓰지 않는다', () => {
  const share = { key: 'k', people: 32, filled: 20 };
  const p = summarizePassed([{ counts: counts(3), docFit: 50 }], 5, 'role');
  const texts = [
    reqEdgeLine({ row: req('SQL', 'filled'), share }),
    reqGapLine({ row: req('SQL', 'empty'), share }),
    reqShareNote(share),
    overallLine({ people: 32, top: 25, lag: null })!,
    overallLine({ people: 32, top: 70, lag: 'doc' })!,
    OVERALL_NOTE,
    PASSED_TITLE,
    PASSED_NOTE,
    ...passedLines(p, counts(1), null).map((l) => l.line),
    strengthChangeLine('fillers', { from: 50, to: 30, days: 8, up: 20 })!,
    overallChangeLine({ from: 30, to: 50, days: 8, up: -20 })!,
  ];
  for (const t of texts) assert.doesNotMatch(t, ALL_COPY_BANNED, t);
  assert.equal(overallLine({ people: 32, top: 25, lag: null }), '이 공고를 준비한 32명 중 앞쪽 25%에 있어요');
  assert.equal(overallLine({ people: 19, top: 5, lag: null }), null);
});

// ───────── 서버: /api/peer/prep ─────────

const ROLE = '백엔드 개발자';
const reqsOf = (i: number) => [req('Kafka 운영 경험', i % 10 === 0 ? 'filled' : 'empty'), req('SQL 활용 능력', i % 10 < 8 ? 'filled' : 'weak'), req('AWS 배포 경험', i % 2 ? 'filled' : 'empty')];

async function crowd(n: number, opts: { company?: string; role?: string; pass?: (i: number) => boolean; from?: number } = {}) {
  const from = opts.from ?? 1;
  for (let i = from; i < from + n; i++)
    await submitPrep(person(i), {
      company: opts.company ?? '토스',
      role: opts.role ?? ROLE,
      counts: counts(i % 12, i % 30, i % 6, i % 3 !== 0),
      docFit: 30 + (i % 70),
      reqs: reqsOf(i),
      outcome: opts.pass?.(i) ? { round: '1차 면접', result: 'pass' } : { round: '서류', result: 'fail' },
    });
}

test('요건별 채움: 그 요건을 보낸 다른 사람이 20명 넘을 때만', async () => {
  await fresh();
  await crowd(19);
  const me = { company: '토스', role: ROLE, counts: counts(5), docFit: 60, reqs: [req('Kafka 운영 경험', 'filled'), req('SQL 사용 경험', 'empty'), req('Go 개발 경험', 'filled')] };
  assert.deepEqual((await submitPrep(person(900), me)).reqs, []);
  await crowd(1, { from: 20 });
  const r = await submitPrep(person(900), me);
  // SQL 사용 경험은 SQL 활용 능력과 같은 요건으로 센다. Go는 아무도 안 보냈다
  assert.deepEqual(
    r.reqs.map((x) => [x.key, x.people, x.filled]),
    [
      ['kafka운영', 20, 10],
      ['sql', 20, 80],
    ],
  );
  const { edges, gap } = pickReqEdges(me.reqs, r.reqs);
  assert.equal(edges[0]?.row.text, 'Kafka 운영 경험');
  assert.equal(gap?.row.text, 'SQL 사용 경험');
  // 요건 줄을 안 보낸 옛 기기면 지난번 요건을 그대로 쓴다
  const again = await submitPrep(person(900), { company: '토스', role: ROLE, counts: counts(5), docFit: 60 });
  assert.equal(again.reqs.length, 2);
});

test('종합 자리: 같은 공고를 준비한 사람이 20명 넘을 때만, 강점 숫자는 같은 기기 줄로 잇는다', async () => {
  await fresh();
  await crowd(18);
  const top = { company: '토스', role: ROLE, counts: counts(30, 100, 20, true), docFit: 100 };
  assert.equal((await submitPrep(person(900), top)).overall, null);
  await crowd(1, { from: 19 });
  const r = await submitPrep(person(900), top);
  assert.equal(r.overall?.people, 20);
  assert.equal(r.overall?.top, 5);
  // 같은 준비라도 답하는 습관 숫자가 좋으면 자리가 올라간다
  const mid = { company: '토스', role: ROLE, counts: counts(5, 10, 2, true), docFit: 50 };
  const rubric = (v: number) => ({ answered: v, myPart: v, result: v, reasoning: v, order: v });
  await submitStrength(person(901), { family: 'dev', values: rubric(0) });
  const weak = (await submitPrep(person(901), mid)).overall!.top;
  await submitStrength(person(901), { family: 'dev', values: rubric(3) });
  const strong = (await submitPrep(person(901), mid)).overall!.top;
  assert.ok(strong < weak, `${weak} → ${strong}`);
});

test('붙은 사람들: 같은 직무에서 5명 넘으면 role, 모자라면 같은 회사에서 company, 그것도 모자라면 null', async () => {
  await fresh();
  await crowd(10, { pass: (i) => i <= 4 });
  const me = { company: '토스', role: ROLE, counts: counts(1), docFit: 40 };
  assert.equal((await submitPrep(person(900), me)).passed, null);
  // 다른 직무에서 붙은 사람이 더해지면 회사 전체로 본다
  await crowd(3, { role: '프론트엔드 개발자', pass: () => true, from: 100 });
  const company = (await submitPrep(person(900), me)).passed;
  assert.equal(company?.scope, 'company');
  assert.equal(company?.people, 7);
  await crowd(1, { pass: () => true, from: 11 });
  const role = (await submitPrep(person(900), me)).passed;
  assert.equal(role?.scope, 'role');
  assert.equal(role?.people, 5);
  assert.equal(role?.docFitAvg !== undefined, true);
  // 내 결과는 세지 않는다
  await submitPrep(person(900), { ...me, outcome: { round: '임원 면접', result: 'pass' } });
  assert.equal((await submitPrep(person(900), me)).passed?.people, 5);
});

test('지우면 요건, 결과, 종합에서도 빠진다', async () => {
  await fresh();
  await crowd(20, { pass: (i) => i <= 5 });
  const me = { company: '토스', role: ROLE, counts: counts(5), docFit: 60, reqs: [req('Kafka 운영 경험', 'filled')] };
  const r = await submitPrep(person(900), me);
  assert.equal(r.reqs[0]?.people, 20);
  assert.equal(r.passed?.people, 5);
  assert.equal(r.overall?.people, 21);
  const { removed } = await forgetDevice(person(1).device);
  assert.equal(removed, 1);
  resetPeerForTest();
  const after = await submitPrep(person(900), me);
  assert.deepEqual(after.reqs, []);
  assert.equal(after.passed, null);
  assert.equal(after.overall?.people, 20);
  const saved = await readFile(join(home, 'peer', 'rows.json'), 'utf8');
  // 요건 문장은 저장하지 않는다 (열쇠만)
  assert.doesNotMatch(saved, /Kafka 운영 경험/);
});

test('시연용 가짜 줄은 줄 수 상한에 세지 않고, 가짜 줄만 지울 수 있다', async () => {
  await fresh();
  process.env.PEER_MAX_ROWS = '5';
  try {
    await crowd(2);
    const fake = await buildSeedRows({ count: 40, goals: 1, seed: 7, focus: [], focusCount: 1 });
    await replaceDemoRows(fake);
    // 가짜 줄이 상한보다 훨씬 많아도 실제 사람은 계속 나눌 수 있다
    await crowd(3, { from: 3 });
    const all = JSON.parse(await readFile(join(home, 'peer', 'rows.json'), 'utf8')) as { rows: { demo?: boolean }[] };
    assert.equal(all.rows.filter((r) => !r.demo).length, 5);
    assert.ok(all.rows.filter((r) => r.demo).length >= 40);
    await assert.rejects(crowd(1, { from: 6 }), (e) => (e as { status?: number }).status === 503);
    const { removed, total } = await removeDemoRows();
    assert.equal(removed, fake.length);
    assert.equal(total, 5);
  } finally {
    delete process.env.PEER_MAX_ROWS;
  }
});

// ───────── 시드 ─────────

test('시드: 회사+직무 묶음, 직군, 전형, 결과가 고루 나오고 모두 demo 표시가 붙는다', async () => {
  const rows = await buildSeedRows({ count: SEED_GROUPS.length * 15, goals: 1.3, seed: 3, focus: [{ company: '토스', role: '백엔드 개발자' }], focusCount: 30 });
  assert.ok(rows.every((r) => r.demo === true));
  const prep = rows.filter((r) => r.t === 'p');
  const q = rows.filter((r) => r.t === 'q');
  const s = rows.filter((r) => r.t === 's');
  // 회사마다 4~6개 직무, 묶음마다 사람이 고르게 (둘째 공고 때문에 조금 차이 난다)
  assert.ok(SEED_COMPANIES.every((c) => c.roles.length >= 4 && c.roles.length <= 6));
  const byGroup = new Map<string, number>();
  for (const r of prep) byGroup.set(`${r.company}/${r.role}`, (byGroup.get(`${r.company}/${r.role}`) ?? 0) + 1);
  for (const g of SEED_GROUPS) assert.ok((byGroup.get(`${companyKey(g.company.name)}/${roleKey(g.role.title)}`) ?? 0) >= 15, g.role.title);
  // 페르소나 공고 묶음이 들어 있다
  for (const k of ['cj제일제당/마케팅', 'lg생활건강/마케팅', '오뚜기/마케팅', '무신사/브랜드마케터', '당근/백엔드엔지니어', '네이버/백엔드개발', '토스/serverdeveloper', '카카오/서버개발'])
    assert.ok((byGroup.get(k) ?? 0) >= 15, k);
  // 요건 줄은 4~6개, 짧은 문자열 모양
  assert.ok(prep.every((r) => r.reqs!.length >= 4 && r.reqs!.length <= 6 && r.reqs!.every((x) => /^[ro][fwe]./.test(x))));
  assert.ok(q.every((r) => r.qs.length >= 3 && r.qs.length <= 6));
  const byCompany = new Map<string, number>();
  for (const r of prep) byCompany.set(r.company, (byCompany.get(r.company) ?? 0) + 1);
  assert.equal(byCompany.size, SEED_COMPANIES.length);
  const sizes = [...byCompany.values()];
  assert.ok(Math.max(...sizes) / Math.min(...sizes) < 1.6, `회사별 줄 수 ${Math.min(...sizes)}~${Math.max(...sizes)}`);
  assert.deepEqual(new Set(q.map((r) => r.round)), new Set(['인적성', '1차 면접', '2차 면접', '임원 면접']));
  assert.deepEqual(new Set(prep.map((r) => r.outcome?.result).filter(Boolean)), new Set(['pass', 'fail', 'waiting']));
  assert.equal(new Set(s.map((r) => r.family)).size, ROLE_FAMILIES.length);
  // 준비를 많이 한 쪽이 더 붙는다 (잡음이 있어도 평균은 갈린다)
  const told = prep.filter((r) => r.outcome);
  const rate = (xs: typeof told) => xs.filter((r) => r.outcome?.result === 'pass').length / Math.max(1, xs.length);
  const sorted = [...told].sort((a, b) => overallScore({ docFit: a.docFit, counts: a.counts, strength: null }) - overallScore({ docFit: b.docFit, counts: b.counts, strength: null }));
  const quarter = Math.floor(sorted.length / 4);
  assert.ok(rate(sorted.slice(-quarter)) > rate(sorted.slice(0, quarter)) + 0.05);
});

test('시드 명령: CC_DATA_HOME 없이는 돌지 않고, 넣은 뒤 --remove로 가짜 줄만 지운다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cc-seed-cli-'));
  const env = { ...process.env };
  delete env.CC_DATA_HOME;
  const run = (args: string[], home?: string) => spawnSync('npx', ['tsx', 'scripts/seed-peers.ts', ...args], { cwd: repo, env: home ? { ...env, CC_DATA_HOME: home } : env, encoding: 'utf8' });
  const refused = run(['--count', '5']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /CC_DATA_HOME/);

  // 실제 줄 하나를 먼저 넣어 둔다 (같은 폴더, 같은 소금)
  resetPeerForTest();
  process.env.CC_DATA_HOME = dir;
  try {
    await submitPrep(person(1), { company: '토스', role: ROLE, counts: counts(1), docFit: 50 });
    const seeded = run(['--count', '200', '--focus', '토스/백엔드 개발자', '--focus-count', '25'], dir);
    assert.equal(seeded.status, 0, seeded.stderr);
    const file = join(dir, 'peer', 'rows.json');
    const rows = (JSON.parse(await readFile(file, 'utf8')) as { rows: { demo?: boolean; who: string }[] }).rows;
    assert.equal(rows.filter((r) => !r.demo).length, 1);
    assert.ok(rows.filter((r) => r.demo).length > 200);
    // 같은 소금으로 해시해서 서버가 바로 순위를 낸다
    resetPeerForTest();
    const r = await submitPrep(person(2), { company: '토스', role: ROLE, counts: counts(5), docFit: 60, reqs: [req('Java 활용 능력', 'filled')] });
    assert.ok(r.overall && r.overall.people > 20);
    assert.equal(r.reqs[0]?.key, 'java');
    const removed = run(['--remove'], dir);
    assert.equal(removed.status, 0, removed.stderr);
    const left = (JSON.parse(await readFile(file, 'utf8')) as { rows: { demo?: boolean }[] }).rows;
    assert.equal(left.length, 2);
    assert.ok(left.every((x) => !x.demo));
  } finally {
    process.env.CC_DATA_HOME = home;
    resetPeerForTest();
    await rm(dir, { recursive: true, force: true });
  }
});

test('빈 요건이 없으면 약하게 채운 요건을 먼저 채울 것으로 짚는다', async () => {
  const { pickReqEdges, reqGapLine, requirementKey } = await import('@cc/core');
  const mine = [
    { text: '소비자 데이터로 문제를 찾고 해결한 경험', tier: 'required' as const, state: 'filled' as const },
    { text: '여러 부서와 협업해 끝까지 이끈 경험', tier: 'required' as const, state: 'weak' as const },
  ];
  const shares = mine.map((m, i) => ({ key: requirementKey(m.text), people: 100, filled: i ? 70 : 30 }));
  const { gap } = pickReqEdges(mine, shares);
  assert.equal(gap?.row.state, 'weak');
  assert.match(reqGapLine(gap!), /약하게만 채웠어요/);
});
