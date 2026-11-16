import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deadlineLabel, deadlineTime, deadlineTimeOf, koreanTime, mergeDeadlineReminders, nearestSavedDeadline, preferredCerts, savedDeadlineDigest, waitingPrepTopic, localDay, type JobPosting, type ReminderPlan } from '../src/index.ts';

// 2026-10-20(화) 낮 12시, 기기 시간대
const now = new Date(2026, 9, 20, 12, 0);

const job = (over: Partial<JobPosting>): JobPosting => ({
  id: 'j1',
  company: '(주)토스',
  role: '퍼포먼스 마케터',
  location: '서울',
  employment: '정규직',
  career: '신입',
  fields: [],
  skills: [],
  source: '사람인',
  url: 'https://example.com/1',
  deadline: '2026-10-23',
  postedAt: '2026-10-10T00:00:00Z',
  collectedAt: '2026-10-10T00:00:00Z',
  color: '#eee',
  postingText: '',
  hasDetail: false,
  ...over,
});

test('마감 시각 읽기: 접수 기간과 마감 줄에서만, 근무 시간은 버린다', () => {
  assert.equal(deadlineTime('접수기간 : 2026.10.13(월) ~ 2026.10.24(금) 18:00'), '18:00');
  assert.equal(deadlineTime('서류 마감: 10월 24일 오후 6시'), '18:00');
  assert.equal(deadlineTime('10월 24일(금) 15시까지 온라인 접수'), '15:00');
  assert.equal(deadlineTime('[접수기간]\n2026. 10. 13. ~ 10. 24. 오후 2시 30분'), '14:30');
  assert.equal(deadlineTime('마감일 2026-10-24 11:59 PM'), '23:59');
  assert.equal(deadlineTime('접수 마감 10.24 24:00'), '23:59', '밤 12시는 하루 끝');
  assert.equal(deadlineTime('근무일시 : 주간 08:30~20:30\n근무 요일/시간 : 주5일(월~금) 09:00 ~ 18:00'), null);
  assert.equal(deadlineTime('접수기간 2주간 진행'), null, '"2주간"은 시각이 아니다');
  assert.equal(deadlineTime('면접 일시: 11월 3일 14:00'), null);
  assert.equal(deadlineTime(''), null);
});

test('마감 시각: 공고 서버 값, 마감일에 붙은 시각, 원문 순서', () => {
  assert.equal(deadlineTimeOf({ deadline: '2026-10-24', deadlineTime: '17:00', postingText: '마감 18:00' }), '17:00');
  assert.equal(deadlineTimeOf({ deadline: '2026-10-24T18:00:00', postingText: '' }), '18:00');
  assert.equal(deadlineTimeOf({ deadline: '2026-10-24T23:59:59', postingText: '' }), null);
  assert.equal(deadlineTimeOf({ deadline: '2026-10-24', postingText: '접수 마감 오후 6시' }), '18:00');
});

test('마감 시각 말: 밤 12시가 아니면 요일과 시각까지', () => {
  assert.equal(koreanTime('18:00'), '오후 6시');
  assert.equal(koreanTime('12:00'), '낮 12시');
  assert.equal(koreanTime('09:30'), '오전 9시 30분');
  const at = (deadline: string, t: string | null) => deadlineLabel({ deadline, deadlineTime: t }, now);
  assert.equal(at('2026-10-20', '18:00'), '오늘 오후 6시 마감');
  assert.equal(at('2026-10-20', '10:00'), '오늘 오전 10시에 마감됐어요');
  assert.equal(at('2026-10-21', '18:00'), '내일 오후 6시 마감');
  assert.equal(at('2026-10-23', '18:00'), '금요일 오후 6시 마감');
  assert.equal(at('2026-11-05', '18:00'), '11월 5일 오후 6시 마감');
  assert.equal(at('2026-10-23', null), null, '시각을 모르면 D-day만');
  assert.equal(at('2026-10-23', '23:59'), null, '밤 12시 마감은 따로 말하지 않는다');
  assert.equal(at('2026-10-19', '18:00'), null, '지난 공고');
});

test('저장한 공고 마감 알림: 하루에 하나로 묶고, 낮 마감은 그날 아침에도', () => {
  const saved = [
    job({ id: 'a', company: '토스', deadline: '2026-10-23', deadlineTime: '18:00' }),
    job({ id: 'b', company: '당근', role: '브랜드 마케터', deadline: '2026-10-23' }),
    job({ id: 'c', company: '쿠팡', deadline: '2026-11-30' }),
  ];
  const r = savedDeadlineDigest(saved, [], {}, now);
  const days = r.map((x) => localDay(x.at));
  assert.equal(new Set(days).size, days.length, '하루에 하나');
  const eve = r.find((x) => localDay(x.at) === '2026-10-22')!;
  assert.equal(new Date(eve.at).getHours(), 20, '전날 저녁 8시');
  assert.equal(eve.title, '내일 마감 공고 2개, 하나는 오후 6시예요');
  assert.match(eve.body, /토스, 당근/);
  const morning = r.find((x) => localDay(x.at) === '2026-10-23')!;
  assert.equal(new Date(morning.at).getHours(), 8, '낮 마감은 그날 아침');
  assert.equal(morning.title, '토스 공고, 오늘 오후 6시 마감이에요');
  assert.ok(!r.some((x) => localDay(x.at) === '2026-11-30'), '밤 12시 마감은 그날 아침에 다시 알리지 않는다');
  assert.ok(r.some((x) => localDay(x.at) === '2026-11-29'));
  for (const x of r) {
    assert.ok(x.title.length <= 80 && x.body.length <= 200);
    assert.doesNotMatch(x.title + x.body, /·|기준|근거|자소서를 (써|맞춰)/);
  }
});

test('저장한 공고 마감 알림: 경험 카드와 이어지면 같은 문구, 목표로 만든 공고와 지난 공고는 빼기', () => {
  const cards = [{ title: '앱 광고 성과 분석', skills: ['GA4'] }];
  const saved = [job({ id: 'a', company: '토스', skills: ['GA4'], deadline: '2026-10-22' }), job({ id: 'g', company: '네이버', role: '마케터', url: 'https://example.com/g', deadline: '2026-10-22' }), job({ id: 'old', deadline: '2026-10-01' })];
  const goals = [{ company: '네이버', role: '마케터', posting: { source: '사람인', url: 'https://example.com/g', deadline: '2026-10-22' } }];
  const r = savedDeadlineDigest(saved, goals, { cards }, now);
  assert.equal(r.length, 1);
  assert.equal(r[0].title, '토스 공고, 내일 마감이에요');
  assert.match(r[0].body, /토스 공고는 "앱 광고 성과 분석" 경험을 살릴 수 있어요/);
  assert.equal(r[0].url, '/#/jobs/saved');
  const none = savedDeadlineDigest([job({ id: 'a', deadline: '2026-10-22' })], [], { cards: [] }, now);
  assert.doesNotMatch(none[0].body, /경험/, '카드가 없으면 경험 문구 없음');
});

test('저장한 공고 알림을 같은 날 목표 마감 알림에 합친다', () => {
  const base: ReminderPlan[] = [{ id: 'doc1-g1', at: new Date(2026, 9, 22, 20).toISOString(), title: '내일 네이버 서류 마감이에요', body: '오늘 밤에 미리 제출해 두면 마음이 편해요.', url: '/#/goal/g1' }];
  const saved = savedDeadlineDigest([job({ id: 'a', company: '토스', deadline: '2026-10-23', deadlineTime: '18:00' })], [], {}, now);
  const merged = mergeDeadlineReminders(base, saved);
  const onDay = merged.filter((x) => localDay(x.at) === '2026-10-22');
  assert.equal(onDay.length, 1, '같은 날은 하나만');
  assert.match(onDay[0].body, /저장한 토스 공고도 내일 오후 6시 마감이에요/);
  assert.ok(merged.some((x) => x.id === 'saved-dl-2026-10-23'), '다른 날은 그대로');
});

test('오늘 화면: 가장 가까운 저장 공고 하나', () => {
  const saved = [job({ id: 'a', deadline: '2026-10-24' }), job({ id: 'b', company: '당근', deadline: '2026-10-23', deadlineTime: '18:00' }), job({ id: 'c', deadline: '2026-12-01' })];
  const n = nearestSavedDeadline(saved, [], now)!;
  assert.equal(n.job.id, 'b');
  assert.equal(n.label, '금요일 오후 6시 마감');
  assert.equal(nearestSavedDeadline([job({ id: 'a', deadline: '2026-10-24' })], [], now)!.label, 'D-4 마감');
  assert.equal(nearestSavedDeadline([job({ id: 'c', deadline: '2026-12-01' })], [], now), null, '일주일 넘게 남으면 없음');
  assert.equal(nearestSavedDeadline([job({ id: 'd', deadline: '2026-10-20', deadlineTime: '10:00' })], [], now), null, '오늘 이미 닫힌 공고');
});

test('우대 자격증: 우대사항에만 있고 내게 없는 것', () => {
  const text = ['[자격요건]', '- 정보처리기사 필수', '[우대사항]', 'ㆍ관련 자격증 보유자', 'ㆍ품질경영산업기사, 품질경영기사 소지자', 'ㆍ컴활 1급', '[복지]', '- 전기기사 수당 지원'].join('\n');
  const c = preferredCerts(text);
  assert.deepEqual(
    c.map((x) => x.name),
    ['품질경영산업기사', '품질경영기사', '컴퓨터활용능력 1급'],
  );
  assert.equal(c[0].site?.url, 'https://www.q-net.or.kr');
  assert.equal(c[2].site?.url, 'https://license.korcham.net');
  assert.deepEqual(
    preferredCerts(text, [{ name: '품질경영기사', date: '' }]).map((x) => x.name),
    ['컴퓨터활용능력 1급'],
    '기사가 있으면 같은 갈래 산업기사도 채운 것',
  );
  assert.deepEqual(preferredCerts('품질경영(산업)기사 소지자 우대').map((x) => x.name), ['품질경영기사', '품질경영산업기사']);
  assert.deepEqual(preferredCerts('운전기사 우대'), []);
  assert.deepEqual(preferredCerts(''), []);
});

test('기다리는 동안 다듬을 질문: 이력에 해당하는 게 있을 때만', () => {
  const base = { experiences: [], resumeText: '', resumeInfo: undefined };
  const exp = (period: string, title = '생산관리') => ({ id: 'e', title, org: 'A사', period, situation: '', action: '', result: '', skills: [] });
  assert.equal(waitingPrepTopic(base, now), null);
  assert.equal(waitingPrepTopic({ ...base, experiences: [exp('2025.11 ~ 2026.06', '생산관리 계약직')] }, now), 'both');
  assert.equal(waitingPrepTopic({ ...base, experiences: [exp('2025.11 ~ 2026.09')] }, now), null, '끝난 지 석 달 안');
  assert.equal(waitingPrepTopic({ ...base, experiences: [exp('2024.03 ~ 현재', '품질 계약직')] }, now), 'contract-end');
  assert.equal(waitingPrepTopic({ ...base, experiences: [exp('2025년 1월 - 2025년 12월')] }, now), 'gap');
});
