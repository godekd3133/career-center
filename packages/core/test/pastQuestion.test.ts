import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanYear, hasRealSource, matchPastQuestion, pastQuestionNote } from '../src/pastQuestion.ts';

test('pastQuestionNote: 출처와 연도가 있으면 자연스러운 한 줄로', () => {
  assert.equal(pastQuestionNote({ source: '잡플래닛 면접 후기', year: 2025 }), '2025년 잡플래닛 면접 후기에서 나온 질문이에요');
  assert.equal(pastQuestionNote({ source: '블라인드 면접 후기' }), '블라인드 면접 후기에서 나온 질문이에요');
  // 이름에 연도가 이미 있으면 두 번 쓰지 않는다
  assert.equal(pastQuestionNote({ source: '2024 상반기 잡플래닛 후기', year: 2024 }), '2024 상반기 잡플래닛 후기에서 나온 질문이에요');
});

test('pastQuestionNote: 내가 적은 질문은 그렇게, 출처가 없거나 추정이면 아무 표기도 하지 않는다', () => {
  assert.equal(pastQuestionNote({ source: '사용자 입력', year: null }), '내가 적어 둔 질문이에요');
  for (const source of ['', ' ', '없음', '추정', '비슷한 회사 면접', '일반적인 직무 질문', 'AI 예상 질문', 'unknown']) {
    assert.equal(pastQuestionNote({ source, year: 2025 }), null, source);
    assert.equal(hasRealSource({ source }), false, source);
  }
  // 이름 속에 AI 글자가 섞여 있어도 출처로 본다
  assert.equal(hasRealSource({ source: 'Kakao Brain 면접 후기' }), true);
});

test('cleanYear: 2000년부터 올해까지만', () => {
  const now = new Date('2026-10-19');
  assert.equal(cleanYear(2025, now), 2025);
  assert.equal(cleanYear('2024', now), 2024);
  assert.equal(cleanYear(2027, now), null);
  assert.equal(cleanYear(1999, now), null);
  assert.equal(cleanYear(null, now), null);
});

test('matchPastQuestion: 어미나 문장부호만 다른 질문도 찾는다', () => {
  const past = [{ question: '우리 회사에 지원한 이유는 무엇인가요?' }, { question: '팀에서 갈등을 해결한 경험이 있나요?' }];
  assert.equal(matchPastQuestion('우리 회사에 지원한 이유는 무엇인가요', past), past[0]);
  assert.equal(matchPastQuestion('팀에서 갈등을 해결해 본 경험이 있나요?', past), past[1]);
  assert.equal(matchPastQuestion('가장 아쉬웠던 프로젝트를 말해 주세요', past), null);
});
