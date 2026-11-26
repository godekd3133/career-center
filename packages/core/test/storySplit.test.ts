import { test } from 'node:test';
import assert from 'node:assert/strict';
import { angleLine, cardUsage, leadLine, linkReason, mentionsCard, storySplit, type Experience, type Goal, type InterviewSession, type Quest } from '../src/index.ts';

const card = (id: string, title: string, skills: string[], extra: Partial<Experience> = {}): Experience => ({
  id,
  title,
  org: '',
  period: '',
  situation: '',
  action: '',
  result: '',
  skills,
  ...extra,
});

const sql = card('c1', '주문 데이터 분석으로 재구매율 올리기', ['SQL', '데이터 분석']);
const team = card('c2', '동아리 앱 출시 협업', ['Figma', '협업'], { traits: ['협업'] });
const lonely = card('c3', '편의점 아르바이트', ['재고 관리']);
const cards = [sql, team, lonely];

const toss: Goal = {
  id: 'g1',
  company: '토스',
  role: '데이터 분석가',
  postingText: '[자격요건]\n- SQL로 데이터를 직접 뽑아 본 분\n[우대사항]\n- A/B 테스트 경험이 있는 분',
  extraNotes: '',
  interviewDate: '',
  createdAt: '2026-11-01',
};
const daangn: Goal = {
  id: 'g2',
  company: '당근',
  role: '프로덕트 매니저',
  postingText: '[자격요건]\n- 여러 직군과 협업해 제품을 낸 경험\n[우대사항]\n- Figma로 화면을 그려 본 분',
  extraNotes: '',
  interviewDate: '',
  createdAt: '2026-11-02',
};

test('비교 전에도 공고 줄의 기술로 회사마다 다른 경험을 앞세운다', () => {
  const r = storySplit([toss, daangn], cards);
  const t = r.leads.find((l) => l.goalId === 'g1')!;
  const d = r.leads.find((l) => l.goalId === 'g2')!;
  assert.equal(t.card?.id, 'c1');
  assert.equal(t.link?.source, 'required');
  assert.match(linkReason(t.link!), /^자격요건에 "SQL로 데이터를 직접 뽑아 본 분"라고 적혀 있어요$/);
  assert.equal(d.card?.id, 'c2');
  assert.equal(leadLine('토스', sql.title), '토스는 "주문 데이터 분석으로 재구매율 올리기" 경험으로 가요');
  assert.deepEqual(r.unused.map((c) => c.id), ['c3']);
  assert.equal(r.blanks.length, 0);
});

test('나와 비교하기 결과가 있으면 그 연결과 빈칸을 쓰고, 빈칸에는 제안된 과제를 붙인다', () => {
  const compared: Goal = {
    ...toss,
    roadmap: {
      createdAt: '2026-11-03',
      gaps: [
        { target: 'SQL', meaning: 'SQL로 혼자 데이터를 뽑아 본 경험을 원해요', kind: 'requirement', tier: 'required', sourceQuote: 'SQL로 데이터를 직접 뽑아 본 분', coverage: 'covered', cardIds: ['c1'], comment: '' },
        { target: 'A/B 테스트', meaning: '실험을 설계해 본 경험', kind: 'requirement', tier: 'recommended', sourceQuote: 'A/B 테스트 경험이 있는 분', coverage: 'none', cardIds: [], comment: '' },
      ],
    },
  };
  const quests = [{ id: 'q1', goalId: 'g1', title: 'A/B 테스트 미니 실험 해 보기', target: 'A/B 테스트', status: 'suggested' } as Quest];
  const r = storySplit([compared, daangn], cards, quests);
  const t = r.leads.find((l) => l.goalId === 'g1')!;
  assert.equal(t.compared, true);
  assert.equal(t.link?.meaning, 'SQL로 혼자 데이터를 뽑아 본 경험을 원해요');
  assert.equal(r.blanks.length, 1);
  assert.equal(r.blanks[0].quest?.id, 'q1');
  assert.equal(r.blanks[0].required, false);
});

test('같은 카드가 두 회사에 이어지면 회사마다 꺼낼 쪽을 따로 보여 준다', () => {
  const both: Goal = { ...daangn, postingText: '[자격요건]\n- SQL을 다룰 줄 아는 분\n- 여러 직군과 협업해 제품을 낸 경험' };
  const r = storySplit([toss, both], [sql]);
  assert.equal(r.shared.length, 1);
  assert.equal(r.shared[0].angles.length, 2);
  assert.match(angleLine(r.shared[0].angles[0].link), /SQL/);
});

test('보관한 목표는 빼고, 확인된 인재상만 카드와 잇는다', () => {
  const traitGoal: Goal = {
    ...daangn,
    postingText: '',
    research: {
      companySummary: '',
      talentTraits: [
        { trait: '협업', description: '', evidence: '', verified: true },
        { trait: '재고', description: '', evidence: '', verified: false },
      ],
      roleExpectations: [],
      pastQuestions: [],
      sources: [],
      caveats: '',
    },
  };
  const r = storySplit([toss, traitGoal, { ...toss, id: 'g3', archivedAt: '2026-11-05' }], cards);
  assert.equal(r.leads.length, 2);
  const d = r.leads.find((l) => l.goalId === 'g2')!;
  assert.equal(d.card?.id, 'c2');
  assert.equal(linkReason(d.link!), '인재상에 "협업"이 있어요');
});

test('카드가 어디서 쓰였는지 센다: 이력서, 자소서, 모의면접 답, 복기', () => {
  const g: Goal = {
    ...toss,
    formRewrite: { items: [{ id: 'f1', question: '', limit: 0, unit: 'withSpaces', text: '', usedFacts: [sql.title], missing: '' }], updatedAt: '' },
    debriefs: [{ id: 'd1', date: '', round: '1차 면접', questions: [{ text: '재구매율 분석 이야기 해 주세요', felt: 'good' }], outcome: 'waiting', note: '주문 데이터 분석 질문이 나왔어요' }],
  };
  const session = { answers: [{ transcript: '주문 데이터를 분석해서 재구매율을 올렸어요' }, { transcript: '협업이 중요했어요' }] } as unknown as InterviewSession;
  const u = cardUsage(sql, { profile: { resumeDraft: [{ id: 'r', kind: 'experience', sourceId: 'c1', addedAt: '' }] }, goals: [g, daangn], sessions: [session] });
  assert.equal(u.resume, true);
  assert.deepEqual(u.letters, [{ goalId: 'g1', company: '토스' }]);
  assert.equal(u.answers, 1);
  assert.equal(u.debriefs, 1);
  assert.equal(mentionsCard('편의점에서 일했어요', lonely), false);
});
