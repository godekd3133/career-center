import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDiscoveryCards,
  cardInResume,
  describeCardChanges,
  discoverySources,
  handEditedFields,
  joinPicks,
  leadProgress,
  mergeCardDraft,
  removeDiscoveryCard,
  setCardInResume,
  togglePick,
  type Experience,
  type SessionCard,
} from '../src/index.ts';

const draft = {
  title: '반복 데이터 정리 자동화',
  org: '',
  period: '',
  situation: '매번 손으로 데이터를 정리했어요.',
  action: '커스텀 GPT 스킬로 정리를 자동화했어요.',
  result: '실수가 거의 없어졌어요.',
  skills: ['GPT'],
  traits: ['문제 해결'],
};

const exp = (id: string, over: Partial<Experience> = {}): Experience => ({ id, title: id, org: '', period: '', situation: '', action: '', result: '', skills: [], ...over });

test('새 초안을 합치면 빈 칸은 지우지 않고, 덧붙인 결과를 한 줄로 알려 준다', () => {
  const current = { ...draft };
  const { card, changes } = mergeCardDraft(current, { ...draft, situation: '', result: '실수가 거의 없어졌어요. 하루 3시간에서 30분으로 줄었어요.' });
  assert.equal(card.situation, draft.situation);
  assert.equal(card.result, '실수가 거의 없어졌어요. 하루 3시간에서 30분으로 줄었어요.');
  assert.deepEqual(changes.map((c) => c.field), ['result']);
  assert.equal(describeCardChanges(changes), "결과에 '하루 3시간에서 30분으로 줄었어요'를 더했어요");
  // 긴 말은 숫자 둘레만 짧게
  const long = mergeCardDraft({ ...draft, result: '' }, { ...draft, result: '팀장님이 다른 팀에도 쓰자고 하셔서 정리 시간이 하루 3시간에서 30분 정도로 줄었어요.' });
  assert.equal(describeCardChanges(long.changes), "결과에 '시간이 하루 3시간에서 30분'을 넣었어요");
});

test('빈 칸을 채우면 넣었다고, 여러 칸이면 나머지 이름을 붙인다', () => {
  const { changes } = mergeCardDraft({ ...draft }, { ...draft, period: '2024년 여름', role: '혼자 맡았어요' });
  assert.equal(describeCardChanges(changes), "내 역할에 '혼자 맡았어요'를 넣었어요. 기간도 고쳤어요");
});

test('손으로 고친 칸은 AI가 덮어쓰지 않는다', () => {
  const snapshot = { ...draft };
  const current = { ...draft, result: '내가 고친 결과예요.' };
  const locked = handEditedFields(current, snapshot);
  assert.deepEqual(locked, ['result']);
  const { card, changes } = mergeCardDraft(current, { ...draft, result: 'AI가 쓴 결과예요.', period: '2024년' }, locked);
  assert.equal(card.result, '내가 고친 결과예요.');
  assert.equal(card.period, '2024년');
  assert.deepEqual(changes.map((c) => c.field), ['period']);
});

test('기술은 합치고 겹치는 것만 뺀다', () => {
  const { card } = mergeCardDraft({ ...draft }, { ...draft, skills: ['gpt', 'Python'] });
  assert.deepEqual(card.skills, ['GPT', 'Python']);
});

test('보기는 여러 개 고르거나, 하나만 고르는 질문이면 바꿔 고른다', () => {
  assert.deepEqual(togglePick(['가'], '나', true), ['가', '나']);
  assert.deepEqual(togglePick(['가', '나'], '가', true), ['나']);
  assert.deepEqual(togglePick(['가'], '나', false), ['나']);
  assert.equal(joinPicks(['캐릭터 이동을 만들었어요', '레벨과 UI를 만들었어요'], '혼자 했어요'), '캐릭터 이동을 만들었어요. 레벨과 UI를 만들었어요. 혼자 했어요.');
  assert.equal(joinPicks(['예'], ''), '예');
  assert.equal(joinPicks([], '  직접 쓴 말 '), '직접 쓴 말');
});

test('대화 한 턴: 새 카드를 만들고 이력서 초안에 넣고, 다음 턴에 같은 카드를 고친다', () => {
  let n = 0;
  const p0 = { experiences: [exp('a'), exp('b')], resumeDraft: [{ id: 'experience-a', kind: 'experience' as const, sourceId: 'a', addedAt: '' }] };
  const first = applyDiscoveryCards(p0, [{ ...draft, updates: '' }], {}, { newId: () => `n${++n}`, now: 't' });
  assert.equal(first.events[0]!.kind, 'made');
  assert.equal(first.profile.experiences.length, 3);
  assert.ok(cardInResume(first.profile, 'n1'));
  assert.equal(first.profile.experiences[2]!.origin, 'discovery');

  // 사용자가 결과를 손으로 고쳤다
  const edited = { ...first.profile, experiences: first.profile.experiences.map((e) => (e.id === 'n1' ? { ...e, result: '손으로 쓴 결과' } : e)) };
  const second = applyDiscoveryCards(edited, [{ ...draft, result: 'AI 결과', role: '기획과 개발', updates: 'n1', link: 'https://github.com/me/x' }], first.session, { newId: () => `n${++n}` });
  const card = second.profile.experiences.find((e) => e.id === 'n1')!;
  assert.equal(card.result, '손으로 쓴 결과');
  assert.equal(card.role, '기획과 개발');
  assert.equal(card.evidenceUrl, 'https://github.com/me/x');
  assert.equal(second.events[0]!.kind, 'updated');
  assert.match(second.events[0]!.line, /내 역할에 '기획과 개발'을 넣었어요/);

  // 세 번째 턴에도 손으로 고친 결과는 지켜진다
  const third = applyDiscoveryCards(second.profile, [{ ...draft, result: '또 다른 AI 결과', updates: 'n1' }], second.session, { newId: () => `n${++n}` });
  assert.equal(third.profile.experiences.find((e) => e.id === 'n1')!.result, '손으로 쓴 결과');
  assert.equal(third.events.length, 0);
});

test('대화 전부터 있던 카드는 빈 칸만 채운다', () => {
  const p0 = { experiences: [exp('old', { title: '카페 알바', situation: '바빴어요', action: '순서를 바꿨어요' })] };
  const r = applyDiscoveryCards(p0, [{ ...draft, title: '다른 이름', situation: '다른 상황', updates: 'old' }], {}, { newId: () => 'x' });
  const c = r.profile.experiences[0]!;
  assert.equal(c.title, '카페 알바');
  assert.equal(c.situation, '바빴어요');
  assert.equal(c.result, draft.result);
  const s: SessionCard = r.session.old!;
  assert.ok(s.keep.includes('title'));
});

test('이력서 초안: 고른 경험이 없으면 전부 들어가고, 하나를 빼면 나머지만 남는다', () => {
  const p = { experiences: [exp('a'), exp('b')], resumeDraft: [] };
  assert.ok(cardInResume(p, 'a'));
  assert.equal(setCardInResume(p, 'a', true), p);
  const out = setCardInResume(p, 'a', false, 't');
  assert.equal(cardInResume(out, 'a'), false);
  assert.ok(cardInResume(out, 'b'));
  assert.ok(cardInResume(setCardInResume(out, 'a', true, 't'), 'a'));
});

test('되돌리면 카드와 이력서 항목이 함께 빠진다', () => {
  const p = { experiences: [exp('a'), exp('b')], resumeDraft: [{ id: 'experience-a', kind: 'experience' as const, sourceId: 'a', addedAt: '' }] };
  const out = removeDiscoveryCard(p, 'a');
  assert.deepEqual(out.experiences.map((e) => e.id), ['b']);
  assert.equal(out.resumeDraft.length, 0);
});

test('서류에서 찾은 경험 중 상황, 한 일, 결과가 다 찬 카드만 채운 것으로 센다', () => {
  const cards = [exp('a', { situation: 's', action: 'a', result: 'r' }), exp('b', { situation: 's', action: 'a' })];
  assert.deepEqual(leadProgress([{ title: '엑셀 정리', cardId: 'a' }, { title: '엑셀  정리', cardId: '' }, { title: '판매', cardId: 'b' }, { title: '봉사', cardId: '' }], cards), { total: 3, filled: 1 });
});

test('서류 원문은 이력서, 포트폴리오, 예전 자소서를 모으고 비어 있으면 빈 문자열', () => {
  assert.equal(discoverySources({ resumeText: ' ', portfolioText: '', pastLetters: [] }), '');
  const s = discoverySources({ resumeText: '판매 데이터 엑셀 정리', portfolioText: '', pastLetters: [{ id: '1', company: '토끼전자', question: '지원 동기', text: '카페에서 일했어요', importedAt: '' }] });
  assert.match(s, /\[이력서\]\n판매 데이터 엑셀 정리/);
  assert.match(s, /토끼전자 지원 동기\n카페에서 일했어요/);
});
