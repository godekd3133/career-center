import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPastLetters, mergeEntry, sliceBetween, type BundleEntry, type PastLetter } from '../src/index.ts';

const pasted = `토끼전자 자기소개서
1. 지원 동기
저는 카페에서 2년 동안 일했습니다. 손님 반응을 보고 메뉴 설명을 바꿨습니다. 그래서 토끼전자에 지원했습니다.
2. 입사 후 포부
고객의 말을 듣는 사람이 되겠습니다.`;

test('답은 시작 문장부터 끝 문장까지 붙여 넣은 글에서 그대로 잘라 온다', () => {
  assert.equal(sliceBetween(pasted, '저는 카페에서 2년 동안 일했습니다', '그래서 토끼전자에 지원했습니다'), '저는 카페에서 2년 동안 일했습니다. 손님 반응을 보고 메뉴 설명을 바꿨습니다. 그래서 토끼전자에 지원했습니다.');
  assert.equal(sliceBetween(pasted, '고객의 말을 듣는 사람이 되겠습니다', '고객의 말을 듣는 사람이 되겠습니다'), '고객의 말을 듣는 사람이 되겠습니다.');
  assert.equal(sliceBetween(pasted, '없는 문장으로 시작합니다', '그래서 토끼전자에 지원했습니다'), null);
  // 끝 문장이 시작보다 앞에만 있으면 못 찾은 것으로 본다
  assert.equal(sliceBetween(pasted, '고객의 말을 듣는 사람이 되겠습니다', '저는 카페에서 2년 동안 일했습니다'), null);
});

test('이미 보관한 글과 같은 답은 다시 넣지 않는다', () => {
  const l = (id: string, text: string): PastLetter => ({ id, company: '토끼전자', question: '지원 동기', text, importedAt: '2026-10-01' });
  const r = addPastLetters([l('a', '카페에서 일했습니다.')], [l('b', '카페에서  일했습니다'), l('c', '새 답입니다.'), l('d', '새 답입니다'), l('e', ' ')]);
  assert.equal(r.added, 1);
  assert.deepEqual(r.list.map((x) => x.id), ['c', 'a']);
});

test('두 기기에서 넣은 예전 자소서 답은 동기화할 때 id로 합친다', () => {
  const local: BundleEntry = { value: { name: '민', experiences: [], pastLetters: [{ id: 'l1' }] }, at: 'T2', items: { pastLetters: { l1: { at: 'T2' } } } };
  const remote: BundleEntry = { value: { name: '민', experiences: [], pastLetters: [{ id: 'l2' }] }, at: 'T3', items: { pastLetters: { l2: { at: 'T3' } } } };
  const v = mergeEntry('cc.profile.v1', local, remote)!.value as { pastLetters: { id: string }[] };
  assert.deepEqual(v.pastLetters.map((l) => l.id).sort(), ['l1', 'l2']);
});
