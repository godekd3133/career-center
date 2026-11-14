import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { charCount, countBytes, countChars, fitToLimit, isByteLimit } from '@cc/core';
import { cleanFormQuestions, cleanFormRewrite, NEED_MORE, unsupportedClaims } from '../src/postprocess.ts';

// 실제 키와 운영 데이터 폴더를 쓰지 않는다
process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-form-test-'));
for (const k of ['ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY', 'CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT']) process.env[k] = '';
process.env.CC_API_HOST = '127.0.0.1';

// ───────── 엔드포인트: AI가 지어낸 답을 줘도 화면에 닿기 전에 걸러지는지 ─────────

const { app } = await import('../src/index.ts');
const { ClaudeSubscriptionProvider } = await import('../src/providers/subscription-cli.ts');
let server: Server;
let base = '';
let lastPrompt = '';
before(async () => {
  // AI 대신 지어낸 내용이 섞인 답을 돌려준다
  ClaudeSubscriptionProvider.prototype.run = (async (task: { kind: string; prompt: string }) => {
    lastPrompt = task.prompt;
    if (task.kind === 'formSplit') return { questions: [{ question: '1. 지원 동기', limit: 300, unit: 'withSpaces' }] };
    return {
      items: [{ question: '지원 동기', text: '재고 관리를 하며 데이터의 힘을 느꼈습니다. 인턴 때 매출을 45% 올렸습니다.', usedFacts: ['카페 재고 관리 개선'], missing: '' }],
    };
  }) as never;
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const SOURCE = `경험 - 카페 재고 관리 개선 (동네 카페, 2023.03~2023.12): 상황 발주가 자주 틀림 / 행동 매일 발주표를 엑셀로 대조 / 결과 폐기량이 30% 줄었음
경험 - 교내 앱 공모전 (학과): 상황 팀 4명 / 행동 화면 기획 / 결과 장려상`;

test('글자 수: 공백 포함과 제외를 따로 센다', () => {
  assert.deepEqual(countChars('가 나\n다'), { withSpaces: 5, withoutSpaces: 3 });
  assert.equal(charCount('ab cd', 'withoutSpaces'), 4);
});

test('제한을 넘으면 문장 단위로 줄이고 늘리지 않는다', () => {
  const text = '첫 문장입니다. 둘째 문장입니다. 셋째 문장입니다.';
  assert.equal(fitToLimit(text, 18, 'withSpaces'), '첫 문장입니다. 둘째 문장입니다.');
  assert.equal(fitToLimit(text, 100, 'withSpaces'), text);
  assert.ok(charCount(fitToLimit(text, 5, 'withSpaces'), 'withSpaces') <= 5);
  assert.ok(charCount(fitToLimit(text, 14, 'withoutSpaces'), 'withoutSpaces') <= 14);
});

test('자료에 있는 숫자와 상은 통과, 없는 것은 걸린다', () => {
  assert.deepEqual(unsupportedClaims('폐기량을 30% 줄였습니다.', SOURCE), []);
  assert.deepEqual(unsupportedClaims('공모전에서 장려상을 받았습니다.', SOURCE), []);
  assert.deepEqual(unsupportedClaims('매출을 120% 올렸습니다.', SOURCE), ['120']);
  assert.deepEqual(unsupportedClaims('전국 대회에서 우승했습니다.', SOURCE), ['우승']);
  assert.deepEqual(unsupportedClaims('대상 고객을 정했습니다.', SOURCE), []);
  assert.deepEqual(unsupportedClaims('2023년 3월부터 일했습니다.', SOURCE), [], '03과 3은 같은 숫자');
});

test('지어낸 숫자와 성과가 든 문장은 빼고, 무엇을 뺐는지 알려 준다', () => {
  const out = cleanFormRewrite(
    {
      items: [
        {
          question: '직무 관련 경험',
          text: '카페에서 매일 발주표를 엑셀로 대조했습니다. 그 결과 폐기량이 30% 줄었습니다. 덕분에 매출이 2배 늘었고 우수 직원 표창을 받았습니다.\n이 경험으로 숫자로 일하는 법을 배웠습니다.',
          usedFacts: ['카페 재고 관리 개선', '스타트업 인턴', '경험 - 카페 재고 관리 개선 (동네 카페, 2023.03~2023.12)'],
          missing: '',
        },
      ],
    },
    [{ question: '직무 관련 경험', limit: 0, unit: 'withSpaces' }],
    SOURCE,
  );
  const [it] = out.items;
  assert.ok(!it.text.includes('2배'));
  assert.ok(!it.text.includes('표창'));
  assert.ok(it.text.includes('30%'));
  assert.ok(it.text.includes('\n이 경험으로'), '문단 나눔은 남긴다');
  assert.match(it.missing, /2.*표창|표창.*2/);
  assert.deepEqual(it.usedFacts, ['카페 재고 관리 개선'], '자료에 없는 경험 이름은 뺀다');
});

test('자료가 없어 비었거나 다 걸러진 문항은 더 필요한 경험을 알려 준다', () => {
  const out = cleanFormRewrite(
    {
      items: [
        { question: '해외 경험', text: '', usedFacts: [], missing: '' },
        { question: '리더십', text: '50명 동아리 회장으로 3년간 활동했습니다.', usedFacts: [], missing: '' },
      ],
    },
    [
      { question: '해외 경험', limit: 500, unit: 'withSpaces' },
      { question: '리더십', limit: 500, unit: 'withSpaces' },
      { question: 'AI가 빠뜨린 문항', limit: 0, unit: 'withSpaces' },
    ],
    SOURCE,
  );
  assert.equal(out.items.length, 3, '문항 수와 순서를 맞춘다');
  assert.equal(out.items[0].missing, NEED_MORE);
  assert.equal(out.items[1].text, '');
  assert.match(out.items[1].missing, /50/);
  assert.match(out.items[1].missing, /더 필요해요/);
  assert.equal(out.items[2].question, 'AI가 빠뜨린 문항');
  assert.equal(out.items[2].missing, NEED_MORE);
});

test('글자 수 제한을 넘긴 답은 제한 안으로 줄인다', () => {
  const text = '카페에서 매일 발주표를 엑셀로 대조했습니다. '.repeat(10);
  const out = cleanFormRewrite({ items: [{ question: 'Q', text, usedFacts: [], missing: '' }] }, [{ question: 'Q', limit: 100, unit: 'withoutSpaces' }], SOURCE);
  assert.ok(charCount(out.items[0].text, 'withoutSpaces') <= 100);
  assert.ok(out.items[0].text.endsWith('.'));
});

test('나눈 문항: 같은 문항과 빈 문항은 빼고 글자 수는 정수로', () => {
  const q = (question: string, limit: number, unit: 'withSpaces' | 'withoutSpaces', min = 0, limitText = '') => ({ question, limit, unit, min, limitText });
  const r = cleanFormQuestions({
    questions: [q('지원 동기를 쓰시오.', 700.4, 'withSpaces', 300, ' 최소 300자, 최대 700자 '), q('지원 동기를 쓰시오', 700, 'withSpaces'), q(' ', 0, 'withSpaces'), q('입사 후 포부', -3, 'withoutSpaces')],
  });
  assert.deepEqual(r.questions, [q('지원 동기를 쓰시오.', 700, 'withSpaces', 300, '최소 300자, 최대 700자'), q('입사 후 포부', 0, 'withoutSpaces')]);
});

test('나눈 문항: 최소가 최대보다 크면 잘못 읽은 것이라 버린다', () => {
  const r = cleanFormQuestions({ questions: [{ question: '성장 과정', limit: 500, unit: 'withSpaces', min: 800, limitText: '' }] });
  assert.equal(r.questions[0].min, 0);
});

test('바이트 세기: 한글은 2바이트, 영문과 공백은 1바이트', () => {
  assert.equal(countBytes('가나 ab'), 7);
  assert.ok(isByteLimit('1000 bytes') && isByteLimit('2,000바이트') && !isByteLimit('700자'));
});

// ───────── 엔드포인트: AI가 지어낸 답을 줘도 화면에 닿기 전에 걸러지는지 ─────────

const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('/api/form-rewrite: 자료에 없는 수치는 응답에서 빠지고 프롬프트는 지어내지 말라고 한다', async () => {
  const res = await post('/api/form-rewrite', {
    provider: 'claude-subscription',
    company: '베이글코드',
    role: '데이터 분석가',
    postingText: '매출 45% 성장을 함께 만들 분', // 공고 숫자는 지원자의 사실이 아니다
    profileDigest: SOURCE,
    questions: [{ question: '지원 동기', limit: 300, unit: 'withSpaces' }],
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { items: { text: string; missing: string }[] };
  assert.equal(body.items[0].text, '재고 관리를 하며 데이터의 힘을 느꼈습니다.');
  assert.match(body.items[0].missing, /45/);
  assert.match(lastPrompt, /만들지 마세요/);
  assert.match(lastPrompt, /공백 포함 300자/);
});

test('/api/form-split: 글이나 사진이 없으면 받지 않고, 사진은 data URL만 받는다', async () => {
  assert.equal((await post('/api/form-split', { provider: 'claude-subscription', text: '' })).status, 400);
  assert.equal((await post('/api/form-split', { provider: 'claude-subscription', images: ['https://example.com/a.png'] })).status, 400);
  const res = await post('/api/form-split', { provider: 'claude-subscription', text: '1. 지원 동기 (300자)' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { questions: [{ question: '지원 동기', limit: 300, unit: 'withSpaces', min: 0, limitText: '' }] });
});
