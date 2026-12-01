import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CompanyInsight, InterviewQuestion, InterviewTarget } from '@cc/core';
import { docAnchors } from '../src/docAnchor.ts';
import { countDocQuestions } from '../src/questionDocs.ts';
import { polishQuestions, questionsPrefix } from '../src/questionParts.ts';
import { questionsPrompt } from '../src/prompts.ts';

/** 질문 만들기 빠르게: 앞머리 캐시와 뒤 호출 동시에 (questionParts.ts) */

const digest = [
  '경험 - 경영학회 로컬 베이커리 인스타그램 캠페인 (경영학회 MARK, 2025.03 - 2025.06): 상황 동네 베이커리 "온기제과"의 인스타그램을 맡았어요. / 결과 6주 만에 팔로워가 1,200명에서 3,400명으로 늘고, 릴스에 걸어 둔 쿠폰이 87번 쓰였어요.',
  '경험 - 뷰티 스타트업 SNS 운영 인턴 (스킨케어 스타트업, 2025.07 - 2025.12): 상황 팔로워 8천 명 계정을 맡았어요. / 결과 카드뉴스 저장 수가 예전 게시물보다 2배쯤 늘었어요.',
].join('\n');
const insight = { talentTraits: [], roleExpectations: [], pastQuestions: [], businessFacts: [], sources: [] } as unknown as CompanyInsight;
const target = { company: 'CJ제일제당', role: '마케팅', interviewType: 'mixed', questionCount: 5, jobPostingText: '브랜드 매니저를 뽑아요' } as unknown as InterviewTarget;
const q = (id: string, text: string, extra: Partial<InterviewQuestion> = {}): InterviewQuestion => ({ id, text, category: 'experience', intent: '확인', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null, ...extra });

const anchors = docAnchors(digest, '');
const base = [
  q('q1', '먼저 자기소개 부탁드려요.', { category: 'intro' }),
  // 최근에 물은 질문과 겹친다
  q('q2', '인스타그램 팔로워를 늘릴 때 본인이 직접 맡은 일은 무엇이었어요?'),
  // 말투가 딱딱하다
  q('q3', '팀에서 데이터를 모아 문제를 해결한 경험이 있습니까?'),
  q('q4', '일할 때 가장 중요하게 여기는 건 뭐예요?', { category: 'culture' }),
  q('q5', '마지막으로, 우리 회사에 지원하신 이유를 말씀해 주세요.', { category: 'motivation' }),
];
const avoid = ['인스타그램 팔로워를 늘릴 때 직접 맡은 일은 무엇이었나요?'];

test('질문 앞머리: 회사, 공고, 조사 결과, 서류가 앞머리에 있고 본문에는 다시 넣지 않는다', () => {
  const prefix = questionsPrefix(target, insight, digest);
  assert.match(prefix, /회사: CJ제일제당/);
  assert.match(prefix, /<posting>/);
  assert.match(prefix, /온기제과/);
  const shared = questionsPrompt(target, insight, digest, 5, [], [], [], { shared: true });
  assert.doesNotMatch(shared, /온기제과|<posting>|"talentTraits"/);
  assert.match(shared, /\[이 면접의 배경\]/);
  // 따로 주지 않으면 예전과 같은 한 덩어리 프롬프트
  assert.match(questionsPrompt(target, insight, digest, 5), /온기제과/);
  // 같은 입력이면 앞머리가 글자 하나 다르지 않다 (캐시 열쇠)
  assert.equal(questionsPrefix(target, insight, digest), prefix);
});

test('뒤 호출: 겹친 질문 바꾸기, 말투 다시 쓰기, 서류 질문 요청을 기다리지 않고 한꺼번에 보낸다', async () => {
  let running = 0;
  let most = 0;
  const calls: string[] = [];
  const slow = async <T,>(kind: string, out: T): Promise<T> => {
    calls.push(kind);
    running++;
    most = Math.max(most, running);
    await new Promise((r) => setTimeout(r, 40));
    running--;
    return out;
  };
  const ask = (prompt: string) =>
    /겹쳐요/.test(prompt)
      ? slow('repeat', { questions: [q('r1', '릴스 올리는 시간을 바꾸자고 팀을 어떻게 설득하셨어요?')] })
      : slow('docs', { questions: [q('d1', '카드뉴스 저장 수가 2배쯤 늘었다고 쓰셨는데, 무엇과 견준 2배였어요?')] });
  const rewrite = (prompt: string) => {
    assert.doesNotMatch(prompt, /인스타그램 팔로워/, '바꿀 겹친 질문은 다시 쓰지 않는다');
    return slow('talk', { items: [{ id: 'q3', text: '데이터를 모아 문제를 풀어 본 적 있으세요?' }] });
  };
  const out = await polishQuestions(base, { avoid, target, anchors, min: 2, source: digest, ask, rewrite });
  assert.deepEqual(calls.sort(), ['docs', 'repeat', 'talk']);
  assert.equal(most, 3, '세 호출이 함께 돈다');
  // 품질 검사는 그대로: 겹친 질문은 바뀌고, 말투는 고쳐지고, 서류 질문이 두 개
  assert.ok(!out.some((x) => /인스타그램 팔로워/.test(x.text)));
  assert.ok(out.some((x) => x.text === '데이터를 모아 문제를 풀어 본 적 있으세요?' || /2배였어요/.test(x.text)));
  assert.ok(countDocQuestions(out) >= 2);
  assert.equal(out[0].category, 'intro');
  assert.equal(out.at(-1)!.text, base[4].text);
  assert.equal(out.map((x) => x.id).join(','), 'q1,q2,q3,q4,q5');
});

test('뒤 호출: 고칠 것이 없으면 AI를 부르지 않는다', async () => {
  const clean = [base[0], q('q2', '카드뉴스 저장 수가 2배쯤 늘었다고 하셨는데, 어떻게 재셨어요?'), base[3], base[4]];
  let called = 0;
  const never = async () => {
    called++;
    return { questions: [], items: [] };
  };
  const out = await polishQuestions(clean, { avoid: [], target, anchors, min: 1, source: digest, ask: never, rewrite: never });
  assert.equal(called, 0);
  assert.deepEqual(out.map((x) => x.text), clean.map((x) => x.text));
});

test('뒤 호출: 바꾼 새 질문이 말투 검사에 걸리면 그것만 한 번 더 다시 쓴다', async () => {
  const rewrites: string[] = [];
  const out = await polishQuestions([base[0], base[1], base[3], base[4]], {
    avoid,
    target,
    anchors,
    min: 0,
    source: digest,
    ask: async () => ({ questions: [q('r1', '릴스 시간을 바꾸자고 팀을 어떻게 설득하셨습니까?')] }),
    rewrite: async (prompt) => (rewrites.push(prompt), { items: [{ id: 'q2', text: '릴스 시간을 바꾸자고 팀을 어떻게 설득하셨어요?' }] }),
  });
  assert.equal(rewrites.length, 1);
  assert.equal(out[1].text, '릴스 시간을 바꾸자고 팀을 어떻게 설득하셨어요?');
});
