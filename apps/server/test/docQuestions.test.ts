import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { InterviewQuestion, InterviewTarget } from '@cc/core';
import { citedDoc, docAnchors, docLines, docPhrase, relatedDocLines } from '../src/docAnchor.ts';
import { acceptDocQuestion, asksMismatch, countDocQuestions, docMinimum, ensureDocQuestions, ensureMismatchQuestion, questionSlots, replaceableSlots, markDocQuotes } from '../src/questionDocs.ts';
import { cleanFollowUp, contentFollowUp, isEmptyFollowUp, numberPhrase } from '../src/followUp.ts';
import { questionsPrompt, followUpPrompt } from '../src/prompts.ts';

// AI 점검(2026-11-07)의 김지원 서류를 줄여 옮겼다 (digestProfile + withCoverLetter 모양)
const digest = [
  '이름: 김지원',
  '희망 직무: 브랜드 마케팅',
  '경험 - 경영학회 로컬 베이커리 인스타그램 캠페인 (경영학회 MARK, 2025.03 - 2025.06): 상황 학회 실전 프로젝트로 동네 베이커리 "온기제과"의 인스타그램을 맡았어요. / 행동 영수증 시간대를 보고 주 고객이 근처 직장인이라는 걸 확인했어요. / 결과 6주 만에 팔로워가 1,200명에서 3,400명으로 늘고, 릴스에 걸어 둔 쿠폰이 87번 쓰였어요.',
  '경험 - 뷰티 스타트업 SNS 운영 인턴 (스킨케어 스타트업 (체험형 인턴), 2025.07 - 2025.12): 상황 팔로워 8천 명 계정을 맡았어요. / 행동 피부 고민별 "한 줄 루틴" 카드뉴스 시리즈를 만들었어요. / 결과 카드뉴스 저장 수가 예전 게시물보다 2배쯤 늘었어요.',
  '경험 - 밴드 동아리 회장 (교내 밴드 동아리 소리모아, 2024.03 - 2024.12): 상황 선배들이 졸업하면서 부원이 9명까지 줄었어요. / 행동 처음 악기를 잡는 사람도 들어올 수 있게 입문반을 만들었어요. / 결과 분위기가 많이 좋아졌어요.',
  'CJ제일제당에 낼 자기소개서:',
  '비비고 만두가 해외 마트 냉동 칸에 놓인 사진을 보고 느꼈습니다. 저는 학회에서 동네 빵집 인스타그램을 맡아 영수증 시간대를 보고 올리는 시간을 바꿨고, 6주 만에 팔로워를 1,200명에서 3,400명으로 늘렸습니다.',
].join('\n');
const context = 'CJ제일제당 마케팅 (브랜드 매니저) 식품 브랜드의 시장과 소비자 조사. 비비고를 해외에 더 알리려면 무엇을 하겠어요? 정직 열정 창의 존중';
const anchors = docAnchors(digest, context);

const target = { company: 'CJ제일제당', role: '마케팅', interviewType: 'mixed', questionCount: 5, format: 'standard' } as unknown as InterviewTarget;
const q = (id: string, text: string, extra: Partial<InterviewQuestion> = {}): InterviewQuestion => ({ id, text, category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null, ...extra });

// 점검 때 실제로 나온 질문 5개 (서류를 짚은 질문 1개)
const audited = [
  q('q1', '먼저 자기소개 부탁드려요. 팀에서 주로 맡는 역할도 함께 말씀해 주세요.', { category: 'intro' }),
  q('q2', '요즘 인상 깊었던 식품 광고 하나와 그 이유를 말씀해 주시겠어요?', { category: 'past', fromPastQuestion: true }),
  q('q3', '비비고를 해외 고객에게 더 알리려면 무엇부터 하시겠어요?', { category: 'past', fromPastQuestion: true }),
  q('q4', '팀에서 데이터를 모아 문제를 찾아 해결한 경험이 있으세요?'),
  q('q5', '마지막으로, 우리 회사에 지원하신 이유를 말씀해 주세요.', { category: 'motivation' }),
];

test('서류 문장 나누기: 경험 줄(곳 이름에 괄호가 또 있어도)과 자소서를 나누고 머리 줄은 뺀다', () => {
  const lines = docLines(digest);
  assert.ok(lines.some((l) => l.from === 'resume' && l.title === '뷰티 스타트업 SNS 운영 인턴' && /2배쯤/.test(l.text)));
  assert.ok(lines.some((l) => l.from === 'letter' && /1,200명에서 3,400명으로 늘렸습니다/.test(l.text)));
  assert.ok(!lines.some((l) => /이름|희망 직무/.test(l.text)));
  assert.deepEqual(docLines(''), []);
});

test('서류를 짚는 질문 세기: 서류의 숫자나 고유한 말을 인용하면 세고, 누구에게나 할 질문과 회사 이야기는 세지 않는다', () => {
  assert.ok(citedDoc('인턴에서 저장 수가 2배쯤 늘었다고 하셨는데, 그 숫자는 어떻게 확인하신 거예요?', anchors));
  assert.ok(citedDoc('온기제과 인스타 프로젝트에서 팔로워가 늘어난 게 본인 덕분인지 어떻게 아셨어요?', anchors));
  assert.ok(citedDoc('쿠폰이 87번 쓰였다고 하셨는데, 무엇과 견준 숫자예요?', anchors));
  for (const x of audited) assert.equal(citedDoc(x.text, anchors), null, x.text);
  // 회사 조사와 공고에도 있는 말(비비고)은 서류를 짚은 것으로 보지 않는다
  assert.equal(citedDoc('비비고 만두를 해외에 알린다면 무엇부터 하시겠어요?', anchors), null);
  assert.equal(countDocQuestions(markDocQuotes(audited, anchors)), 0);
});

test('칸 나누기: 3개부터 자기소개와 마무리는 고정, 4개부터 인성 1칸, 2개 이하는 내용 질문만', () => {
  const ctx = { hasDocs: true, pastCount: 2, hasGaps: true, hasWeak: true };
  // N=5: 자기소개, 서류 2, 인성, 마무리. 넘치는 기출은 접는다
  assert.deepEqual(questionSlots(5, ctx), { intro: 1, docs: 2, past: 0, gap: 0, weak: 0, closing: 1, culture: 1, mismatch: 0, free: 0 });
  assert.deepEqual(questionSlots(6, ctx), { intro: 1, docs: 2, past: 1, gap: 0, weak: 0, closing: 1, culture: 1, mismatch: 0, free: 0 });
  const three = questionSlots(3, ctx);
  assert.deepEqual([three.intro, three.closing, three.docs, three.culture], [1, 1, 1, 0]);
  const four = questionSlots(4, ctx);
  assert.deepEqual([four.intro, four.closing, four.docs, four.culture], [1, 1, 1, 1]);
  const two = questionSlots(2, ctx);
  assert.equal(two.intro + two.closing + two.culture, 0);
  assert.equal(two.docs + two.free + two.past, 2);
  assert.equal(questionSlots(1, ctx).docs, 1);
  for (let n = 1; n <= 12; n++) assert.equal(Object.values(questionSlots(n, ctx)).reduce((a, b) => a + b, 0), n, `N=${n}`);
  // 서류가 없어도 4개면 인성 칸
  assert.equal(questionSlots(4, { ...ctx, hasDocs: false }).culture, 1);
  const ten = questionSlots(10, ctx);
  assert.equal(Object.values(ten).reduce((a, b) => a + b, 0), 10);
  assert.ok(ten.docs >= 3);
  // 서류가 없거나 PT, 임원면접이면 서류 칸이 없다
  assert.equal(questionSlots(5, { ...ctx, hasDocs: false }).docs, 0);
  assert.equal(docMinimum(5, true, 'pt'), 0);
  assert.equal(docMinimum(5, true, 'exec'), 0);
});

test('질문 프롬프트: 서류 질문 칸이 들어가고 예전 고정 칸(기출 2개 이상, 빈 요건 두세 곳)은 빠진다', () => {
  const insight = { pastQuestions: [{ question: 'a', source: '사용자 입력' }, { question: 'b', source: '사용자 입력' }], talentTraits: [], businessFacts: [] } as never;
  const p = questionsPrompt(target, insight, digest, 6, ['결과를 말하지 않음'], ['소비자 데이터 경험']);
  assert.match(p, /내 서류를 짚는 질문 2개 이상/);
  assert.match(p, /기출 1개/);
  assert.match(p, /인성 1개 \(category=culture\)/);
  assert.doesNotMatch(p, /최소 2개는 그것을 바탕으로/);
  assert.doesNotMatch(p, /두세 곳은 꼭/);
  // PT는 형식 규칙을 따른다
  assert.doesNotMatch(questionsPrompt({ ...target, format: 'pt' } as InterviewTarget, insight, digest, 5), /내 서류를 짚는 질문/);
});

test('바꿀 자리: 자기소개, 마무리, 첫 기출은 지키고 일반 질문, 두 번째 기출 순서로 고른다', () => {
  const slots = replaceableSlots(markDocQuotes(audited, anchors));
  assert.deepEqual(slots, [3, 2]);
});

test('서류 질문 채우기: 모자라면 AI에게 한 번 더 묻고 받을 만한 것만 넣는다', async () => {
  let prompt = '';
  const ask = async (p: string) => {
    prompt = p;
    return {
      questions: [
        q('d1', '카드뉴스 저장 수가 2배쯤 늘었다고 쓰셨는데, 무엇과 견준 2배였어요?'),
        // 서류에 없는 숫자를 지어냈다
        q('d2', '부원이 9명에서 40명이 됐다고 하셨는데, 어떻게 모으셨어요?'),
      ],
    };
  };
  const out = await ensureDocQuestions(audited, { anchors, min: 2, source: `${digest}\n${context}`, target, ask });
  assert.match(prompt, /D1\./);
  assert.equal(countDocQuestions(out), 2);
  assert.equal(out[0].category, 'intro');
  assert.equal(out[1].text, audited[1].text);
  assert.equal(out[4].text, audited[4].text);
  assert.ok(out.some((x) => /2배였어요/.test(x.text) && /2배쯤/.test(x.docQuote ?? '')));
  // 지어낸 숫자 질문은 받지 않고, 남은 자리는 서류 문장으로 만든 질문
  assert.ok(!out.some((x) => /40명/.test(x.text)));
  assert.equal(out.map((x) => x.id).join(','), 'q1,q2,q3,q4,q5');
});

test('서류 질문 채우기: AI가 실패하면 서류 문장으로 질문을 만든다 (서류의 말만 옮긴다)', async () => {
  const out = await ensureDocQuestions(audited, { anchors, min: 2, source: digest, target, ask: async () => Promise.reject(new Error('timeout')) });
  assert.equal(countDocQuestions(out), 2);
  const made = out.filter((x) => x.docQuote);
  for (const m of made) {
    assert.match(m.text, /^(자소서|이력서)에 '.+'(고|라고|이라고) 쓰셨는데, /);
    const quoted = /'(.+)'/.exec(m.text)![1];
    // 인용한 숫자는 모두 서류에 있다
    for (const n of quoted.match(/\d[\d,]*/g) ?? []) assert.ok(digest.includes(n), n);
  }
  // 이미 충분하면 AI를 부르지 않는다
  let called = false;
  const enough = [audited[0], q('x', '온기제과 쿠폰이 87번 쓰였다고 하셨는데, 어떻게 세셨어요?'), q('y', '카드뉴스 저장 수가 2배쯤 늘었다는 건 어떻게 아셨어요?')];
  await ensureDocQuestions(enough, { anchors, min: 2, source: digest, target, ask: async () => ((called = true), { questions: [] }) });
  assert.equal(called, false);
});

test('AI 서류 질문 받기: 두 가지를 묻거나 금지어가 있거나 서류를 안 짚으면 받지 않는다', () => {
  assert.equal(acceptDocQuestion(q('a', '온기제과에서 쿠폰 87번은 어떻게 세셨어요? 그리고 팔로워는요?'), anchors, digest), null);
  assert.equal(acceptDocQuestion(q('a', '온기제과에서 쿠폰 87번이 성과라고 본 근거는 뭐예요?'), anchors, digest), null);
  assert.equal(acceptDocQuestion(q('a', '데이터로 문제를 해결한 경험이 있으세요?'), anchors, digest), null);
  assert.ok(acceptDocQuestion(q('a', '온기제과에서 쿠폰이 87번 쓰였다고 하셨는데, 어떻게 세셨어요?'), anchors, digest));
});

test('서류 구절 뽑기: 숫자가 든 마디를 "~다"로 맞춰 짧게', () => {
  assert.equal(docPhrase('저는 학회에서 동네 빵집 인스타그램을 맡아 영수증 시간대를 보고 올리는 시간을 바꿨고, 6주 만에 팔로워를 1,200명에서 3,400명으로 늘렸습니다.'), '팔로워를 1,200명에서 3,400명으로 늘렸다');
  assert.equal(docPhrase('카드뉴스 저장 수가 예전 게시물보다 2배쯤 늘었어요.'), '카드뉴스 저장 수가 예전 게시물보다 2배쯤 늘었다');
});

// ───────── 꼬리질문 ─────────

const e2 = { q: '자소서에 영수증 시간대를 보고 올리는 시간을 바꿨다고 했는데, 팀 4명 중 본인이 직접 한 일은 무엇인가요?', a: '음 영수증 시간대는 팀이 같이 봤고요. 어 저는 콘텐츠 쪽을 주로 했습니다. 음 다 같이 회의해서 열한 시로 바꾸자고 정했고, 그래서 팔로워가 많이 늘었던 것 같습니다.' };
const e1a = '영수증 3주치를 시간대별로 엑셀에 정리한 건 제가 했습니다. 그 6주 동안 팔로워가 1,200명에서 3,400명이 됐고 쿠폰이 87번 쓰였습니다.';
const related = relatedDocLines(`${e2.q}\n${e2.a}`, anchors);
const docs = { lines: anchors.lines, related, question: e2.q };

test('내용 없는 되물음 찾기: 뻔한 말이거나, 답도 서류도 인용하지 않으면 되물음이다', () => {
  assert.ok(isEmptyFollowUp({ followUpQuestion: '좀 더 구체적으로 말씀해 주시겠어요?', quote: null, probe: null }, e2.a));
  assert.ok(isEmptyFollowUp({ followUpQuestion: '구체적인 예를 들어 주실 수 있나요?', quote: null, probe: null }, e2.a));
  assert.ok(isEmptyFollowUp({ followUpQuestion: '그때 어떤 점이 가장 어려웠어요?', quote: null, probe: 'example' }, e2.a));
  assert.ok(!isEmptyFollowUp({ followUpQuestion: "아까 '콘텐츠 쪽을 주로 했습니다'라고 하셨는데, 직접 만든 게 뭐예요?", quote: '콘텐츠 쪽을 주로 했습니다', probe: 'myPart' }, e2.a));
  const docText = anchors.lines.map((l) => l.text).join('\n');
  assert.ok(!isEmptyFollowUp({ followUpQuestion: "자소서엔 '팔로워를 1,200명에서 3,400명으로 늘렸습니다'라고 쓰셨는데, 그중 내 몫은요?", quote: null, probe: 'myPart' }, e2.a, docText));
  assert.ok(!isEmptyFollowUp({ followUpQuestion: null, quote: null, probe: null }, e2.a));
});

test('꼬리질문: 내용 없는 되물음은 답에 숫자가 없으면 자소서 문장으로 잇는다', () => {
  const out = cleanFollowUp({ followUpQuestion: '좀 더 구체적으로 말씀해 주시겠어요?', quote: null, probe: null }, e2.a, [], 'ko', docs);
  assert.equal(out.followUpQuestion, "자소서엔 '팔로워를 1,200명에서 3,400명으로 늘렸다'고 쓰셨는데, 그 숫자는 어떻게 확인하셨어요?");
  assert.equal(out.quote, null);
  assert.equal(out.docQuote, '팔로워를 1,200명에서 3,400명으로 늘렸다');
});

test('꼬리질문: 답에 숫자가 있으면 그 숫자를 어떻게 쟀는지 묻는다', () => {
  assert.equal(numberPhrase(e1a), '쿠폰이 87번 쓰였습니다');
  const out = cleanFollowUp({ followUpQuestion: '다른 경험도 말씀해 주시겠어요?', quote: null, probe: null }, e1a, [], 'ko', docs);
  assert.equal(out.followUpQuestion, "아까 '쿠폰이 87번 쓰였습니다'라고 하셨는데, 그 숫자는 어떻게 재셨어요?");
  assert.equal(out.quote, '쿠폰이 87번 쓰였습니다');
  assert.equal(out.probe, 'result');
  // 서류도 숫자도 없으면 예전처럼 장면 하나를 묻는다
  assert.equal(contentFollowUp('그냥 열심히 하는 편입니다.', []), null);
});

test('꼬리질문: 서류 구절은 서류에 있을 때만 남기고, 어느 서류인지 맞춘다', () => {
  // 이력서(경험 카드) 문장인데 "자소서엔"이라고 했다
  const fix = cleanFollowUp({ followUpQuestion: "자소서엔 '카드뉴스 저장 수가 예전 게시물보다 2배쯤 늘었어요'라고 쓰셨는데, 무엇과 견준 2배예요?", quote: null, probe: 'result', docQuote: '카드뉴스 저장 수가 예전 게시물보다 2배쯤 늘었어요' }, e2.a, [], 'ko', docs);
  assert.match(fix.followUpQuestion!, /^이력서엔/);
  assert.equal(fix.docQuote, '카드뉴스 저장 수가 예전 게시물보다 2배쯤 늘었어요');
  // 서류에 없는 구절을 지어 인용했다
  const fake = cleanFollowUp({ followUpQuestion: "자소서엔 '매출을 두 배로 올렸다'고 쓰셨는데, 어떻게 하셨어요?", quote: null, probe: 'didIt', docQuote: '매출을 두 배로 올렸다' }, e2.a, [], 'ko', docs);
  assert.doesNotMatch(fake.followUpQuestion!, /매출/);
  assert.match(fake.followUpQuestion!, /1,200명에서 3,400명/);
  // quote 칸에 서류 구절을 넣어도 서류 인용으로 받는다
  const asQuote = cleanFollowUp({ followUpQuestion: "자소서엔 '1,200명에서 3,400명으로 늘렸습니다'라고 쓰셨는데, 그중 직접 하신 몫은요?", quote: '1,200명에서 3,400명으로 늘렸습니다', probe: 'myPart' }, e2.a, [], 'ko', docs);
  assert.equal(asQuote.quote, null);
  assert.equal(asQuote.docQuote, '1,200명에서 3,400명으로 늘렸습니다');
  assert.match(asQuote.followUpQuestion!, /그중 직접 하신 몫은요/);
});

test('꼬리질문: 답과 서류에 없는 숫자를 지어낸 질문은 버리고 다시 묻는다', () => {
  const out = cleanFollowUp({ followUpQuestion: "아까 '콘텐츠 쪽을 주로 했습니다'라고 하셨는데, 팔로워 5,000명은 어떻게 모으셨어요?", quote: '콘텐츠 쪽을 주로 했습니다', probe: 'result' }, e2.a, [], 'ko', docs);
  assert.doesNotMatch(out.followUpQuestion!, /5,000/);
  assert.equal(out.quote, '콘텐츠 쪽을 주로 했습니다');
  // 면접 질문에 있던 숫자(팀 4명)는 지어낸 숫자가 아니다
  const ok = cleanFollowUp({ followUpQuestion: "아까 '콘텐츠 쪽을 주로 했습니다'라고 하셨는데, 4명 중 콘텐츠는 몇 명이 맡았어요?", quote: '콘텐츠 쪽을 주로 했습니다', probe: 'myPart' }, e2.a, [], 'ko', docs);
  assert.match(ok.followUpQuestion!, /4명 중/);
});

test('꼬리질문: 이미 짚은 서류 구절은 다시 묻지 않는다', () => {
  const out = cleanFollowUp({ followUpQuestion: "자소서엔 '1,200명에서 3,400명으로 늘렸습니다'라고 쓰셨는데, 몫은요?", quote: null, probe: 'myPart', docQuote: '1,200명에서 3,400명으로 늘렸습니다' }, e2.a, ['1,200명에서 3,400명으로'], 'ko', docs);
  assert.equal(out.followUpQuestion, null);
});

test('꼬리질문: quote, docQuote 칸에 넣었지만 질문 글에 없는 구절은 표시하지 않는다 (실제 응답, 2026-11-08 점검)', () => {
  // 질문은 서류를 짚었는데 quote 칸에는 질문에 없는 답 구절이 왔다
  const a = cleanFollowUp(
    { followUpQuestion: "이력서엔 '점심 직전 11시에 릴스를 올리는 일정으로 바꾸고'라고 쓰셨는데, 그 릴스 만드는 건 실제로 직접 하셨어요?", quote: '콘텐츠 쪽을 주로 했습니다', probe: 'didIt', docQuote: '점심 직전 11시에 "오늘 갓 구운 빵" 릴스를 올리는 일정으로 바꾸고' },
    e2.a,
    [],
    'ko',
    docs,
  );
  assert.equal(a.quote, null);
  assert.ok(a.docQuote);
  // docQuote 칸만 있고 질문은 답을 짚었다
  const b = cleanFollowUp({ followUpQuestion: "아까 '콘텐츠 쪽을 주로 했다'고 하셨는데, 그 콘텐츠에서 직접 뭘 만드셨어요?", quote: '저는 콘텐츠 쪽을 주로 했습니다', probe: 'myPart', docQuote: '점심 직전 11시에' }, e2.a, [], 'ko', docs);
  assert.equal(b.quote, '저는 콘텐츠 쪽을 주로 했습니다');
  assert.equal(b.docQuote, undefined);
  // 답도 서류도 짚지 않은 질문(quote 칸만 채움)은 서류 문장으로 바꾼다
  const c = cleanFollowUp(
    { followUpQuestion: '그럼 기억나는 장면 하나만 말씀해 주세요. 팀에서 직접 손으로 하신 일이 뭐였어요?', quote: '뭐든 열심히 하는 사람', probe: 'example' },
    '음 그건 잘 기억이 안 나는데요. 어 그래도 저는 뭐든 열심히 하는 사람이라서 입사하면 열심히 하겠습니다.',
    [],
    'ko',
    docs,
  );
  assert.match(c.followUpQuestion!, /^자소서엔 '팔로워를 1,200명에서 3,400명으로 늘렸다'고 쓰셨는데/);
});

test('꼬리질문 프롬프트: 답의 숫자와 이어지는 서류 문장, 고르는 순서가 들어간다', () => {
  const p = followUpPrompt({ target, question: q('q', e2.q), transcript: e1a, docs: related });
  assert.match(p, /이 답에는 3, 6, 1,200명에서, 3,400명이, 87번|1,200명/);
  assert.match(p, /어떻게 쟀는지, 그중 지원자 몫은 얼마인지, 무엇과 견준 숫자인지/);
  assert.match(p, /\(자소서\) 저는 학회에서/);
  assert.doesNotMatch(followUpPrompt({ target, question: q('q', e2.q), transcript: e2.a }), /이 답과 이어지는 문장/);
});

// 자소서는 팔로워 3,400명, 다른 서류는 2,400명이라고 적었다고 치자 (core goalMismatches 모양)
const mismatch = {
  quote: '6주 만에 팔로워를 1,200명에서 3,400명으로 늘렸습니다.',
  reason: "경험 카드 '온기제과'에는 2,400명으로 적혀 있어요. 면접관이 둘을 함께 보면 어느 쪽이 맞는지 물어요.",
  question: '3,400명이라고 쓰셨는데, 다른 서류에는 2,400명으로 되어 있네요. 어느 쪽이 맞나요?',
};

test('칸 나누기: 서류끼리 어긋난 곳이 있으면 서류 칸 하나를 어긋남 칸으로 쓴다', () => {
  const ctx = { hasDocs: true, pastCount: 2, hasGaps: true, hasWeak: true, hasMismatch: true };
  assert.deepEqual(questionSlots(5, ctx), { intro: 1, docs: 1, past: 0, gap: 0, weak: 0, closing: 1, culture: 1, mismatch: 1, free: 0 });
  assert.deepEqual([questionSlots(3, ctx).docs, questionSlots(3, ctx).mismatch], [0, 1]);
  for (let n = 1; n <= 12; n++) {
    const s = questionSlots(n, ctx);
    assert.equal(s.mismatch, 1, `N=${n}`);
    assert.equal(Object.values(s).reduce((a, b) => a + b, 0), n, `N=${n}`);
  }
  // 서류 요약이 비어도 어긋남 칸은 남는다
  assert.equal(questionSlots(4, { ...ctx, hasDocs: false }).mismatch, 1);
});

test('질문 프롬프트: 어긋난 곳이 있으면 칸 규칙과 목록이 들어가고, PT와 임원면접에는 넣지 않는다', () => {
  const insight = { pastQuestions: [], talentTraits: [], businessFacts: [] } as never;
  const p = questionsPrompt(target, insight, digest, 5, [], [], [], { shared: true, mismatches: [mismatch] });
  assert.match(p, /서류끼리 어긋난 곳 1개 \(category=experience\)/);
  assert.match(p, /\[서류끼리 어긋난 곳 - 같은 것을 센 숫자가 서류마다 달라요\]\n- "6주 만에 팔로워를/);
  assert.match(p, /내 서류를 짚는 질문 1개 이상/);
  assert.doesNotMatch(questionsPrompt(target, insight, digest, 5), /서류끼리 어긋난 곳/);
  assert.doesNotMatch(questionsPrompt({ ...target, format: 'pt' } as InterviewTarget, insight, digest, 5, [], [], [], { mismatches: [mismatch] }), /서류끼리 어긋난 곳/);
});

test('어긋난 곳 질문 보장: AI가 묻지 않았으면 일반 질문 자리에 넣고, 이미 물었으면 그대로 둔다', () => {
  const marked = markDocQuotes(audited, anchors);
  const out = ensureMismatchQuestion(marked, [mismatch]);
  assert.equal(out.length, audited.length);
  // 바꿀 자리 첫째(서류를 짚지 않은 일반 질문, q4)
  assert.equal(out[3].text, mismatch.question);
  assert.equal(out[3].id, 'q4');
  assert.equal(out[3].docQuote, mismatch.quote);
  assert.equal(out[0].text, audited[0].text);
  assert.equal(out[4].text, audited[4].text);
  // 다른 서류의 숫자를 짚은 질문이 있으면 어긋남을 물은 것으로 본다
  const asked = q('q3', '경험 카드에는 팔로워가 2,400명으로 적혀 있던데, 어느 숫자가 맞아요?');
  assert.ok(asksMismatch(asked.text, mismatch));
  assert.ok(!asksMismatch('팔로워를 3,400명으로 늘렸다고 하셨는데, 어떻게 재셨어요?', mismatch));
  const withAsked = markDocQuotes([audited[0], audited[1], asked, audited[3], audited[4]], anchors);
  assert.deepEqual(ensureMismatchQuestion(withAsked, [mismatch]), withAsked);
  // 어긋난 곳이 없으면 그대로
  assert.deepEqual(ensureMismatchQuestion(marked, []), marked);
});

test('내 서류 중심 모의면접: 자기소개와 마무리 말고는 모두 서류 질문', () => {
  const ctx = { hasDocs: true, pastCount: 2, hasGaps: true, hasWeak: true, focus: 'resume' as const };
  assert.deepEqual(questionSlots(5, ctx), { intro: 1, docs: 3, past: 0, gap: 0, weak: 0, closing: 1, culture: 0, mismatch: 0, free: 0 });
  assert.equal(questionSlots(5, { ...ctx, hasMismatch: true }).docs, 2);
  // 서류가 없으면 평소 칸 나누기
  assert.equal(questionSlots(5, { ...ctx, hasDocs: false }).docs, 0);
});
