import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyProfile, isOffLimitsQuestion, TOUGH_KIND_LABEL, ToughKind, toughDigest, toughKey, toughReady, toughSessionQuestions, workConditionHints, type Profile, type ToughQuestion } from '../src/index.ts';

const card = (patch: Partial<Profile['experiences'][number]> = {}) => ({ id: 'x1', title: '생산관리 계약직', org: '대한부품', period: '2025.11 ~ 2026.06', situation: '라인 생산계획 보조', action: '실적 입력', result: '계약 기간을 채우고 끝났어요', skills: [], ...patch });
const profile = (patch: Partial<Profile> = {}): Profile => ({ ...emptyProfile(), ...patch });

test('toughReady: 경험 카드, 이력서, 학력 중 하나는 있어야 한다', () => {
  assert.equal(toughReady(profile()), false);
  assert.equal(toughReady(profile({ desiredRoles: ['마케팅'], strengths: ['성실함'] })), false, '희망 직무와 강점만으로는 고르지 않는다');
  assert.equal(toughReady(profile({ experiences: [card({ org: '', period: '', situation: '', action: '' })] })), false, '제목만 있는 카드는 비어 있는 것으로 본다');
  assert.equal(toughReady(profile({ experiences: [card()] })), true);
  assert.equal(toughReady(profile({ resumeText: '2020 서울대학교 입학, 2024 졸업. 2024년부터 2025년까지 무역회사 영업지원 근무' })), true);
  assert.equal(toughReady(profile({ resumeInfo: { education: [{ id: 'e', school: '한빛대', major: '경영학', period: '', note: '' }] } as unknown as Profile['resumeInfo'] })), true);
});

test('toughDigest: 학력과 기간을 넣고, 이름과 생년월일은 넣지 않는다', () => {
  const d = toughDigest(
    profile({
      name: '김민수',
      careerStage: 'junior',
      desiredRoles: ['생산관리'],
      experiences: [card()],
      resumeInfo: { birth: '1999.03.02', phone: '010-1234-5678', education: [{ id: 'e', school: '한국공대', major: '기계공학과', period: '2018.03 ~ 2024.02', note: '' }] } as unknown as Profile['resumeInfo'],
    }),
  );
  assert.match(d, /학력 - 한국공대, 기계공학과, 2018\.03 ~ 2024\.02/);
  assert.match(d, /경험 - 생산관리 계약직 \(대한부품, 2025\.11 ~ 2026\.06\)/);
  assert.match(d, /경력 1~3년/);
  assert.doesNotMatch(d, /김민수|1999|010-/);
});

test('toughKey: 이력이나 회사가 바뀌면 달라진다', () => {
  assert.equal(toughKey('a', 'b', 'c'), toughKey('a', 'b', 'c'));
  assert.notEqual(toughKey('a', 'b', 'c'), toughKey('a', 'b2', 'c'));
  assert.notEqual(toughKey('a'), toughKey('a2'));
});

test('isOffLimitsQuestion: 결혼, 나이, 가족 질문은 연습으로 만들지 않는다', () => {
  for (const q of ['결혼 계획은 있으신가요?', '나이가 좀 있으신데 괜찮겠어요?', '부모님은 무슨 일을 하세요?', '아이가 생기면 어떻게 하실 건가요?']) assert.equal(isOffLimitsQuestion(q), true, q);
  for (const q of ['왜 계약 연장이 안 됐나요?', '졸업 후 1년 동안 무엇을 하셨나요?', '전공과 다른 일을 고른 이유는요?', '아이디어가 막혔을 때는요?']) assert.equal(isOffLimitsQuestion(q), false, q);
});

const tq = (patch: Partial<ToughQuestion> = {}): ToughQuestion => ({ id: 't1', kind: 'contract-end', text: '왜 계약 연장이 안 됐나요?', fromRecord: '생산관리 계약직', why: '계약이 끝나서 물을 수 있어요', intent: '금방 나가지 않을지 알고 싶어해요', direction: ['사실을 짧게', '배운 점', '지원과 잇기'], avoid: '회사 탓만 하는 말', ...patch });

test('toughSessionQuestions: 모의면접 질문으로 바꾸고, 답의 방향은 평가가 보도록 intent에 넣는다', () => {
  const qs = toughSessionQuestions([tq(), tq({ id: 'x', kind: 'career-change', text: '왜 다른 직무에 지원했나요?' }), tq({ text: '결혼은 언제 하실 거예요?' }), tq({ text: '  ' })]);
  assert.equal(qs.length, 2, '물어서는 안 되는 질문과 빈 질문은 뺀다');
  assert.deepEqual(qs.map((q) => q.id), ['tough1', 'tough2']);
  assert.equal(qs[0].category, 'experience');
  assert.equal(qs[1].category, 'motivation');
  assert.equal(qs[0].basis, '계약이 끝나서 물을 수 있어요');
  assert.equal(qs[0].timeLimitSec, 60);
  assert.match(qs[0].intent, /사실을 짧게 → 배운 점 → 지원과 잇기/);
  assert.match(qs[0].intent, /피할 답: 회사 탓만 하는 말/);
  assert.equal(toughSessionQuestions(Array.from({ length: 8 }, (_, i) => tq({ text: `질문 ${i}` }))).length, 5);
});

test('ToughQuestions: 모르는 종류는 경험 파고들기로 받는다', async () => {
  const { ToughQuestions, TOUGH_KIND_LABEL } = await import('../src/index.ts');
  const r = ToughQuestions.parse({ questions: [{ id: 't1', kind: 'weird', text: 'q', fromRecord: 'r', why: 'w', intent: 'i', direction: [] }] });
  assert.equal(r.questions[0].kind, 'other');
  assert.equal(r.questions[0].avoid, '');
  assert.equal(TOUGH_KIND_LABEL[r.questions[0].kind], '경험 파고들기');
});

test('isOffLimitsQuestion: 술을 얼마나 마시는지는 빼고, 회식 자리와 근무 조건은 연습 질문으로 둔다', () => {
  for (const q of ['술 잘 드세요?', '주량이 어떻게 되세요?', '술은 좀 하세요?', '소주 몇 병 드세요?']) assert.equal(isOffLimitsQuestion(q), true, q);
  for (const q of ['회식 자리는 어떠세요?', '지방 발령이 나도 괜찮으세요?', '주말 근무가 있을 수 있는데 가능하세요?', '기술을 잘 다루시나요?', '미술을 좋아하시나요?', '3교대 근무는 해 보셨어요?'])
    assert.equal(isOffLimitsQuestion(q), false, q);
  assert.equal(isOffLimitsQuestion('지방 발령이 나면 가족은 어떻게 하실 건가요?'), true, '발령 질문이라도 가족을 섞으면 뺀다');
});

test('workConditionHints: 공고에 적힌 조건이나 영업, 현장 직무일 때만 근무 조건을 고른다', () => {
  assert.deepEqual(workConditionHints({ role: '서비스 기획', postingText: '자격요건: 기획 경험 3년' }), []);
  assert.deepEqual(workConditionHints({ role: 'PM', desiredRoles: ['PM'] }), []);
  assert.deepEqual(workConditionHints({ role: '영업관리' }), ['지방 발령', '주말 근무', '출장', '회식']);
  assert.deepEqual(workConditionHints({ role: '', desiredRoles: ['식품 영업관리'] }), ['지방 발령', '주말 근무', '출장', '회식'], '희망 직무만 있어도 본다');
  assert.deepEqual(workConditionHints({ role: '생산관리' }), ['지방 발령', '교대 근무']);
  assert.deepEqual(workConditionHints({ role: '마케터', postingText: '근무지: 전국 순환 근무, 주말 행사 지원' }), ['지방 발령', '주말 근무']);
});

test('TOUGH_KIND_LABEL: 새 종류에도 이름이 있다', () => {
  for (const k of ToughKind.options) assert.ok(TOUGH_KIND_LABEL[k], k);
  assert.equal(TOUGH_KIND_LABEL['leaving-reason'], '이직 이유');
  assert.equal(TOUGH_KIND_LABEL['title-role'], '직함과 실제 역할');
  assert.equal(TOUGH_KIND_LABEL['sales-pressure'], '실적과 거래처');
  assert.equal(TOUGH_KIND_LABEL['work-conditions'], '근무 조건');
});

test('toughSessionQuestions: 종류마다 평가가 볼 것을 다르게 넣는다', () => {
  const [leave, cond, sales] = toughSessionQuestions([
    tq({ kind: 'leaving-reason', text: '왜 이직하세요?' }),
    tq({ kind: 'work-conditions', text: '지방 발령이 나도 괜찮으세요?' }),
    tq({ kind: 'sales-pressure', text: '실적이 못 미친 분기에는 어떻게 했나요?' }),
  ]);
  assert.equal(leave.category, 'motivation');
  assert.match(leave.intent, /다음 회사에서 하고 싶은 일/);
  assert.equal(cond.category, 'culture');
  assert.match(cond.intent, /다 괜찮아요"로만 끝내지 않고/);
  assert.equal(sales.category, 'situation');
  assert.match(sales.intent, /결정한 범위/);
  assert.equal(toughSessionQuestions([tq({ kind: 'work-conditions', text: '술 잘 드세요?' })]).length, 0, '음주 질문은 연습으로 만들지 않는다');
});
