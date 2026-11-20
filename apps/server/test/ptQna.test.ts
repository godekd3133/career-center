import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { InterviewTarget } from '@cc/core';
import { ptQnaPrompt } from '../src/prompts.ts';

const target: InterviewTarget = { company: '오리온', role: '영업관리', jobPostingText: '', extraNotes: '', interviewType: 'mixed', questionCount: 4, format: 'one' };

test('PT 질의응답: 숫자를 어떻게 셈했는지 묻는 질문을 꼭 넣게 한다', () => {
  const p = ptQnaPrompt({ target, topic: { title: '신제품 편의점 입점 전략', situation: '', materials: [], ask: '' }, transcript: '첫 달 매출 3억을 목표로 합니다', count: 4 });
  assert.match(p, /숫자를 따지는 질문을 꼭 하나/);
  assert.match(p, /손익분기점/);
  assert.match(p, /지어 넣지 마세요/);
});
