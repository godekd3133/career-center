import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOnboardingAnswer, digestProfile, emptyProfile, familiesOf, motivationExample, ONBOARDING_STEPS, profileStart, ROLE_FAMILIES, situationTask, START_STEPS, toolSuggestions, type Profile } from '../src/index.ts';

test('직군: 개발 말고도 영업관리 같은 직무를 고를 수 있다', () => {
  const sales = ROLE_FAMILIES.find((f) => f.id === 'sales')!;
  assert.ok(sales.roles.includes('영업관리'));
  assert.ok(ROLE_FAMILIES.length >= 15);
  assert.equal(ONBOARDING_STEPS.find((s) => s.id === 'roles')!.kind, 'roles');
  // 직군 이름과 직무 이름에 가운뎃점을 쓰지 않는다
  for (const f of ROLE_FAMILIES) for (const t of [f.label, ...f.roles, ...f.tools]) assert.ok(!t.includes('·'), t);
});

test('추천: 고른 직무의 직군에 맞는 도구와 예시 문장', () => {
  assert.deepEqual(familiesOf(['영업관리']).map((f) => f.id), ['sales']);
  assert.ok(toolSuggestions(['영업관리']).includes('CRM'));
  assert.ok(!toolSuggestions(['영업관리']).includes('Git'));
  assert.ok(toolSuggestions(['영업관리', '백엔드 개발']).includes('Git'));
  assert.match(motivationExample(['영업관리']), /영업/);
  assert.equal(toolSuggestions(['직접 쓴 직무']).length, 0);
});

test('상황: 고른 상황이 프로필에 들어가고 AI에게 넘기는 요약에도 보인다', () => {
  const step = ONBOARDING_STEPS.find((s) => s.id === 'situation')!;
  assert.equal(step.kind, 'single');
  const empty = { name: '', careerStage: '', desiredRoles: [], strengths: [], workStyle: [], motivation: '', experiences: [], skills: [], resumeText: '', portfolioText: '', updatedAt: '' } as Profile;
  const p = applyOnboardingAnswer(empty, step, 'interview');
  assert.equal(p.situation, 'interview');
  assert.match(digestProfile(p), /면접 일정이 잡혀 있음/);
});

test('상황: 오늘 화면 첫 할 일은 상황을 따르고, 목표가 생기면 목표 여정에 맡긴다', () => {
  assert.equal(situationTask('interview', [], false)?.href, '#/goal/new');
  assert.equal(situationTask('searching', [], true)?.href, '#/jobs');
  assert.equal(situationTask('searching', [], false)?.href, '#/goal/new');
  // 막막하면 기본 순서(대화로 경험 찾기)를 그대로 둔다
  assert.equal(situationTask('unsure', [], true), null);
  assert.equal(situationTask(undefined, [], true), null);
  assert.equal(situationTask('interview', [{ id: 'g1' }], true), null);
  // 말풍선 문구에 가운뎃점을 쓰지 않는다
  for (const t of [situationTask('interview', [], false), situationTask('searching', [], true), situationTask('searching', [], false)]) assert.ok(!`${t!.title}${t!.detail}${t!.say}`.includes('·'));
});

test('시작 흐름: 처음에는 이름, 지금 상황, 관심 분야 3개만 묻는다', () => {
  assert.deepEqual(START_STEPS.map((s) => s.id), ['name', 'stage', 'situation', 'roles']);
  assert.ok(START_STEPS.every(Boolean));
});

test('내 정보와 서류: 비어 있는 첫 질문부터, 질문을 다 채웠으면 서류부터 연다', () => {
  const idx = (id: string) => ONBOARDING_STEPS.findIndex((s) => s.id === id);
  // 시작 흐름에서 이름, 경력 단계, 상황, 직무만 채운 사람은 그다음 질문부터
  const started: Profile = { ...emptyProfile(), name: '지우', careerStage: 'new-grad', situation: 'searching', desiredRoles: ['영업관리'] };
  assert.deepEqual(profileStart(started), { tab: 'quick', step: idx('strengths') });
  // 공백만 적힌 칸은 빈 칸으로 본다
  assert.deepEqual(profileStart({ ...started, name: '  ' }), { tab: 'quick', step: idx('name') });
  const answered: Profile = { ...started, strengths: ['꼼꼼함'], workStyle: ['혼자 깊게'], skills: ['엑셀'], motivation: '영업 숫자를 내 손으로 키우기' };
  assert.deepEqual(profileStart(answered), { tab: 'docs', step: 0 });
  assert.deepEqual(profileStart({ ...answered, resumeText: '이력서' }), { tab: 'quick', step: 0 });
});
