import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DRIVE_LINES,
  DRIVE_NATIVE_TIMING,
  driveCommandTable,
  driveMaxAnswerMs,
  driveQueue,
  driveQueueStart,
  driveSpeechJobs,
  driveWaitMs,
  findDriveCommand,
  nativeAnswersToRecord,
  wantsDriveFollowUp,
  type AnswerRecord,
  type InterviewQuestion,
  type InterviewSession,
  type NativeDriveAnswer,
} from '../src/index.ts';

const q = (id: string, timeLimitSec = 90, askedBy: string | null = null): InterviewQuestion => ({ id, text: `${id} 질문`, category: 'experience', intent: '', traitsProbed: [], timeLimitSec, fromPastQuestion: false, basis: null, askedBy });
const answer = (id: string): AnswerRecord => ({ questionId: id, question: q(id), transcript: '답변입니다', rawTranscript: '', segments: [], pauses: [], durationMs: 60000, metrics: { measured: true } }) as unknown as AnswerRecord;
const session = (patch: Partial<InterviewSession> = {}): InterviewSession =>
  ({ id: 's1', createdAt: '2026-10-20T00:00:00.000Z', provider: 'demo', target: { company: '테스트', role: '영업관리' }, insight: {}, questions: [q('a'), q('b'), q('c'), q('d')], answers: [], status: 'in-progress', ...patch }) as InterviewSession;
const native = (id: string, patch: Partial<NativeDriveAnswer> = {}): NativeDriveAnswer => ({ id: `${id}#0`, questionId: id, durationMs: 40000, speechStartMs: 500, speechEndMs: 38000, transcript: '', skipped: false, ...patch });

test('앱에 넘길 질문 줄은 답하지 않은 질문을 시작 위치부터 차례로 담는다', () => {
  const s = session({ answers: [answer('a'), answer('c')] });
  assert.deepEqual(
    driveQueue(s, 0).map((i) => i.questionId),
    ['b', 'd'],
  );
  assert.deepEqual(
    driveQueue(s, 2).map((i) => i.questionId),
    ['d'],
  );
  // 질문 위치로 목소리를 고른다
  assert.deepEqual(
    driveQueue(session(), 0, (i) => i % 2).map((i) => i.voice),
    [0, 1, 0, 1],
  );
  // 같은 질문을 다시 넣어도 이름이 겹치지 않게 순번을 붙인다
  assert.equal(driveQueue(session(), 0, undefined, 3)[0].id, 'a#3');
});

test('이어 할 때는 답하지 않은 첫 질문부터', () => {
  assert.equal(driveQueueStart(session()), 0);
  assert.equal(driveQueueStart(session({ answers: [answer('a'), answer('b')] })), 2);
  assert.equal(driveQueueStart(session({ answers: [answer('b')] })), 0);
});

test('답 하나 녹음 시간은 제한 시간보다 넉넉하고 4분을 넘지 않는다', () => {
  assert.equal(driveMaxAnswerMs({ timeLimitSec: 90 }), 165_000);
  assert.equal(driveMaxAnswerMs({ timeLimitSec: 60 }), 120_000);
  assert.equal(driveMaxAnswerMs({ timeLimitSec: 300 }), 240_000);
  assert.ok(driveMaxAnswerMs({ timeLimitSec: 0 }) > 90_000);
});

test('앱의 말 멈춤 기다림은 웹 운전 모드의 음량 기준과 같다', () => {
  assert.equal(DRIVE_NATIVE_TIMING.silenceEndMs, driveWaitMs(false));
  assert.ok(DRIVE_NATIVE_TIMING.holdWaitMs < 3000, '화면이 꺼져 있으면 오래 기다리지 않는다');
});

test('미리 만들 목소리는 질문과 사이 말을 한 번씩만 담는다', () => {
  const items = driveQueue(session({ questions: [q('a'), q('b'), { ...q('c'), text: 'a 질문' }] }), 0);
  const jobs = driveSpeechJobs(items);
  const texts = jobs.map((j) => j.text);
  assert.equal(texts.filter((t) => t === 'a 질문').length, 1);
  assert.ok(texts.includes(DRIVE_LINES.thinking));
  assert.ok(texts.includes(DRIVE_LINES.finishLater));
  assert.equal(jobs[0].key, 'a#0');
  assert.equal(jobs.find((j) => j.text === DRIVE_LINES.resume)?.key, 'line:resume');
});

test('읽어 주는 말에는 가운뎃점이 없고 화면을 보라고 하지 않는다', () => {
  for (const line of Object.values(DRIVE_LINES)) {
    assert.ok(!line.includes('·'), line);
    assert.ok(!/화면을\s?(보|확인)/.test(line), line);
  }
});

test('앱에서 받은 답은 넘긴 것, 이미 넣은 것, 없는 질문을 빼고 질문 순서로 넣는다', () => {
  const s = session({ answers: [answer('a')] });
  const got = nativeAnswersToRecord(s, [native('c'), native('a'), native('b', { skipped: true }), native('zz'), native('d')], new Set(['d#0']));
  assert.deepEqual(
    got.map((a) => a.questionId),
    ['c'],
  );
  // 같은 질문에 답이 둘이면 늦은 것 하나만
  const twice = nativeAnswersToRecord(session(), [native('b', { id: 'b#0', durationMs: 1 }), native('a'), native('b', { id: 'b#1', durationMs: 2 })]);
  assert.deepEqual(
    twice.map((a) => a.id),
    ['a#0', 'b#1'],
  );
});

test('꼬리질문은 원 질문에, 답이 꽤 될 때만 받는다', () => {
  const long = '작년에 편의점 채널 매출을 십이 퍼센트 올렸습니다';
  assert.equal(wantsDriveFollowUp(session(), 'a', long), true);
  assert.equal(wantsDriveFollowUp(session(), 'a-f', long), false);
  assert.equal(wantsDriveFollowUp(session(), 'a', '네'), false);
  assert.equal(wantsDriveFollowUp(session({ rehearsal: { step: 'interview' } as unknown as InterviewSession['rehearsal'] }), 'a', long), false);
});

test('앱에 넘기는 명령 표로도 같은 말을 같은 명령으로 읽는다', () => {
  const table = driveCommandTable();
  const rules = table.rules.map((r) => ({ ...r, re: new RegExp(r.pattern) }));
  const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’()·-]/g, '');
  const onlyCommand = (said: string) => {
    const ws = said.split(/\s+/).filter((w) => w && !table.lead.includes(w));
    if (ws.length > table.maxWords) return null;
    return rules.find((r) => r.re.test(squash(ws.join(''))))?.command ?? null;
  };
  for (const said of ['다음 질문', '다시 질문해 줘', '잠깐 멈춰', '이어서 해', '네 이어서 해 주세요', '그만', '패스']) {
    assert.equal(onlyCommand(said), findDriveCommand(said).command, said);
  }
  assert.ok(table.rules.some((r) => r.edge) && table.rules.some((r) => !r.edge));
});
