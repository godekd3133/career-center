import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCompanyFit, companyFitPrompt } from '../src/companyFit.ts';

const args = {
  company: '토스',
  role: '프로덕트 디자이너',
  postingText: '송금 경험을 설계합니다',
  research: '회사가 하는 일: 송금과 결제 앱',
  cards: [{ title: '앱 리뉴얼', detail: '첫 화면을 다시 그렸다' }],
  portfolio: '프로젝트 1. 동네 책방 예약 앱\n예약 단계를 줄였다',
};

test('프롬프트: 세 줄 순서, 대신 쓰지 않기, 지어내지 않기', () => {
  const p = companyFitPrompt(args);
  assert.match(p, /makes, wants, note 순서/);
  assert.match(p, /문단을 대신 쓰지 말고/);
  assert.match(p, /- 앱 리뉴얼: 첫 화면을 다시 그렸다/);
  assert.match(p, /동네 책방 예약 앱/);
});

test('목록에 없는 카드는 버리고 다음 후보를 올린다', () => {
  const r = cleanCompanyFit(
    {
      lines: [
        { kind: 'wants', text: '데이터를 보고 화면을 고치는 사람을 찾아요' },
        { kind: 'makes', text: '송금·결제 앱을 만들어요' },
        { kind: 'note', text: '작년 매출 3000억 원을 넘었어요' },
      ],
      pick: { source: 'card', title: '없는 카드', why: '이유' },
      opening: '첫 화면 장면으로 시작해 보세요',
      others: [
        { source: 'portfolio', title: '동네 책방 예약 앱', why: '예약 단계를 줄인 경험이 송금 흐름과 이어져요' },
        { source: 'portfolio', title: '지어낸 프로젝트', why: '' },
      ],
    },
    args,
  );
  // 순서를 맞추고, 가운뎃점은 쉼표로, 자료에 없는 숫자가 든 줄은 뺀다
  assert.deepEqual(
    r.lines.map((l) => l.kind),
    ['makes', 'wants'],
  );
  assert.equal(r.lines[0].text, '송금, 결제 앱을 만들어요');
  assert.equal(r.pick.title, '동네 책방 예약 앱');
  assert.equal(r.pick.source, 'portfolio');
  assert.deepEqual(r.others, []);
});

test('이유와 첫 문단 안내에 지원자가 말하지 않은 숫자가 있으면 비운다', () => {
  const r = cleanCompanyFit({ lines: [], pick: { source: 'card', title: '앱 리뉴얼', why: '이탈을 30% 줄였어요' }, opening: '전환율 20% 이야기로 시작해 보세요', others: [] }, args);
  assert.equal(r.pick.title, '앱 리뉴얼');
  assert.equal(r.pick.why, '');
  assert.equal(r.opening, '');
});
