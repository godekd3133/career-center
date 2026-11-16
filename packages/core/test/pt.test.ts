import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clock,
  currentAsker,
  isPtFlow,
  panelAskers,
  ptDefaults,
  ptPrepLeftSec,
  ptPresentationQuestion,
  ptQnaQuestions,
  ptReduce,
  ptResume,
  startPt,
  topicFromQuestion,
  type InterviewQuestion,
  type InterviewSession,
  type PtTopic,
} from '../src/index.ts';

const q = (id: string, patch: Partial<InterviewQuestion> = {}): InterviewQuestion => ({ id, text: `${id} 질문`, category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null, ...patch });
const topic: PtTopic = { title: '불량률 줄이기', situation: '새 라인의 불량률이 높아요.', materials: ['불량률 4.2%', '업계 평균 2.5%'], ask: '개선 방안을 제안해 주세요' };
const t0 = new Date('2026-10-20T10:00:00.000Z');
const after = (sec: number) => new Date(t0.getTime() + sec * 1000);

test('ptDefaults: 공공기관은 준비 15분, 큰 그룹사는 10분, 나머지는 5분', () => {
  assert.deepEqual(ptDefaults('한국전력공사'), { prepMin: 15, presentMin: 5 });
  assert.deepEqual(ptDefaults('삼성전자'), { prepMin: 10, presentMin: 5 });
  assert.deepEqual(ptDefaults('작은회사'), { prepMin: 5, presentMin: 3 });
});

test('startPt: 발표 주제 문항과 자기소개는 질의응답 대신 질문에서 뺀다', () => {
  const pt = startPt({ topic, company: '한국전력공사', questions: [q('q1', { category: 'situation' }), q('q2', { category: 'intro' }), q('q3'), q('q4')] });
  assert.equal(pt.step, 'brief');
  assert.equal(pt.prepSec, 900);
  assert.equal(pt.presentSec, 300);
  assert.deepEqual(pt.spare, ['q3 질문', 'q4 질문']);
  assert.equal(startPt({ topic, company: '작은회사', questions: [], prepMin: 10 }).prepSec, 600);
});

test('ptReduce: 주제 보기 → 준비 → 발표 → 질의응답 순서만 간다', () => {
  let pt = startPt({ topic, company: '작은회사', questions: [] });
  // 순서를 건너뛰면 그대로
  assert.equal(ptReduce(pt, { type: 'endPrep' }, t0), pt);
  assert.equal(ptReduce(pt, { type: 'qnaReady' }, t0), pt);
  pt = ptReduce(pt, { type: 'setPrep', minutes: 15 }, t0);
  assert.equal(pt.prepSec, 900);
  pt = ptReduce(pt, { type: 'startPrep' }, t0);
  assert.equal(pt.step, 'prep');
  assert.equal(pt.prepStartedAt, t0.toISOString());
  // 준비가 시작되면 준비 시간은 못 바꾼다
  assert.equal(ptReduce(pt, { type: 'setPrep', minutes: 5 }, t0).prepSec, 900);
  pt = ptReduce(pt, { type: 'endPrep' }, t0);
  assert.equal(pt.step, 'present');
  pt = ptReduce(pt, { type: 'qnaReady' }, t0);
  assert.equal(pt.step, 'qna');
});

test('ptPrepLeftSec: 준비 시작부터 남은 시간을 잰다', () => {
  const pt = ptReduce(startPt({ topic, company: '작은회사', questions: [] }), { type: 'startPrep' }, t0);
  assert.equal(ptPrepLeftSec({ prepSec: 300 }, t0), 300);
  assert.equal(ptPrepLeftSec(pt, t0), 300);
  assert.equal(ptPrepLeftSec(pt, after(61.5)), 239);
  assert.equal(ptPrepLeftSec(pt, after(1000)), 0);
  // 시계가 거꾸로 가도 준비 시간보다 늘지 않는다
  assert.equal(ptPrepLeftSec(pt, after(-30)), 300);
});

test('ptResume: 준비 중에 나갔다가 시간이 지나 돌아오면 발표로', () => {
  const pt = ptReduce(startPt({ topic, company: '작은회사', questions: [] }), { type: 'startPrep' }, t0);
  assert.equal(ptResume(pt, after(100)).step, 'prep');
  assert.equal(ptResume(pt, after(301)).step, 'present');
  const brief = startPt({ topic, company: '작은회사', questions: [] });
  assert.equal(ptResume(brief, after(9999)), brief);
});

test('ptPresentationQuestion: 주제가 질문이 되고 자료와 볼 점이 평가로 간다', () => {
  const pq = ptPresentationQuestion({ topic, presentSec: 300 });
  assert.equal(pq.id, 'pt-present');
  assert.equal(pq.text, '불량률 줄이기');
  assert.equal(pq.timeLimitSec, 300);
  assert.match(pq.intent, /불량률 4\.2%/);
  assert.match(pq.intent, /결론을 먼저/);
  assert.ok(pq.intent.length <= 1000);
});

test('ptQnaQuestions: AI 질문이 모자라면 남겨 둔 질문으로 채우고 겹치는 건 뺀다', () => {
  const qs = ptQnaQuestions(['예산은 얼마인가요?', '예산은 얼마인가요', ' '], ['일정은요?', '담당자는요?', '위험은요?']);
  assert.deepEqual(qs.map((x) => x.text), ['예산은 얼마인가요?', '일정은요?', '담당자는요?', '위험은요?']);
  assert.deepEqual(qs.map((x) => x.id), ['pt-qa1', 'pt-qa2', 'pt-qa3', 'pt-qa4']);
  assert.equal(ptQnaQuestions([], []).length, 0);
});

test('isPtFlow: PT 형식 새 면접이거나 단계 기록이 있을 때만', () => {
  const s = (patch: Partial<InterviewSession>) => ({ target: { format: 'pt' }, answers: [], ...patch }) as unknown as InterviewSession;
  assert.equal(isPtFlow(s({})), true);
  assert.equal(isPtFlow(s({ answers: [{}] as InterviewSession['answers'] })), false);
  assert.equal(isPtFlow(s({ target: { format: 'one' } as InterviewSession['target'] })), false);
  assert.equal(isPtFlow(s({ answers: [{}] as InterviewSession['answers'], pt: startPt({ topic, company: 'a', questions: [] }) })), true);
});

test('topicFromQuestion: 주제를 못 받으면 첫 질문으로', () => {
  assert.equal(topicFromQuestion(q('q1', { text: '물류 개선안' }), '생산관리').title, '물류 개선안');
  assert.match(topicFromQuestion(undefined, '생산관리').title, /생산관리/);
});

test('clock', () => {
  assert.equal(clock(125), '2:05');
  assert.equal(clock(-3), '0:00');
});

test('panelAskers와 currentAsker: 처음 나온 순서, 꼬리질문은 앞사람이 이어 묻는다', () => {
  const qs = [q('q1', { askedBy: '인사 담당' }), q('q2', { askedBy: '실무 팀장' }), q('q2-f'), q('q3', { askedBy: '인사 담당' }), q('q4', { askedBy: '임원' }), q('q5', { askedBy: '다른 사람' })];
  assert.deepEqual(panelAskers(qs), ['인사 담당', '실무 팀장', '임원']);
  assert.equal(currentAsker(qs, 2), '실무 팀장');
  assert.equal(currentAsker(qs, 3), '인사 담당');
  assert.equal(currentAsker(qs, 99), '다른 사람');
  assert.equal(currentAsker([q('a')], 0), null);
});
