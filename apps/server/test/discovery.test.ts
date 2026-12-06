import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanDiscoveryTurn, cleanInput, cleanVisual, discoverySource, withDigits, type DiscoveryArgs } from '../src/discovery.ts';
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

const NONE = { kind: 'none' as const, title: '', steps: [], compare: { label: '', before: '', after: '' }, items: [], points: [], people: [], draft: { situation: '', action: '', result: '' }, parts: [], picked: { what: '', why: '' }, dropped: [] };
const plain = { visual: NONE, input: 'text' as const, inputLabel: '', options: [] };

const card = (over: Record<string, unknown> = {}) => ({ title: '데이터 정리 자동화', org: '', period: '', situation: '손으로 했어요.', action: '자동화했어요.', result: '', skills: [], traits: [], role: '', link: '', updates: '', ...over });

test('사용자가 말하지 않은 숫자가 든 문장은 빼고, 한글로 말한 수는 숫자로 본다', () => {
  assert.equal(withDigits('하루 세 시간'), '하루 3시간');
  const out = cleanDiscoveryTurn(
    { reply: '좋아요', stage: 'result', topic: '', ...plain, cards: [card({ updates: 'c1', result: '하루 3시간에서 30분으로 줄었어요. 오류가 50% 줄었어요. 팀에서 1등을 했어요.' })], suggestions: ['예', '예', '아니요'], multi: false, leads: [] },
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
      stage: 'pick',
      topic: '',
      ...plain,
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
    { reply: '', stage: 'bogus' as never, topic: '  긴 이름  ', ...plain, cards: [card({ situation: '', action: '' }), card({ updates: 'c1' }), card({ updates: 'c1', result: '또' })], suggestions: [], multi: true, leads: [] },
    args(),
  );
  assert.equal(out.cards.length, 1);
  assert.equal(out.cards[0]!.updates, 'c1');
  // 모르는 단계는 경험 고르기로 두고, 경험 이름은 앞뒤 빈칸을 뺀다
  assert.equal(out.stage, 'pick');
  assert.equal(out.topic, '긴 이름');
});

test('프롬프트가 한 경험을 다섯 단계로 묻게 한다', () => {
  const p = discoveryPrompt(args());
  ['pick', 'situation', 'action', 'result', 'deepen'].forEach((s, i) => assert.ok(p.includes(`${i + 1}. ${s}:`), s));
  assert.match(p, /같은 것을 되묻지 마세요/);
  assert.match(p, /결과가 아직 없어도 바로 cards에/);
});

test('서류가 있으면 프롬프트에 서류와 카드 id를 넣고 서류에 적힌 경험부터 묻게 한다', () => {
  const p = discoveryPrompt(args({ messages: [], sources: '[이력서]\n판매 데이터 엑셀 정리' }));
  assert.match(p, /판매 데이터 엑셀 정리/);
  assert.match(p, /id c1 \(이 대화에서 만든 카드\)/);
  assert.match(p, /서류에 적힌 경험부터/);
  assert.doesNotMatch(discoveryPrompt(args({ sources: '' })), /서류에 적힌 경험부터/);
});

test('그림은 말한 것만: 자료에 없는 숫자 칸은 빼고, 모자라면 그리지 않는다', () => {
  const src = discoverySource(args());
  const flow = cleanVisual({ ...NONE, kind: 'flow', title: '정리 순서', steps: ['손으로 정리', '엑셀 자동화', '오류 90% 감소'] }, src);
  assert.deepEqual(flow.steps, ['손으로 정리', '엑셀 자동화']);
  assert.equal(cleanVisual({ ...NONE, kind: 'flow', steps: ['한 칸만'] }, src).kind, 'none');
  // 세 시간은 3시간으로 읽어 맞춘다
  const cmp = cleanVisual({ ...NONE, kind: 'compare', compare: { label: '하루 정리 시간', before: '세 시간', after: '30분' } }, src);
  assert.equal(cmp.kind, 'compare');
  assert.equal(cleanVisual({ ...NONE, kind: 'compare', compare: { label: '', before: '5시간', after: '30분' } }, src).kind, 'none');
  assert.equal(cleanVisual({ ...NONE, kind: 'compare', compare: { label: '', before: '많았어요', after: '30분' } }, src).kind, 'none');
  const tl = cleanVisual({ ...NONE, kind: 'timeline', items: [{ when: '', what: '데이터 정리 자동화' }, { when: '2023', what: '동아리 회장' }, { when: '', what: '카페 아르바이트' }] }, src);
  assert.deepEqual(tl.items.map((x) => x.what), ['데이터 정리 자동화', '카페 아르바이트']);
});

test('숫자 칸은 beforeAfter일 때만 이름을 남긴다', () => {
  const out = cleanDiscoveryTurn({ reply: '', stage: 'result', topic: '', ...plain, input: 'text', inputLabel: '폐기량', cards: [], suggestions: [], multi: false, leads: [] }, args());
  assert.equal(out.inputLabel, '');
  const ba = cleanDiscoveryTurn({ reply: '', stage: 'result', topic: '', ...plain, input: 'beforeAfter', inputLabel: ' 폐기량 ', cards: [], suggestions: [], multi: false, leads: [] }, args());
  assert.equal(ba.input, 'beforeAfter');
  assert.equal(ba.inputLabel, '폐기량');
});

test('문제 조각, 함께한 사람, 모인 이야기도 말한 것만 남긴다', () => {
  const src = discoverySource(args({ messages: [{ role: 'user', text: '사장님이랑 둘이 했어요. 저는 엑셀을 만들고 사장님은 발주를 맡았어요. 정리 시간이 3시간 걸렸어요' }] }));
  const pts = cleanVisual({ ...NONE, kind: 'points', points: ['정리에 3시간', '손님 100명 불만'] }, src);
  assert.deepEqual(pts.points, ['정리에 3시간']);
  const ppl = cleanVisual({ ...NONE, kind: 'people', people: [{ who: '나', did: '엑셀 만들기' }, { who: '사장님', did: '발주' }, { who: '', did: '빈 사람' }] }, src);
  assert.equal(ppl.people.length, 2);
  assert.equal(cleanVisual({ ...NONE, kind: 'people', people: [{ who: '나', did: '엑셀' }] }, src).kind, 'none');
  const dr = cleanVisual({ ...NONE, kind: 'draft', draft: { situation: '정리가 3시간 걸렸어요', action: '엑셀을 만들었어요', result: '50% 줄었어요' } }, src);
  assert.equal(dr.draft.result, '');
  assert.equal(dr.draft.action, '엑셀을 만들었어요');
});

test('내 몫 비율과 고른 방법도 말한 것만 그린다', () => {
  const src = discoverySource(args({ messages: [{ role: 'user', text: '제 몫이 70%쯤이고 나머지는 팀원이 했어요. 수기 정리 대신 엑셀을 골랐어요, 빨라서요' }] }));
  const sh = cleanVisual({ ...NONE, kind: 'share', parts: [{ label: '내 몫', pct: '70%' }, { label: '팀원', pct: '30%' }] }, src);
  // 30%는 지원자가 말하지 않아서 그리지 않는다
  assert.equal(sh.kind, 'none');
  const sh2 = cleanVisual({ ...NONE, kind: 'share', parts: [{ label: '내 몫', pct: '70%' }, { label: '팀원', pct: '나머지' }] }, src);
  assert.equal(sh2.kind, 'none');
  const src2 = discoverySource(args({ messages: [{ role: 'user', text: '제가 70%, 팀원이 30% 했어요' }] }));
  assert.equal(cleanVisual({ ...NONE, kind: 'share', parts: [{ label: '나', pct: '70%' }, { label: '팀원', pct: '30%' }] }, src2).kind, 'share');
  const tr = cleanVisual({ ...NONE, kind: 'tradeoff', picked: { what: '엑셀', why: '빨라서요' }, dropped: [{ what: '수기 정리', why: '' }] }, src);
  assert.equal(tr.kind, 'tradeoff');
  assert.equal(cleanVisual({ ...NONE, kind: 'tradeoff', picked: { what: '엑셀', why: '' }, dropped: [] }, src).kind, 'none');
});

test('답하는 방법: 객관식 보기가 모자라면 글로, 겹치는 보기는 하나로', () => {
  const base = { input: 'text' as const, inputLabel: '', options: [] as string[] };
  assert.equal(cleanInput({ ...base, input: 'choice', options: ['동아리'] }).input, 'text');
  const ch = cleanInput({ ...base, input: 'choice', inputLabel: '어디서', options: ['동아리', '동아리', '알바', ' 수업 '] });
  assert.deepEqual(ch.options, ['동아리', '알바', '수업']);
  // 모르는 방법은 글로
  assert.equal(cleanInput({ ...base, input: 'scale' as never }).input, 'text');
  const ba = cleanInput({ ...base, input: 'beforeAfter', inputLabel: '폐기량', options: ['x'] });
  assert.deepEqual([ba.input, ba.options.length], ['beforeAfter', 0]);
});

test('연표 그림이 있으면 같은 경험을 객관식으로 또 묻지 않는다', () => {
  const src = args({ sources: '이력서: 카페 아르바이트, 동아리 회장' });
  const tl = { ...NONE, kind: 'timeline' as const, items: [{ when: '', what: '카페 아르바이트' }, { when: '', what: '동아리 회장' }] };
  const out = cleanDiscoveryTurn({ reply: '', stage: 'pick', topic: '', ...plain, visual: tl, input: 'choice', inputLabel: '경험', options: ['카페 아르바이트', '동아리 회장'], cards: [], suggestions: [], multi: false, leads: [] }, src);
  assert.equal(out.visual.kind, 'timeline');
  assert.equal(out.input, 'text');
});
