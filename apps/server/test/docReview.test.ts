import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CompanyInsight, DocReview } from '@cc/core';

process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-docreview-test-'));
for (const k of ['ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY', 'CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT']) process.env[k] = '';
process.env.CC_API_HOST = '127.0.0.1';
const { app } = await import('../src/index.ts');
const { ClaudeSubscriptionProvider } = await import('../src/providers/subscription-cli.ts');
const { cleanDocReview, docReviewPrompt } = await import('../src/docReview.ts');
const { cleanInsight, cleanResultTiming } = await import('../src/postprocess.ts');
const { researchPrompt } = await import('../src/prompts.ts');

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

function fakeClaude(reply: unknown) {
  const seen: { kind: string; prompt: string; system: string }[] = [];
  const real = ClaudeSubscriptionProvider.prototype.run;
  ClaudeSubscriptionProvider.prototype.run = (async (task: { kind: string; prompt: string; system: string }) => {
    seen.push(task);
    return structuredClone(reply);
  }) as typeof real;
  return { seen, restore: () => void (ClaudeSubscriptionProvider.prototype.run = real) };
}

const postingText = '[자격요건]\n- 데이터를 보고 캠페인 성과를 분석할 수 있는 분\n[우대사항]\n- 숏폼 콘텐츠를 직접 기획하고 운영해 본 분';
const letters = [{ question: '지원 동기', text: '카페 아르바이트를 하며 손님 반응을 보고 메뉴 설명 문구를 바꿔 본 경험이 있습니다. 그 뒤로 사람들이 무엇에 반응하는지 궁금해졌습니다.' }];
const args = { company: '토끼화장품', role: '마케터', postingText, traits: '인재상\n- 고객 중심: 고객의 목소리에서 답을 찾는다', letters, noNews: false };

const review: DocReview = {
  lessShown: [
    { point: '숫자로 성과를 확인해 본 경험', kind: 'required', postingQuote: '데이터를 보고 캠페인 성과를 분석할 수 있는 분', myQuote: '손님 반응을 보고 메뉴 설명 문구를 바꿔 본 경험이 있습니다', note: '문구를 바꾼 건 있는데, 바꾼 뒤 어떻게 달라졌는지는 글에 없었어요.' },
    { point: '숏폼 기획 경험', kind: 'preferred', postingQuote: '숏폼 콘텐츠를 직접 기획하고 운영해 본 분', myQuote: '인스타그램 팔로워를 늘렸습니다', note: '숏폼 이야기는 글에서 잘 안 보였어요.' },
    { point: '공고에 없는 요건', kind: 'required', postingQuote: '영어 회화 능통자', myQuote: '', note: '영어 이야기가 없었어요.' },
    { point: '지어낸 숫자', kind: 'duty', postingQuote: '데이터를 보고 캠페인 성과를 분석할 수 있는 분', myQuote: '', note: '매출을 30% 올린 경험을 쓰면 좋아요.' },
    { point: '이유 단정', kind: 'trait', postingQuote: '고객의 목소리에서 답을 찾는다', myQuote: '', note: '고객 이야기가 부족해서 서류에서 떨어졌어요.' },
  ],
  wellShown: ['손님 반응을 보고 바꿔 본 경험·호기심', '팔로워 1만 명을 모은 경험'],
  nextChange: { title: '경험마다 결과를 한 줄씩 붙이기', how: '문구를 바꾼 뒤 손님 반응이 어땠는지 한 줄 붙여 봐요.', needsExperience: false },
};

test('돌아보기 다듬기: 공고에 없는 요건, 내 글에 없는 인용, 지어낸 숫자, 이유 단정은 걸러 낸다', () => {
  const out = cleanDocReview(review, args);
  assert.deepEqual(out.lessShown.map((p) => p.point), ['숫자로 성과를 확인해 본 경험', '숏폼 기획 경험']);
  assert.equal(out.lessShown[0].myQuote, '손님 반응을 보고 메뉴 설명 문구를 바꿔 본 경험이 있습니다');
  assert.equal(out.lessShown[1].myQuote, '', '내 글에 없는 문장은 비운다');
  assert.deepEqual(out.wellShown, ['손님 반응을 보고 바꿔 본 경험, 호기심'], '가운뎃점은 풀고 지어낸 숫자는 뺀다');
  assert.equal(out.nextChange.title, '경험마다 결과를 한 줄씩 붙이기');
  // 바꿀 것에 지어낸 숫자가 있으면 설명을 비우고, 제목이 이상하면 첫 항목으로 채운다
  const bad = cleanDocReview({ ...review, nextChange: { title: '매출 20% 올리기', how: '매출을 20% 올렸다고 쓰세요.', needsExperience: true } }, args);
  assert.equal(bad.nextChange.how, '');
  assert.equal(bad.nextChange.title, '숫자로 성과를 확인해 본 경험 글에 담기');
  assert.equal(bad.nextChange.needsExperience, true);
});

test('돌아보기 프롬프트: 이유를 단정하지 않고, 공고와 글을 함께 넘긴다', () => {
  const p = docReviewPrompt(args);
  assert.match(p, /메뉴 설명 문구/);
  assert.match(p, /숏폼 콘텐츠/);
  assert.match(p, /고객 중심/);
  assert.match(p, /이유로 말하지 말고/);
  assert.match(docReviewPrompt({ ...args, noNews: true }), /연락 없이 끝났어요/);
});

test('POST /api/doc-review: AI 답을 다듬어 돌려주고, ChatGPT 구독과 빈 글은 막는다', async () => {
  const f = fakeClaude(review);
  try {
    const r = await post('/api/doc-review', { provider: 'claude-subscription', ...args });
    assert.equal(r.status, 200);
    assert.equal(r.body.lessShown.length, 2);
    assert.equal(f.seen[0].kind, 'docReview');
    const gpt = await post('/api/doc-review', { provider: 'chatgpt-subscription', ...args });
    assert.equal(gpt.status, 400);
    const empty = await post('/api/doc-review', { provider: 'claude-subscription', ...args, letters: [] });
    assert.equal(empty.status, 400);
    assert.equal(f.seen.length, 1);
  } finally {
    f.restore();
  }
});

test('회사 조사의 지난 서류 발표 시기: 웹으로 찾고 출처가 있을 때만 남긴다', () => {
  const t = { text: '마감 2주쯤 뒤 문자로 발표했대요', source: '잡플래닛 후기', year: 2025 };
  assert.deepEqual(cleanResultTiming(t, { web: true }), t);
  assert.equal(cleanResultTiming(t, { web: false }), null, '웹 검색 없이 쓴 말은 확인할 수 없다');
  assert.equal(cleanResultTiming({ ...t, source: '' }, { web: true }), null);
  assert.equal(cleanResultTiming({ ...t, source: '해피캠퍼스' }, { web: true }), null);
  assert.equal(cleanResultTiming({ ...t, text: '발표 시기는 알 수 없어요' }, { web: true }), null);
  assert.equal(cleanResultTiming({ ...t, year: 2099 }, { web: true })?.year, null);
  assert.equal(cleanResultTiming(undefined), null);
  const insight = { companySummary: '화장품 회사예요.', talentTraits: [], roleExpectations: [], pastQuestions: [], sources: [], caveats: '', resultTiming: t } as CompanyInsight;
  assert.deepEqual(cleanInsight(insight, { web: true }).resultTiming, t);
  // 조사 프롬프트에 한 줄 들어간다
  const target = { company: 'A', role: 'B', interviewType: 'mixed', jobPostingText: '', extraNotes: '' } as never;
  assert.match(researchPrompt(target, '', true), /resultTiming/);
  assert.match(researchPrompt(target, '', false), /resultTiming은 null/);
});
