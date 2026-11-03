import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import * as core from '@cc/core';
import { DeepSeekProvider } from '../src/providers/deepseek-api.ts';
import { metered, usageMicros } from '../src/plan.ts';

// 실제 DeepSeek를 부르지 않고, 보낸 요청을 기록하고 정해 둔 답을 돌려준다
const realFetch = globalThis.fetch;
type Sent = { url: string; body: any };
function fakeDeepSeek(replies: ((sent: Sent) => unknown)[]): Sent[] {
  const sent: Sent[] = [];
  process.env.DEEPSEEK_API_KEY = 'test-key';
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const s = { url: String(url), body: JSON.parse(String(init.body)) };
    sent.push(s);
    const next = replies.shift();
    if (!next) throw new Error('예상하지 못한 요청');
    return new Response(JSON.stringify(next(s)), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return sent;
}
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.DEEPSEEK_API_KEY;
});

const chat = (content: string, model = 'deepseek-flash', usage = { prompt_tokens: 1000, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 1000, completion_tokens: 500 }) => () => ({ model, choices: [{ message: { content } }], usage });
const Schema = z.object({ answer: z.string(), score: z.number() });

test('JSON 모드로 받아 스키마로 검사하고, 쓴 양은 DeepSeek 값으로 센다', async () => {
  const sent = fakeDeepSeek([chat('{"answer":"좋아요","score":80}')]);
  let micros = 0;
  const out = await metered(
    () => new DeepSeekProvider().run({ kind: 'evaluate', system: '평가', prompt: '답을 봐 주세요', schema: Schema }),
    async (m) => void (micros = m),
  );
  assert.deepEqual(out, { answer: '좋아요', score: 80 });
  assert.match(sent[0].url, /\/chat\/completions$/);
  assert.equal(sent[0].body.model, 'deepseek-flash');
  assert.deepEqual(sent[0].body.response_format, { type: 'json_object' });
  assert.match(sent[0].body.messages[0].content, /JSON 스키마/);
  // Flash 값: 입력 1,000 x $0.3/M + 출력 500 x $1.2/M
  assert.equal(micros, usageMicros('deepseek-flash', { input_tokens: 1000, output_tokens: 500 }));
  assert.ok(micros < usageMicros('claude-opus-5-5', { input_tokens: 1000, output_tokens: 500 }) / 2);
});

test('스키마에 맞지 않으면 한 번 더 묻고, 또 틀리면 오류를 낸다', async () => {
  const sent = fakeDeepSeek([chat('{"answer":"좋아요"}'), chat('{"answer":"좋아요","score":70}')]);
  assert.deepEqual(await new DeepSeekProvider().run({ kind: 'evaluate', system: '평가', prompt: 'p', schema: Schema }), { answer: '좋아요', score: 70 });
  assert.equal(sent.length, 2);
  assert.match(sent[1].body.messages.at(-1).content, /score/);

  fakeDeepSeek([chat('엉뚱한 말'), chat('{"score":"높음"}')]);
  await assert.rejects(new DeepSeekProvider().run({ kind: 'evaluate', system: '평가', prompt: 'p', schema: Schema }), /읽지 못했어요/);
});

test('회사 조사는 검색어를 만들어 Search API로 찾고, 출처가 붙은 메모를 함께 넘긴다', async () => {
  let micros = 0;
  const sent = fakeDeepSeek([
    chat('{"queries":["대상 인재상","대상 마케팅 면접 후기"]}', 'deepseek-flash'),
    () => ({ results: [{ title: '대상 인재상', url: 'https://a.example/talent', summary: '도전과 신뢰' }] }),
    () => ({ results: [] }),
    chat('{"answer":"정리","score":1}'),
  ]);
  await metered(() => new DeepSeekProvider().run({ kind: 'research', system: '조사', prompt: '대상 브랜드 마케팅', schema: Schema, web: true }), async (m) => void (micros = m));
  assert.equal(sent[0].body.model, 'deepseek-flash');
  assert.ok(sent.filter((s) => s.url.endsWith('/v1/tools/search')).length === 2);
  const finalPrompt = sent.at(-1)!.body.messages[1].content as string;
  assert.match(finalPrompt, /도전과 신뢰 \(출처: https:\/\/a\.example\/talent\)/);
  // 결과가 있었던 검색 한 번만 값이 붙는다
  const tokensOnly = 2 * usageMicros('deepseek-flash', { input_tokens: 1000, output_tokens: 500 });
  assert.equal(micros, tokensOnly + 750);
});

test('기본 모델을 Pro로 바꿔도 그림은 그림을 볼 수 있는 Flash로 보낸다', async () => {
  process.env.DEEPSEEK_MODEL = 'deepseek-v4-pro';
  const sent = fakeDeepSeek([chat('{"answer":"공고","score":1}', 'deepseek-flash')]);
  await new DeepSeekProvider().run({ kind: 'postingImage', system: '읽기', prompt: '공고', schema: Schema, images: [{ data: Buffer.from('img'), mediaType: 'image/png' }] });
  assert.equal(sent[0].body.model, 'deepseek-flash');
  assert.equal(sent[0].body.messages[1].content[1].type, 'image_url');
  assert.match(sent[0].body.messages[1].content[1].image_url.url, /^data:image\/png;base64,/);
  delete process.env.DEEPSEEK_MODEL;
});

test('앱이 쓰는 응답 스키마는 모두 JSON 스키마로 바꿀 수 있다', () => {
  const names = ['CompanyInsight', 'QuestionSet', 'AnswerFeedback', 'FollowUp', 'SessionSummary', 'DiscoveryTurn', 'RoadmapPlan', 'CardDraft', 'ReverseQuestions', 'AnswerVersion', 'DocFollowUps', 'DebateSetup', 'DebateTurn', 'DebateFeedback', 'PostingFromImage'] as const;
  for (const n of names) {
    const s = (core as unknown as Record<string, z.ZodType>)[n];
    assert.ok(s, n);
    assert.doesNotThrow(() => z.toJSONSchema(s, { unrepresentable: 'any', io: 'input' }), n);
  }
});
