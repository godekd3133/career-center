import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  companyFitArgs,
  fitLegacyOpening,
  fitNeedGroups,
  fitProgress,
  fitQuests,
  fitResearchText,
  fitStepsDone,
  fitTodoQuest,
  fitTodoTaken,
  type CompanyFitDoc,
  type CompanyFitPlan,
  type Goal,
  type Quest,
} from '../src/index.ts';

const goal = {
  company: '토스',
  role: '프로덕트 디자이너',
  postingText: '송금 경험을 설계합니다',
  research: {
    companySummary: '송금과 결제 앱을 만들어요',
    talentTraits: [{ trait: '빠른 실행', description: '작게 내고 고친다', evidence: '', verified: true }],
    roleExpectations: ['데이터를 보고 화면을 고치기'],
    pastQuestions: [],
    products: [{ name: '토스뱅크', isNew: false, note: '인터넷 은행', when: null, source: '', url: null }],
    sources: [],
    caveats: '',
  },
} as Pick<Goal, 'company' | 'role' | 'postingText' | 'research'>;

const profile = { skills: ['Figma', ' '], certifications: [{ name: 'GTQ 1급', date: '2025-03' }], portfolioText: 'x'.repeat(9000), strengths: ['꼼꼼함'], desiredRoles: ['디자이너'], careerStage: 'new-grad' as const };

const plan: CompanyFitPlan = {
  needs: [
    { need: '화면 설계', from: 'posting', quote: '송금 경험을 설계합니다', status: 'match', mine: '앱 리뉴얼에서 첫 화면을 다시 그렸어요', mineRef: { kind: 'card', name: '앱 리뉴얼' }, missing: '' },
    { need: '데이터로 고치기', from: 'role', quote: '', status: 'partial', mine: 'Figma로 시안을 만들었어요', mineRef: { kind: 'skill', name: 'Figma' }, missing: '숫자를 보고 고친 경험이 없어요' },
    { need: '빠른 실행', from: 'trait', quote: '', status: 'gap', mine: '', mineRef: { kind: 'none', name: '' }, missing: '작게 내고 고친 경험이 안 보여요' },
  ],
  todos: [
    { title: '앱 리뉴얼 카드에 결과 적기', why: '결과가 비어 있어요', category: 'experience', need: '데이터로 고치기', doneWhen: '카드 결과 칸 채우기', effort: '30분', round: '서류', certName: '' },
    { title: '빠르게 낸 작은 프로젝트 정리하기', why: '', category: 'portfolio', need: '빠른 실행', doneWhen: '', effort: '하루', round: '면접', certName: '' },
  ],
};

test('회사 알아보기 결과를 확인한 것만 글로', () => {
  const t = fitResearchText(goal);
  assert.match(t, /회사가 하는 일: 송금과 결제 앱/);
  assert.match(t, /토스뱅크\(인터넷 은행\)/);
  assert.match(t, /인재상: 빠른 실행/);
  assert.equal(fitResearchText({ research: undefined }), '');
});

test('보낼 값: 카드는 한 줄로, 카드의 기술도 내 기술로, 이름은 빼고, 포트폴리오는 잘라서', () => {
  const a = companyFitArgs(goal, [{ id: 'c', title: '앱 리뉴얼', org: '부트캠프', period: '2026', situation: '이탈이 많았다', action: '첫 화면을 다시 그렸다', result: '', skills: ['Figma', 'Amplitude'] }], profile);
  assert.equal(a.cards[0].title, '앱 리뉴얼');
  assert.match(a.cards[0].detail, /한 일 첫 화면을 다시 그렸다/);
  assert.deepEqual(a.skills, ['Figma', 'Amplitude']);
  assert.deepEqual(a.certs, ['GTQ 1급']);
  assert.match(a.profile, /졸업 예정 또는 신입/);
  assert.match(a.profile, /스스로 꼽은 강점: 꼼꼼함/);
  assert.equal(a.portfolio.length, 8000);
});

test('맞는 점과 모자란 점: 조금 모자란 것은 두 쪽에', () => {
  const g = fitNeedGroups(plan);
  assert.deepEqual(
    g.matches.map((n) => n.need),
    ['화면 설계', '데이터로 고치기'],
  );
  assert.deepEqual(
    g.gaps.map((n) => n.need),
    ['데이터로 고치기', '빠른 실행'],
  );
});

test('고른 할 일은 이 목표의 하는 중 과제가 되고, 인용과 채우는 곳이 따라간다', () => {
  const q = fitTodoQuest(plan.todos[0], 'g1', plan, 'q1', new Date('2026-11-30T00:00:00Z'));
  assert.equal(q.status, 'accepted');
  assert.equal(q.from, 'fit');
  assert.equal(q.goalId, 'g1');
  assert.equal(q.target, '데이터로 고치기');
  assert.equal(q.sourceQuote, null);
  assert.equal(q.category, 'experience');
  const q2 = fitTodoQuest({ ...plan.todos[0], need: '화면 설계' }, 'g1', plan, 'q2');
  assert.equal(q2.sourceQuote, '송금 경험을 설계합니다');
});

test('진행도: 뺀 것은 세지 않고, 다른 목표와 다른 곳에서 담은 과제는 섞지 않는다', () => {
  const base = fitTodoQuest(plan.todos[0], 'g1', plan, 'a');
  const quests: Quest[] = [
    { ...base, id: 'a', status: 'done' },
    { ...base, id: 'b', title: '둘째' },
    { ...base, id: 'c', title: '뺀 것', status: 'dropped' },
    { ...base, id: 'd', goalId: 'g2' },
    { ...base, id: 'e', from: undefined },
  ];
  assert.deepEqual(fitProgress('g1', quests), { done: 1, total: 2 });
  assert.deepEqual(
    fitQuests('g1', quests).map((q) => q.id),
    ['a', 'b'],
  );
  // 같은 제목 과제가 있으면 이미 담은 것으로 본다 (띄어쓰기 차이는 무시)
  assert.ok(fitTodoTaken('g1', { title: '앱 리뉴얼 카드에 결과적기' }, quests));
  assert.equal(fitTodoTaken('g1', { title: '뺀 것' }, quests), undefined);
});

test('단계: 견주기, 담기, 다 끝내기', () => {
  const doc: CompanyFitDoc = { plan, updatedAt: '' };
  const q = fitTodoQuest(plan.todos[0], 'g1', plan, 'a');
  assert.deepEqual(fitStepsDone(undefined, 'g1', []), []);
  assert.deepEqual(fitStepsDone(doc, 'g1', []), ['compare']);
  assert.deepEqual(fitStepsDone(doc, 'g1', [q]), ['compare', 'pick']);
  assert.deepEqual(fitStepsDone(doc, 'g1', [{ ...q, status: 'done' }]), ['compare', 'pick', 'track']);
});

test('예전 기록(첫 문단 직접 쓰기)은 깨지지 않고 첫 문단을 그대로 꺼낸다', () => {
  const legacy = JSON.parse(
    JSON.stringify({
      result: { lines: [{ kind: 'makes', text: '송금 앱' }], pick: { source: 'card', title: '앱 리뉴얼', why: '' }, opening: '', others: [] },
      chosen: '앱 리뉴얼',
      opening: '  첫 화면을 다시 그린 날 이야기  ',
      done: ['read', 'pick', 'write'],
      updatedAt: '2026-11-01T00:00:00Z',
    }),
  ) as CompanyFitDoc;
  assert.equal(fitLegacyOpening(legacy), '첫 화면을 다시 그린 날 이야기');
  assert.deepEqual(fitStepsDone(legacy, 'g1', []), []);
  assert.equal(fitLegacyOpening(undefined), '');
});
