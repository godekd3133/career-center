import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyProfile, letterState, missingDocCopy, planReminders, resumeBlankFilled, resumeBlankQuests, withDocNudges, type Goal, type InterviewSession, type Profile } from '../src/index.ts';

const day = (s: string, h = 12) => new Date(`${s}T${String(h).padStart(2, '0')}:00:00`);
const item = (id: string, text: string) => ({ id, question: `문항 ${id}`, limit: 0, unit: 'withSpaces' as const, text, usedFacts: [], missing: '' });
const base: Goal = { id: 'g', company: '토스', role: '마케터', postingText: '', extraNotes: '', interviewDate: '', createdAt: '' };
const lettered = (extra: Partial<Goal> = {}): Goal => ({ ...base, formRewrite: { items: [item('1', '답'), item('2', '답')], updatedAt: day('2026-10-20', 15).toISOString() }, ...extra });
const session = (createdAt: string, answered = true): InterviewSession => ({ id: 's', createdAt, goalId: 'g', answers: answered ? [{}] : [] }) as unknown as InterviewSession;
const withResume = (): Profile => ({ ...emptyProfile(), resumeVersions: [{ id: 'v', goalId: 'g', company: '토스', role: '마케터', savedAt: '2026-10-19', draft: true } as never] });

test('letterState: 다 쓴 문항과 남은 문항', () => {
  assert.deepEqual(letterState(base), { state: 'none', left: 0 });
  assert.deepEqual(letterState({ formRewrite: { items: [item('1', '답'), item('2', ' ')], updatedAt: '' } }), { state: 'partial', left: 1 });
  assert.deepEqual(letterState(lettered()), { state: 'done', left: 0 });
});

test('withDocNudges: 자소서를 다 쓰고 연습을 안 했으면 다음 날 저녁 8시에 연습을 권한다', () => {
  const now = day('2026-10-20', 16);
  const out = withDocNudges([], [lettered()], [], emptyProfile(), now);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 'letter-practice-g');
  assert.equal(out[0].at, day('2026-10-21', 20).toISOString());
  assert.equal(out[0].url, '/#/goal/g/practice/doc');
  assert.match(out[0].title, /토스/);
});

test('withDocNudges: 자소서를 쓴 뒤 이 회사 연습을 했거나, 덜 썼거나, 떨어졌으면 권하지 않는다', () => {
  const now = day('2026-10-20', 16);
  assert.equal(withDocNudges([], [lettered()], [session(day('2026-10-20', 16).toISOString())], emptyProfile(), now).length, 0);
  // 답하지 않은 연습이나 자소서보다 먼저 한 연습은 치지 않는다
  assert.equal(withDocNudges([], [lettered()], [session(day('2026-10-20', 16).toISOString(), false)], emptyProfile(), now).length, 1);
  assert.equal(withDocNudges([], [lettered()], [session(day('2026-10-19').toISOString())], emptyProfile(), now).length, 1);
  assert.equal(withDocNudges([], [lettered({ formRewrite: { items: [item('1', '답'), item('2', '')], updatedAt: now.toISOString() } })], [], emptyProfile(), now).length, 0);
  assert.equal(withDocNudges([], [lettered({ application: { status: 'applied', at: '2026-10-20', result: 'fail' } } as Partial<Goal>)], [], emptyProfile(), now).length, 0);
  assert.equal(withDocNudges([], [lettered({ archivedAt: '2026-10-20' })], [], emptyProfile(), now).length, 0);
  // 다음 날 저녁이 지났으면 지난 알림으로 다시 만들지 않는다
  assert.equal(withDocNudges([], [lettered()], [], emptyProfile(), day('2026-10-22')).length, 0);
});

test('withDocNudges: 마감 전날 알림은 빠진 서류를 말하고, 같은 날이면 연습 권하기는 빠진다', () => {
  const now = day('2026-10-20', 16);
  const goal = lettered({ posting: { source: 'x', url: 'u', deadline: '2026-10-22' } });
  const out = withDocNudges(planReminders([goal], {}, now), [goal], [], emptyProfile(), now);
  const doc1 = out.find((r) => r.id === 'doc1-g')!;
  assert.match(doc1.body, /이력서만 이 회사에 맞추면/);
  assert.equal(doc1.url, '/#/me/resume/g');
  assert.ok(!out.some((r) => r.id === 'letter-practice-g'));
  // 이력서도 자소서도 다 있으면 원래 문구 그대로
  const same = withDocNudges(planReminders([goal], {}, now), [goal], [], withResume(), now).find((r) => r.id === 'doc1-g')!;
  assert.equal(same.url, '/#/goal/g');
  assert.doesNotMatch(same.body, /자소서|이력서/);
});

test('missingDocCopy: 빠진 서류마다 다른 말과 화면', () => {
  assert.equal(missingDocCopy(lettered(), withResume(), 's'), null);
  const both = missingDocCopy(base, emptyProfile(), 's')!;
  assert.match(both.body, /이력서를 아직 안 만들었고, 자소서를 아직 안 썼어요/);
  assert.equal(both.url, '/#/goal/g');
  const part = missingDocCopy({ ...base, formRewrite: { items: [item('1', '답'), item('2', ''), item('3', '')], updatedAt: '' } }, withResume(), 's')!;
  assert.match(part.body, /자소서 2문항이 남았어요/);
  assert.equal(part.url, '/#/goal/g/form');
});

test('withDocNudges: 면접 전날 알림은 자소서로 연습하지 않았을 때만 자소서 예상 질문으로', () => {
  const now = day('2026-10-20', 16);
  const goal = lettered({ interviewDate: '2026-10-25' });
  const eve = withDocNudges(planReminders([goal], {}, now), [goal], [], emptyProfile(), now).find((r) => r.id === 'eve-g')!;
  assert.equal(eve.url, '/#/goal/g/practice/doc');
  assert.match(eve.body, /자소서/);
  const done = withDocNudges(planReminders([goal], {}, now), [goal], [session(now.toISOString())], emptyProfile(), now).find((r) => r.id === 'eve-g')!;
  assert.equal(done.url, '/#/goal/g');
});

test('resumeBlankQuests: 공고 기술이 이력서에 하나도 없을 때와 학력 조건이 있는데 학력이 비었을 때', () => {
  const goal: Goal = { ...base, postingText: '자격요건\n- 4년제 학사 이상\n- SQL 활용 경험', posting: { source: 'x', url: 'u', deadline: null, skills: ['SQL', 'Python'] } };
  const p = emptyProfile();
  const list = resumeBlankQuests(goal, p, []);
  assert.deepEqual(list.map((q) => q.resumeBlank), ['skills', 'education']);
  assert.match(list[0].why, /SQL, Python/);
  assert.equal(list[0].tier, 'recommended');
  assert.equal(list[1].sourceQuote, '4년제 학사 이상');
  // 이미 담거나 넘긴 칸은 다시 내지 않는다
  assert.deepEqual(resumeBlankQuests(goal, p, [{ goalId: 'g', resumeBlank: 'skills' }]).map((q) => q.resumeBlank), ['education']);
  // 기술 하나라도 이력서(기술 칸이나 경험 카드)에 있으면 내지 않는다
  const some: Profile = { ...p, experiences: [{ id: 'e', title: '', org: '', period: '', situation: '', action: '', result: '', skills: ['sql'] }] };
  assert.deepEqual(resumeBlankQuests(goal, some, []).map((q) => q.resumeBlank), ['education']);
  assert.ok(resumeBlankFilled('skills', goal, some));
  assert.ok(!resumeBlankFilled('skills', goal, p));
  // 공고에 학력 말이 없으면 학력 칸은 내지 않는다
  assert.deepEqual(resumeBlankQuests({ ...goal, postingText: 'SQL 활용 경험' }, p, []).map((q) => q.resumeBlank), ['skills']);
});
