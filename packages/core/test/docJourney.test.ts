import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docJourney, goalLetterWritten, nextDocGoal } from '../src/docJourney.ts';
import { roleProbe, roleProbeNote } from '../src/discoveryProbe.ts';
import { ROLE_FAMILIES } from '../src/onboarding.ts';
import { emptyResumeAnswers, resumeSteps } from '../src/resumeBuilder.ts';
import { emptyProfile, type Experience } from '../src/types.ts';
import type { Goal } from '../src/journey.ts';

const card = (id: string): Experience => ({ id, title: '카페 주문 정리', org: '카페', period: '', situation: 's', action: 'a', result: 'r', skills: [], createdAt: '2026-12-01T00:00:00Z' });
const goal = (id: string, extra: Partial<Goal> = {}): Goal => ({ id, company: `회사${id}`, role: '백엔드 개발', postingText: '', extraNotes: '', interviewDate: '', createdAt: `2026-11-0${id}T00:00:00Z`, ...extra }) as Goal;

test('직군 목록의 모든 직무에 파고들 것이 있다', () => {
  for (const f of ROLE_FAMILIES) for (const r of f.roles) assert.ok(roleProbe(r), `${f.label} ${r}`);
});

test('직무마다 다르게 파고든다', () => {
  assert.equal(roleProbe('백엔드 개발')?.label, '개발');
  assert.equal(roleProbe('데이터 분석')?.label, '데이터');
  assert.equal(roleProbe('게임 원화')?.label, '게임 아트');
  assert.equal(roleProbe('게임 기획')?.label, '게임 기획과 운영');
  assert.equal(roleProbe('퍼포먼스 마케팅')?.label, '마케팅과 홍보');
  assert.equal(roleProbe('품질 관리')?.label, '생산과 품질');
  assert.equal(roleProbe('영상 PD')?.label, '미디어와 콘텐츠');
  // 목록에 없는 이름도 낱말로 찾는다
  assert.equal(roleProbe('iOS 앱 개발자')?.label, '개발');
  assert.equal(roleProbe(''), null);
  assert.equal(roleProbe('우주 비행사'), null);
});

test('프롬프트 안내는 같은 직군을 한 번만, 두 직무까지', () => {
  const note = roleProbeNote(['백엔드 개발', '프론트엔드 개발', '퍼포먼스 마케팅', '회계']);
  assert.match(note, /\[백엔드 개발\]/);
  assert.doesNotMatch(note, /\[프론트엔드 개발\]/);
  assert.match(note, /\[퍼포먼스 마케팅\]/);
  assert.doesNotMatch(note, /\[회계\]/);
  assert.equal(roleProbeNote([]), '');
});

test('경험이 없으면 경험 모으기부터', () => {
  const j = docJourney(emptyProfile(), []);
  assert.equal(j.current, 'experience');
  assert.equal(j.steps[0]!.href, '#/me/discover');
  assert.equal(j.steps[2]!.href, '#/jobs');
});

test('카드가 있으면 공통 이력서의 빈 칸으로, 다 채우면 공고 맞춤으로', () => {
  const p = { ...emptyProfile(), experiences: [card('c1')] };
  const j = docJourney(p, [goal('1')]);
  assert.equal(j.current, 'common');
  assert.equal(j.steps[0]!.status, '카드 1개');
  const full = {
    ...p,
    careerStage: 'new-grad',
    desiredRoles: ['백엔드 개발'],
    strengths: ['꼼꼼함'],
    skills: ['Java'],
    motivation: '서비스를 만들고 싶어요',
    resumeInfo: { ...(p.resumeInfo ?? {}), education: [{ id: 'e', school: '한국대', major: '', period: '', note: '' }] },
  } as typeof p;
  const k = docJourney(full, [goal('1')]);
  assert.equal(k.current, 'posting');
  assert.equal(k.steps[2]!.href, '#/goal/1/form');
  assert.equal(k.steps[2]!.action, '회사1 자소서 쓰기');
});

test('맞춤 자소서는 아직 안 쓴 곳 중 마감이 가까운 곳부터', () => {
  const now = new Date('2026-12-02T00:00:00Z');
  const a = goal('1', { posting: { source: '', url: '', deadline: '2026-12-20' } });
  const b = goal('2', { posting: { source: '', url: '', deadline: '2026-12-05' } });
  const c = goal('3', { tailored: [{} as never] });
  assert.equal(nextDocGoal([a, b, c], now)?.id, '2');
  // 지난 마감은 마감 없는 것과 같이 본다
  const d = goal('4', { posting: { source: '', url: '', deadline: '2026-11-01' } });
  assert.equal(nextDocGoal([a, d], now)?.id, '1');
  assert.ok(goalLetterWritten(c));
  assert.equal(nextDocGoal([goal('5', { archivedAt: 'x' })], now), null);
});

test('경험 카드가 있으면 이력서 만들기에서 경험을 다시 묻지 않는다', () => {
  const a = { ...emptyResumeAnswers(), level: '대학교', activities: ['인턴', '동아리'] };
  const ids = resumeSteps(a, { hasCards: true }).map((s) => s.id);
  for (const id of ['activities', 'pick', 'where', 'situation', 'action', 'result']) assert.ok(!ids.includes(id), id);
  assert.ok(ids.includes('skills'));
});
