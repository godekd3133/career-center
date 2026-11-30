import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CompanyFitPlan } from '@cc/core';
import { cleanCompanyFit, companyFitPrompt } from '../src/companyFit.ts';

const args = {
  company: '토스',
  role: '프로덕트 디자이너',
  postingText: '송금 경험을 설계합니다\n우대: SQLD 자격증 보유자',
  research: '회사가 하는 일: 송금과 결제 앱\n인재상: 빠른 실행(작게 내고 고친다)',
  cards: [{ title: '앱 리뉴얼', detail: '첫 화면을 다시 그렸다' }],
  skills: ['Figma'],
  certs: ['GTQ 1급'],
  profile: '경력 단계: 졸업 예정 또는 신입',
  portfolio: '프로젝트 1. 동네 책방 예약 앱\n예약 단계를 줄였다',
};

const need = (over: Partial<CompanyFitPlan['needs'][number]>): CompanyFitPlan['needs'][number] => ({
  need: '화면 설계',
  from: 'posting',
  quote: '',
  status: 'match',
  mine: '첫 화면을 다시 그렸어요',
  mineRef: { kind: 'card', name: '앱 리뉴얼' },
  missing: '',
  ...over,
});
const todo = (over: Partial<CompanyFitPlan['todos'][number]>): CompanyFitPlan['todos'][number] => ({
  title: '앱 리뉴얼 카드에 결과 적기',
  why: '결과가 비어 있어요',
  category: 'experience',
  need: '화면 설계',
  doneWhen: '결과 칸 채우기',
  effort: '30분',
  round: '서류',
  certName: '',
  ...over,
});

test('프롬프트: 내 스펙을 모두 넣고, 자격증은 자료에 적힌 것만 추천하게', () => {
  const p = companyFitPrompt(args);
  assert.match(p, /- 앱 리뉴얼: 첫 화면을 다시 그렸다/);
  assert.match(p, /\[지원자의 기술\]\nFigma/);
  assert.match(p, /\[지원자의 자격증\]\nGTQ 1급/);
  assert.match(p, /동네 책방 예약 앱/);
  assert.match(p, /자격증은 공고나 회사 자료에 이름이 적힌 것만/);
  assert.doesNotMatch(p, /첫 문단/);
});

test('맞는 점: 내 자료에 없는 카드, 기술, 자격증, 프로젝트는 모자란 점으로 내린다', () => {
  const r = cleanCompanyFit(
    {
      needs: [
        need({}),
        need({ need: '데이터 분석', mineRef: { kind: 'skill', name: 'SQL' }, mine: 'SQL을 써 봤어요' }),
        need({ need: '디자인 도구', mineRef: { kind: 'skill', name: 'figma' }, mine: '' }),
        need({ need: '예약 흐름', mineRef: { kind: 'portfolio', name: '동네 책방 예약 앱' }, mine: '예약 단계를 줄였어요' }),
        need({ need: '수상 경력', mineRef: { kind: 'cert', name: '없는 자격증' } }),
        need({ need: '화면 설계' }),
      ],
      todos: [],
    },
    args,
  );
  assert.deepEqual(
    r.needs.map((n) => [n.need, n.status, n.mineRef.kind]),
    [
      ['화면 설계', 'match', 'card'],
      ['데이터 분석', 'gap', 'none'],
      ['디자인 도구', 'match', 'skill'],
      ['예약 흐름', 'match', 'portfolio'],
      ['수상 경력', 'gap', 'none'],
    ],
  );
  // 내려간 것은 맞는 점 설명을 비우고 모자란 점을 채운다
  assert.equal(r.needs[1].mine, '');
  assert.ok(r.needs[1].missing);
  // 이름은 내 목록에 적힌 그대로, 설명이 비면 이름만
  assert.equal(r.needs[2].mineRef.name, 'Figma');
  assert.equal(r.needs[2].mine, 'Figma가 이어져요');
});

test('지어낸 숫자와 자료에 없는 인용은 거른다', () => {
  const r = cleanCompanyFit(
    {
      needs: [
        need({ mine: '이탈을 30% 줄였어요', quote: '송금 경험을 설계합니다' }),
        need({ need: '빠른 실행', status: 'partial', quote: '없는 말을 지어낸 인용입니다', missing: '출시 경험이 3번 부족해요' }),
        need({ need: '연 매출 3000억 이해', status: 'gap' }),
      ],
      todos: [todo({ title: '토익 900점 받기', category: 'study' }), todo({ why: '전환율이 20% 올라요' })],
    },
    args,
  );
  assert.equal(r.needs.length, 2);
  assert.equal(r.needs[0].mine, '앱 리뉴얼이 이어져요');
  assert.equal(r.needs[0].quote, '송금 경험을 설계합니다');
  assert.equal(r.needs[1].quote, '');
  assert.equal(r.needs[1].missing, '내 자료에서 아직 찾지 못했어요');
  assert.deepEqual(
    r.todos.map((t) => t.title),
    ['앱 리뉴얼 카드에 결과 적기'],
  );
  assert.equal(r.todos[0].why, '');
});

test('자격증 추천은 공고나 회사 자료에 이름이 있을 때만, 같은 할 일은 한 번, 없는 need는 비운다', () => {
  const r = cleanCompanyFit(
    {
      needs: [need({})],
      todos: [
        todo({ title: 'SQLD 따기', category: 'cert', certName: 'SQLD' }),
        todo({ title: '정보처리기사 따기', category: 'cert', certName: '정보처리기사' }),
        todo({ title: 'SQLD 따기 ', category: 'cert', certName: 'SQLD' }),
        todo({ title: '모의면접 한 번 하기', category: 'practice', need: '없는 곳', certName: 'SQLD' }),
      ],
    },
    args,
  );
  assert.deepEqual(
    r.todos.map((t) => [t.title, t.certName, t.need]),
    [
      ['SQLD 따기', 'SQLD', '화면 설계'],
      ['모의면접 한 번 하기', '', ''],
    ],
  );
});
