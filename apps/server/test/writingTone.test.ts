import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docToneHits, fixDocTone, type ToneRewrite } from '../src/writingTone.ts';

test('서류 말투: AI 티 나는 말투를 찾는다', () => {
  assert.deepEqual(docToneHits('단순히 주문을 받는 것이 아니라 손님의 불편을 찾았습니다.'), ['contrast']);
  assert.deepEqual(docToneHits('이 경험으로 소통의 중요성을 깨달았습니다.'), ['lesson']);
  assert.deepEqual(docToneHits('저에게는 세 가지 강점이 있습니다.'), ['countIntro']);
  assert.deepEqual(docToneHits('데이터에서 인사이트를 얻었습니다.'), ['word']);
  assert.deepEqual(docToneHits('기획, 운영, 그리고 분석까지 맡았습니다.'), ['triad']);
});

test('서류 말투: 취준 자소서에서 지적받은 말투도 찾는다', () => {
  assert.deepEqual(docToneHits('협력사가 답을 빨리 원한다고 봤습니다.'), ['word']);
  assert.deepEqual(docToneHits('혼자 맡고 있어서 순서를 정했습니다.'), ['word']);
  assert.deepEqual(docToneHits('해석은 지원자 의견입니다.'), ['word']);
});

test('서류 말투: 평범한 문장과 지원자가 원래 쓴 말은 넘어간다', () => {
  assert.deepEqual(docToneHits('카페 재고표를 매일 정리해 버리는 우유를 주 12팩에서 4팩으로 줄였습니다.'), []);
  assert.deepEqual(docToneHits('리스크 관리 업무를 맡았습니다.', '인턴 때 리스크 관리 업무를 맡았다'), []);
});

const fake = (map: Record<string, string>) => async (prompt: string): Promise<ToneRewrite> => {
  const ids = [...prompt.matchAll(/id=(s\d+)/g)].map((m) => m[1]);
  return { items: ids.map((id) => ({ id, text: map[id] ?? '' })) };
};

test('서류 말투: 걸린 문장만 다시 쓴 문장으로 바꾸고 나머지는 그대로 둔다', async () => {
  const text = '매일 재고표를 정리했습니다. 단순히 정리한 것이 아니라 버리는 양을 줄였습니다.\n주 12팩이던 폐기를 4팩으로 줄였습니다.';
  let calls = 0;
  const [out] = await fixDocTone([text], '재고표 정리, 우유 폐기 주 12팩에서 4팩', async (p) => {
    calls++;
    return fake({ s1: '정리하면서 버리는 양을 줄였습니다.' })(p);
  });
  assert.equal(calls, 1);
  assert.equal(out, '매일 재고표를 정리했습니다. 정리하면서 버리는 양을 줄였습니다.\n주 12팩이던 폐기를 4팩으로 줄였습니다.');
});

test('서류 말투: 걸린 것이 없으면 AI를 부르지 않는다', async () => {
  let calls = 0;
  const texts = ['재고표를 매일 정리했습니다.'];
  const out = await fixDocTone(texts, '', async () => {
    calls++;
    return { items: [] };
  });
  assert.equal(calls, 0);
  assert.deepEqual(out, texts);
});

test('서류 말투: 다시 쓴 문장이 아직 걸리거나 숫자를 지어내면 원래 문장을 둔다', async () => {
  const text = '이 일로 소통의 중요성을 깨달았습니다. 팀원과 인사이트를 나눴습니다.';
  const [out] = await fixDocTone([text], '팀 회의', fake({ s1: '이 일로 매출이 30% 늘었습니다.', s2: '팀원과 인사이트를 공유했습니다.' }));
  assert.equal(out, text);
});

test('서류 말투: 다시 쓰기가 실패해도 글을 돌려주고, 가운뎃점은 쉼표로 푼다', async () => {
  const [out] = await fixDocTone(['기획·운영을 맡았습니다.'], '', async () => {
    throw new Error('down');
  });
  assert.equal(out, '기획, 운영을 맡았습니다.');
});

test('서류 말투: 교훈이나 개수 소개만 하던 문장은 빈 답이 오면 뺀다', async () => {
  const text = '저에게는 세 가지 강점이 있습니다. 발주표를 만들었습니다. 이 일로 데이터의 중요성을 깨달았습니다.\n다음 문단입니다.';
  const [out] = await fixDocTone([text], '발주표', fake({ s1: '', s2: '' }));
  assert.equal(out, '발주표를 만들었습니다.\n다음 문단입니다.');
});

test('서류 말투: 다른 문제로 걸린 문장은 빈 답이 와도 빼지 않는다', async () => {
  const text = '팀원과 인사이트를 나눴습니다.';
  const [out] = await fixDocTone([text], '', fake({ s1: '' }));
  assert.equal(out, text);
});

test('서류 말투: 한 일과 결과를 쉼표로 나눈 사례 제목은 괜찮고, 셋을 늘어놓은 제목은 걸린다', () => {
  assert.deepEqual(docToneHits('[제안 방식을 바꾸자, 12%가 82.3%가 됐습니다]'), []);
  assert.deepEqual(docToneHits('[공모전에서 배운 문제 정리, 현장에서 굳힌 빠른 판단, 팀과 나누는 기준]'), ['triad']);
});

test('서류 말투: 숫자 사이 점에서 문장을 자르지 않는다', async () => {
  const { docSentences } = await import('../src/writingTone.ts');
  assert.deepEqual(docSentences('성공률이 12%에서 82.3%가 됐습니다. 3개월 걸렸습니다.'), ['성공률이 12%에서 82.3%가 됐습니다.', '3개월 걸렸습니다.']);
});

test('서류 말투: 숫자 속 쉼표는 셋 묶기로 세지 않는다', () => {
  assert.deepEqual(docToneHits('[올리는 시간을 바꾸자, 팔로워가 1,200명에서 3,400명이 됐습니다]'), []);
});
