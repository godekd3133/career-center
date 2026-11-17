import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSpeech,
  canResumeDrive,
  driveMinutesLabel,
  driveResultSpeech,
  driveResumeNumber,
  driveResumeQuestion,
  estimateDriveMinutes,
  filterCarNoise,
  findDriveCommand,
  fitDriveQuestions,
  hasAnswerContent,
  latestDrive,
  pauseDrive,
  resumeDrive,
  startDrive,
  type AnswerRecord,
  type InterviewQuestion,
  type InterviewSession,
} from '../src/index.ts';

const q = (id: string, timeLimitSec = 90): InterviewQuestion => ({ id, text: `${id} 질문`, category: 'experience', intent: '', traitsProbed: [], timeLimitSec, fromPastQuestion: false, basis: null, askedBy: null });
const answer = (id: string, patch: Partial<AnswerRecord> = {}): AnswerRecord =>
  ({ questionId: id, question: q(id), transcript: '답변입니다', rawTranscript: '', segments: [], pauses: [], durationMs: 60000, metrics: { measured: true }, ...patch }) as AnswerRecord;
const session = (patch: Partial<InterviewSession> = {}): InterviewSession =>
  ({ id: 's1', createdAt: '2026-10-20T00:00:00.000Z', provider: 'demo', target: { company: '테스트', role: '영업관리' }, insight: {}, questions: [q('a'), q('b'), q('c'), q('d')], answers: [], status: 'in-progress', ...patch }) as InterviewSession;

test('명령만 말하면 답으로 치지 않는다', () => {
  for (const [said, cmd] of [
    ['다음 질문', 'next'],
    ['다음질문이요', 'next'],
    ['음 다음 질문 주세요', 'next'],
    ['다시 질문해 줘', 'repeat'],
    ['다시', 'repeat'],
    ['질문 다시 해 주세요', 'repeat'],
    ['잠깐 멈춰', 'pause'],
    ['그만', 'pause'],
    ['이어서 해', 'resume'],
    ['네 이어서 해 주세요', 'resume'],
  ] as const) {
    const hit = findDriveCommand(said);
    assert.equal(hit.command, cmd, said);
    assert.equal(hit.onlyCommand, true, said);
    assert.equal(hit.answer, '', said);
  }
});

test('답 끝이나 앞에 붙은 분명한 명령은 빼고 답만 남긴다', () => {
  const end = findDriveCommand('작년에 편의점 채널 매출을 12% 올렸습니다 다음 질문');
  assert.equal(end.command, 'next');
  assert.equal(end.answer, '작년에 편의점 채널 매출을 12% 올렸습니다');
  assert.equal(end.onlyCommand, false);
  const start = findDriveCommand('다시 질문해 주세요 아 네 저는 영업관리 6년 차입니다');
  assert.equal(start.command, 'repeat');
  assert.equal(start.answer, '아 네 저는 영업관리 6년 차입니다');
  assert.equal(findDriveCommand('거래처 미팅 중에 잠깐 멈춰').command, 'pause');
});

test('답 속의 흔한 말은 명령으로 읽지 않는다', () => {
  for (const said of [
    '실패하고 나서 처음부터 다시',
    '그때 점주님이 그만 하라고 하셨는데 끝까지 설득했습니다',
    '다음 분기에 다시 도전했습니다',
    '그래서 다음 질문에서 말씀드릴 부분과도 이어집니다',
    '매출 목표는 계속 올라갔습니다',
    '이 일을 계속해',
  ]) {
    assert.equal(findDriveCommand(said).command, null, said);
  }
  assert.equal(findDriveCommand('').command, null);
});

test('명령을 뺀 답이 짧으면 답으로 치지 않는다', () => {
  assert.equal(hasAnswerContent('네 저는'), false);
  assert.equal(hasAnswerContent('저는 음료 회사에서 영업관리를 6년 했습니다'), true);
});

test('네비 안내음과 소음 헛소리를 받아쓰기에서 뺀다', () => {
  const r = filterCarNoise('저는 거래처 관리를 300미터 앞에서 우회전입니다 하면서 매출을 늘렸습니다');
  assert.equal(r.text, '저는 거래처 관리를 하면서 매출을 늘렸습니다');
  assert.equal(r.removed.length, 1);
  assert.equal(filterCarNoise('전방에 과속 단속 카메라가 있습니다 그래서 점주님께').text, '그래서 점주님께');
  assert.equal(filterCarNoise('경로를 재탐색합니다 다시 말씀드리면').text, '다시 말씀드리면');
  assert.equal(filterCarNoise('이상입니다 시청해 주셔서 감사합니다').text, '이상입니다');
  assert.equal(filterCarNoise('1.5킬로미터 앞 고속도로 진출입니다 저는').text, '저는');
  // 답 속의 평범한 말은 그대로
  const plain = '목적지까지 가는 동안 우회전 차선이 막혀서 늦을 뻔했지만 제시간에 도착했습니다';
  assert.equal(filterCarNoise(plain).text, plain);
  assert.deepEqual(filterCarNoise(plain).removed, []);
});

test('25분 안에 끝나게 질문을 3~8개 남긴다', () => {
  const many = Array.from({ length: 12 }, (_, i) => q(`q${i}`));
  const fit = fitDriveQuestions(many);
  assert.ok(fit.length >= 6 && fit.length <= 8, String(fit.length));
  assert.ok(estimateDriveMinutes(fit) <= 25);
  assert.equal(driveMinutesLabel(fit), '약 25분');
  // 긴 질문만 있어도 3개는 남긴다
  assert.equal(fitDriveQuestions(Array.from({ length: 5 }, (_, i) => q(`l${i}`, 600))).length, 3);
  // 이미 답한 질문은 지우지 않는다
  assert.equal(fitDriveQuestions(many, 10).length, 10);
  assert.equal(fitDriveQuestions([q('x'), q('y')]).length, 2);
});

test('멈추고 이어 하기 단계', () => {
  const now = new Date('2026-10-20T09:00:00.000Z');
  const d = startDrive(now);
  const paused = pauseDrive(d, 'background', now);
  assert.equal(paused.step, 'paused');
  assert.equal(paused.reason, 'background');
  // 두 번 멈춰도 처음 멈춘 때를 그대로 둔다
  assert.equal(pauseDrive(paused, 'voice', new Date('2026-10-20T10:00:00.000Z')), paused);
  const back = resumeDrive(paused);
  assert.equal(back.step, 'driving');
  assert.equal(back.pausedAt, undefined);

  const s = session({ driving: paused, answers: [answer('a'), answer('b')] });
  assert.equal(driveResumeNumber(s), 3);
  assert.equal(driveResumeQuestion(s), '3번 질문부터 이어서 할까요?');
  assert.equal(canResumeDrive(s, new Date('2026-10-21T20:00:00.000Z')), true);
  assert.equal(canResumeDrive(s, new Date('2026-10-24T10:00:00.000Z')), false);
  assert.equal(canResumeDrive({ ...s, status: 'completed' }, now), false);
  assert.equal(canResumeDrive({ ...s, answers: ['a', 'b', 'c', 'd'].map((id) => answer(id)) }, now), false);
  assert.equal(latestDrive([s, session({ id: 's2' })], undefined, now)?.id, 's1');
  assert.equal(latestDrive([s], 'other-goal', now), null);
});

test('끝나고 읽어 주는 결과는 고칠 점 하나만 30초 안에', () => {
  const long = '숫자를 말할 때 시장 전체가 얼마나 컸는지 함께 말하지 않아서 본인이 만든 성과인지 알기 어려워요. 다음에는 시장 성장률과 내 담당 채널 성장률을 나란히 말해 보세요. 그리고 또 다른 것도 있어요. 이것도 길게 늘어놓는 문장입니다.';
  const s = session({
    answers: [answer('a', { feedback: { contentScore: 70, fitScore: 80, improvements: [long] } as AnswerRecord['feedback'] }), answer('b', { feedback: { contentScore: 60, fitScore: 60, improvements: ['결론을 먼저 말해 보세요.'] } as AnswerRecord['feedback'] })],
  });
  const text = driveResultSpeech(s);
  assert.match(text, /^수고했어요\. 질문 2개에 답했어요\. 점수는 68점이에요\./);
  assert.match(text, /고칠 점 하나만/);
  assert.match(text, /보고서에서 볼 수 있어요\.$/);
  const syllables = (text.match(/[가-힣]/g) ?? []).length;
  assert.ok(syllables <= 150, String(syllables));
  assert.doesNotMatch(text, /화면/);
  assert.equal(driveResultSpeech(session()), '수고했어요. 질문 0개에 답했어요. 자세한 건 나중에 보고서에서 볼 수 있어요.');
});

test('운전 중 답변은 말 끊김과 첫마디 지연으로 점수를 깎지 않는다', () => {
  const input = {
    transcript: '저는 음료 회사에서 영업관리를 육 년 동안 했고 편의점 채널 매출을 작년보다 십이 퍼센트 올렸습니다 그 과정에서 점주님들과 매주 만났습니다',
    durationMs: 60000,
    timeLimitSec: 90,
    pauses: [
      { startMs: 0, durationMs: 7000 },
      { startMs: 15000, durationMs: 4000 },
      { startMs: 30000, durationMs: 3500 },
      { startMs: 40000, durationMs: 1500 },
    ],
  };
  const normal = analyzeSpeech(input);
  const driving = analyzeSpeech({ ...input, driving: true });
  assert.ok(normal.longPauses >= 2);
  assert.equal(driving.longPauses, 0);
  assert.equal(driving.shortPauses, 0);
  assert.equal(driving.startLatencySec, 0);
  assert.equal(driving.driving, true);
  assert.ok(driving.deliveryScore > normal.deliveryScore);
  assert.ok(driving.notes.includes('운전 중 연습이라 말 끊김은 세지 않았어요.'));
  // 말속도는 끊긴 시간을 빼고 재서 같다
  assert.equal(driving.syllablesPerMin, normal.syllablesPerMin);
  assert.equal(normal.driving, undefined);
});
