import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addFitPoint,
  commonTermLine,
  commonTerms,
  fitTrend,
  fitTrendLine,
  fitGainLine,
  growthNoticeKind,
  growthQuest,
  scheduledGoal,
  todayTasks,
  hasTerm,
  josa,
  hiredGoal,
  linkTermCard,
  missingCommon,
  myGrowthText,
  postingTerms,
  requirementText,
  weekKey,
  workLogDue,
  GROWTH_GOAL_ID,
  type FitPoint,
  type PostingLike,
  type Roadmap,
} from '../src/index.ts';

const posting = (id: string, body: string, skills: string[] = []): PostingLike => ({ id, postingText: body, skills });

const withSections = (req: string, pref = '', work = '광고 집행과 SQL 리포트 자동화') =>
  ['[주요 업무]', `- ${work}`, '[자격요건]', `- ${req}`, pref ? '[우대사항]' : '', pref ? `- ${pref}` : ''].filter(Boolean).join('\n');

test('적합도는 입력이 바뀔 때만, 하루 한 번까지 남긴다', () => {
  let log: FitPoint[] = [];
  log = addFitPoint(log, { score: 40, basis: 'a' }, '2026-10-01');
  log = addFitPoint(log, { score: 40, basis: 'a' }, '2026-10-02');
  assert.equal(log.length, 1);
  log = addFitPoint(log, { score: 45, basis: 'b' }, '2026-10-02');
  log = addFitPoint(log, { score: 50, basis: 'c' }, '2026-10-02');
  assert.deepEqual(log.map((p) => [p.day, p.score]), [
    ['2026-10-01', 40],
    ['2026-10-02', 50],
  ]);
});

test('지난달 기록이 있으면 지난달과 이번 달을 견준다', () => {
  const log: FitPoint[] = [
    { day: '2026-09-20', score: 30, basis: 'a' },
    { day: '2026-10-28', score: 42, basis: 'b' },
    { day: '2026-11-05', score: 58, basis: 'c' },
  ];
  const t = fitTrend(log, '2026-11-07');
  assert.deepEqual(t, { from: { score: 42, label: '지난달' }, now: 58 });
  assert.equal(fitTrendLine(t), '지난달 42점에서 이번 달 58점으로 올랐어요');
});

test('지난달 기록이 없으면 처음과 지금을 견주고, 하나뿐이면 지금 점수만', () => {
  const log: FitPoint[] = [
    { day: '2026-11-01', score: 20, basis: 'a' },
    { day: '2026-11-06', score: 35, basis: 'b' },
  ];
  assert.equal(fitTrendLine(fitTrend(log, '2026-11-07')), '처음 20점에서 지금 35점으로 올랐어요');
  assert.deepEqual(fitTrend(log.slice(0, 1), '2026-11-07'), { from: null, now: 20 });
  assert.equal(fitTrend([], '2026-11-07'), null);
});

test('자격요건과 우대사항 줄만 읽고, 머리글이 없으면 본문 전체를 읽는다', () => {
  const text = withSections('엑셀 능숙자', '태블로 사용 경험');
  const req = requirementText(text);
  assert.match(req, /엑셀/);
  assert.match(req, /태블로/);
  assert.doesNotMatch(req, /SQL 리포트/);
  assert.equal(requirementText('엑셀과 SQL을 쓸 줄 아는 분'), '엑셀과 SQL을 쓸 줄 아는 분');
});

test('공고 하나가 적은 말은 같은 뜻이면 하나로 세고, 직무 이름과 같은 기술 표기는 뺀다', () => {
  const terms = postingTerms(posting('1', withSections('MySQL 쿼리 작성 가능자', 'GA4 활용 경험'), ['SQL', '마케팅', 'Hubspot']), ['마케팅']);
  assert.ok(terms.has('SQL'));
  assert.ok(terms.has('구글 애널리틱스'));
  assert.ok(terms.has('Hubspot'));
  assert.ok(!terms.has('마케팅'));
  // 주요 업무에만 나온 말은 세지 않는다
  assert.ok(!postingTerms(posting('2', withSections('엑셀 능숙자'))).has('SQL'));
});

test('여러 공고에서 자주 나오는 말 중 내가 빈 것을 위에서 세 개', () => {
  const list: PostingLike[] = [];
  for (let i = 0; i < 20; i++) {
    const req = [i < 14 ? 'SQL 활용 가능자' : '', i < 10 ? '엑셀 능숙자' : '', i < 8 ? '퍼포먼스 마케팅 경험' : '', i < 6 ? '영어 회화' : '', i === 0 ? '포토샵' : ''].filter(Boolean).join(', ');
    list.push(posting(`p${i}`, withSections(req || '성실한 분')));
  }
  list.push(list[0]); // 같은 공고가 두 번 와도 한 번만 센다
  const mine = '엑셀로 매출 정리를 했어요';
  const all = commonTerms(list, mine);
  assert.equal(all[0].term, 'SQL');
  assert.equal(all[0].count, 14);
  assert.equal(all[0].total, 20);
  const gaps = missingCommon(list, mine);
  assert.deepEqual(gaps.map((g) => g.term), ['SQL', '퍼포먼스 마케팅', '영어']);
  assert.equal(commonTermLine(gaps[0], '마케팅'), '마케팅 공고 20개 중 14개가 SQL을 적었어요');
  assert.equal(commonTermLine({ term: '영어', count: 6, total: 20 }), '내 관심 공고 20개 중 6개가 영어를 적었어요');
});

test('공고가 적으면 자주 나오는 말을 보여 주지 않는다', () => {
  const list = [0, 1, 2, 3].map((i) => posting(`p${i}`, withSections('SQL 가능자')));
  assert.deepEqual(missingCommon(list, ''), []);
});

test('내 이력서와 경험 카드에 그 말이 있으면 가진 것으로 본다', () => {
  const text = myGrowthText({
    resumeText: '',
    portfolioText: '',
    skills: [],
    certifications: [{ name: '컴퓨터활용능력 2급', date: '2025-03' }],
    experiences: [{ id: 'c1', title: '동아리 홍보', org: '', period: '', situation: '', action: 'PostgreSQL로 가입 데이터를 뽑았다', result: '', skills: [] }],
  });
  assert.ok(hasTerm('SQL', text));
  assert.ok(hasTerm('컴퓨터활용능력', text));
  assert.ok(!hasTerm('Python', text));
});

test('주는 월요일로 묶고, 일하는 중이면 이번 주 기록이 없을 때만 남길 차례', () => {
  assert.equal(weekKey(new Date(2026, 10, 7)), '2026-11-02');
  assert.equal(weekKey(new Date(2026, 10, 2)), '2026-11-02');
  assert.equal(weekKey(new Date(2026, 10, 8)), '2026-11-02');
  assert.equal(weekKey(new Date(2026, 10, 9)), '2026-11-09');
  const now = new Date(2026, 10, 7);
  assert.equal(workLogDue(true, [], now), true);
  assert.equal(workLogDue(true, [{ week: '2026-11-02' }], now), false);
  assert.equal(workLogDue(false, [], now), false);
});

test('이번 주 하나는 기존 과제 모양으로 담기고, 끝낸 카드는 그 말이 든 요건에 이어진다', () => {
  const q = growthQuest({ term: 'SQL', count: 14, total: 20 }, '마케팅', 'q1', '2026-11-07T00:00:00.000Z');
  assert.equal(q.goalId, GROWTH_GOAL_ID);
  assert.equal(q.status, 'accepted');
  assert.equal(q.category, 'experience');
  assert.equal(q.why, '마케팅 공고 20개 중 14개가 SQL을 적었어요');
  assert.equal(q.title, 'SQL로 작은 결과물 하나 만들기');
  const roadmap: Roadmap = {
    createdAt: '',
    gaps: [
      { target: 'SQL 활용 능력', meaning: '', kind: 'requirement', tier: 'required', sourceQuote: null, coverage: 'none', cardIds: [], comment: '' },
      { target: '협업', meaning: '', kind: 'trait', tier: 'recommended', sourceQuote: null, coverage: 'none', cardIds: [], comment: '' },
    ],
  };
  const next = linkTermCard(roadmap, 'SQL', { id: 'card1' });
  assert.deepEqual(next.gaps[0].cardIds, ['card1']);
  assert.equal(next.gaps[0].coverage, 'covered');
  assert.equal(next.gaps[1].coverage, 'none');
  assert.equal(linkTermCard(roadmap, 'Python', { id: 'card1' }), roadmap);
});

test('마지막 전형에 붙었다고 적은 목표만 합격으로 본다', () => {
  const d = (outcome: 'pass' | 'fail' | 'waiting', final?: boolean) => ({ id: 'd', date: '', round: '1차 면접', outcome, final, questions: [] }) as never;
  assert.equal(hiredGoal([{ id: 'g1', company: 'A', role: 'B', debriefs: [d('pass')] }]), null);
  assert.equal(hiredGoal([{ id: 'g1', company: 'A', role: 'B', debriefs: [d('pass', true)] }])?.id, 'g1');
});

test('조사는 영문도 읽는 소리에 맞춘다', () => {
  assert.equal(josa('SQL', '을', '를'), 'SQL을');
  assert.equal(josa('Python', '을', '를'), 'Python을');
  assert.equal(josa('Figma', '을', '를'), 'Figma를');
  assert.equal(josa('엑셀', '으로', '로'), '엑셀로');
  assert.equal(josa('영어', '을', '를'), '영어를');
  assert.equal(josa('통계', '으로', '로'), '통계로');
  assert.equal(josa('운전면허', '을', '를'), '운전면허를');
  assert.equal(josa('A/B 테스트', '으로', '로'), 'A/B 테스트로');
});

test('채운 요건 수를 함께 남기고, 예전 기록은 그대로 읽는다', () => {
  const rows = [{ state: 'filled' }, { state: 'weak' }, { state: 'filled' }, { state: 'empty' }];
  const log = addFitPoint([{ day: '2026-10-01', score: 30, basis: 'old' }], { score: 50, basis: 'b', rows }, '2026-10-05');
  assert.equal(log[0].filled, undefined);
  assert.equal(log[1].filled, 2);
  assert.equal(addFitPoint([], { score: 50, basis: 'b' }, '2026-10-05')[0].filled, undefined);
});

test('면접이나 마감이 잡힌 목표에는 지난달보다 몇 개 더 채웠는지 한 줄', () => {
  const log: FitPoint[] = [
    { day: '2026-10-03', score: 30, basis: 'a', filled: 1 },
    { day: '2026-10-20', score: 45, basis: 'b', filled: 2 },
    { day: '2026-11-06', score: 70, basis: 'c', filled: 4 },
  ];
  assert.equal(fitGainLine(log, { filled: 4, total: 6 }, '2026-11-07'), '이 공고 요건을 지난달보다 2개 더 채웠어요');
  // 지난달 기록이 없으면 처음과 견준다
  assert.equal(fitGainLine(log.slice(2).concat([]), { filled: 5, total: 6 }, '2026-11-07'), '이 공고 요건을 처음보다 1개 더 채웠어요');
  // 늘지 않았거나 견줄 기록이 없으면 지금 수만
  assert.equal(fitGainLine(log, { filled: 2, total: 6 }, '2026-11-07'), '이 공고 요건 6개 중 2개를 채웠어요');
  assert.equal(fitGainLine([{ day: '2026-10-03', score: 30, basis: 'a' }], { filled: 3, total: 6 }, '2026-11-07'), '이 공고 요건 6개 중 3개를 채웠어요');
  assert.equal(fitGainLine(log, { filled: 0, total: 0 }, '2026-11-07'), null);
});

test('당겨 쓸 목표는 면접이나 서류 마감이 남은 것 중 가장 가까운 것', () => {
  const now = new Date(2026, 10, 7, 12);
  const g = (id: string, extra: object) => ({ id, interviewDate: '', ...extra }) as { id: string; interviewDate: string };
  assert.equal(scheduledGoal([], now), null);
  assert.equal(scheduledGoal([g('past', { interviewDate: '2026-11-01' }), g('none', {})], now), null);
  const goals = [
    g('far', { interviewDate: '2026-11-20' }),
    g('doc', { posting: { deadline: '2026-11-10' } }),
    g('applied', { posting: { deadline: '2026-11-08' }, application: { status: 'applied', at: '' } }),
    g('archived', { interviewDate: '2026-11-08', archivedAt: 'x' }),
  ];
  assert.equal(scheduledGoal(goals, now)?.id, 'doc');
});

test('주 1회 성장 알림은 켠 사람만, 한 주에 한 번', () => {
  const now = new Date(2026, 10, 7, 12);
  const base = { on: false, watching: true, working: true, logs: [] };
  assert.equal(growthNoticeKind(base, now), null);
  assert.equal(growthNoticeKind({ ...base, on: true }, now), 'log');
  assert.equal(growthNoticeKind({ ...base, on: true, working: false }, now), 'pick');
  assert.equal(growthNoticeKind({ ...base, on: true, working: false, watching: false }, now), null);
  assert.equal(growthNoticeKind({ ...base, on: true, notedWeek: weekKey(now) }, now), null);
});

test('이번 주 하나 과제는 오늘 할 일에 끼어들지 않는다', () => {
  const q = growthQuest({ term: 'SQL', count: 7, total: 12 }, '마케팅', 'gq', '2026-11-07T00:00:00.000Z');
  const tasks = todayTasks({ goals: [], cards: [], quests: [q], sessions: [], weakness: {} as never, today: new Date(2026, 10, 7, 12) });
  assert.ok(tasks.every((t) => !t.href.includes('growth') && t.title !== q.title));
});
