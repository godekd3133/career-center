import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCompanySummary, cleanRecentNews, newsWhen, type CompanyInsight, type InterviewQuestion } from '@cc/core';
import { cleanInsight } from '../src/postprocess.ts';
import { applyQuestionRewrite, firstAsk, fixQuestionTalk, questionIssues } from '../src/questionStyle.ts';
import { researchFactsOf, withFactSources } from '../src/researchFacts.ts';
import { researchPrompt } from '../src/prompts.ts';
import type { CompanyInfo } from '../src/company/index.ts';

test('회사 요약: 채용 이야기만 하는 빈 문장은 빼고 사업 이야기는 남긴다', () => {
  assert.equal(cleanCompanySummary('토끼코스메틱은 브랜드 마케팅 직무 채용을 진행하는 회사입니다.'), '');
  assert.equal(cleanCompanySummary('현재 신입 사원을 모집하고 있습니다. 비건 스킨케어 브랜드 토끼크림을 팔아요.'), '비건 스킨케어 브랜드 토끼크림을 팔아요.');
  // 채용 플랫폼처럼 "채용"이 사업인 회사는 남긴다
  assert.equal(cleanCompanySummary('채용 플랫폼 원티드를 운영하는 회사예요.'), '채용 플랫폼 원티드를 운영하는 회사예요.');
});

test('최근 소식: 주소가 있는 것만, 오래된 것과 웹 검색 없는 조사는 뺀다', () => {
  const now = new Date('2026-10-20');
  const news = [
    { title: '당근세럼 숏폼 캠페인을 밀고 있어요', when: '2026-09', url: 'https://example.com/a' },
    { title: '주소 없는 소식', when: '2026-08', url: null },
    { title: '아주 옛날 소식', when: '2021-01', url: 'https://example.com/b' },
    { title: '당근세럼 숏폼 캠페인을 밀고 있어요', when: '2026-09', url: 'https://example.com/c' },
    { title: '미국 아마존에 입점했어요', when: null, url: 'https://example.com/d' },
    { title: '세 번째 소식', when: '2026-07', url: 'https://example.com/e' },
  ];
  assert.deepEqual(
    cleanRecentNews(news, { now }).map((n) => n.title),
    ['당근세럼 숏폼 캠페인을 밀고 있어요', '미국 아마존에 입점했어요'],
  );
  assert.deepEqual(cleanRecentNews(news, { web: false, now }), []);
  assert.deepEqual(cleanRecentNews(undefined), []);
  assert.equal(newsWhen('2026-09'), '2026년 9월');
  assert.equal(newsWhen('2026'), '2026년');
  assert.equal(newsWhen(null), '');
});

const insight = (over: Partial<CompanyInsight> = {}): CompanyInsight => ({
  companySummary: '토끼크림을 파는 화장품 회사예요.',
  talentTraits: [],
  roleExpectations: [],
  pastQuestions: [],
  sources: [],
  caveats: '',
  ...over,
});

test('cleanInsight: 웹 검색 없이 조사했으면 최근 소식을 비운다', () => {
  const i = insight({ recentNews: [{ title: '신제품을 냈어요', when: '2026-09', url: 'https://example.com' }] });
  assert.equal(cleanInsight(i, { web: false }).recentNews?.length, 0);
  assert.equal(cleanInsight(i, { web: true }).recentNews?.length, 1);
  // 예전에 저장한 조사(최근 소식 칸 없음)도 받는다
  assert.deepEqual(cleanInsight(insight(), { web: true }).recentNews, []);
});

const info: CompanyInfo = {
  name: '토끼코스메틱',
  employees: 120,
  asOf: '2026-08',
  hires12: null,
  leaves12: null,
  months: [],
  industry: '화장품 제조업',
  address: null,
  ceo: null,
  founded: '2015-03-01',
  homepage: 'https://tokki.example.com',
  listed: null,
  finance: [],
  business: null,
  revenueText: null,
  sources: ['nps', 'dart'],
};

test('회사 정보: 업종과 규모를 조사 프롬프트에 넣고 출처를 남긴다', () => {
  const facts = researchFactsOf(info);
  assert.match(facts.text, /업종: 화장품 제조업/);
  assert.match(facts.text, /120명/);
  assert.match(facts.text, /홈페이지: https:\/\/tokki\.example\.com/);
  assert.deepEqual(facts.sources.map((s) => s.title), ['국민연금 사업장 가입 정보', '금융감독원 전자공시', '토끼코스메틱 홈페이지']);
  const target = { company: '토끼코스메틱', role: '브랜드 마케팅', jobPostingText: '', extraNotes: '', interviewType: 'mixed' as const, questionCount: 5 };
  assert.match(researchPrompt(target, '', true, facts.text), /공개 자료로 확인한 회사 정보[\s\S]*화장품 제조업/);
  assert.doesNotMatch(researchPrompt(target, '', true), /공개 자료로 확인한 회사 정보/);
  assert.match(researchPrompt(target, '', true), /recentNews에는 웹 검색으로/);
  assert.match(researchPrompt(target, '', false), /recentNews는 빈 배열/);
  // 조사에서 찾은 홈페이지와 같은 주소는 한 번만
  const merged = withFactSources([{ title: '토끼코스메틱 공식 사이트', url: 'https://tokki.example.com/' }], facts);
  assert.equal(merged.filter((s) => s.url?.startsWith('https://tokki')).length, 1);
  assert.deepEqual(withFactSources([], null), []);
});

const LONG = '설문이나 리뷰, 판매 자료를 직접 모아서 정리하고, 그래서 무엇을 해야 한다는 결론까지 끌어낸 경험이 있습니까?';

test('질문 말투: 길거나, 두 가지를 묻거나, 딱딱한 질문을 고른다', () => {
  assert.deepEqual(questionIssues(LONG), ['long', 'stiff']);
  assert.deepEqual(questionIssues('자료를 직접 모아서 결론까지 내 본 경험이 있으세요?'), []);
  assert.deepEqual(questionIssues('팀에서 갈등이 있었나요? 그때 어떻게 하셨어요?'), ['twoAsks']);
  assert.deepEqual(questionIssues('가장 힘들었던 프로젝트가 뭐였나요, 그리고 무엇을 배우셨어요?'), ['twoAsks']);
  assert.deepEqual(questionIssues('1분 자기소개 부탁드려요.'), []);
});

const q = (id: string, text: string): InterviewQuestion => ({ id, text, category: 'experience', intent: '자료로 결론 내는 힘', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null });

test('질문 말투: 다시 쓴 질문을 반영하고, 실패하면 첫 물음만 남긴다', () => {
  const qs = [q('q1', LONG), q('q2', '팀에서 갈등이 있었던 적 있으세요? 그때 어떻게 푸셨어요?'), q('q3', '왜 우리 회사인가요?')];
  const targets = new Set(['q1', 'q2']);
  const done = applyQuestionRewrite(qs, { items: [{ id: 'q1', text: '자료를 직접 모아서 결론까지 내 본 경험이 있으세요?' }] }, targets);
  assert.equal(done[0].text, '자료를 직접 모아서 결론까지 내 본 경험이 있으세요?');
  assert.equal(done[1].text, '팀에서 갈등이 있었던 적 있으세요?');
  assert.equal(done[2].text, '왜 우리 회사인가요?');
  // 다시 쓴 것도 두 가지를 물으면 받지 않는다
  const bad = applyQuestionRewrite(qs, { items: [{ id: 'q2', text: '갈등이 있었나요? 어떻게 푸셨어요?' }] }, new Set(['q2']));
  assert.equal(bad[1].text, '팀에서 갈등이 있었던 적 있으세요?');
  assert.equal(firstAsk('왜요? 그건요?'), '왜요? 그건요?');
});

test('질문 말투: 고칠 것이 없으면 AI를 부르지 않고, PT 발표 주제는 길어도 둔다', async () => {
  let calls = 0;
  const rewrite = async () => {
    calls++;
    return { items: [] };
  };
  const ok = [q('q1', '자료를 직접 모아서 결론까지 내 본 경험이 있으세요?')];
  assert.deepEqual(await fixQuestionTalk(ok, rewrite, { company: 'A', role: 'B' }), ok);
  const pt = [q('q1', LONG)];
  assert.deepEqual(await fixQuestionTalk(pt, rewrite, { company: 'A', role: 'B', format: 'pt' }), pt);
  assert.equal(calls, 0);
  // 다시 쓰기가 실패해도 질문은 돌려준다
  const failed = await fixQuestionTalk([q('q1', LONG)], async () => Promise.reject(new Error('busy')), { company: 'A', role: 'B' });
  assert.equal(failed[0].text, LONG);
});
