import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RetroReport } from '@cc/core';

process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-retro-test-'));
for (const k of ['ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY', 'CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT']) process.env[k] = '';
process.env.CC_API_HOST = '127.0.0.1';
const { app } = await import('../src/index.ts');
const { ClaudeSubscriptionProvider } = await import('../src/providers/subscription-cli.ts');
const { cleanRetroQuestions, cleanRetroReport, retroQuestionsPrompt, retroReportPrompt } = await import('../src/retro.ts');

let server: Server;
let base = '';
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const post = async (path: string, body: unknown) => {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};

/** 실제 CLI를 부르지 않고 정해 둔 답을 돌려준다. 받은 일을 기록한다 */
function fakeClaude(reply: unknown) {
  const seen: { kind: string; prompt: string; system: string }[] = [];
  const real = ClaudeSubscriptionProvider.prototype.run;
  ClaudeSubscriptionProvider.prototype.run = (async (task: { kind: string; prompt: string; system: string }) => {
    seen.push(task);
    return structuredClone(reply);
  }) as typeof real;
  return { seen, restore: () => void (ClaudeSubscriptionProvider.prototype.run = real) };
}

const digest = '회사: 토끼전자 / 직무: 백엔드\n[실제 1차 면접 2026-10-10, 결과: 불합격]\n받은 질문:\n- 왜 Kotlin인가요? (아쉬웠어요)';
const report: RetroReport = {
  headline: '준비한 만큼 말했고, 숫자 질문 하나가 남았어요',
  gaps: [
    { practiced: '자기소개를 세 번 연습했어요', real: 'Kotlin을 고른 이유를 물었어요', realQuote: '왜 Kotlin인가요', lesson: '기술을 고른 이유를 한 문장으로 준비해요' },
    { practiced: '모의면접', real: '면접관이 고개를 저었어요', realQuote: '면접관이 고개를 저었어요', lesson: '지어낸 장면' },
  ],
  worked: ['자기소개는 막힘없이 했어요'],
  takeaways: [
    { title: '기술 고른 이유 준비하기', how: '쓴 기술마다 이유 한 문장' },
    { title: '숫자 챙기기', how: '프로젝트 숫자 세 개' },
    { title: '복기 바로 하기', how: '면접 당일에 적기' },
    { title: '넷째', how: '넘친다' },
  ],
  nextQuestions: [{ question: '이 기술을 고른 이유는 무엇인가요?', why: '1차 면접에서 아쉬웠던 질문이에요' }],
  closing: '다음엔 이것만 바꿔 봐요',
};

test('리포트 다듬기: 실제 말에 없는 차이는 빼고, 가져갈 것은 3개, 가운뎃점은 풀어 쓴다', () => {
  const out = cleanRetroReport({ ...report, worked: ['자기소개·지원 동기'] }, '왜 Kotlin인가요?\n숫자를 물어봐서 막혔어요');
  assert.deepEqual(out.gaps.map((g) => g.realQuote), ['왜 Kotlin인가요']);
  assert.equal(out.takeaways.length, 3);
  assert.deepEqual(out.worked, ['자기소개, 지원 동기']);
});

test('질문 다듬기: 같은 질문은 하나만, 5개까지, id를 다시 매긴다', () => {
  const q = (text: string) => ({ id: 'x', text, about: '', suggestions: ['a', '', 'b', 'c', 'd'] });
  const out = cleanRetroQuestions({ questions: [q('하나'), q('하나'), q('둘'), q('셋'), q('넷'), q('다섯'), q('여섯')] });
  assert.deepEqual(out.questions.map((x) => x.id), ['r1', 'r2', 'r3', 'r4', 'r5']);
  assert.deepEqual(out.questions[0].suggestions, ['a', 'b', 'c']);
});

test('프롬프트: 기록과 대화만 사실로 쓰고, 탈락이면 점수 대신 바꿀 것 말투', () => {
  const fail = retroReportPrompt({ outcome: 'fail', company: '토끼전자', role: '백엔드', digest, answers: [{ question: '막힌 순간은?', answer: '숫자를 물어봐서 막혔어요' }, { question: '빈 답', answer: '  ' }] });
  assert.match(fail, /다음엔 이것만 바꿔 보자/);
  assert.match(fail, /왜 Kotlin인가요/);
  assert.match(fail, /지원자: 숫자를 물어봐서 막혔어요/);
  assert.doesNotMatch(fail, /빈 답/, '답하지 않은 질문은 넘기지 않는다');
  assert.match(fail, /없는 사실.*쓰지 마세요/);
  assert.doesNotMatch(retroReportPrompt({ outcome: 'pass', company: 'A', role: 'B', digest, answers: [] }), /바꿔 보자/);
  assert.match(retroQuestionsPrompt({ outcome: 'fail', digest }), /막혔던 순간/);
});

test('POST /api/retro/questions, /api/retro/report: AI 답을 다듬어 돌려준다', async () => {
  const q = fakeClaude({ questions: [{ id: 'a', text: '왜 Kotlin 질문에서 무슨 일이 있었나요?', about: '아쉬웠던 질문', suggestions: [] }] });
  try {
    const r = await post('/api/retro/questions', { provider: 'claude-subscription', outcome: 'fail', digest });
    assert.equal(r.status, 200);
    assert.equal(r.body.questions[0].id, 'r1');
    assert.equal(q.seen[0].kind, 'retroQuestions');
    assert.match(q.seen[0].prompt, /왜 Kotlin인가요/);
  } finally {
    q.restore();
  }
  const f = fakeClaude(report);
  try {
    const r = await post('/api/retro/report', {
      provider: 'claude-subscription',
      outcome: 'fail',
      digest,
      company: '토끼전자',
      role: '백엔드',
      answers: [{ question: '막힌 순간은?', answer: '숫자를 물어봐서 막혔어요' }],
      real: ['왜 Kotlin인가요?'],
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.gaps.length, 1, '실제 말에 없는 장면은 빠진다');
    assert.equal(r.body.takeaways.length, 3);
    assert.equal(f.seen[0].kind, 'retroReport');
  } finally {
    f.restore();
  }
});

test('돌아보기는 ChatGPT 구독(테스트 전용)으로 만들지 않고, AI를 고르기 전에도 막는다', async () => {
  const f = fakeClaude(report);
  try {
    const gpt = await post('/api/retro/questions', { provider: 'chatgpt-subscription', outcome: 'fail', digest });
    assert.equal(gpt.status, 400);
    const demo = await post('/api/retro/questions', { provider: 'demo', outcome: 'fail', digest });
    assert.equal(demo.status, 403);
    const long = await post('/api/retro/report', { provider: 'claude-subscription', outcome: 'fail', digest, company: 'A', role: 'B', answers: Array(7).fill({ question: 'q', answer: 'a' }) });
    assert.equal(long.status, 400, '대화는 6개까지');
    assert.equal(f.seen.length, 0);
  } finally {
    f.restore();
  }
});
