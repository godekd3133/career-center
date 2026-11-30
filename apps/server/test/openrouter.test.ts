import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { OpenRouterProvider } from '../src/providers/openrouter-api.ts';
import { metered, usageMicros } from '../src/plan.ts';

// 실제 OpenRouter를 부르지 않고, 보낸 요청을 기록하고 정해 둔 답을 돌려준다
const realFetch = globalThis.fetch;
type Sent = { url: string; body: any };
function fakeOpenRouter(replies: ((sent: Sent) => { status?: number; json: unknown })[]): Sent[] {
  const sent: Sent[] = [];
  process.env.OPENROUTER_API_KEY = 'test-key';
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const s = { url: String(url), body: JSON.parse(String(init.body)) };
    sent.push(s);
    const next = replies.shift();
    if (!next) throw new Error('예상하지 못한 요청');
    const r = next(s);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return sent;
}
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.OPENROUTER_API_KEY;
});

const reply = (content: string, usage: object = { prompt_tokens: 1000, completion_tokens: 500, cost: 0.0009 }, annotations?: unknown[]) => () => ({
  json: { model: 'deepseek/deepseek-v4.1-flash', choices: [{ message: { content, annotations } }], usage },
});
const Schema = z.object({ answer: z.string(), score: z.number() });

test('호스트를 미국과 유럽 쪽으로 고정하고, JSON 스키마로 답을 받는다', async () => {
  const sent = fakeOpenRouter([reply('{"answer":"좋아요","score":80}')]);
  const out = await new OpenRouterProvider().run({ kind: 'evaluate', system: '평가', prompt: '답을 봐 주세요', schema: Schema });
  assert.deepEqual(out, { answer: '좋아요', score: 80 });
  const b = sent[0].body;
  assert.match(sent[0].url, /openrouter\.ai\/api\/v1\/chat\/completions$/);
  assert.equal(b.model, 'deepseek/deepseek-v4.1-flash');
  assert.equal(b.response_format.type, 'json_schema');
  assert.deepEqual(b.response_format.json_schema.schema.required.sort(), ['answer', 'score']);
  assert.equal(b.provider.data_collection, 'deny');
  assert.equal(b.provider.require_parameters, true);
  assert.deepEqual(b.provider.order.slice(0, 2), ['together', 'fireworks']);
  for (const host of ['deepseek', 'baidu', 'alibaba', 'siliconflow']) assert.ok(b.provider.ignore.includes(host), host);
  assert.ok(!b.provider.quantizations.includes('fp4'));
  // 목록 밖 호스트로 넘어가지 않는다
  assert.equal(b.provider.allow_fallbacks, false);
});

test('정해 둔 호스트가 모두 막히면 다른 호스트로 넘기지 않고 알려 준다', async () => {
  const sent = fakeOpenRouter([() => ({ status: 404, json: { error: { message: 'No endpoints found matching your data policy' } } })]);
  await assert.rejects(new OpenRouterProvider().run({ kind: 'evaluate', system: '평가', prompt: '답', schema: Schema }), (e) => (e as { status?: number }).status === 503 && /개인정보를 지키는 서버/.test((e as Error).message));
  assert.equal(sent.length, 1);
});

test('쓴 값은 OpenRouter가 알려 준 실제 값으로, 없으면 가격표로 센다', async () => {
  let micros = 0;
  fakeOpenRouter([reply('{"answer":"a","score":1}', { prompt_tokens: 1000, completion_tokens: 500, cost: 0.0009 })]);
  await metered(() => new OpenRouterProvider().run({ kind: 'evaluate', system: 's', prompt: 'p', schema: Schema }), async (m) => void (micros = m));
  assert.equal(micros, 900);

  fakeOpenRouter([reply('{"answer":"a","score":1}', { prompt_tokens: 1000, completion_tokens: 500 })]);
  await metered(() => new OpenRouterProvider().run({ kind: 'evaluate', system: 's', prompt: 'p', schema: Schema }), async (m) => void (micros = m));
  assert.equal(micros, usageMicros('deepseek/deepseek-v4.1-flash', { input_tokens: 1000, output_tokens: 500 }));
});

test('꼬리질문처럼 빠른 일은 생각을 끄고, 끄기를 받지 않으면 생각 설정 없이 다시 보낸다', async () => {
  const sent = fakeOpenRouter([() => ({ status: 400, json: { error: { message: 'Reasoning is mandatory for this endpoint' } } }), reply('{"answer":"a","score":1}')]);
  await new OpenRouterProvider().run({ kind: 'followUp', system: 's', prompt: 'p', schema: Schema, fast: true });
  assert.deepEqual(sent[0].body.reasoning, { effort: 'none' });
  assert.equal(sent[1].body.reasoning, undefined);
});

test('스키마에 맞지 않으면 한 번 더 묻고, 또 틀리면 오류를 낸다', async () => {
  const sent = fakeOpenRouter([reply('{"answer":"좋아요"}'), reply('{"answer":"좋아요","score":70}')]);
  assert.deepEqual(await new OpenRouterProvider().run({ kind: 'evaluate', system: 's', prompt: 'p', schema: Schema }), { answer: '좋아요', score: 70 });
  assert.match(sent[1].body.messages.at(-1).content, /score/);

  fakeOpenRouter([reply('엉뚱한 말'), reply('{"score":"높음"}')]);
  await assert.rejects(new OpenRouterProvider().run({ kind: 'evaluate', system: 's', prompt: 'p', schema: Schema }), /읽지 못했어요/);
});

test('회사 조사는 프롬프트 전체가 아니라 짧은 검색어 둘로 찾고, 출처가 붙은 메모를 넘긴다', async () => {
  const sent = fakeOpenRouter([
    reply('- 인재상은 도전과 신뢰', undefined, [{ type: 'url_citation', url_citation: { url: 'https://www.daesang.com/talent', title: '인재상' } }]),
    reply('- 면접에서 지원 동기를 깊게 물음 (https://www.jobkorea.co.kr/review/1)'),
    reply('{"answer":"정리","score":1}'),
  ]);
  await new OpenRouterProvider().run({ kind: 'research', system: '조사', prompt: '아주 긴 회사 조사 프롬프트', schema: Schema, web: true, input: { target: { company: '대상', role: '브랜드 마케팅' } } });
  const searches = sent.filter((x) => x.body.plugins);
  assert.equal(searches.length, 2);
  assert.deepEqual(searches.map((x) => x.body.messages[1].content).sort(), ['대상 공식 채용 홈페이지 인재상 핵심가치', '대상 브랜드 마케팅 면접 후기 질문']);
  assert.equal(searches[0].body.plugins[0].engine, 'exa');
  assert.match(searches[0].body.messages[0].content, /"대상"/);
  const finalPrompt = sent.at(-1)!.body.messages[1].content as string;
  assert.match(finalPrompt, /인재상은 도전과 신뢰/);
  assert.match(finalPrompt, /출처: 인재상 https:\/\/www\.daesang\.com\/talent/);
  assert.match(finalPrompt, /jobkorea/);
});

test('검색 엔진이 출처를 하나도 못 찾으면 다음 엔진으로 다시 찾는다', async () => {
  const sent = fakeOpenRouter([
    // 두 검색어가 함께 나가므로: 1번 exa(없음), 2번 exa(찾음), 1번 perplexity(찾음), 정리
    reply('없음'),
    reply('- 면접 후기 (https://www.jobkorea.co.kr/review/2)'),
    reply('- 인재상 (https://www.kepco.co.kr/careers)'),
    reply('{"answer":"정리","score":1}'),
  ]);
  await new OpenRouterProvider().run({ kind: 'research', system: '조사', prompt: 'p', schema: Schema, web: true, input: { target: { company: '한국전력공사', role: '사무' } } });
  const engines = sent.filter((x) => x.body.plugins).map((x) => x.body.plugins[0].engine);
  // 검색어마다 exa로 먼저 찾고, 못 찾은 검색어만 perplexity로 다시 찾는다
  assert.deepEqual(engines, ['exa', 'exa', 'perplexity']);
  assert.match(sent.at(-1)!.body.messages[1].content, /kepco/);
});

test('잔액이 없거나 키가 틀리면 사용자에게 내부 사정을 드러내지 않는다', async () => {
  fakeOpenRouter([() => ({ status: 402, json: { error: { message: 'Insufficient credits' } } })]);
  await assert.rejects(new OpenRouterProvider().run({ kind: 'evaluate', system: 's', prompt: 'p', schema: Schema }), (e: Error) => !/credit/i.test(e.message));
});
