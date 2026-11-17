import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanDiscoveryTurn, withDigits, type DiscoveryArgs } from '../src/discovery.ts';
import { discoveryPrompt } from '../src/prompts.ts';

const args = (over: Partial<DiscoveryArgs> = {}): DiscoveryArgs => ({
  messages: [
    { role: 'coach', text: '그때 무엇이 달라졌어요? 50% 줄었나요?' },
    { role: 'user', text: '정리 시간이 하루 세 시간에서 30분으로 줄었어요. 결과물은 https://github.com/me/tool 에 있어요' },
  ],
  profileDigest: '',
  existingTitles: [],
  goalHint: '',
  sources: '',
  cards: [{ id: 'c1', title: '데이터 정리 자동화', org: '', period: '', situation: '손으로 했어요', action: '자동화했어요', result: '', role: '', thisChat: true }],
  ...over,
});

const card = (over: Record<string, unknown> = {}) => ({ title: '데이터 정리 자동화', org: '', period: '', situation: '손으로 했어요.', action: '자동화했어요.', result: '', skills: [], traits: [], role: '', link: '', updates: '', ...over });

test('사용자가 말하지 않은 숫자가 든 문장은 빼고, 한글로 말한 수는 숫자로 본다', () => {
  assert.equal(withDigits('하루 세 시간'), '하루 3시간');
  const out = cleanDiscoveryTurn(
    { reply: '좋아요', cards: [card({ updates: 'c1', result: '하루 3시간에서 30분으로 줄었어요. 오류가 50% 줄었어요. 팀에서 1등을 했어요.' })], suggestions: ['예', '예', '아니요'], multi: false, leads: [] },
    args(),
  );
  // 코치가 말한 50%는 사용자 말이 아니라서 뺀다
  assert.equal(out.cards[0]!.result, '하루 3시간에서 30분으로 줄었어요.');
  assert.deepEqual(out.dropped.sort(), ['1', '50']);
  assert.deepEqual(out.suggestions, ['예', '아니요']);
  assert.equal(out.multi, false);
});

test('목록에 없는 카드 id와 사용자가 적지 않은 링크는 비운다', () => {
  const out = cleanDiscoveryTurn(
    {
      reply: '',
      cards: [card({ updates: 'zzz', link: 'https://example.com/made-up' }), card({ updates: 'c1', link: 'https://github.com/me/tool' })],
      suggestions: [],
      multi: true,
      leads: [{ title: '엑셀 정리', cardId: 'nope' }, { title: '자동화', cardId: 'c1' }],
    },
    args(),
  );
  assert.equal(out.cards[0]!.updates, '');
  assert.equal(out.cards[0]!.link, '');
  assert.equal(out.cards[1]!.link, 'https://github.com/me/tool');
  assert.deepEqual(out.leads, [{ title: '엑셀 정리', cardId: '' }, { title: '자동화', cardId: 'c1' }]);
});

test('새 카드는 상황과 한 일이 남아야 하고, 같은 카드를 한 턴에 두 번 고치지 않는다', () => {
  const out = cleanDiscoveryTurn(
    { reply: '', cards: [card({ situation: '', action: '' }), card({ updates: 'c1' }), card({ updates: 'c1', result: '또' })], suggestions: [], multi: true, leads: [] },
    args(),
  );
  assert.equal(out.cards.length, 1);
  assert.equal(out.cards[0]!.updates, 'c1');
});

test('서류가 있으면 프롬프트에 서류와 카드 id를 넣고 서류에 적힌 경험부터 묻게 한다', () => {
  const p = discoveryPrompt(args({ messages: [], sources: '[이력서]\n판매 데이터 엑셀 정리' }));
  assert.match(p, /판매 데이터 엑셀 정리/);
  assert.match(p, /id c1 \(이 대화에서 만든 카드\)/);
  assert.match(p, /서류에 적힌 경험부터/);
  assert.doesNotMatch(discoveryPrompt(args({ sources: '' })), /서류에 적힌 경험부터/);
});
