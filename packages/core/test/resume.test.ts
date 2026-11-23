import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildResume, defaultResumeInfo, emptyProfile, RESUME_TEMPLATES, resumePlainText, resumeSectionOrder, standardResumeParts, toggleResume, type Profile } from '../src/index.ts';

const profile = (): Profile => ({
  ...emptyProfile(),
  name: '김하늘',
  desiredRoles: ['데이터 분석가'],
  motivation: '숫자로 문제를 푸는 일이 좋습니다.',
  skills: ['SQL', '엑셀'],
  strengths: ['꼼꼼함'],
  certifications: [{ name: 'SQLD', date: '2025.06' }],
  experiences: [
    { id: 'e1', title: '카페 재고 관리 개선', org: '동네 카페', period: '2023.03~2023.12', situation: '발주가 자주 틀림', action: '발주표를 엑셀로 대조', result: '폐기량 30% 감소', skills: ['엑셀', 'Python'] },
    { id: 'e2', title: '교내 공모전', org: '', period: '', situation: '', action: '화면 기획', result: '', skills: [] },
  ],
});

test('템플릿은 9개이고 이름이 겹치지 않는다', () => {
  assert.equal(RESUME_TEMPLATES.length, 9);
  assert.equal(new Set(RESUME_TEMPLATES.map((t) => t.id)).size, 9);
});

test('이력서 내용은 적은 것만 옮기고, 빈 섹션은 넣지 않는다', () => {
  const p = profile();
  const info = { ...defaultResumeInfo(p), email: 'sky@example.com' };
  const doc = buildResume(p, info);
  assert.equal(doc.name, '김하늘');
  assert.equal(doc.headline, '데이터 분석가');
  assert.deepEqual(doc.contacts, [{ label: '이메일', value: 'sky@example.com' }]);
  // 학력은 적지 않았으니 빠진다
  assert.deepEqual(doc.sections.map((s) => s.key), ['intro', 'experience', 'skills', 'certs', 'strengths']);
  const exp = doc.sections.find((s) => s.key === 'experience');
  assert.ok(exp && exp.kind === 'entries');
  assert.deepEqual(exp.entries[0], { title: '카페 재고 관리 개선', meta: '동네 카페, 2023.03~2023.12', bullets: ['발주가 자주 틀림', '발주표를 엑셀로 대조', '폐기량 30% 감소'], link: undefined, parts: { org: '동네 카페', period: '2023.03~2023.12', role: '', did: ['발주가 자주 틀림', '발주표를 엑셀로 대조'], result: ['폐기량 30% 감소'] } });
  assert.deepEqual(exp.entries[1].bullets, ['화면 기획']);
  const skills = doc.sections.find((s) => s.key === 'skills');
  assert.ok(skills && skills.kind === 'tags');
  assert.deepEqual(skills.tags, ['SQL', '엑셀', 'Python'], '경험 카드의 기술도 겹치지 않게 모은다');
});

test('지어낸 말이 없다: 글 전체의 모든 줄이 입력에서 나온다', () => {
  const p = profile();
  const doc = buildResume(p, { ...defaultResumeInfo(p), phone: '010-0000-0000' });
  const source = JSON.stringify(p) + '010-0000-0000';
  const labels = ['자기소개', '경험', '기술', '자격증', '강점', '연락처'];
  for (const piece of resumePlainText(doc).split(/[\n,()[\]]+|\s-\s/)) {
    const t = piece.replace(/^-\s*/, '').replace(/^연락처\s/, '').trim();
    if (!t || labels.includes(t)) continue;
    assert.ok(source.includes(t), `입력에 없는 말: ${t}`);
  }
});

test('"이력서에 넣기"로 고른 경험과 자격증이 있으면 그것만 넣는다', () => {
  let p = profile();
  p = toggleResume(p, 'experience', 'e2');
  const doc = buildResume(p, defaultResumeInfo(p));
  const exp = doc.sections.find((s) => s.key === 'experience');
  assert.ok(exp && exp.kind === 'entries');
  assert.deepEqual(exp.entries.map((e) => e.title), ['교내 공모전']);
  // 자격증은 고른 게 없으니 전부
  assert.ok(doc.sections.some((s) => s.key === 'certs'));
});

test('섹션 순서와 끄기를 따르고, 예전 저장값에 빠진 섹션은 뒤에 채운다', () => {
  const p = profile();
  const info = { ...defaultResumeInfo(p), sections: [{ key: 'skills' as const, on: true, wide: false }, { key: 'intro' as const, on: false, wide: true }] };
  assert.deepEqual(resumeSectionOrder(info).map((s) => s.key), ['skills', 'intro', 'experience', 'education', 'certs', 'strengths']);
  assert.deepEqual(buildResume(p, info).sections.map((s) => s.key), ['skills', 'experience', 'certs', 'strengths']);
});

test('표준 이력서 칸: 학력까지 채워야 다 채운 것이다', () => {
  const p = profile();
  p.careerStage = 'new-grad';
  const before = standardResumeParts(p);
  assert.deepEqual(before.missing, ['education']);
  assert.equal(before.percent, 80);
  const after = standardResumeParts({ ...p, resumeInfo: { ...defaultResumeInfo(p), education: [{ id: 'ed1', school: '한빛대학교', major: '통계학', period: '', note: '' }] } });
  assert.deepEqual(after.missing, []);
  assert.equal(after.percent, 100);
  assert.equal(standardResumeParts(emptyProfile()).percent, 0);
});
