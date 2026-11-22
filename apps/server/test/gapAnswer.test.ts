import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GapAnswer } from '@cc/core';

process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-gap-test-'));
for (const k of ['ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY', 'CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT']) process.env[k] = '';
process.env.CC_API_HOST = '127.0.0.1';
const { app } = await import('../src/index.ts');
const { ClaudeSubscriptionProvider } = await import('../src/providers/subscription-cli.ts');
const { cleanGapAnswer, gapPrompt } = await import('../src/gapAnswer.ts');

let server: Server;
let base = '';
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const args = {
  digest: '경력 단계: 경력 4~7년\n희망 직무: 회계 사무원\n경험 - 회계 담당 (한빛상사, 2012.03 ~ 2019.02): 월 결산과 부가세 신고',
  gapLine: '회계 담당 (한빛상사, 2012.03 ~ 2019.02)',
  question: '',
  did: '아이를 키웠어요',
  prepared: '더존 강의를 듣고 있어요',
  ready: '',
  company: '세무법인 가람',
  role: '회계 사무원',
  postingText: '',
};

const out = (patch: Partial<GapAnswer> = {}): GapAnswer => ({
  question: '그동안 어떻게 지내셨어요?',
  draft: '그동안 아이를 키웠습니다. 지금은 더존 강의를 듣고 있습니다. 전산회계 1급도 땄습니다. 회계 담당으로 일한 경험을 살려 바로 일하고 싶습니다.',
  followUps: [
    { id: 'x', text: '그럼 실무 감각은요? 더존은 써 보셨어요?', intent: '바로 일할 수 있을지 걱정해요', direction: ['써 본 것과 안 써 본 것을 나눠요', '6개월 안에 익힐게요'] },
    { id: 'y', text: '아이가 아프면 어떻게 하세요?', intent: '', direction: [] },
    { id: 'z', text: '그럼 실무 감각은요? 더존은 써 보셨어요?', intent: '', direction: [] },
    { id: 'w', text: '바뀐 세법은 따라가실 수 있으세요?', intent: '제도가 바뀐 걸 아는지 봐요', direction: [] },
  ],
  ...patch,
});

test('gapPrompt: 지원자가 말한 상황만 넣고, 말하지 않은 칸은 그렇다고 적는다', () => {
  const p = gapPrompt(args);
  assert.match(p, /공백 동안 한 일: 아이를 키웠어요/);
  assert.match(p, /지금 준비한 것: 더존 강의를 듣고 있어요/);
  assert.match(p, /일할 준비 \(언제부터, 어떤 시간\): \(말하지 않음\)/);
  assert.match(p, /\[공백 전 마지막 일\] 회계 담당/);
  assert.match(p, /"더 구체적으로 말씀해 주세요" 같은 막연한 되물음은 만들지 마세요/);
  assert.match(gapPrompt({ ...args, question: '6년 동안 뭐 하셨어요?' }), /이 말을 그대로 쓰세요: "6년 동안 뭐 하셨어요\?"/);
});

test('cleanGapAnswer: 말하지 않은 숫자가 든 문장과 가족 질문, 같은 질문을 뺀다', () => {
  const r = cleanGapAnswer(out(), args);
  assert.equal(r.question, '그동안 어떻게 지내셨어요?');
  assert.doesNotMatch(r.draft, /전산회계 1급/, '말하지 않은 자격증 숫자 문장은 뺀다');
  assert.match(r.draft, /더존 강의를 듣고 있습니다/);
  assert.deepEqual(r.followUps.map((f) => f.id), ['f1', 'f2']);
  assert.deepEqual(r.followUps.map((f) => f.text), ['그럼 실무 감각은요? 더존은 써 보셨어요?', '바뀐 세법은 따라가실 수 있으세요?']);
  assert.deepEqual(r.followUps[0].direction, ['써 본 것과 안 써 본 것을 나눠요'], '지어낸 숫자가 든 방향은 뺀다');
});

test('cleanGapAnswer: 받은 질문이 있으면 그대로, 지어낸 숫자가 든 질문은 기본 질문으로', () => {
  assert.equal(cleanGapAnswer(out(), { ...args, question: '6년 동안 뭐 하셨어요?' }).question, '6년 동안 뭐 하셨어요?');
  assert.equal(cleanGapAnswer(out({ question: '8년이나 쉬셨는데 이유가 뭔가요?' }), args).question, '경력이 끊긴 기간이 있는데, 그동안 어떻게 지내셨어요?');
});

test('/api/gap-answer: 상황을 하나도 안 적으면 막고, 적으면 다듬어서 돌려준다', async () => {
  const empty = await fetch(`${base}/api/gap-answer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'claude-subscription', ...args, did: '', prepared: '' }) });
  assert.equal(empty.status, 400);
  const seen: { kind: string }[] = [];
  const real = ClaudeSubscriptionProvider.prototype.run;
  ClaudeSubscriptionProvider.prototype.run = (async (task: { kind: string }) => {
    seen.push(task);
    return out();
  }) as typeof real;
  try {
    const res = await fetch(`${base}/api/gap-answer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'claude-subscription', ...args }) });
    const body = (await res.json()) as GapAnswer;
    assert.equal(res.status, 200);
    assert.equal(seen[0].kind, 'gapAnswer');
    assert.equal(body.followUps.length, 2);
  } finally {
    ClaudeSubscriptionProvider.prototype.run = real;
  }
});
