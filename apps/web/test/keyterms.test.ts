import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerKeyterms, KEYTERM_MAX } from '../src/lib/keyterms.ts';

test('answerKeyterms: 회사, 직무, 기술, 경험 이름을 겹치지 않게 30개까지', () => {
  const profile = {
    skills: ['React', 'react', 'TypeScript', '아주 길게 적은 기술 설명은 받아쓰기 힌트로 쓰기에 너무 길어서 빼야 하는 문장입니다'],
    experiences: [{ org: '배민', title: '주문 화면 개편' }, { org: '배민', title: '' }],
  } as never;
  const out = answerKeyterms({ company: '토스', role: '프론트엔드 개발자' }, profile);
  assert.deepEqual(out, ['토스', '프론트엔드 개발자', 'React', 'TypeScript', '배민', '주문 화면 개편']);
  const many = answerKeyterms({ company: 'A', role: 'B' }, { skills: Array.from({ length: 50 }, (_, i) => `s${i}`), experiences: [] } as never);
  assert.equal(many.length, KEYTERM_MAX);
});
