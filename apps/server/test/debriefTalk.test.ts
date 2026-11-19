import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanDebriefReviewOut, debriefReviewPrompt } from '../src/debriefTalk.ts';

const TOLD = '[질문] 최근 성과를 숫자로 말해 주세요\n[내가 한 답] 원가절감 연 12억 정도 했다고 대략 말했어요. 협력사가 120곳 정도였고요.';

test('복기 프롬프트: 털어놓은 말, 넘어진 곳 종류, 가족 질문 안내', () => {
  const p = debriefReviewPrompt({ company: '안성정밀', role: '구매팀장', round: '1차 면접', format: '임원 면접', postingText: '', traits: ['실행력'], told: TOLD });
  assert.match(p, /원가절감 연 12억/);
  assert.match(p, /noNumber: 규모나 결과 숫자가 없어요/);
  assert.match(p, /물어서는 안 되는 질문/);
  assert.match(p, /인재상: 실행력/);
});

test('다음엔 이렇게에 지원자가 말하지 않은 숫자는 빈칸으로, 가운뎃점은 쉼표로', () => {
  const r = cleanDebriefReviewOut(
    {
      items: [
        {
          question: '최근 성과를 숫자로 말해 주세요',
          said: '원가절감 연 12억 정도라고 했어요',
          quote: '원가절감 연 12억 정도',
          slip: 'vague',
          heard: "'대략'을 붙여서 숫자의 출처가 흐리게 들렸을 수 있어요",
          next: '원자재 연동 공식을 바꿔 연 12억을 줄였고, 그중 제 파트는 4억입니다. 협력사·품목 단위로 나눴습니다.',
          followUp: '그 12억은 팀 전체예요, 본인 파트예요?',
        },
      ],
      pattern: '',
    },
    TOLD,
  );
  const next = r.items[0].next;
  assert.match(next, /연 12억/);
  assert.doesNotMatch(next, /4억/);
  assert.match(next, /\(숫자\)/);
  assert.match(next, /협력사, 품목/);
  assert.equal(r.items[0].quote, '원가절감 연 12억 정도');
});
