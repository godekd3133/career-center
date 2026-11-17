import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatElapsed, isQuestion, isSalesRole, questionsIn, quoteIn, roleplayContext, roleplayShouldClose, roleplayStats, saidSentences, ROLEPLAY_MAX_TURNS, type RoleplayLine } from '../src/index.ts';

test('영업 직무를 알아본다', () => {
  for (const r of ['영업관리', '식품 영업 신입', '영업지원', 'MD (상품기획)', '키어카운트 매니저', 'Key Account Manager', 'B2B 세일즈', '유통 채널 관리']) assert.equal(isSalesRole(r), true, r);
  for (const r of ['백엔드 개발자', '마케팅', '생산관리', 'CMD 엔지니어', '', null]) assert.equal(isSalesRole(r), false, String(r));
});

test('물음표가 있거나 묻는 말끝이면 질문으로 센다', () => {
  for (const s of ['요즘 어떤 음료가 제일 잘 나가요?', '냉장고 자리는 넉넉하신가요', '지금 쓰시는 볼펜은 어디서 사세요', '한 달에 몇 박스 들어와요', '혹시 마진은 어느 정도 보세요', '제가 하나 여쭤봐도 될까요', '발주는 언제 넣으십니까', '쓰시는 거 있으세요']) assert.equal(isQuestion(s), true, s);
  for (const s of ['이 볼펜은 잘 써져요', '한번 써 보세요', '가격이 저렴합니다', '디자인이 예뻐요', '많이 팔리니까', '저희 제품이 제일 좋아요!', '한 박스만 받아 주시면 안 될까요', '한번 들여놔 주실 수 있을까요?']) assert.equal(isQuestion(s), false, s);
});

test('받아쓰기처럼 마침표가 없어도 문장을 나눠 센다', () => {
  const text = '안녕하세요 사장님 이번에 나온 신제품 소개드리려고요 요즘 음료는 뭐가 잘 나가요 냉장고 자리는 좀 있으세요';
  assert.ok(saidSentences(text).length >= 3);
  assert.deepEqual(questionsIn(text), ['요즘 음료는 뭐가 잘 나가요', '냉장고 자리는 좀 있으세요']);
});

test('질문 없이 장점만 늘어놓은 차례를 센다', () => {
  const lines: RoleplayLine[] = [
    { speaker: 'customer', text: '무슨 일이세요?' },
    { speaker: 'me', text: '이 볼펜은 잘 써지고 디자인도 예쁩니다. 가격도 저렴합니다.' },
    { speaker: 'customer', text: '저 볼펜 많은데요?' },
    { speaker: 'me', text: '그러시군요. 지금 쓰시는 볼펜은 어떤 점이 불편하세요?' },
    { speaker: 'customer', text: '잉크가 자꾸 번져요.' },
    { speaker: 'me', text: '번지는 게 불편하셨군요. 주로 어떤 종이에 쓰세요? 서류에 서명하실 때가 많나요?' },
  ];
  const s = roleplayStats(lines);
  assert.equal(s.myTurns, 3);
  assert.equal(s.questions, 3);
  assert.equal(s.firstQuestionTurn, 2);
  assert.equal(s.pitchOnlyTurns, 1);
  assert.equal(roleplayStats(lines.slice(0, 2)).firstQuestionTurn, null);
});

test('인용이 실제 말에 있는지 본다 (짧은 고객 말도)', () => {
  const said = ['저 볼펜 많은데요?', '비싸네요. 지금 쓰는 거랑 뭐가 달라요?'];
  assert.equal(quoteIn('저 볼펜 많은데요', said), true);
  assert.equal(quoteIn('비싸네요', said), true);
  assert.equal(quoteIn('“지금 쓰는 거랑 뭐가 달라요?”', said), true);
  assert.equal(quoteIn('마진이 너무 적어요', said), false);
  assert.equal(quoteIn('', said), false);
});

test('걸린 시간과 끝낼 때', () => {
  assert.equal(formatElapsed(200_000), '3분 20초');
  assert.equal(formatElapsed(45_000), '45초');
  assert.equal(formatElapsed(240_000), '4분');
  assert.equal(roleplayShouldClose(ROLEPLAY_MAX_TURNS, false), true);
  assert.equal(roleplayShouldClose(2, true), false);
  assert.equal(roleplayShouldClose(4, true), true);
  assert.equal(roleplayShouldClose(4, false), false);
});

test('회사 조사와 공고에서 상황 재료를 모은다', () => {
  assert.equal(roleplayContext(null), null);
  const c = roleplayContext({
    company: '오리온',
    role: '영업관리',
    postingText: '편의점 채널 영업관리',
    research: { companySummary: '초코파이, 꼬북칩을 만드는 제과 회사예요.', recentNews: [{ title: '꼬북칩 새 맛을 냈어요' }], products: [{ name: '꼬북칩', description: '네 겹 스낵' }, '초코파이'] },
  })!;
  assert.deepEqual(c.products, ['꼬북칩: 네 겹 스낵', '초코파이']);
  assert.deepEqual(c.news, ['꼬북칩 새 맛을 냈어요']);
  assert.equal(c.posting, '편의점 채널 영업관리');
  assert.deepEqual(roleplayContext({ company: 'A', role: '영업' })!.products, []);
});
