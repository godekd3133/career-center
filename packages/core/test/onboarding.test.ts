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

test('게임 분야: 세부 직무와 직무마다 다른 도구, 예전 "게임 개발"은 그대로 둔다', async () => {
  const { broadRoleFamily, ROLE_MATCH } = await import('../src/index.ts');
  const game = ROLE_FAMILIES.find((f) => f.id === 'game')!;
  for (const r of ['게임 클라이언트 개발', '게임 서버 개발', '게임 기획', '게임 PD', '게임 사업 PM', '게임 원화', '게임 QA']) assert.ok(game.roles.includes(r), r);
  // 직무 이름에 빗금이나 가운뎃점을 쓰지 않는다. 게임 세부 직무는 모두 공고 맞추기 표가 있다
  for (const r of game.roles) {
    assert.ok(!/[/·]/.test(r), r);
    assert.ok(ROLE_MATCH[r], r);
  }
  assert.ok(!ROLE_FAMILIES.find((f) => f.id === 'dev')!.roles.includes('게임 개발'));
  const srv = toolSuggestions(['게임 서버 개발']);
  for (const t of ['C++', 'Go', 'Java', 'Node.js']) assert.ok(srv.includes(t), t);
  assert.deepEqual(toolSuggestions(['게임 클라이언트 개발']).slice(0, 2), ['Unity', 'Unreal']);
  assert.ok(toolSuggestions(['게임 3D 아트']).includes('Maya'));
  // 예전에 "게임 개발"을 고른 사람: 게임 분야로 보고 세부 직무를 권한다
  assert.deepEqual(familiesOf(['게임 개발']).map((f) => f.id), ['game']);
  assert.ok(toolSuggestions(['게임 개발']).includes('Unity'));
  assert.equal(broadRoleFamily(['게임 개발'])?.family.id, 'game');
  assert.equal(broadRoleFamily(['게임 개발', '게임 서버 개발']), null);
  assert.equal(broadRoleFamily(['백엔드 개발']), null);
});

test('다른 분야 세부 직무: 개발, 기획, 디자인, 마케팅에 새 직무와 직무마다 다른 도구', async () => {
  const { ROLE_MATCH } = await import('../src/index.ts');
  const fam = (id: string) => ROLE_FAMILIES.find((f) => f.id === id)!;
  const added: Record<string, string[]> = {
    dev: ['데이터 분석', '데이터 사이언티스트', '임베디드 개발', '풀스택 개발'],
    plan: ['데이터 PM', '운영 기획'],
    design: ['프로덕트 디자인', 'BX 디자인', '모션 디자인', '3D 디자인'],
    marketing: ['그로스 마케팅'],
  };
  for (const [id, roles] of Object.entries(added))
    for (const r of roles) {
      assert.ok(fam(id).roles.includes(r), r);
      assert.ok(!/[/·]/.test(r), r);
      assert.ok(ROLE_MATCH[r], r);
      assert.ok(fam(id).roleTools?.[r]?.length, r);
    }
  // 새 직무는 한 분야에만 (그로스 마케팅은 마케팅에만, 데이터 분석은 개발에만)
  const all = ROLE_FAMILIES.flatMap((f) => f.roles);
  for (const r of Object.values(added).flat()) assert.equal(all.filter((x) => x === r).length, 1, r);
  // 이미 고를 수 있던 직무는 그대로 남는다 (저장된 선택이 깨지지 않게)
  for (const r of ['백엔드 개발', '프론트엔드 개발', 'AI/ML', 'UX/UI 디자인', '영상 디자인', 'CRM 마케팅', '퍼포먼스 마케팅', '서비스 기획', 'PM']) assert.ok(familiesOf([r]).length, r);
  // 도구 추천은 세부 직무 것이 먼저
  assert.deepEqual(toolSuggestions(['데이터 분석']).slice(0, 2), ['SQL', 'Python']);
  assert.ok(toolSuggestions(['임베디드 개발']).includes('RTOS'));
  assert.ok(toolSuggestions(['프로덕트 디자인']).includes('ProtoPie'));
  assert.ok(toolSuggestions(['3D 디자인']).includes('Blender'));
  assert.ok(toolSuggestions(['그로스 마케팅']).includes('AppsFlyer'));
  assert.ok(toolSuggestions(['데이터 PM']).includes('Amplitude'));
  // 세부 도구가 없는 직무는 분야 도구 그대로
  assert.deepEqual(toolSuggestions(['백엔드 개발']), fam('dev').tools);
});
