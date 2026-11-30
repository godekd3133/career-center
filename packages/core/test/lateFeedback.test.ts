import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addFeedbackToWeakness, followUpKind, maxFollowUps, retryScene, updateWeaknessMap, type AnswerRecord } from '../src/index.ts';

const q = { id: 'q1', text: '갈등을 해결한 경험을 말해 주세요', category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null };

const answer = (content?: number, extra: Partial<AnswerRecord> = {}): AnswerRecord =>
  ({
    questionId: 'q1',
    question: q,
    transcript: '팀에서 일정이 밀렸을 때 제가 회의를 열어 일을 나눴습니다',
    rawTranscript: '',
    segments: [],
    pauses: [],
    durationMs: 60_000,
    metrics: { measured: true, wordsMeasured: true, fillers: [], fillerTotal: 0, fillerPerMin: 0, repetitions: [], deliveryScore: 80, longPauses: 0, shortPauses: 0, timeStatus: 'ok', durationSec: 60, hedgeCount: 0 },
    ...(content === undefined
      ? {}
      : {
          feedback: {
            contentScore: content,
            fitScore: content,
            deliveryScore: 70,
            summary: '',
            structure: { hasSituation: true, hasAction: true, hasResult: false, comment: '' },
            traitFit: [],
            awkwardExpressions: [],
            consistencyIssues: [],
            spokenStyle: { soundsMemorized: false, comment: '' },
            strengths: [],
            improvements: [],
            improvedAnswer: '',
            interviewerNote: { impression: '', liked: '', concern: '' },
            followUpQuestion: null,
          },
        }),
    ...extra,
  }) as unknown as AnswerRecord;

test('addFeedbackToWeakness: 평가 없이 넣어 둔 답에 늦게 온 평가는 평가에서만 나오는 관측만 더한다', () => {
  const at = '2026-11-30T01:00:00.000Z';
  const first = updateWeaknessMap({}, [answer()], at);
  assert.equal(first['content:result'], undefined);
  const pauseSeen = first['speech:pause'].seen;
  const later = addFeedbackToWeakness(first, answer(70), at);
  assert.equal(later['content:result'].hits, 1);
  // 말하기 관측은 두 번 세지 않는다
  assert.equal(later['speech:pause'].seen, pauseSeen);
});

test('addFeedbackToWeakness: 틀렸다고 표시한 평가는 더하지 않는다', () => {
  const map = updateWeaknessMap({}, [answer()]);
  assert.deepEqual(addFeedbackToWeakness(map, answer(70, { feedbackDisputed: '2026-11-30T01:00:00.000Z' })), map);
});

test('retryScene: 내용 점수가 8점 아래로 바뀌면 좋아졌다, 나빠졌다로 칠하지 않는다', () => {
  const s = retryScene(answer(70), answer(75));
  const content = s.stats.find((x) => x.key === 'content');
  assert.equal(content?.better, null);
  assert.equal(content?.text, '내용 점수가 70점에서 75점으로 비슷해요');
});

test('압박 면접관도 꼬리질문을 둘까지 붙이고, 짧은 답에는 예를 들어 달라고 묻는다', () => {
  assert.equal(maxFollowUps({ style: 'pressure' }), 2);
  assert.equal(followUpKind('q1-f', { style: 'pressure' }, '제가 회의를 열어 일을 나눴고 일정이 맞았습니다'), 'probe');
  assert.equal(followUpKind('q1', { style: 'warm' }, '네 했어요'), 'example');
});
