import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSpeech, type AnswerFeedback, type AnswerRecord, type InterviewSession } from '@cc/core';
import { AUDIO_GONE_ERROR, isNetworkFailure, isPending, keyOf, pendingList, PENDING_EVAL_ERROR, remeasure, resumeAnswer, withPending, type ResumeDeps } from '../src/lib/pendingAnswers.ts';

const OFFLINE = '서버에 연결하지 못했어요. 잠시 후 다시 해 주세요.';

const question = { id: 'q1', text: '자기소개 해 주세요', intent: '', category: 'intro', traitsProbed: ['실행력'], timeLimitSec: 60 } as never;

function answer(over: Partial<AnswerRecord> = {}): AnswerRecord {
  return {
    questionId: 'q1',
    question,
    transcript: '',
    rawTranscript: '',
    segments: [],
    pauses: [],
    durationMs: 12_000,
    metrics: { ...analyzeSpeech({ transcript: '', durationMs: 11_000, timeLimitSec: 60 }), voice: { marker: 'kept' } as never },
    answeredAt: '2026-12-01T10:00:00.000Z',
    ...over,
  };
}

function session(answers: AnswerRecord[], over: Partial<InterviewSession> = {}): InterviewSession {
  return { id: 's1', createdAt: '2026-12-01T09:59:00.000Z', provider: 'anthropic-api', target: {} as never, insight: {} as never, questions: [question], answers, status: 'in-progress', ...over };
}

const feedback = { contentScore: 80 } as AnswerFeedback;

function fakeDeps(start: InterviewSession, over: Partial<ResumeDeps> = {}) {
  let s = start;
  const calls: string[] = [];
  const deps: ResumeDeps = {
    device: 'dev-a',
    online: () => true,
    read: () => s,
    write: (n) => void (s = n),
    loadAudio: async () => {
      calls.push('audio');
      return new Blob(['x'.repeat(2000)]);
    },
    transcribe: async () => {
      calls.push('stt');
      return { text: '저는 동아리에서 신청 폼을 고쳐 신청자를 30명에서 52명으로 늘렸습니다', segments: [], pauses: [], engine: 'openai', verbatim: false };
    },
    morphs: async () => null,
    evaluate: async (_s, a) => {
      calls.push(`eval:${a.transcript.slice(0, 2)}`);
      return feedback;
    },
    settle: (x) => {
      calls.push('settle');
      return x;
    },
    offlineMessage: OFFLINE,
    ...over,
  };
  return { deps, calls, get: () => s };
}

test('withPending: 못 받은 것을 합치고 처음 시각과 기기를 지킨다', () => {
  const a = withPending(answer(), { stt: true }, 'dev-a', new Date('2026-12-01T10:00:00Z'));
  const b = withPending(a, { eval: true }, 'dev-b', new Date('2026-12-01T11:00:00Z'));
  assert.deepEqual(b.offlinePending, { stt: true, eval: true, since: '2026-12-01T10:00:00.000Z', device: 'dev-a' });
  assert.equal(isPending(b), true);
  assert.equal(isPending({ offlinePending: { ...b.offlinePending!, gaveUp: 'audio-gone' } }), false);
});

test('isNetworkFailure: 연결 실패 문구나 오프라인만, 취소는 아니다', () => {
  assert.equal(isNetworkFailure(new Error(OFFLINE), true, OFFLINE), true);
  assert.equal(isNetworkFailure(new Error('한도'), false, OFFLINE), true);
  assert.equal(isNetworkFailure(new Error('한도'), true, OFFLINE), false);
  assert.equal(isNetworkFailure(Object.assign(new Error(OFFLINE), { name: 'AbortError' }), true, OFFLINE), false);
});

test('pendingList: 이 기기 것만, 저절로는 한 번만', () => {
  const mine = withPending(answer(), { stt: true, eval: true }, 'dev-a');
  const other = withPending(answer({ answeredAt: 'x' }), { eval: true }, 'dev-b');
  const tried = { ...mine, answeredAt: 'y', offlinePending: { ...mine.offlinePending!, autoTried: true } };
  const s = session([mine, other, tried]);
  assert.deepEqual(pendingList([s], 'dev-a', { auto: true }).map((x) => x.key.answeredAt), [mine.answeredAt]);
  assert.equal(pendingList([s], 'dev-a', { auto: false }).length, 2);
});

test('remeasure: 서버 글로 다시 재고 목소리 데이터는 그대로 둔다', () => {
  const a = answer();
  const out = remeasure(a, { text: '안녕하세요 저는 기획자입니다', segments: [], pauses: [], engine: 'openai', verbatim: false }, null);
  assert.equal(out.transcript, '안녕하세요 저는 기획자입니다');
  assert.ok(out.metrics.charCount > 0);
  assert.equal(out.metrics.durationSec, 11);
  assert.deepEqual(out.metrics.voice, { marker: 'kept' });
});

test('resumeAnswer: 녹음 → 받아쓰기 → 평가 순서로 돌고 표시를 지운다', async () => {
  const a = withPending(answer(), { stt: true, eval: true }, 'dev-a');
  const { deps, calls, get } = fakeDeps(session([a]));
  assert.equal(await resumeAnswer(deps, 's1', keyOf(a), 'auto'), 'done');
  assert.deepEqual(calls, ['audio', 'stt', 'eval:저는', 'settle']);
  const done = get().answers[0];
  assert.equal(done.offlinePending, undefined);
  assert.equal(done.feedback, feedback);
  assert.match(done.transcript, /52명/);
});

test('resumeAnswer: 저절로는 한 답에 한 번. 그 뒤는 직접 눌러야 한다', async () => {
  const a = withPending(answer(), { stt: false, eval: true }, 'dev-a');
  let n = 0;
  const { deps, get } = fakeDeps(session([a]), {
    evaluate: async () => {
      n += 1;
      throw new Error('서버에서 문제가 생겼어요.');
    },
  });
  assert.equal(await resumeAnswer(deps, 's1', keyOf(a), 'auto'), 'failed');
  assert.equal(await resumeAnswer(deps, 's1', keyOf(a), 'auto'), 'skipped');
  assert.equal(n, 1);
  assert.equal(get().answers[0].offlinePending?.autoTried, true);
  assert.equal(await resumeAnswer(deps, 's1', keyOf(a), 'manual'), 'failed');
  assert.equal(n, 2);
});

test('resumeAnswer: 다시 끊겨 서버에 닿지 못했으면 한 번 쓴 것으로 치지 않는다', async () => {
  const a = withPending(answer({ transcript: '글로 쓴 답' }), { eval: true }, 'dev-a');
  const { deps, get } = fakeDeps(session([a]), {
    evaluate: async () => {
      throw new Error(OFFLINE);
    },
  });
  assert.equal(await resumeAnswer(deps, 's1', keyOf(a), 'auto'), 'offline');
  const p = get().answers[0];
  assert.equal(p.offlinePending?.autoTried, false);
  assert.equal(p.feedbackError, PENDING_EVAL_ERROR);
});

test('resumeAnswer: 오프라인이면 아무것도 하지 않는다', async () => {
  const a = withPending(answer(), { stt: true, eval: true }, 'dev-a');
  const { deps, calls } = fakeDeps(session([a]), { online: () => false });
  assert.equal(await resumeAnswer(deps, 's1', keyOf(a), 'auto'), 'offline');
  assert.deepEqual(calls, []);
});

test('resumeAnswer: 녹음이 지워졌으면 조용히 그만두고 표시만 바꾼다', async () => {
  const a = withPending(answer(), { stt: true, eval: true }, 'dev-a');
  const { deps, calls, get } = fakeDeps(session([a]), { loadAudio: async () => null });
  assert.equal(await resumeAnswer(deps, 's1', keyOf(a), 'auto'), 'gave-up');
  const g = get().answers[0];
  assert.equal(g.offlinePending?.gaveUp, 'audio-gone');
  assert.equal(g.feedbackError, AUDIO_GONE_ERROR);
  assert.equal(isPending(g), false);
  assert.deepEqual(calls, ['settle']);
});

test('resumeAnswer: 받아쓰기까지 받고 평가에서 끊기면 받아쓰기는 다시 하지 않는다', async () => {
  const a = withPending(answer(), { stt: true, eval: true }, 'dev-a');
  let up = true;
  const { deps, calls, get } = fakeDeps(session([a]), {
    online: () => up,
    evaluate: async () => {
      up = false;
      throw new Error(OFFLINE);
    },
  });
  assert.equal(await resumeAnswer(deps, 's1', keyOf(a), 'auto'), 'offline');
  assert.deepEqual(get().answers[0].offlinePending && { stt: get().answers[0].offlinePending!.stt, eval: get().answers[0].offlinePending!.eval }, { stt: false, eval: true });
  up = true;
  calls.length = 0;
  deps.evaluate = async () => feedback;
  assert.equal(await resumeAnswer(deps, 's1', keyOf(get().answers[0]), 'auto'), 'done');
  assert.deepEqual(calls, ['settle']);
});

test('resumeAnswer: 다른 기기에서 녹음한 답은 건드리지 않는다', async () => {
  const a = withPending(answer(), { stt: true, eval: true }, 'dev-b');
  const { deps, calls } = fakeDeps(session([a]));
  assert.equal(await resumeAnswer(deps, 's1', keyOf(a), 'manual'), 'skipped');
  assert.deepEqual(calls, []);
});

test('resumeAnswer: 연결은 됐는데 서버가 받아 적지 않으면 기기 받아쓰기 글로 평가한다', async () => {
  const a = withPending(answer({ transcript: '저는 기기 받아쓰기로 적힌 답입니다' }), { stt: true, eval: true }, 'dev-a');
  const { deps, calls, get } = fakeDeps(session([a]), {
    transcribe: async () => {
      calls.push('stt');
      return null;
    },
  });
  assert.equal(await resumeAnswer(deps, 's1', keyOf(a), 'auto'), 'done');
  assert.deepEqual(calls, ['audio', 'stt', 'eval:저는', 'settle']);
  assert.equal(get().answers[0].offlinePending, undefined);
});

test('resumeAnswer: 서버도 기기도 글이 없으면 평가하지 않고 기다린다', async () => {
  const a = withPending(answer(), { stt: true, eval: true }, 'dev-a');
  const { deps, get } = fakeDeps(session([a]), { transcribe: async () => null });
  assert.equal(await resumeAnswer(deps, 's1', keyOf(a), 'manual'), 'failed');
  assert.equal(get().answers[0].offlinePending?.stt, true);
});
