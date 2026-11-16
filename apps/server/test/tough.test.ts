import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToughQuestion } from '@cc/core';

process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-tough-test-'));
for (const k of ['ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY', 'CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT']) process.env[k] = '';
process.env.CC_API_HOST = '127.0.0.1';
const { app } = await import('../src/index.ts');
const { ClaudeSubscriptionProvider } = await import('../src/providers/subscription-cli.ts');
const { cleanTough, toughPrompt } = await import('../src/tough.ts');

let server: Server;
let base = '';
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const digest = '경력 단계: 경력 1~3년\n학력 - 한국공대, 기계공학과, 2018.03 ~ 2024.02\n경험 - 생산관리 계약직 (대한부품 평택공장, 2025.11 ~ 2026.06): 라인 생산계획 보조 / 계약 기간을 채우고 계약이 끝났어요';
const args = { digest, company: '세진정밀', role: '생산관리', postingText: '자격요건: 제조업 경험 3년 이상' };
const q = (patch: Partial<ToughQuestion> = {}): ToughQuestion => ({
  id: 'x',
  kind: 'contract-end',
  text: '대한부품에서 계약 연장은 왜 안 됐나요?',
  fromRecord: '생산관리 계약직 (대한부품 평택공장, 2025.11 ~ 2026.06)',
  why: '마지막 일이 계약직으로 끝나서 물을 수 있어요',
  intent: '금방 나가지 않을지 알고 싶어해요',
  direction: ['정해진 기간을 채웠다는 사실을 짧게', '라인에서 배운 한 가지', '세진정밀에서 오래 하고 싶은 이유'],
  avoid: '회사 탓만 하는 말',
  ...patch,
});

test('cleanTough: 이력에 없는 일로 만든 질문은 버린다', () => {
  const out = cleanTough(
    {
      questions: [
        q(),
        q({ kind: 'gap', text: '퇴사 후 1년 공백은 왜 생겼나요?', fromRecord: '2025.01 퇴사 후 무직' }),
        q({ kind: 'grades', text: '학점이 낮은데 이유가 있나요?', fromRecord: '' }),
      ],
    },
    args,
  );
  assert.deepEqual(out.questions.map((x) => x.kind), ['contract-end']);
  assert.equal(out.questions[0].id, 't1');
});

test('cleanTough: 이력과 공고에 없는 숫자가 든 질문은 버리고, 답의 방향은 그 줄만 뺀다', () => {
  const out = cleanTough(
    {
      questions: [
        q({ text: '8개월 만에 계약이 끝났는데 이유가 뭔가요?' }),
        q({ text: '공고는 경력 3년 이상인데 괜찮을까요?', direction: ['불량률을 15% 줄인 경험을 말해요', '배운 점'] }),
      ],
    },
    args,
  );
  assert.equal(out.questions.length, 1, '이력에 없는 8개월은 지어낸 숫자로 본다');
  assert.match(out.questions[0].text, /3년/, '공고에 있는 숫자는 괜찮다');
  assert.deepEqual(out.questions[0].direction, ['배운 점']);
});

test('cleanTough: 물어서는 안 되는 질문, 같은 질문은 빼고 5개까지, 가운뎃점은 풀어 쓴다', () => {
  const out = cleanTough(
    {
      questions: [
        q({ text: '결혼 계획이 있으신가요?' }),
        q({ why: '계약·기간 때문에 물을 수 있어요' }),
        q(),
        ...Array.from({ length: 6 }, (_, i) => q({ text: `생산계획 보조에서 아쉬웠던 점 ${['하나', '둘', '셋', '넷', '다섯', '여섯'][i]}은?` })),
      ],
    },
    args,
  );
  assert.equal(out.questions.length, 5);
  assert.ok(out.questions.every((x) => !/결혼/.test(x.text)));
  assert.equal(out.questions[0].why, '계약, 기간 때문에 물을 수 있어요');
  assert.equal(out.questions.filter((x) => x.text === q().text).length, 1);
});

test('toughPrompt: 이력에 없는 질문과 물어서는 안 되는 질문을 막는다', () => {
  const p = toughPrompt({ ...args, today: '2026-10-20' });
  assert.match(p, /오늘 날짜: 2026-10-20/);
  assert.match(p, /공백기가 보이지 않으면 공백기 질문은 없어요/);
  assert.match(p, /결혼, 연애, 나이/);
  assert.match(p, /세진정밀 생산관리/);
});

test('POST /api/tough-questions: AI 답을 다듬어 돌려준다', async () => {
  const seen: { kind: string; prompt: string }[] = [];
  const real = ClaudeSubscriptionProvider.prototype.run;
  ClaudeSubscriptionProvider.prototype.run = (async (task: { kind: string; prompt: string }) => {
    seen.push(task);
    return { questions: [q(), q({ text: '공백은요?', fromRecord: '없는 말' })] };
  }) as typeof real;
  try {
    const res = await fetch(`${base}/api/tough-questions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'claude-subscription', ...args, today: '2026-10-20' }) });
    const body = (await res.json()) as { questions: ToughQuestion[] };
    assert.equal(res.status, 200);
    assert.equal(body.questions.length, 1);
    assert.equal(seen[0].kind, 'toughQuestions');
    assert.match(seen[0].prompt, /대한부품 평택공장/);
    const bad = await fetch(`${base}/api/tough-questions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'claude-subscription', digest: '짧음' }) });
    assert.equal(bad.status, 400);
  } finally {
    ClaudeSubscriptionProvider.prototype.run = real;
  }
});
