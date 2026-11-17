import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanBusinessFacts, cleanProducts, factBasis, type BusinessFact, type ProductItem } from '../src/index.ts';

const now = new Date(2026, 9, 20);
const fact = (patch: Partial<BusinessFact> = {}): BusinessFact => ({ kind: 'revenue', text: '결제 수수료가 가장 큰 수익원이에요', when: null, source: '토스 공식 블로그', url: 'https://blog.toss.im/a', ...patch });
const product = (patch: Partial<ProductItem> = {}): ProductItem => ({ name: '초코파이', isNew: false, note: '대표 과자', when: null, source: '오리온 홈페이지', url: 'https://www.orionworld.com', ...patch });

test('cleanBusinessFacts: 출처를 댈 수 없거나 짐작한 사실은 뺀다', () => {
  const out = cleanBusinessFacts(
    [fact(), fact({ text: '대출 중개가 늘어날 것으로 보여요' }), fact({ text: '광고 수익도 있어요', url: null }), fact({ text: '보험 중개 수익이 있어요', source: '추정' }), fact({ kind: 'performance', text: '2025년 매출은 1조원이었어요', source: '금융감독원 전자공시', url: null })],
    { now },
  );
  assert.deepEqual(
    out.map((f) => f.text),
    ['결제 수수료가 가장 큰 수익원이에요', '2025년 매출은 1조원이었어요'],
  );
});

test('cleanBusinessFacts: 웹 검색을 못 했으면 공시와 공고 사실만, 오래된 이슈는 뺀다', () => {
  assert.equal(cleanBusinessFacts([fact()], { web: false, now }).length, 0);
  assert.equal(cleanBusinessFacts([fact({ source: '채용 공고', url: null })], { web: false, now }).length, 1);
  assert.equal(cleanBusinessFacts([fact({ kind: 'issue', when: '2023-01' })], { now }).length, 0);
});

test('cleanBusinessFacts: 종류 순서로 묶고 가운뎃점은 쉼표로', () => {
  const out = cleanBusinessFacts([fact({ kind: 'competitor', text: '카카오페이·네이버페이와 겨뤄요' }), fact({ kind: 'model' , text: '가맹점 결제 수수료로 돈을 벌어요'})], { now });
  assert.deepEqual(out.map((f) => f.kind), ['model', 'competitor']);
  assert.equal(out[1].text, '카카오페이, 네이버페이와 겨뤄요');
});

test('cleanProducts: 확인한 것만, 오래된 신제품은 대표 제품으로', () => {
  const out = cleanProducts([product(), product({ name: '꼬북칩', isNew: true, when: '2024-01' }), product({ name: '닥터유 단백질바', isNew: true, when: '2026-08' }), product({ name: '없는 과자', url: null }), product({ name: '초코파이' })], { now });
  assert.deepEqual(
    out.map((p) => [p.name, p.isNew]),
    [
      ['초코파이', false],
      ['꼬북칩', false],
      ['닥터유 단백질바', true],
    ],
  );
  assert.equal(cleanProducts([product()], { web: false, now }).length, 0);
});

test('factBasis: 질문의 사실 번호를 출처와 함께 한 줄로', () => {
  const facts = [fact({ kind: 'performance', text: '2025년 영업이익이 흑자로 돌아섰어요', source: '금융감독원 전자공시' })];
  const raw = [{ basis: 'F1' }, { basis: 'F9' }, { basis: null }];
  const cleaned = [{ basis: null }, { basis: 'F9' }, { basis: null }];
  assert.deepEqual(
    factBasis(cleaned, raw, facts).map((q) => q.basis),
    ['금융감독원 전자공시: 2025년 영업이익이 흑자로 돌아섰어요', null, null],
  );
});
