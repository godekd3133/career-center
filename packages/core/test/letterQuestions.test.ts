import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSpeech,
  coverLetterText,
  docMismatches,
  followUpsIn,
  letterQuestion,
  letterQuote,
  nextLetterQuestion,
  prepPillars,
  todayTasks,
  withCoverLetter,
  type AnswerRecord,
  type Experience,
  type Goal,
  type InterviewQuestion,
  type InterviewSession,
} from '../src/index.ts';

const today = new Date(2026, 9, 31, 10, 0);
const LETTER = '교내 개발 동아리에서 종이 출석부 때문에 매주 2시간씩 걸리던 집계를 QR 출석 기능으로 바꿔 10분으로 줄였습니다. 이 과정에서 설문 120건을 직접 분석하며 문제를 정의했습니다.';
const asks = [
  { sentence: '매주 2시간씩 걸리던 집계를 QR 출석 기능으로 바꿔 10분으로 줄였습니다', question: '2시간과 10분은 어떻게 쟀나요?', prepare: '잰 방법 정리' },
  { sentence: '설문 120건을 직접 분석하며 문제를 정의했습니다', question: '120건에서 무엇을 발견했나요?', prepare: '설문 문항 정리' },
];

const goal = (patch: Partial<Goal> = {}): Goal =>
  ({
    id: 'g1',
    company: '당근',
    role: '서비스 기획자',
    postingText: '',
    extraNotes: '',
    interviewDate: '2026-11-12',
    createdAt: '2026-10-20T00:00:00Z',
    research: { companySummary: '', talentTraits: [], roleExpectations: [], pastQuestions: [], sources: [], caveats: '' },
    formRewrite: { items: [{ id: 'f1', question: '지원 동기', text: LETTER, usedFacts: [], missing: '', limit: '', unit: 'chars', min: '', limitText: '' }], updatedAt: '2026-10-30T00:00:00Z' },
    docFollowUps: asks,
    ...patch,
  }) as unknown as Goal;

function answer(question: InterviewQuestion, feedback?: Partial<NonNullable<AnswerRecord['feedback']>>): AnswerRecord {
  const transcript = '설문은 회장이 30명한테 물어본 걸 제가 정리했어요.';
  return {
    questionId: question.id,
    question,
    transcript,
    rawTranscript: transcript,
    segments: [],
    pauses: [],
    durationMs: 30_000,
    metrics: analyzeSpeech({ transcript, durationMs: 30_000, timeLimitSec: 90, verbatim: true }),
    typed: true,
    feedback: feedback && ({ contentScore: 60, fitScore: 60, deliveryScore: 70, improvements: [], awkwardExpressions: [], consistencyIssues: [], spokenStyle: { soundsMemorized: false, comment: '' }, ...feedback } as AnswerRecord['feedback']),
  };
}

const session = (answers: AnswerRecord[], patch: Partial<InterviewSession> = {}): InterviewSession =>
  ({ id: 's1', createdAt: '2026-10-31T01:00:00Z', provider: 'demo', target: { company: '당근', role: '서비스 기획자' }, questions: answers.map((a) => a.question), answers, status: 'completed', kind: 'goal', goalId: 'g1', ...patch }) as unknown as InterviewSession;

test('coverLetterText: 낸 자소서를 붙여 넣었으면 그 글을 먼저, 없으면 양식에 맞춰 쓴 답', () => {
  assert.match(coverLetterText(goal()), /지원 동기\n\n교내 개발 동아리/);
  assert.equal(coverLetterText(goal({ submittedLetter: { text: '  낸 그대로의 글  ', at: '' } })), '낸 그대로의 글');
  assert.equal(coverLetterText(goal({ formRewrite: undefined })), '');
});

test('withCoverLetter: 답 평가와 질문 고르기에 이 회사 자소서를 붙인다', () => {
  const digest = withCoverLetter('이름: 민지', goal({ submittedLetter: { text: '실제로 낸 글', at: '' } }));
  assert.match(digest, /이름: 민지\n당근에 낼 자기소개서:\n실제로 낸 글/);
  assert.equal(withCoverLetter('이름: 민지', goal({ formRewrite: undefined })), '이름: 민지');
});

test('followUpsIn: 문항 답 안에 있는 내 문장에서 나온 질문만, 글을 고쳐 문장이 사라지면 빠진다', () => {
  assert.deepEqual(
    followUpsIn(goal(), LETTER).map((x) => x.index),
    [0, 1],
  );
  assert.deepEqual(
    followUpsIn(goal(), LETTER.replace('설문 120건을', '설문 30건을')).map((x) => x.index),
    [0],
  );
});

test('nextLetterQuestion: 이 목표에서 아직 말로 답하지 않은 첫 질문과 답한 수', () => {
  assert.equal(nextLetterQuestion(goal(), [])?.index, 0);
  const done = session([answer(letterQuestion(asks[0], 0))]);
  const next = nextLetterQuestion(goal(), [done])!;
  assert.equal(next.index, 1);
  assert.equal(next.answered, 1);
  assert.equal(next.total, 2);
  // 다른 목표에서 답한 것은 세지 않는다
  assert.equal(nextLetterQuestion(goal(), [{ ...done, goalId: 'g2' }])?.index, 0);
  // 다 답했거나, 자소서가 없으면 권하지 않는다
  assert.equal(nextLetterQuestion(goal(), [session([answer(letterQuestion(asks[0], 0)), answer(letterQuestion(asks[1], 1))])]), null);
  assert.equal(nextLetterQuestion(goal({ formRewrite: undefined }), []), null);
});

test('letterQuote: 길면 숫자가 있는 곳부터 어절 단위로 자른다', () => {
  assert.equal(letterQuote('짧은 문장.'), '짧은 문장');
  assert.equal(letterQuote('교내 개발 동아리에서 종이 출석부 때문에 매주 2시간씩 걸리던 집계를 QR 출석 기능으로 바꿔 10분으로 줄였습니다.'), '…매주 2시간씩 걸리던 집계를 QR 출석…');
  assert.equal(letterQuote('저는 사용자의 불편을 데이터로 확인하고 끝까지 해결하는 기획자가 되고 싶습니다.'), '저는 사용자의 불편을 데이터로 확인하고…');
});

test('docMismatches: 첫 시도에서 서류와 다르게 말한 곳과 외운 말투를 모으고, 다시 답해 고쳤는지 본다', () => {
  const q = letterQuestion(asks[1], 1);
  const issue = { answerSays: '30명', documentSays: '120건', risk: '숫자가 달라요' };
  const first = answer(q, { consistencyIssues: [issue] });
  const s = session([first, answer(letterQuestion(asks[0], 0), { spokenStyle: { soundsMemorized: true, comment: '' } })]);
  const list = docMismatches(s);
  assert.equal(list.length, 2);
  assert.deepEqual(list[0].issues, [issue]);
  assert.equal(list[0].n, 1);
  assert.equal(list[0].fixed, false);
  assert.equal(list[1].memorized, '외운 글을 읽는 것처럼 들렸어요.');
  // 같은 질문에 다시 답해 서류와 맞으면 고쳤다고 본다
  const retried = docMismatches({ ...s, answers: [...s.answers, answer(q, {})] });
  assert.equal(retried[0].fixed, true);
  // 평가가 틀렸다고 한 답은 올리지 않는다
  assert.equal(docMismatches(session([{ ...first, feedbackDisputed: '2026-10-31' }])).length, 0);
});

test('prepPillars: 세 줄 모두 내 데이터로, 면접 준비는 아직 답하지 않은 내 문장을 짚는다', () => {
  const cards = [{ id: 'e1' }, { id: 'e2' }] as Experience[];
  const [resume, interview, schedule] = prepPillars({ goals: [goal()], cards, sessions: [], quests: [{ goalId: 'g1', status: 'accepted' }] as never, today });
  assert.equal(resume.line, '경험 카드 2장, 당근 자소서 1문항');
  assert.equal(interview.line, '"매주 2시간씩 걸리던 집계를 QR 출석…", 아직 말로 답하지 않았어요');
  assert.equal(interview.href, '#/goal/g1/ask/0');
  assert.equal(schedule.line, '당근 면접까지 12일, 남은 과제 1개');
  // 질문을 아직 안 뽑았으면 찾기로, 목표가 없으면 공고로
  assert.equal(prepPillars({ goals: [goal({ docFollowUps: undefined })], cards, sessions: [], quests: [], today })[1].line, '당근 자소서에서 나올 질문을 찾아 드려요');
  const empty = prepPillars({ goals: [], cards: [], sessions: [], quests: [], today });
  assert.equal(empty[0].href, '#/me/discover');
  assert.equal(empty[2].href, '#/jobs');
});

test('todayTasks: 자소서 질문이 있으면 내 문장을 짚어 하나만 답하자고 권한다', () => {
  const tasks = todayTasks({ goals: [goal()], cards: [{ id: 'e1' }, { id: 'e2' }] as Experience[], quests: [], sessions: [], weakness: {}, today });
  const ask = tasks.find((t) => t.href === '#/goal/g1/ask/0')!;
  assert.equal(ask.title, '당근 자소서 질문 답하기');
  assert.match(ask.say ?? '', /^"매주 2시간씩 걸리던 집계를 QR 출석…", 당근 면접에서 꼭 물어봐요/);
});
