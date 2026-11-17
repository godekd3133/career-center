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
const { cleanTough, toughPrompt, toughWorkConditions } = await import('../src/tough.ts');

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
        q({ why: '계약·기간 때문에 물을 수 있어요', avoid: '근거 없이 부풀리는 말' }),
        q(),
        ...Array.from({ length: 6 }, (_, i) => q({ text: `생산계획 보조에서 아쉬웠던 점 ${['하나', '둘', '셋', '넷', '다섯', '여섯'][i]}은?` })),
      ],
    },
    args,
  );
  assert.equal(out.questions.length, 5);
  assert.ok(out.questions.every((x) => !/결혼/.test(x.text)));
  assert.equal(out.questions[0].why, '계약, 기간 때문에 물을 수 있어요');
  assert.equal(out.questions[0].avoid, '부풀리는 말', '딱딱한 "근거"는 걷어 낸다');
  assert.equal(out.questions.filter((x) => x.text === q().text).length, 1);
});

test('toughPrompt: 이력에 없는 질문과 물어서는 안 되는 질문을 막는다', () => {
  const p = toughPrompt({ ...args, today: '2026-10-20' });
  assert.match(p, /오늘 날짜: 2026-10-20/);
  assert.match(p, /공백기가 보이지 않으면 공백기 질문은 없어요/);
  assert.match(p, /결혼, 연애, 나이/);
  assert.match(p, /세진정밀 생산관리/);
});

const salesDigest = '경력 단계: 경력 4~7년\n희망 직무: 영업관리\n경험 - 대형마트 채널 영업관리 (한빛음료, 2020.03 ~ 현재): 이마트, 홈플러스 담당 / 분기 프로모션 운영';
const salesArgs = { digest: salesDigest, company: '글로벌푸드코리아', role: '영업관리', postingText: '근무지: 전국 (지방 근무 가능자)\n자격요건: 유통 영업 경력' };
const planDigest = '경력 단계: 경력 4~7년\n희망 직무: PM\n경험 - 서비스 기획자 (페이플러스, 2022.01 ~ 현재): 결제 화면 개편 기획 / 개발 일정 조율';
const planArgs = { digest: planDigest, company: '토스뱅크', role: 'PM', postingText: '자격요건: PM 경력 3년 이상' };

test('cleanTough: 근무 조건 질문은 공고에 적힌 말이나 지원 직무에서 나와도 되고, 2개까지', () => {
  const cond = (patch: Partial<ToughQuestion>) => q({ kind: 'work-conditions', why: '영업관리는 지방 근무가 많아서 자주 물어요', ...patch });
  const out = cleanTough(
    {
      questions: [
        cond({ text: '지방 발령이 나도 괜찮으세요?', fromRecord: '근무지: 전국 (지방 근무 가능자)' }),
        cond({ text: '주말 근무가 있을 수 있는데 가능하세요?', fromRecord: '희망 직무: 영업관리' }),
        cond({ text: '회식 자리는 어떠세요?', fromRecord: '영업관리' }),
        cond({ text: '술 잘 드세요?', fromRecord: '영업관리' }),
        q({ kind: 'sales-pressure', text: '대형마트 MD가 무리한 조건을 걸면 어디까지 받아들이세요?', fromRecord: '대형마트 채널 영업관리 (한빛음료, 2020.03 ~ 현재)', why: '대형마트 채널을 맡아서 자주 물어요' }),
      ],
    },
    salesArgs,
  );
  assert.deepEqual(out.questions.map((x) => x.text), ['지방 발령이 나도 괜찮으세요?', '주말 근무가 있을 수 있는데 가능하세요?', '대형마트 MD가 무리한 조건을 걸면 어디까지 받아들이세요?']);
});

test('cleanTough: 근무 조건이 없는 지원에서는 발령, 회식 질문을 버리고, 이직 이유는 이력에서만', () => {
  const out = cleanTough(
    {
      questions: [
        q({ kind: 'work-conditions', text: '지방 발령이 나도 괜찮으세요?', fromRecord: '희망 직무: PM' }),
        q({ kind: 'other', text: '회식 자리는 어떠세요?', fromRecord: '서비스 기획자 (페이플러스, 2022.01 ~ 현재)' }),
        q({ kind: 'leaving-reason', text: '페이플러스를 왜 떠나려고 하세요?', fromRecord: '서비스 기획자 (페이플러스, 2022.01 ~ 현재)', why: '지금 다니는 회사가 있어서 꼭 물어요' }),
        q({ kind: 'title-role', text: '왜 PM이 아니라 기획자 타이틀이에요?', fromRecord: '서비스 기획자 (페이플러스, 2022.01 ~ 현재)', why: '직함과 지원 직무가 달라서 궁금해해요' }),
        q({ kind: 'leaving-reason', text: '연봉 때문에 옮기시는 건가요?', fromRecord: 'PM 경력 3년 이상', why: '이유가 궁금해요' }),
      ],
    },
    planArgs,
  );
  assert.deepEqual(out.questions.map((x) => x.kind), ['leaving-reason', 'title-role']);
});

test('toughPrompt: 경력직, 영업, 근무 조건 안내를 지원에 맞게 넣는다', () => {
  assert.deepEqual(toughWorkConditions(planArgs), []);
  const plan = toughPrompt({ ...planArgs, today: '2026-10-20' });
  assert.match(plan, /이직 이유 \(leaving-reason\)/);
  assert.match(plan, /직함과 실제 역할 \(title-role\)/);
  assert.doesNotMatch(plan, /sales-pressure\)도 보세요/);
  assert.match(plan, /근무 조건\(발령, 주말 근무, 회식 등\) 질문을 넣지 마세요/);
  const sales = toughPrompt({ ...salesArgs, today: '2026-10-20' });
  assert.match(sales, /영업 현장 질문\(sales-pressure\)/);
  assert.match(sales, /이번에 챙길 조건: 지방 발령, 주말 근무, 출장, 회식\. 이 가운데 가장 나올 법한 것 2개를/);
  assert.match(sales, /실적이 못 미쳤던 때 질문은 꼭 하나/);
  assert.match(sales, /주량은 묻지 마세요/);
  assert.match(sales, /"무조건 네"가 아니라/);
  assert.doesNotMatch(sales, /질문을 넣지 마세요\./);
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
