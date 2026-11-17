import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildResume,
  commonLayout,
  copyVersionTo,
  defaultResumeInfo,
  docForLayout,
  emptyProfile,
  figuresFirst,
  goalDraft,
  hasFigure,
  layoutFor,
  mergeEntry,
  postingKeyLines,
  recordVersion,
  suggestExperienceOrder,
  upsertDraft,
  versionExperienceTitles,
  versionsOf,
  versionTitle,
  withAppliedVersion,
  type Profile,
} from '../src/index.ts';

const toss = { id: 'g1', company: '토스', role: '서비스 기획' };
const kakao = { id: 'g2', company: '카카오', role: 'PM' };

const profile = (): Profile => ({
  ...emptyProfile(),
  name: '이서연',
  desiredRoles: ['서비스 기획'],
  experiences: [
    { id: 'e1', title: '사내 메신저 개편', org: 'A사', period: '2022.01~2022.12', situation: '알림이 너무 많다는 불만이 있었다.', action: '알림 설정 화면을 다시 기획했다.', result: '알림 끄기 비율이 40% 줄었다.', skills: ['Figma'], role: '기획 리드' },
    { id: 'e2', title: '간편결제 전환율 개선', org: 'A사', period: '2023.03~2023.09', situation: '결제 단계에서 이탈이 많았다.', action: 'SQL로 단계별 이탈을 보고 화면 순서를 바꿨다.', result: '결제 전환율이 12% 올랐다.', skills: ['SQL', 'Amplitude'] },
    { id: 'e3', title: '사내 스터디 운영', org: '', period: '', situation: '', action: '주 1회 기획 스터디를 열었다.', result: '', skills: [] },
  ],
});

const POSTING = `[주요 업무]
- 토스 결제 서비스 기획
[자격요건]
- 결제 서비스 기획 경험 3년 이상
- SQL로 데이터를 직접 보고 판단하신 분
[우대사항]
- Amplitude 같은 분석 도구 경험`;

test('성과 숫자는 단위가 붙은 숫자만 보고 연도는 넣지 않는다', () => {
  assert.equal(hasFigure('전환율 12% 상승'), true);
  assert.equal(hasFigure('가입자 3만 명'), true);
  assert.equal(hasFigure('2023년에 맡았다'), false);
  assert.deepEqual(figuresFirst(['배경', '30% 감소', '방법']), ['30% 감소', '배경', '방법']);
});

test('숫자 앞으로 보기는 문장마다 나눠 숫자가 있는 줄을 먼저 둔다', () => {
  const p = profile();
  const info = { ...defaultResumeInfo(p), leadNumbers: true };
  const exp = buildResume(p, info).sections.find((s) => s.key === 'experience');
  assert.ok(exp && exp.kind === 'entries');
  assert.equal(exp.entries[0].bullets[0], '알림 끄기 비율이 40% 줄었다.');
  assert.equal(exp.entries[0].parts?.role, '기획 리드');
  assert.deepEqual(exp.entries[0].parts?.result, ['알림 끄기 비율이 40% 줄었다.']);
});

test('경험 순서를 정해 주면 그 카드만 그 순서대로 넣는다', () => {
  const p = profile();
  const doc = buildResume(p, defaultResumeInfo(p), { experienceIds: ['e2', 'e1'] });
  const exp = doc.sections.find((s) => s.key === 'experience');
  assert.ok(exp && exp.kind === 'entries');
  assert.deepEqual(exp.entries.map((e) => e.title), ['간편결제 전환율 개선', '사내 메신저 개편']);
});

test('PDF를 받으면 버전을 남기고, 같은 내용으로 또 받으면 새로 만들지 않는다', () => {
  const p = profile();
  const layout = { ...commonLayout(p), template: 'career' as const };
  const a = recordVersion([], { p, goal: toss, layout, how: 'pdf', at: '2026-10-01T00:00:00Z', id: 'v1' });
  assert.equal(a.created, true);
  assert.equal(a.version.doc?.photo, undefined);
  const b = recordVersion(a.list, { p, goal: toss, layout, how: 'word', at: '2026-10-02T00:00:00Z', id: 'v2' });
  assert.equal(b.created, false);
  assert.equal(b.list.length, 1);
  assert.equal(b.version.how, 'word');
  const c = recordVersion(b.list, { p, goal: toss, layout: { ...layout, experienceIds: ['e2', 'e1'] }, how: 'pdf', at: '2026-10-03T00:00:00Z', id: 'v3' });
  assert.equal(c.created, true);
  assert.deepEqual(versionExperienceTitles(versionsOf(c.list, 'g1')[0]), ['간편결제 전환율 개선', '사내 메신저 개편']);
});

test('지원했다고 표시하면 받은 버전을 낸 버전으로, 받은 게 없으면 지금 모양을 남긴다', () => {
  const p = profile();
  const applied = withAppliedVersion(p, toss, '2026-10-05T00:00:00Z', 'v1');
  const v = versionsOf(applied.resumeVersions, 'g1');
  assert.equal(v.length, 1);
  assert.equal(v[0].submittedAt, '2026-10-05T00:00:00Z');
  assert.equal(versionTitle(v[0]), '토스에 낸 버전');

  const exported = recordVersion([], { p, goal: kakao, layout: commonLayout(p), how: 'pdf', at: '2026-10-01T00:00:00Z', id: 'k1' });
  const p2 = withAppliedVersion({ ...p, resumeVersions: exported.list }, kakao, '2026-10-06T00:00:00Z', 'k2');
  assert.equal(p2.resumeVersions?.length, 1);
  assert.equal(p2.resumeVersions?.[0].id, 'k1');
  assert.equal(p2.resumeVersions?.[0].submittedAt, '2026-10-06T00:00:00Z');

  // 넣을 내용이 없으면 버전을 만들지 않는다
  const blank = withAppliedVersion(emptyProfile(), toss, '2026-10-05T00:00:00Z', 'x');
  assert.equal(blank.resumeVersions, undefined);
});

test('회사마다 고치는 중을 두고, 남긴 버전을 다른 회사용으로 복제한다', () => {
  const p = profile();
  const list = upsertDraft([], toss, { ...commonLayout(p), experienceIds: ['e2', 'e1'], leadNumbers: true }, '2026-10-01T00:00:00Z');
  const withDraft = { ...p, resumeVersions: list };
  assert.deepEqual(layoutFor(withDraft, 'g1').experienceIds, ['e2', 'e1']);
  assert.deepEqual(layoutFor(withDraft, 'g2').experienceIds, ['e1', 'e2', 'e3']);
  assert.equal(versionsOf(list).length, 0);
  assert.equal(versionTitle(goalDraft(list, 'g1')!), '토스용으로 고치는 중');

  const rec = recordVersion(list, { p: withDraft, goal: toss, layout: layoutFor(withDraft, 'g1'), how: 'pdf', at: '2026-10-02T00:00:00Z', id: 'v1' });
  const copied = copyVersionTo(rec.list, rec.version, kakao, '2026-10-03T00:00:00Z');
  const d = goalDraft(copied, 'g2');
  assert.ok(d);
  assert.deepEqual(d.experienceIds, ['e2', 'e1']);
  assert.equal(d.leadNumbers, true);
  assert.equal(d.company, '카카오');
  // 복제해도 토스에 남긴 버전은 그대로
  assert.equal(versionsOf(copied, 'g1').length, 1);
  assert.equal(docForLayout(withDraft, d).sections.length > 0, true);
});

test('공고의 자격요건과 우대사항 줄을 나눠 읽는다', () => {
  const lines = postingKeyLines(POSTING);
  assert.deepEqual(lines.required, ['- 결제 서비스 기획 경험 3년 이상', '- SQL로 데이터를 직접 보고 판단하신 분']);
  assert.deepEqual(lines.preferred, ['- Amplitude 같은 분석 도구 경험']);
});

test('공고 요건에 가까운 경험을 위로 올리고 이유를 붙인다', () => {
  const p = profile();
  const hints = suggestExperienceOrder(p.experiences, { postingText: POSTING });
  assert.equal(hints[0].id, 'e2');
  assert.ok(hints[0].reasons.some((r) => r.includes('자격요건') && r.includes('SQL')));
  assert.ok(hints[0].reasons.some((r) => r.includes('우대사항') && r.includes('Amplitude')));
  // 공고가 없으면 지금 순서 그대로
  assert.deepEqual(suggestExperienceOrder(p.experiences, { postingText: '' }).map((h) => h.id), ['e1', 'e2', 'e3']);
});

test('나와 비교하기에서 요건에 이어 둔 카드를 먼저 올린다', () => {
  const p = profile();
  const roadmap = { createdAt: '', gaps: [{ target: '사용자 불만을 줄인 경험', meaning: '', kind: 'requirement' as const, tier: 'required' as const, sourceQuote: null, coverage: 'covered' as const, cardIds: ['e3'], comment: '' }] };
  const hints = suggestExperienceOrder(p.experiences, { postingText: '', roadmap });
  assert.equal(hints[0].id, 'e3');
  assert.match(hints[0].reasons[0], /자격요건 "사용자 불만을 줄인 경험"/);
});

test('버전 목록은 기기끼리 id로 합친다', () => {
  const p = profile();
  const a = recordVersion([], { p, goal: toss, layout: commonLayout(p), how: 'pdf', at: '2026-10-01T00:00:00Z', id: 'v1' }).list;
  const b = recordVersion([], { p, goal: kakao, layout: commonLayout(p), how: 'pdf', at: '2026-10-02T00:00:00Z', id: 'v2' }).list;
  const local = { value: { ...p, resumeVersions: a }, at: '2026-10-01T00:00:00Z', items: { resumeVersions: { v1: { at: '2026-10-01T00:00:00Z' } } } };
  const remote = { value: { ...p, resumeVersions: b }, at: '2026-10-02T00:00:00Z', items: { resumeVersions: { v2: { at: '2026-10-02T00:00:00Z' } } } };
  const m = mergeEntry('cc.profile.v1', local, remote)!;
  const ids = ((m.value as Profile).resumeVersions ?? []).map((v) => v.id).sort();
  assert.deepEqual(ids, ['v1', 'v2']);
});
