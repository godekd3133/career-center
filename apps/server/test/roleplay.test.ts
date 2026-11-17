import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { z } from 'zod';
import { cleanRoleplayReview, cleanRoleplayTurn, roleplayCustomerSystem, roleplayTurnPrompt, roleplayTurnTask, runRoleplayTurn, RoleplayCustomerLine, ROLEPLAY_RECENT_LINES } from '../src/roleplay.ts';
import { ClaudeSubscriptionProvider } from '../src/providers/subscription-cli.ts';
import type { AIProvider, StructuredTask } from '../src/providers/types.ts';
import { jsonSchemaOf, type RoleplayLine, type RoleplayReview, type RoleplaySetup } from '@cc/core';

const setup: RoleplaySetup = {
  customerRole: '편의점 점주',
  customerName: '박 사장님',
  place: '오후 3시, 편의점 계산대 앞',
  product: '꼬북칩 새 맛',
  fromCompany: true,
  brief: '꼬북칩 새 맛을 편의점 점주에게 입점시켜 보세요.',
  personality: '말이 짧아요',
  hiddenNeed: '과자 칸이 꽉 차서 하나를 빼야 해요',
  needQuestions: ['요즘 과자 칸은 어떠세요?'],
  objections: ['저 과자 많은데요'],
  opening: '네, 무슨 일이세요?',
};
const history: RoleplayLine[] = [
  { speaker: 'customer', text: '네, 무슨 일이세요?' },
  { speaker: 'me', text: '이번에 꼬북칩 새 맛이 나왔는데 정말 맛있습니다.' },
  { speaker: 'customer', text: '저 과자 많은데요?' },
  { speaker: 'me', text: '그래도 이건 다릅니다.' },
];
const review = (over: Partial<RoleplayReview> = {}): RoleplayReview => ({
  headline: '장점만 말했어요',
  listening: {
    level: 'none',
    comment: '고객 말을 흘렸어요',
    moments: [
      { customer: '저 과자 많은데요', mine: '그래도 이건 다릅니다.', took: false, comment: '받지 않았어요' },
      { customer: '비싸네요', mine: '그래도 이건 다릅니다.', took: false, comment: '지어낸 고객 말' },
    ],
  },
  needFound: false,
  needComment: '물어보지 않았어요',
  fix: { point: '먼저 물어보세요', before: '그래도 이건 다릅니다.', after: '과자 칸은 요즘 어떠세요?' },
  good: '',
  ...over,
});

test('대화에 없는 인용은 빼고, 대화 중 털어놓았으면 숨은 사정을 찾은 것으로 본다', () => {
  const r = cleanRoleplayReview(review(), { setup, history, revealed: true });
  assert.equal(r.listening.moments.length, 1);
  assert.equal(r.listening.moments[0].customer, '저 과자 많은데요');
  assert.equal(r.needFound, true);
  assert.equal(r.fix.before, '그래도 이건 다릅니다.');
});

test('바꾼 말에 지원자가 말하지 않은 숫자가 있으면 비운다', () => {
  const r = cleanRoleplayReview(review({ fix: { point: '숫자를 대세요', before: '없는 말이에요', after: '마진이 30% 남습니다.' } }), { setup, history, revealed: false });
  assert.equal(r.fix.before, '');
  assert.equal(r.fix.after, '');
  assert.equal(r.fix.point, '숫자를 대세요');
});

test('고객 대사의 화자 이름, 괄호 속 행동, 따옴표를 걷어 내고 초반엔 끝내지 않는다', () => {
  const t = cleanRoleplayTurn({ reply: '박 사장님: "(한숨) 저 그거 많은데요."', mood: 'cold', needRevealed: false, ended: true }, { setup, last: false, myTurns: 1 });
  assert.equal(t.reply, '저 그거 많은데요.');
  assert.equal(t.ended, false);
  assert.equal(cleanRoleplayTurn({ reply: '다음에 오세요', mood: 'cold', needRevealed: false, ended: false }, { setup, last: true, myTurns: 6 }).ended, true);
});

// ───────── 고객 대사를 빨리 받기 ─────────

const longTalk: RoleplayLine[] = [
  { speaker: 'customer', text: '네, 무슨 일이세요?' },
  ...Array.from({ length: 5 }, (_, i): RoleplayLine[] => [
    { speaker: 'me', text: `지원자 말 ${i + 1} ${'길게 '.repeat(i === 4 ? 300 : 80)}` },
    { speaker: 'customer', text: `고객 말 ${i + 1}` },
  ]).flat(),
  { speaker: 'me', text: '요즘 과자 칸은 어떠세요?' },
];

test('고객 대사 요청은 최근 대화만 보내고, 숨은 사정과 규칙은 매 턴 같은 시스템 지시에 둔다', () => {
  const prompt = roleplayTurnPrompt({ setup, history: longTalk, myTurns: 6, last: false });
  // 최근 몇 마디만, 앞은 줄였다고 알린다
  assert.ok(!prompt.includes('지원자 말 1 '));
  assert.ok(prompt.includes('요즘 과자 칸은 어떠세요?'));
  assert.ok(prompt.includes(`앞의 ${longTalk.length - ROLEPLAY_RECENT_LINES}마디는 줄였어요`));
  // 앞의 긴 말은 잘라서 보낸다
  assert.ok(prompt.length < 1200, `prompt ${prompt.length}자`);
  // 숨은 사정은 대화 부분에 다시 넣지 않는다
  assert.ok(!prompt.includes(setup.hiddenNeed));
  const system = roleplayCustomerSystem(setup);
  assert.ok(system.includes(setup.hiddenNeed) && system.includes(setup.customerName));
  // 같은 롤플레이 안에서는 시스템 지시가 바뀌지 않는다 (앞부분 캐시)
  assert.equal(roleplayTurnTask({ setup, history: history, myTurns: 2, last: false }).system, roleplayTurnTask({ setup, history: longTalk, myTurns: 6, last: true }).system);
});

test('고객 대사 형식은 대사, 표정, 끝냄 셋뿐이고 빠른 모델로 부른다', () => {
  const task = roleplayTurnTask({ setup, history, myTurns: 2, last: false });
  assert.equal(task.fast, true);
  const schema = jsonSchemaOf(task.schema) as { properties: Record<string, unknown> };
  assert.deepEqual(Object.keys(schema.properties).sort(), ['ended', 'mood', 'reply']);
  // 이상한 표정이 와도 시큰둥으로 받는다
  assert.equal(RoleplayCustomerLine.parse({ reply: '네', mood: 'angry', ended: false }).mood, 'cold');
  // 화면 형식은 그대로 (숨은 사정은 결과에서 본다)
  const t = cleanRoleplayTurn({ reply: '네, 그래서요?', mood: 'cold', ended: false }, { setup, last: false, myTurns: 3 });
  assert.equal(t.needRevealed, false);
});

const fakeProvider = (replies: string[]) => {
  const calls: StructuredTask<z.ZodType>[] = [];
  const p: AIProvider = {
    id: 'anthropic-api',
    status: async () => ({ id: 'anthropic-api', label: '', available: true, detail: '', webResearch: false }),
    run: (async (task: StructuredTask<z.ZodType>) => {
      calls.push(task);
      return { reply: replies[Math.min(calls.length - 1, replies.length - 1)], mood: 'cold', ended: false };
    }) as AIProvider['run'],
  };
  return { p, calls };
};

test('고객 대사에 중국어가 섞이면 한 번 더 받고, 그래도 섞이면 그 글자를 걷어 낸다', async () => {
  const once = fakeProvider(['비슷한 거 이미好几개 있는데요.', '비슷한 거 이미 여러 개 있는데요.']);
  assert.equal((await runRoleplayTurn(once.p, { setup, history, myTurns: 2, last: false })).reply, '비슷한 거 이미 여러 개 있는데요.');
  assert.equal(once.calls.length, 2);
  const twice = fakeProvider(['저희 那个 있어요.']);
  assert.equal((await runRoleplayTurn(twice.p, { setup, history, myTurns: 2, last: false })).reply, '저희 있어요.');
  const clean = fakeProvider(['저 과자 많은데요?']);
  await runRoleplayTurn(clean.p, { setup, history, myTurns: 2, last: false });
  assert.equal(clean.calls.length, 1);
});

test('구독 Claude의 짧은 일은 생각하기를 끄고 기본 지시와 MCP 서버를 싣지 않는다', async (t) => {
  if (process.platform === 'win32') return t.skip('셸 스크립트로 흉내 낸다');
  const dir = await mkdtemp(join(tmpdir(), 'cc-fake-claude-'));
  const bin = join(dir, 'claude');
  // 받은 인자와 환경을 대사에 담아 돌려주는 가짜 CLI
  await writeFile(
    bin,
    `#!/usr/bin/env node
const args = process.argv.slice(2);
const reply = JSON.stringify({ args, think: process.env.MAX_THINKING_TOKENS ?? null });
process.stdin.resume();
process.stdin.on('end', () => process.stdout.write(JSON.stringify({ result: JSON.stringify({ reply, mood: 'cold', ended: false }) })));
`,
    { mode: 0o755 },
  );
  const prev = process.env.CLAUDE_CLI_PATH;
  process.env.CLAUDE_CLI_PATH = bin;
  try {
    const p = new ClaudeSubscriptionProvider();
    const fast = JSON.parse((await p.run(roleplayTurnTask({ setup, history, myTurns: 2, last: false }))).reply) as { args: string[]; think: string | null };
    assert.equal(fast.think, '0');
    assert.ok(fast.args.includes('--system-prompt') && !fast.args.includes('--append-system-prompt'));
    assert.ok(fast.args.includes('--strict-mcp-config'));
    assert.equal(fast.args[fast.args.indexOf('--model') + 1], 'haiku');
    assert.ok(!fast.args.includes('--json-schema'));
    // 긴 일은 그대로 (생각하기, 기본 지시)
    const slow = JSON.parse((await p.run({ ...roleplayTurnTask({ setup, history, myTurns: 2, last: false }), fast: false })).reply) as { args: string[]; think: string | null };
    assert.equal(slow.think, process.env.MAX_THINKING_TOKENS ?? null);
    assert.ok(slow.args.includes('--append-system-prompt') && !slow.args.includes('--strict-mcp-config'));
  } finally {
    if (prev === undefined) delete process.env.CLAUDE_CLI_PATH;
    else process.env.CLAUDE_CLI_PATH = prev;
    await rm(dir, { recursive: true, force: true });
  }
});
