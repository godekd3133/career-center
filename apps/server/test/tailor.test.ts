import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTailor, tailorPrompt } from '../src/tailor.ts';
import type { TailorReview } from '@cc/core';

const text = '카페에서 2년 동안 일했습니다. 손님이 많은 시간에도 주문을 정확히 받았습니다.';
const cards = [{ title: '카페 아르바이트', detail: '한 일 신메뉴를 손님에게 설명하고 반응을 점장에게 전했다' }];

test('글에 없는 인용, 목록에 없는 카드, 지어낸 숫자는 걸러 낸다', () => {
  const raw: TailorReview = {
    targets: [
      { id: 't1', label: '고객 반응을 읽는 힘', kind: 'trait', status: 'shown', myQuote: '손님 마음을 읽었습니다', card: '없는 카드', angle: '아무 면' },
      { id: 't2', label: '정확하게 일하기', kind: 'duty', status: 'shown', myQuote: '주문을 정확히 받았습니다', card: '', angle: '' },
      { id: 't3', label: 'SNS 홍보 경험', kind: 'preferred', status: 'missing', myQuote: '', card: '카페 아르바이트', angle: '신메뉴를 설명한 부분' },
    ],
    edits: [
      { id: 'e1', target: 't1', original: '카페에서 2년 동안 일했습니다.', after: '', revised: '카페에서 2년 동안 손님 반응을 살폈습니다.', why: '', card: '' },
      { id: 'e2', target: 't3', original: '', after: '없는 앞 문장', revised: '신메뉴를 설명했습니다.', why: '', card: '' },
      { id: 'e3', target: 't3', original: '', after: '', revised: '팔로워를 300명 늘렸습니다.', why: '', card: '' },
      { id: 'e4', target: 't9', original: '카페에서 2년 동안 일했습니다.', after: '', revised: '가리킬 곳 없음', why: '', card: '' },
      { id: 'e5', target: 't3', original: '', after: '손님이 많은 시간에도 주문을 정확히 받았습니다.', revised: '신메뉴가 나오면 손님에게 먼저 설명했습니다.', why: '', card: '카페 아르바이트' },
    ],
  };
  const r = cleanTailor(raw, { text, cards });
  assert.deepEqual(r.targets.map((t) => [t.id, t.status, t.myQuote, t.card]), [
    ['t1', 'weak', '', ''],
    ['t2', 'shown', '주문을 정확히 받았습니다', ''],
    ['t3', 'missing', '', '카페 아르바이트'],
  ]);
  assert.equal(r.targets[0].angle, '');
  assert.deepEqual(r.edits.map((e) => e.id), ['e1', 'e5']);
});

test('이력서 줄 고치기 프롬프트: 표준 이력서를 넘기고 한 줄 모양을 지키라고 한다 (자소서 프롬프트는 그대로)', () => {
  const base = { company: '토스', role: 'PM', postingText: '', traits: '', question: '', limit: 0, unit: 'withSpaces' as const, text: '- 카페 아르바이트: 주문 응대', cards };
  const r = tailorPrompt({ ...base, doc: 'resume' });
  assert.match(r, /\[지원자의 표준 이력서\]\n- 카페 아르바이트: 주문 응대/);
  assert.match(r, /한 고침은 이력서 한 줄이에요/);
  assert.match(r, /회사 이름을 이력서 줄에 넣지 마세요/);
  assert.doesNotMatch(r, /자소서 글/);
  const l = tailorPrompt(base);
  assert.match(l, /\[지원자의 글\]/);
  assert.doesNotMatch(l, /표준 이력서/);
});
