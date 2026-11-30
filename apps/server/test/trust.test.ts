import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AnswerFeedback, SessionSummary } from '@cc/core';
import { cleanFeedback, cleanSummary, dropBlanks, IMPROVED_BLANK, newFactWords, rubricScore, trimImprovedAnswer } from '../src/postprocess.ts';
import { bannedTalkLines, fixBannedTalk, hasBannedTalk } from '../src/evalTalk.ts';
import { cleanProbeMap } from '../src/probeMap.ts';

// 2026-11-07 AI 점검(docs/audits/ai-eval-2026-11-07.md)의 김지원 자료와 실제 응답을 줄여 옮겼다
const card =
  '경영학회 로컬 베이커리 인스타그램 캠페인: 동네 베이커리 "온기제과"의 인스타그램을 맡았어요. 영수증 시간대를 보고 주 고객이 근처 직장인이라는 걸 확인했어요. 점심 직전 11시에 릴스를 올리는 일정으로 바꾸고, 팀원 넷 중 콘텐츠 기획과 일정 관리를 맡았어요. 6주 만에 팔로워가 1,200명에서 3,400명으로 늘고, 릴스에 걸어 둔 쿠폰이 87번 쓰였어요.';
const question = '자소서에 영수증 시간대를 보고 올리는 시간을 바꿨다고 했는데, 팀 4명 중 본인이 직접 한 일은 무엇인가요?';
const goodAnswer =
  '영수증 3주치를 시간대별로 엑셀에 정리한 건 제가 했습니다. 그 표로 점심 전 직장인 손님이 가장 많다는 걸 팀에 보여 주고, 열한 시 릴스 일정표를 만들어 6주 동안 챙겼습니다. 그 6주 동안 팔로워가 1,200명에서 3,400명이 됐고 쿠폰이 87번 쓰였습니다.';
const dodged = '음 그건 잘 기억이 안 나는데요. 어 그래도 저는 뭐든 열심히 하는 사람이라서 입사하면 열심히 하겠습니다.';

test('다듬은 답: 질문을 피한 답에 지어 넣은 사람, 역할, 행동은 빼고, 남는 게 없으면 괄호 빈칸 틀로 둔다', () => {
  const source = [dodged, question, card].join('\n');
  const made = '제가 맡은 건 콘텐츠 기획과 일정 관리였습니다. 팀원들은 릴스 촬영이랑 쿠폰 세팅 쪽을 맡았고요. 먼저 팀원들 의견을 듣고 정했고, 열심히 했습니다.';
  const r = trimImprovedAnswer(made, source);
  assert.deepEqual(r.dropped, ['팀원들은 릴스 촬영이랑 쿠폰 세팅 쪽을 맡았고요.', '먼저 팀원들 의견을 듣고 정했고, 열심히 했습니다.']);
  assert.equal(r.text, '제가 맡은 건 콘텐츠 기획과 일정 관리였습니다.');
  // 남는 문장이 없으면 빈칸 틀
  assert.equal(trimImprovedAnswer('팀원들은 릴스 촬영이랑 쿠폰 세팅 쪽을 맡았고요.', source).text, IMPROVED_BLANK);
});

test('다듬은 답: 내 답의 말로 순서만 바꾼 문장과 괄호 빈칸은 그대로 둔다', () => {
  const source = [goodAnswer, question, card].join('\n');
  const improved =
    '제가 직접 한 일은 영수증 3주치를 시간대별로 엑셀에 정리한 겁니다. 그 표로 점심 전 직장인 손님이 가장 많다는 걸 팀에 보여 주고, 열한 시 릴스 일정표를 만들어 6주 동안 챙겼습니다. 그 결과 6주 만에 팔로워가 1,200명에서 3,400명이 됐고 쿠폰이 87번 쓰였습니다. 그때 (내가 판단한 이유)를 보고 열한 시로 정했습니다.';
  const r = trimImprovedAnswer(improved, source);
  assert.deepEqual(r.dropped, []);
  assert.equal(r.text, improved);
});

test('다듬은 답: 말하지 않은 숫자가 든 문장은 뺀다', () => {
  const r = trimImprovedAnswer('영수증 정리는 제가 했습니다. 매출도 30% 올랐습니다.', [goodAnswer, card].join('\n'));
  assert.equal(r.text, '영수증 정리는 제가 했습니다.');
  assert.deepEqual(newFactWords('팀원들은 릴스 촬영이랑 쿠폰 세팅 쪽을 맡았고요.', card).sort(), ['세팅', '촬영이랑'].sort());
});

const baseFeedback = (over: Partial<AnswerFeedback> = {}): AnswerFeedback => ({
  contentScore: 70,
  deliveryScore: 80,
  fitScore: 75,
  summary: '내 몫이 분명한 답이에요.',
  structure: { hasSituation: true, hasAction: true, hasResult: true, comment: '' },
  traitFit: [],
  awkwardExpressions: [],
  consistencyIssues: [],
  spokenStyle: { soundsMemorized: false, comment: '' },
  strengths: [],
  improvements: [],
  improvedAnswer: '',
  interviewerNote: { impression: '', liked: '', concern: '' },
  followUpQuestion: null,
  ...over,
});

test('채점표가 있으면 내용 점수는 채점표 합으로 매긴다 (한 단계 차이는 몇 점 안에)', () => {
  const full = { answered: 3, myPart: 3, result: 3, reasoning: 3, order: 3 };
  assert.equal(rubricScore(full), 95);
  assert.equal(rubricScore({ answered: 0, myPart: 0, result: 0, reasoning: 0, order: 0 }), 10);
  assert.equal(rubricScore(undefined), null);
  // 한 항목이 한 단계 흔들리면 몇 점만 움직인다 (판단 이유 5점, 가장 무거운 바로 답했는지 10점)
  const a = rubricScore({ ...full, reasoning: 2 })!;
  const b = rubricScore({ ...full, answered: 2 })!;
  assert.ok(95 - a <= 6 && 95 - b <= 11, `${a} ${b}`);
  // 서류와 다른 말(확인된 것)은 하나에 10점, 둘까지 20점. 채점표 상한 규칙을 프롬프트에서 뺐으니 두 번 깎지 않는다
  const trap = { answered: 3, myPart: 2, result: 3, reasoning: 0, order: 3 };
  assert.equal(rubricScore(trap, 3), rubricScore(trap)! - 20);
  assert.equal(rubricScore(trap, 1), rubricScore(trap)! - 10);
  assert.equal(rubricScore({ answered: 0, myPart: 0, result: 0, reasoning: 0, order: 1 }, 2), 10);
  // 범위를 벗어난 값은 0~3으로 자른다
  assert.equal(rubricScore({ answered: 9, myPart: -1, result: 3, reasoning: 3, order: 3 }), rubricScore({ answered: 3, myPart: 0, result: 3, reasoning: 3, order: 3 }));
  const fb = cleanFeedback(baseFeedback({ contentScore: 55, contentRubric: { answered: 3, myPart: 3, result: 3, reasoning: 2, order: 3 } }), goodAnswer);
  assert.equal(fb.contentScore, rubricScore({ answered: 3, myPart: 3, result: 3, reasoning: 2, order: 3 }));
  // 채점표가 없는 예전 응답은 AI 점수 그대로
  assert.equal(cleanFeedback(baseFeedback({ contentScore: 55 }), goodAnswer).contentScore, 55);
});

test('평가를 다듬을 때 다듬은 답의 지어낸 문장도 뺀다', () => {
  const fb = cleanFeedback(baseFeedback({ improvedAnswer: '제가 맡은 건 콘텐츠 기획과 일정 관리였습니다. 팀원들은 릴스 촬영이랑 쿠폰 세팅 쪽을 맡았고요.' }), dodged, { question, profileDigest: card });
  assert.equal(fb.improvedAnswer, '제가 맡은 건 콘텐츠 기획과 일정 관리였습니다.');
});

test('"근거" 말투: 걸린 설명 글만 다시 묻고, 고친 글에도 남으면 원래 글을 둔다', async () => {
  const fb = baseFeedback({
    summary: '질문의 핵심인 판단 근거가 빠져 답이 한 바퀴 돌았습니다.',
    improvements: ['"두 배쯤"이라고 하셨는데, 무엇과 비교했는지 붙이기', '숫자의 근거를 한 줄 붙이기'],
    interviewerNote: { impression: '성실해 보여요.', liked: '숫자를 말했어요.', concern: '판단 증거가 약해요.' },
    // 지원자 말을 그대로 옮긴 칸은 고치지 않는다
    consistencyIssues: [{ answerSays: '근거는 영수증이었어요', documentSays: '', risk: '서류와 같아요.' }],
  });
  assert.deepEqual(bannedTalkLines(fb), ['질문의 핵심인 판단 근거가 빠져 답이 한 바퀴 돌았습니다.', '판단 증거가 약해요.', '숫자의 근거를 한 줄 붙이기']);
  // 따옴표 안의 지원자 말은 걸지 않는다
  assert.equal(hasBannedTalk('"근거는 영수증이었어요"라고 하셨는데, 결과부터 말하기'), false);
  let asked = '';
  const out = await fixBannedTalk(fb, async (prompt) => {
    asked = prompt;
    return {
      lines: [
        { i: 0, text: '질문이 물은 "무엇을 보고 판단했는지"가 빠져 답이 한 바퀴 돌았습니다.' },
        { i: 1, text: '판단 근거가 약해요.' },
        { i: 2, text: '그 숫자를 무엇과 비교했는지 한 줄 붙이기' },
      ],
    };
  });
  assert.match(asked, /바꿔 쓸 말/);
  assert.equal(out.summary, '질문이 물은 "무엇을 보고 판단했는지"가 빠져 답이 한 바퀴 돌았습니다.');
  assert.equal(out.interviewerNote.concern, '판단 증거가 약해요.'); // 고친 글에도 남아 원래대로
  assert.equal(out.improvements[1], '그 숫자를 무엇과 비교했는지 한 줄 붙이기');
  assert.equal(out.consistencyIssues[0].answerSays, '근거는 영수증이었어요');
  // 걸린 글이 없으면 다시 묻지 않는다
  let called = false;
  await fixBannedTalk(baseFeedback(), async () => ((called = true), { lines: [] }));
  assert.equal(called, false);
  // 다시 묻기가 실패해도 평가는 그대로
  assert.equal((await fixBannedTalk(fb, async () => Promise.reject(new Error('x')))).summary, fb.summary);
});

test('정리: 바꿔 말하기의 괄호 빈칸 문장은 빼고, 답에 있는 괄호 말은 둔다', () => {
  const said = '빵집 인스타그램 팔로워가 1,200명에서 3,400명으로 늘었습니다. 구글 애널리틱스(GA4)로 봤습니다.';
  // 2026-11-07 점검의 실제 응답
  assert.equal(dropBlanks('빵집 인스타그램 팔로워가 1,200명에서 6주 만에 3,400명으로 늘었습니다. (처음에 잡은 목표 숫자)와 견주면 (결과 판단)입니다.', said), '빵집 인스타그램 팔로워가 1,200명에서 6주 만에 3,400명으로 늘었습니다.');
  assert.equal(dropBlanks('처음 목표는 (처음 목표)였고, (그렇게 잡은 이유)를 보고 잡았습니다.', said), '');
  assert.equal(dropBlanks('구글 애널리틱스(GA4)로 보니 팔로워가 3,400명이 됐습니다.', said), '구글 애널리틱스(GA4)로 보니 팔로워가 3,400명이 됐습니다.');
  const s = { overallScore: 71, headline: '', topFix: { answerNumber: 1, quote: '1,200명에서 3,400명으로', problem: '1, 2번 답 모두 목표가 없어요', rewrite: '처음 목표는 (처음 목표)였습니다.', repeats: [], why: '' }, topPriorities: [], nextOne: '' } as unknown as SessionSummary;
  assert.equal(cleanSummary(s, [{ transcript: said }]).topFix.rewrite, '');
});

test('찌를 곳: AI가 짚은 어긋남은 같은 것을 센 숫자가 자료에 다르게 적혀 있을 때만 남긴다', () => {
  const text =
    '저는 학회에서 동네 빵집 인스타그램을 맡아 영수증 시간대를 보고 올리는 시간을 바꿨고, 6주 만에 팔로워를 1,200명에서 5,400명으로 늘렸습니다. 릴스에 건 쿠폰도 120번 쓰였습니다. 우리 동아리는 학교에서 가장 분위기 좋은 동아리가 되었습니다.';
  const cards = [
    { title: '경영학회 로컬 베이커리 인스타그램 캠페인', detail: card },
    { title: '밴드 동아리 회장', detail: '선배들이 졸업하면서 부원이 9명까지 줄었어요. 입문반을 만들었어요. 분위기가 많이 좋아졌어요.' },
  ];
  const q = (x: string) => [`${x} 어느 쪽이 맞나요?`];
  const r = cleanProbeMap(
    {
      probes: [
        { quote: '6주 만에 팔로워를 1,200명에서 5,400명으로 늘렸습니다', kind: 'mismatch', mark: '', reason: '경험 카드에는 3,400명으로 적혀 있어요.', questions: q('카드에는 3,400명이에요.') },
        { quote: '릴스에 건 쿠폰도 120번 쓰였습니다.', kind: 'mismatch', mark: '120번', reason: '경험 카드에는 87번으로 적혀 있어요.', questions: q('카드에는 87번이에요.') },
        // 2026-11-07 점검에서 나온 틀린 어긋남: 숫자가 아니라 표현 크기와 역할
        { quote: '우리 동아리는 학교에서 가장 분위기 좋은 동아리가 되었습니다.', kind: 'mismatch', mark: '가장', reason: '경험 카드에는 분위기가 많이 좋아졌다고만 적혀 있어요.', questions: q('가장 좋다는 건 무엇으로 아셨어요?') },
        { quote: '저는 학회에서 동네 빵집 인스타그램을 맡아', kind: 'mismatch', mark: '맡아', reason: '경험 카드에는 팀원 넷 중 콘텐츠 기획을 맡았다고 적혀 있어요.', questions: q('혼자 맡으셨나요?') },
        // 같은 문장도 큰 말로 짚은 것은 남긴다
        { quote: '우리 동아리는 학교에서 가장 분위기 좋은 동아리가 되었습니다.', kind: 'bigWord', mark: '가장', reason: '큰 말이라 면접관이 확인하고 싶어 해요.', questions: ['가장 좋다는 건 무엇으로 아셨어요?'] },
      ],
    },
    { text, cards, resume: '', otherLetters: [] },
  );
  assert.deepEqual(
    r.probes.map((p) => [p.kind, p.mark]),
    [
      ['mismatch', '5,400명'],
      ['mismatch', '120번'],
      ['bigWord', '가장'],
    ],
  );
});
