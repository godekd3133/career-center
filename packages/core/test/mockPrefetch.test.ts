import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questionsWaitText, MOCK_PREFETCH_DAYS, mockPrefetchKey, roomForPrefetch, shouldPrefetchMock, usablePrefetch, type InterviewTarget, type MockPrefetchState } from '../src/index.ts';

const target = { company: '온기제과', role: '마케팅', jobPostingText: '공고', interviewType: 'mixed', questionCount: 6, format: 'one', interviewerStyle: 'warm' } as InterviewTarget;
const material = { insight: { talentTraits: ['정직'] }, profileDigest: '경험 - 인스타그램' };
const key = mockPrefetchKey(target, material);
const now = new Date('2026-12-01T10:00:00+09:00');
const q = { id: 'q1', text: '자기소개 부탁드려요.', category: 'intro' as const, intent: '', traitsProbed: [] as string[], timeLimitSec: 60, fromPastQuestion: false, basis: null, askedBy: null };
const ready = (at: string, k = key): MockPrefetchState => ({ ready: { at, key: k, settings: { format: 'one', style: 'warm', type: 'mixed', count: 6 }, questions: [{ ...q }] } });
const goal = { research: {} as never, interviewDate: '2026-12-04' };

test('설정 열쇠: 형식, 면접관, 질문 수, 재료(조사, 서류)가 같아야 같다', () => {
  assert.equal(mockPrefetchKey({ ...target }, { ...material }), key);
  assert.notEqual(mockPrefetchKey({ ...target, questionCount: 5 }, material), key);
  assert.notEqual(mockPrefetchKey({ ...target, interviewerStyle: 'pressure' }, material), key);
  assert.notEqual(mockPrefetchKey({ ...target, format: 'pt' }, material), key);
  assert.notEqual(mockPrefetchKey(target, { ...material, profileDigest: '고친 서류' }), key);
  assert.notEqual(mockPrefetchKey(target, { ...material, insight: { talentTraits: ['도전'] } }), key);
});

test('미리 만든 질문: 설정이 같고 7일 안이면 쓰고, 다르거나 지났으면 새로 만든다', () => {
  assert.ok(usablePrefetch(ready('2026-11-30T10:00:00+09:00'), key, now));
  assert.equal(usablePrefetch(ready('2026-11-30T10:00:00+09:00', 'other'), key, now), null);
  const old = new Date(now.getTime() - MOCK_PREFETCH_DAYS * 86400000 - 1000).toISOString();
  assert.equal(usablePrefetch(ready(old), key, now), null);
  assert.equal(usablePrefetch(undefined, key, now), null);
});

test('언제 미리 만들지: 하루 한 번, AI 없이 쓰기와 조사 없는 목표는 하지 않는다', () => {
  assert.equal(shouldPrefetchMock(goal, { why: 'prepared', aiOn: true, key, now }), true);
  assert.equal(shouldPrefetchMock(goal, { why: 'prepared', aiOn: false, key, now }), false, 'AI 없이 쓰기');
  assert.equal(shouldPrefetchMock({ ...goal, research: undefined }, { why: 'prepared', aiOn: true, key, now }), false);
  assert.equal(shouldPrefetchMock({ ...goal, archivedAt: '2026-11-01' }, { why: 'prepared', aiOn: true, key, now }), false);
  assert.equal(shouldPrefetchMock({ ...goal, mockPrefetch: { triedOn: '2026-12-01' } }, { why: 'prepared', aiOn: true, key, now }), false, '오늘 이미 해 봤다');
  assert.equal(shouldPrefetchMock({ ...goal, mockPrefetch: { triedOn: '2026-11-30' } }, { why: 'prepared', aiOn: true, key, now }), true);
  assert.equal(shouldPrefetchMock({ ...goal, mockPrefetch: ready('2026-11-29T10:00:00+09:00') }, { why: 'prepared', aiOn: true, key, now }), false, '쓸 질문이 이미 있다');
  // 앱을 열 때는 앞으로 면접 날짜가 있는 목표만
  assert.equal(shouldPrefetchMock(goal, { why: 'interview', aiOn: true, key, now }), true);
  assert.equal(shouldPrefetchMock({ ...goal, interviewDate: '2026-12-01' }, { why: 'interview', aiOn: true, key, now }), true, '면접 당일');
  assert.equal(shouldPrefetchMock({ ...goal, interviewDate: '2026-11-20' }, { why: 'interview', aiOn: true, key, now }), false);
  assert.equal(shouldPrefetchMock({ ...goal, interviewDate: '' }, { why: 'interview', aiOn: true, key, now }), false);
});

test('남은 몫: 모의면접 한 번 값이 남아 있어야 미리 만든다', () => {
  assert.equal(roomForPrefetch({ limitTokens: 100, leftTokens: 50, leftInterviews: 1.2 }), true);
  assert.equal(roomForPrefetch({ limitTokens: 100, leftTokens: 5, leftInterviews: 0.4 }), false);
  assert.equal(roomForPrefetch({ limitTokens: 100, leftTokens: 30 }), true, '예전 서버');
  assert.equal(roomForPrefetch({ limitTokens: 0, leftTokens: 0 }), false);
  assert.equal(roomForPrefetch(null), false);
});

test('대기 문구: 커리어센터 AI는 20초쯤, 이 컴퓨터의 구독은 1분쯤', () => {
  assert.equal(questionsWaitText('anthropic-api'), '20초쯤 걸려요');
  assert.equal(questionsWaitText('claude-subscription'), '1분쯤 걸려요');
  assert.doesNotMatch(questionsWaitText('anthropic-api') + questionsWaitText('x'), /·|근거|증거|기준/);
});
