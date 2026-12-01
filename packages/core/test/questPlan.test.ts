import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPlan, effortMinutes, livePlan, planEnd, planQuests, planStrategy, questPlanItem, replanNote, todaySlot, todayTasks, trimTitle, type GapItem, type Goal, type PlanItem, type Quest, type WeaknessMap } from '../src/index.ts';

const day = (s: string, h = 12) => new Date(`${s}T${String(h).padStart(2, '0')}:00:00`);
const today = day('2026-10-24');
// 면접 10월 30일: 24~28일 닷새를 쓰고 29일(전날)은 비운다
const goal: Goal = { id: 'g', company: '카카오', role: '마케터', postingText: '', extraNotes: '', interviewDate: '2026-10-30', createdAt: '', research: {} as never, roadmap: { createdAt: '', gaps: [] } };
const items: PlanItem[] = [
  { id: 'cert', title: '정보처리기사 따기', effort: '2달', tier: 'recommended', round: '서류' },
  { id: 'short', title: '영미권 숏폼 광고 사례 30개 보고 트렌드 노트 만들기', effort: '1주', tier: 'recommended', round: '면접' },
  { id: 'num', title: '숫자로 말하기 연습', effort: '10분', tier: 'recommended', round: '면접', weaknessKey: 'numbers' },
  { id: 'sql', title: '쿼리 튜닝 글 쓰기', effort: '2시간', tier: 'required', round: '면접', target: 'RDBMS 쿼리 튜닝', sourceQuote: 'RDBMS 설계 및 쿼리 튜닝 경험' },
];
const quest = (x: Partial<Quest> & { id: string }): Quest => ({ goalId: 'g', title: x.id, why: '', doneWhen: '', tier: 'recommended', category: 'study', target: '', sourceQuote: null, links: [], effort: '1시간', status: 'accepted', createdAt: '', ...x });

test('effortMinutes: 예상 기간을 작업 시간으로', () => {
  assert.equal(effortMinutes('10분'), 10);
  assert.equal(effortMinutes('2시간'), 120);
  assert.equal(effortMinutes('2시간 20분'), 140);
  assert.equal(effortMinutes('하루'), 120);
  assert.equal(effortMinutes('3일'), 360);
  assert.equal(effortMinutes('1주'), 420);
  assert.equal(effortMinutes('1~2주'), 420);
  assert.equal(effortMinutes('2달'), 3600);
  assert.equal(effortMinutes(''), 60);
});

test('trimTitle: 제목에 있는 개수만 비율대로 줄인다', () => {
  assert.deepEqual(trimTitle('사례 30개 보고 노트 만들기', 0.4), { title: '사례 10개 보고 노트 만들기', from: 30, to: 10 });
  assert.equal(trimTitle('사례 5개 보기', 0.6)?.title, '사례 3개 보기');
  assert.equal(trimTitle('정보처리기사 따기', 0.5), null);
  assert.equal(trimTitle('글 1편 쓰기', 0.5), null);
});

test('planEnd: 면접일, 없으면 지원 전 서류 마감일', () => {
  assert.deepEqual(planEnd(goal, today), { date: '2026-10-30', label: '면접' });
  const doc = { ...goal, interviewDate: '', posting: { source: '', url: '', deadline: '2026-11-02' } };
  assert.deepEqual(planEnd(doc, today), { date: '2026-11-02', label: '서류 마감' });
  assert.equal(planEnd({ ...doc, application: { status: 'applied', at: '' } }, today), null);
  assert.equal(planEnd({ ...goal, interviewDate: '2026-10-20' }, today), null);
});

test('planEnd: 마감일이 없는 공고는 과제 시간으로 지원 목표일을 잡는다', () => {
  const open = { ...goal, interviewDate: '', posting: { source: '', url: '', deadline: null } };
  // 과제 시간을 모르면 잡지 않는다
  assert.equal(planEnd(open, today), null);
  // 2시간 + 10분을 하루 60분이면 사흘, 마무리 하루 더해 나흘이지만 최소 7일
  const small = [items[2], items[3]];
  assert.deepEqual(planEnd(open, today, { items: small, dailyMinutes: 60 }), { date: '2026-10-31', label: '지원 목표일', ideal: true });
  // 1주(420분) + 2시간 + 10분을 하루 30분이면 19일, 마무리 하루 더해 20일
  const mid = items.slice(1);
  assert.equal(planEnd(open, today, { items: mid, dailyMinutes: 30 })?.date, '2026-11-13');
  // 아무리 길어도 28일
  assert.equal(planEnd(open, today, { items, dailyMinutes: 30 })?.date, '2026-11-21');
  // 뺀 과제는 셈하지 않는다
  assert.equal(planEnd(open, today, { items, dailyMinutes: 30, skip: ['cert'] })?.date, '2026-11-13');
  // 저장한 계획이 있으면 마지막 과제 날에 마무리 하루를 더한 날
  assert.equal(planEnd(open, today, { items: [{ ...items[3], plannedFor: '2026-10-25', plannedUntil: '2026-11-03' }], dailyMinutes: 60 })?.date, '2026-11-05');
  // 이미 지원했으면 잡지 않는다
  assert.equal(planEnd({ ...open, application: { status: 'applied', at: '' } }, today, { items, dailyMinutes: 60 }), null);
});

test('planQuests: 마감일이 없으면 지원 목표일까지 과제를 놓는다', () => {
  const open = { ...goal, interviewDate: '', posting: { source: '', url: '', deadline: null } };
  const plan = planQuests({ goal: open, items: items.slice(1), dailyMinutes: 30, today })!;
  assert.deepEqual(plan.end, { date: '2026-11-13', label: '지원 목표일', ideal: true });
  assert.equal(plan.days, 19);
  assert.deepEqual(plan.later, []);
  assert.ok(plan.slots.every((s) => !s.trimmed && s.end < '2026-11-12'));
});

test('planQuests: 필수부터 넣고, 안 들어가는 것은 줄이거나 시간 나면으로', () => {
  const plan = planQuests({ goal, items, dailyMinutes: 60, today })!;
  assert.equal(plan.days, 5);
  assert.deepEqual(plan.slots.map((s) => s.id), ['sql', 'num', 'short']);
  assert.deepEqual(plan.slots[0].days, [{ date: '2026-10-24', minutes: 60 }, { date: '2026-10-25', minutes: 60 }]);
  assert.equal(plan.slots[1].start, '2026-10-26');
  const short = plan.slots[2];
  assert.equal(short.title, '영미권 숏폼 광고 사례 10개 보고 트렌드 노트 만들기');
  assert.deepEqual(short.trimmed && [short.trimmed.from, short.trimmed.to], [30, 10]);
  assert.equal(short.end, '2026-10-28');
  // 전날(29일)에는 아무것도 놓지 않는다
  assert.ok(plan.slots.every((s) => s.end < '2026-10-29'));
  assert.deepEqual(plan.later, [{ id: 'cert', title: '정보처리기사 따기', effort: '2달', reason: 'long' }]);
});

test('planQuests: 뺀 과제는 시간 나면으로, 남은 시간이 넉넉하면 줄이지 않는다', () => {
  const plan = planQuests({ goal, items, dailyMinutes: 120, skip: ['num'], today })!;
  assert.equal(plan.slots.find((s) => s.id === 'short')?.trimmed, undefined);
  assert.deepEqual(plan.later.map((x) => [x.id, x.reason]), [['num', 'skipped'], ['cert', 'long']]);
});

test('planStrategy: 필수 요건의 공고 문장과 경험 카드 상태를 짚는다', () => {
  const plan = planQuests({ goal, items, dailyMinutes: 60, today })!;
  const gap: GapItem = { target: 'RDBMS 쿼리 튜닝', meaning: '', kind: 'requirement', tier: 'required', sourceQuote: 'RDBMS 설계 및 쿼리 튜닝 경험', coverage: 'none', cardIds: [], comment: '' };
  assert.equal(planStrategy(plan, items, [gap], [], {}), "이번 주는 RDBMS 쿼리 튜닝에 집중해요. 이 공고의 'RDBMS 설계 및 쿼리 튜닝 경험'이 필수 요건인데, 아직 이어진 경험 카드가 없어서요.");
  const weak = planStrategy(plan, items, [{ ...gap, coverage: 'weak', cardIds: ['c'] }], [{ id: 'c', title: '사내 대시보드' }], {});
  assert.match(weak!, /'사내 대시보드' 카드 하나로만/);
  // 필수 요건을 겨냥한 과제가 없으면 약점 지도 횟수로
  const w: WeaknessMap = { numbers: { key: 'numbers', kind: 'content', label: '숫자로 말하기', severity: 60, hits: 3, seen: 4, lastSeen: '', history: [] } };
  assert.equal(planStrategy(plan, items, [], [], w), '이번 주는 숫자로 말하기에 집중해요. 최근 연습 4번 중 3번 이 부분이 걸렸어요.');
  assert.equal(planStrategy(plan, items, [], [], {}), null);
});

test('applyPlan: 담고 날짜를 적고, 줄인 과제는 원래 제목을 남긴다', () => {
  const quests = items.map((x) => quest({ id: x.id, title: x.title, effort: x.effort, tier: x.tier, status: 'suggested' }));
  const plan = planQuests({ goal, items, dailyMinutes: 60, today })!;
  const out = applyPlan(quests, plan);
  const short = out.find((q) => q.id === 'short')!;
  assert.equal(short.status, 'accepted');
  assert.equal(short.trimmedFrom, '영미권 숏폼 광고 사례 30개 보고 트렌드 노트 만들기');
  assert.equal(short.plannedFor, '2026-10-26');
  assert.equal(short.effort, '2시간 20분');
  assert.equal(out.find((q) => q.id === 'cert')!.status, 'suggested');
  // 담은 그날 다시 놓아도 같은 계획이고, 다시 짜자는 말을 하지 않는다
  const live = livePlan(goal, out, 60, today)!;
  assert.deepEqual(live.slots.map((s) => [s.id, s.title, s.start]), plan.slots.map((s) => [s.id, s.title, s.start]));
  assert.equal(live.slots.find((s) => s.id === 'short')?.trimmed, undefined);
  assert.equal(replanNote(live, out, today), null);
});

test('livePlan: 하루를 건너뛰면 지난 몫을 오늘로 옮기고, 벌점 같은 말은 하지 않는다', () => {
  const quests = [quest({ id: 'a', effort: '1시간', plannedFor: '2026-10-23', plannedUntil: '2026-10-23' }), quest({ id: 'b', effort: '1시간', plannedFor: '2026-10-24', plannedUntil: '2026-10-24' })];
  const plan = livePlan(goal, quests, 60, today)!;
  assert.deepEqual(plan.slots.map((s) => [s.id, s.start]), [['a', '2026-10-24'], ['b', '2026-10-25']]);
  const note = replanNote(plan, quests, today)!;
  assert.equal(note.needsOk, false);
  assert.match(note.text, /지난 몫은 오늘로 옮겼어요/);
  assert.doesNotMatch(note.text, /놓쳤|밀렸|못 했/);
});

test('livePlan: 일찍 끝내면 다음 과제를 당기고, 다 안 들어가면 확인을 받는다', () => {
  const quests = [quest({ id: 'a', status: 'done', doneAt: day('2026-10-24', 9).toISOString(), plannedFor: '2026-10-24', plannedUntil: '2026-10-25' }), quest({ id: 'b', effort: '1시간', plannedFor: '2026-10-26', plannedUntil: '2026-10-26' })];
  const plan = livePlan(goal, quests, 60, today)!;
  assert.equal(plan.slots[0].start, '2026-10-24');
  assert.equal(replanNote(plan, quests, today)?.text, '일찍 끝내서 다음 과제를 당겼어요.');
  const tight = [quest({ id: 'c', title: '사례 30개 보기', effort: '1주', tier: 'required', plannedFor: '2026-10-24', plannedUntil: '2026-10-28' })];
  const tightPlan = livePlan({ ...goal, interviewDate: '2026-10-27' }, tight, 60, today)!;
  assert.equal(replanNote(tightPlan, tight, today)?.needsOk, true);
  assert.equal(livePlan(goal, [quest({ id: 'x' })], 60, today), null);
});

test('todayTasks: 계획이 있으면 오늘 놓인 과제 하나만', () => {
  const quests = [quest({ id: 'a', title: '쿼리 튜닝 글 쓰기', effort: '2시간', plannedFor: '2026-10-24', plannedUntil: '2026-10-25' }), quest({ id: 'b', title: '숫자로 말하기 연습', effort: '10분', plannedFor: '2026-10-26', plannedUntil: '2026-10-26' })];
  const tasks = todayTasks({ goals: [goal], cards: [{ id: 'c' } as never, { id: 'd' } as never], quests, sessions: [], weakness: {}, today, dailyMinutes: 60 }).filter((t) => t.kind === 'quest');
  assert.deepEqual(tasks.map((t) => [t.title, t.detail]), [['쿼리 튜닝 글 쓰기', '카카오 계획의 오늘 몫이에요. 1시간이면 돼요.']]);
  assert.equal(todaySlot(livePlan(goal, quests, 60, day('2026-10-26'))!, day('2026-10-26'))?.slot.id, 'a');
  // 계획이 없으면 담은 과제 둘 (예전 그대로)
  const plain = todayTasks({ goals: [goal], cards: [{ id: 'c' } as never, { id: 'd' } as never], quests: quests.map((q) => ({ ...q, plannedFor: undefined })), sessions: [], weakness: {}, today }).filter((t) => t.kind === 'quest');
  assert.equal(plain.length, 2);
  assert.ok(questPlanItem(quests[0]).accepted);
});
