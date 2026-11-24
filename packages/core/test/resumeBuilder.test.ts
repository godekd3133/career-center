import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answersCard, applyResumeAnswers, emptyResumeAnswers, resumeStarted, resumeSteps } from '../src/resumeBuilder.ts';
import { emptyProfile } from '../src/types.ts';

test('학교를 적지 않거나 해 본 일이 없으면 그 질문은 건너뛴다', () => {
  const a = { ...emptyResumeAnswers(), level: '적지 않을래요', activities: ['아직 없어요'] };
  const ids = resumeSteps(a).map((s) => s.id);
  assert.deepEqual(ids, ['level', 'activities', 'skills', 'certs', 'contact', 'intro']);
  const b = { ...emptyResumeAnswers(), level: '대학교', activities: ['인턴', '동아리'] };
  assert.ok(resumeSteps(b).some((s) => s.id === 'pick'));
  assert.ok(!resumeSteps({ ...b, activities: ['인턴'] }).some((s) => s.id === 'pick'));
});

test('답을 이력서 칸에 넣고, 쓴 경험은 카드로 더한다', () => {
  const a = { ...emptyResumeAnswers(), level: '대학교', status: '졸업 예정', school: 'OO대학교', major: '경영학과', activities: ['아르바이트'], org: '동네 카페', when: '2024.03~2024.08', action: '메뉴를 정리해 붙였어요.', skills: ['엑셀'], certs: ['토익'], phone: '010-1111-2222', intro: '맡은 일을 끝까지 챙겨요.' };
  const p = emptyProfile();
  const card = answersCard(a, 'c1', '2026-10-24');
  assert.equal(card?.title, '동네 카페 아르바이트');
  assert.equal(card?.result, '(채울 것)');
  assert.ok(!resumeStarted(p));
  const next = applyResumeAnswers(p, a, card, '2026-10-24', 'e1');
  assert.equal(next.resumeInfo?.education[0].school, 'OO대학교');
  assert.equal(next.resumeInfo?.education[0].note, '졸업 예정');
  assert.equal(next.resumeInfo?.intro, '맡은 일을 끝까지 챙겨요.');
  assert.deepEqual(next.skills, ['엑셀']);
  assert.deepEqual(next.certifications, [{ name: '토익', date: '' }]);
  assert.equal(next.experiences[0].id, 'c1');
  assert.ok(resumeStarted(next));
  // 같은 학교를 두 번 넣지 않는다
  assert.equal(applyResumeAnswers(next, a, null, '2026-10-25', 'e2').resumeInfo?.education.length, 1);
});

test('경험 칸을 하나도 안 썼으면 카드를 만들지 않는다', () => {
  assert.equal(answersCard({ ...emptyResumeAnswers(), activities: ['인턴'] }, 'c', 'now'), null);
});
