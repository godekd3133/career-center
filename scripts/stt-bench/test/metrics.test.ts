import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignChars, cer, editDistance, fillerIndices, fillerRecall, numberMatch, rawForm, spokenForm, stutterRecall, timingError } from '../metrics.ts';

test('편집 거리', () => {
  assert.equal(editDistance('', ''), 0);
  assert.equal(editDistance('가나다', '가나다'), 0);
  assert.equal(editDistance('가나다', '가다'), 1);
  assert.equal(editDistance('가나다', '가나라마'), 2);
  assert.equal(editDistance('abc', ''), 3);
});

test('읽은 소리로 맞추기: 숫자는 한자어 수, 대문자 줄임말은 글자 이름', () => {
  assert.equal(spokenForm('1,200명을'), '천이백명을');
  assert.equal(spokenForm('3.5배'), '삼점오배');
  assert.equal(spokenForm('30%'), '삼십퍼센트');
  assert.equal(spokenForm('API를'), '에이피아이를');
  assert.equal(spokenForm('음,'), '음');
  assert.equal(rawForm('1,200명을,'), '1200명을');
  assert.equal(rawForm('3.5배.'), '3.5배');
});

test('CER: 빈칸과 문장부호는 보지 않는다', () => {
  assert.equal(cer('음, 저는 개발자입니다.', '음 저는 개발자 입니다'), 0);
  assert.equal(cer('저는 개발자입니다', '저는 개발자입니다'), 0);
  // 정답 8글자 중 "자"가 빠짐 → 1/8
  assert.equal(cer('저는 개발자입니다', '저는 개발입니다'), 1 / 8);
  // 다 빠지면 1
  assert.equal(cer('저는', ''), 1);
  assert.equal(cer('', ''), 0);
});

test('CER: 숫자를 한글로 적어도 소리가 같으면 맞다. 글자 그대로 오류율은 틀린 것으로 센다', () => {
  assert.equal(cer('1,200명이 썼어요', '천이백 명이 썼어요'), 0);
  assert.equal(cer('30% 줄였어요', '삼십 퍼센트 줄였어요'), 0);
  assert.equal(cer('API 오류', '에이피아이 오류'), 0);
  assert.ok(cer('1,200명이 썼어요', '천이백 명이 썼어요', rawForm) > 0);
});

test('줄 맞춤: 빠진 글자는 -1', () => {
  assert.deepEqual(alignChars('가나다', '가다'), [0, -1, 1]);
  assert.deepEqual(alignChars('가나', '가나'), [0, 1]);
});

test('말버릇 찾기: "그", "저"는 뒤에 끊김이나 말버릇이 있을 때만', () => {
  const text = '음, 저는 어 그, 그 프로젝트에서 그 음 결과를';
  const toks = text.split(' ');
  assert.deepEqual(
    fillerIndices(text).map((i) => toks[i]),
    ['음,', '어', '그,', '그', '음'],
  );
});

test('말버릇 재현율: 같은 자리에 따로 적었을 때만 센다', () => {
  const ref = '음, 저는 어 그, 결제 시스템을 맡았습니다';
  // 다 적음
  assert.deepEqual(fillerRecall(ref, '음 저는 어 그 결제 시스템을 맡았습니다'), { total: 3, kept: 3, recall: 1, missed: [] });
  // 말버릇을 다 지움
  const none = fillerRecall(ref, '저는 결제 시스템을 맡았습니다');
  assert.equal(none.kept, 0);
  assert.equal(none.recall, 0);
  assert.deepEqual(none.missed, ['음', '어', '그']);
  // "어"를 "아"로 적으면 놓친 것
  assert.equal(fillerRecall(ref, '음 저는 아 그 결제 시스템을 맡았습니다').kept, 2);
  // 말버릇이 없는 정답은 null
  assert.equal(fillerRecall('저는 개발자입니다', '저는 개발자입니다').recall, null);
});

test('말버릇 재현율: 앞뒤 낱말에 붙어 버리면 적은 것으로 보지 않는다', () => {
  const ref = '음 저는';
  assert.equal(fillerRecall(ref, '음저는').kept, 0);
});

test('더듬기 재현율', () => {
  const ref = '제, 제가 데, 데이터베이스를 맡았습니다';
  assert.equal(stutterRecall(ref, '제 제가 데 데이터베이스를 맡았습니다').recall, 1);
  assert.equal(stutterRecall(ref, '제가 데이터베이스를 맡았습니다').recall, 0);
  assert.equal(stutterRecall('저는 개발자입니다', '저는').recall, null);
});

test('숫자: 표기 일치와 소리 일치', () => {
  const ref = '사용자를 1,200명까지 늘리고 속도는 3.5배, 오류는 30% 줄였습니다';
  const same = numberMatch(ref, '사용자를 1200명까지 늘리고 속도는 3.5배 오류는 30% 줄였습니다');
  assert.equal(same.total, 3);
  assert.equal(same.written, 3);
  assert.equal(same.spoken, 3);
  const hangul = numberMatch(ref, '사용자를 천이백 명까지 늘리고 속도는 삼 점 오 배 오류는 삼십 퍼센트 줄였습니다');
  assert.equal(hangul.written, 0);
  assert.equal(hangul.spoken, 3);
  const wrong = numberMatch(ref, '사용자를 120명까지 늘리고 속도는 35배 오류는 30 줄였습니다');
  assert.equal(wrong.written, 0);
  assert.deepEqual(
    wrong.items.map((i) => i.spoken),
    [false, false, false],
  );
});

test('시간 오차: 묶음의 첫 단어 시작과 마지막 단어 끝', () => {
  const chunks = [
    { text: '음, 저는', start: 0.3, end: 1.0 },
    { text: '개발자입니다', start: 2.0, end: 3.0 },
  ];
  const words = [
    { text: '음', start: 0.4, end: 0.6 },
    { text: '저는', start: 0.7, end: 1.1 },
    { text: '개발자입니다', start: 2.0, end: 2.8 },
  ];
  const t = timingError(chunks, words);
  assert.equal(t.chunks, 2);
  // 시작: (100 + 0) / 2, 끝: (100 + 200) / 2
  assert.equal(t.startMs, 50);
  assert.equal(t.endMs, 150);
  assert.deepEqual(timingError(chunks, []), { chunks: 0, startMs: null, endMs: null });
});
