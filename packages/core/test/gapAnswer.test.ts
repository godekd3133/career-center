import { test } from 'node:test';
import assert from 'node:assert/strict';
import { careerGap, emptyProfile, gapLengthVerdict, gapSessionQuestions, gapSituationReady, gapSituationText, periodEnd, speakSeconds, type Profile } from '../src/index.ts';

const card = (patch: Partial<Profile['experiences'][number]> = {}) => ({ id: 'x1', title: '회계 담당', org: '한빛상사', period: '2012.03 ~ 2019.02', situation: '', action: '', result: '', skills: [], ...patch });
const profile = (patch: Partial<Profile> = {}): Profile => ({ ...emptyProfile(), ...patch });

test('periodEnd: 여러 적는 법에서 끝난 달을 읽고, 다니는 중이면 null', () => {
  assert.deepEqual(periodEnd('2012.03 ~ 2019.02'), { y: 2019, m: 2 });
  assert.deepEqual(periodEnd('2012년 3월 ~ 2019년 2월'), { y: 2019, m: 2 });
  assert.deepEqual(periodEnd('2012-3~2019-12'), { y: 2019, m: 12 });
  assert.deepEqual(periodEnd('2012 ~ 2019'), { y: 2019, m: 12 }, '연도만 있으면 12월로 본다');
  assert.equal(periodEnd('2021.03 ~ 현재'), null);
  assert.equal(periodEnd('2025년 봄'), null);
});

test('careerGap: 마지막 일이 끝나고 6개월 넘게 지났을 때만', () => {
  const g = careerGap(profile({ experiences: [card(), card({ id: 'x2', title: '경리', period: '2009.01 ~ 2011.12' })] }), '2025-10-20');
  assert.ok(g);
  assert.equal(g.months, 80);
  assert.equal(g.label, '6년쯤');
  assert.equal(g.line, '회계 담당 (한빛상사, 2012.03 ~ 2019.02)');
  assert.equal(careerGap(profile({ experiences: [card({ period: '2025.06 ~ 2025.08' })] }), '2025-10-20'), null, '석 달은 공백으로 보지 않는다');
  assert.equal(careerGap(profile({ experiences: [card(), card({ id: 'x2', period: '2020.01 ~ 재직 중' })] }), '2025-10-20'), null, '다니는 곳이 있으면 없다');
  assert.equal(careerGap(profile({ experiences: [card({ period: '' })] }), '2025-10-20'), null);
  assert.equal(careerGap(profile({ experiences: [card({ period: '2024.10 ~ 2025.02' })] }), '2025-10-20')?.label, '8개월쯤');
});

test('speakSeconds와 길이: 30초 안팎이면 충분하다', () => {
  assert.equal(speakSeconds(''), 0);
  const ok = '육 년 동안 아이를 키우면서 집안 살림과 가계부를 맡아 왔습니다. 지금은 더존 강의를 들으며 바뀐 세법을 다시 공부하고 있습니다. 회계 칠 년 경력을 살려 바로 일할 준비가 되어 있습니다.';
  const sec = speakSeconds(ok);
  assert.ok(sec >= 10 && sec <= 20, `${sec}초`);
  assert.equal(gapLengthVerdict(10), 'short');
  assert.equal(gapLengthVerdict(30), 'ok');
  assert.equal(gapLengthVerdict(55), 'long');
});

test('gapSituationText와 gapSituationReady: 적은 칸만 넘기고, 한 일이나 준비한 것이 있어야 한다', () => {
  assert.equal(gapSituationReady({ did: '', prepared: '', ready: '다음 달부터' }), false);
  assert.equal(gapSituationReady({ did: '육아', prepared: '', ready: '' }), true);
  assert.equal(gapSituationText({ did: '육아', prepared: '', ready: '다음 달부터' }), '공백 동안 한 일: 육아\n일할 준비 (언제부터, 어떤 시간): 다음 달부터');
});

test('gapSessionQuestions: 첫 질문에 내 답을 붙이고, 되물음은 물어서는 안 되는 질문을 빼고 3개까지', () => {
  const qs = gapSessionQuestions({
    question: '6년 동안 뭐 하셨어요?',
    myAnswer: '아이를 키웠습니다. 지금은 더존을 배우고 있습니다.',
    followUps: [
      { id: 'f1', text: '그럼 실무 감각은요?', intent: '바로 일할 수 있을지 걱정해요', direction: ['해 본 것과 안 해 본 것', '지금 하는 공부'] },
      { id: 'f2', text: '아이가 아프면 어떻게 하세요?', intent: '', direction: [] },
      { id: 'f3', text: '더존은 써 보셨어요?', intent: '', direction: [] },
      { id: 'f4', text: '세법 바뀐 건 아세요?', intent: '', direction: [] },
      { id: 'f5', text: '나이 어린 팀장과 일할 수 있으세요?', intent: '', direction: [] },
    ],
  });
  assert.deepEqual(qs.map((q) => q.id), ['gap1', 'gap2', 'gap3', 'gap4']);
  assert.equal(qs[0].timeLimitSec, 45);
  assert.match(qs[0].intent, /아이를 키웠습니다/);
  assert.ok(!qs.some((q) => /아이가 아프면/.test(q.text)), '가족 질문은 연습 질문으로 넣지 않는다');
  assert.match(qs[1].intent, /좋은 답의 방향: 해 본 것과 안 해 본 것 → 지금 하는 공부/);
});
