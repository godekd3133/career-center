import { test } from 'node:test';
import assert from 'node:assert/strict';
import { careerOf, cleanTitle, dedupeJobs, withExperienceReason, withJosa, dday, minYears, rankJobs, scoreJob, type JobInterest, type JobPosting } from '../src/index.ts';

const now = new Date('2026-10-16T12:00:00+09:00');
const job = (over: Partial<JobPosting>): JobPosting => ({
  id: 'j1',
  company: '넥슨',
  role: '게임 서버 개발자',
  location: '경기',
  employment: '정규직',
  career: '신입',
  fields: ['개발', '서버 개발'],
  skills: [],
  source: '잡플래닛',
  url: 'https://example.com',
  deadline: '2026-10-31',
  postedAt: '2026-10-10T00:00:00Z',
  collectedAt: '2026-10-10T00:00:00Z',
  color: '#eee',
  postingText: 'C# 기반 서버 개발',
  hasDetail: false,
  ...over,
});
const me: JobInterest = { roles: ['서버 개발자'], skills: ['C#', 'Unity'], careerStage: 'new-grad', location: '' };

test('cleanTitle: 회사 머리표와 겹괄호 정리', () => {
  assert.equal(cleanTitle('[쉐어밸류] 백엔드 개발팀 리더 채용', '(주)쉐어밸류'), '백엔드 개발팀 리더 채용');
  assert.equal(cleanTitle('[[[DBA/postgresql DB/즉시]]]', '(주)굿씽크'), 'DBA/postgresql DB/즉시');
  assert.equal(cleanTitle('[경력] 서버  개발자', '넥슨'), '[경력] 서버 개발자');
  assert.equal(cleanTitle('(주)아이지 유니티3d 개발자 신입 채용', '(주)아이지'), '유니티3d 개발자 신입 채용');
  assert.equal(cleanTitle('38. Frontend Engineer (Junior) -베스트 네트워크', '베스트 네트워크'), 'Frontend Engineer (Junior)');
});

test('dday', () => {
  assert.equal(dday('2026-10-16', now), '오늘 마감');
  assert.equal(dday('2026-10-19', now), 'D-3');
  assert.equal(dday('2026-10-10', now), '마감');
  assert.equal(dday(null, now), '상시');
  assert.equal(dday('2069-12-31', now), '상시');
});

test('minYears', () => {
  assert.equal(minYears('신입'), 0);
  assert.equal(minYears('5년↑'), 5);
  assert.equal(minYears(''), null);
  assert.equal(minYears('경력'), 1);
  assert.equal(careerOf('', 'Java 백엔드 개발자 (6년 이상)'), '6년↑');
  assert.equal(careerOf('', '웹 개발자(경력)'), '경력');
  assert.equal(careerOf('신입', '아무 제목'), '신입');
  assert.equal(careerOf('', 'Frontend Engineer Sr.'), '경력');
  assert.equal(careerOf('', 'Frontend Engineer (Junior)'), '주니어');
});

test('scoreJob: 직무, 기술, 신입 여부가 이유로 남는다', () => {
  const s = scoreJob(job({}), me, now);
  assert.ok(s.score >= 45);
  assert.ok(s.reasons.some((r) => r.includes('서버 개발자')));
  assert.ok(s.reasons.some((r) => r.includes('C#')));
  assert.ok(s.reasons.includes('신입도 지원할 수 있어요'));
});

test('scoreJob: 연차가 높거나 상관없는 공고는 추천하지 않는다', () => {
  const senior = scoreJob(job({ role: '서버 개발자', career: '7년↑', postingText: '' }), me, now);
  assert.ok(senior.score < 20);
  const unrelated = scoreJob(job({ role: '홀 서빙', fields: ['외식'], postingText: '' }), me, now);
  assert.equal(unrelated.score, 0);
  assert.equal(scoreJob(job({ deadline: '2026-10-01' }), me, now).score, -100);
});

test('rankJobs: 중복 없이 점수순', () => {
  const list = rankJobs([job({ id: 'a', role: '서버 개발', postingText: '' }), job({ id: 'b' }), job({ id: 'b' })], me, now);
  assert.deepEqual(
    list.map((j) => j.id),
    ['b', 'a'],
  );
});

test('dedupeJobs: 사이트만 다른 같은 공고는 요건 있는 쪽 하나만', () => {
  const a = job({ id: 'jp-1', company: '(주)넥스트그라운드', role: '백엔드 개발자 (전환형 인턴)' });
  const b = job({ id: 'jk-1', company: '㈜넥스트그라운드', role: '백엔드 개발자(전환형 인턴)', hasDetail: true });
  assert.deepEqual(
    dedupeJobs([a, b]).map((j) => j.id),
    ['jk-1'],
  );
  assert.equal(cleanTitle('주니어 백엔드 개발자 - 베스트 네트워크(주)', '베스트 네트워크'), '주니어 백엔드 개발자');
});

test('withJosa: 받침에 맞춘 조사', () => {
  assert.equal(withJosa('백엔드 개발', '과', '와'), '백엔드 개발과');
  assert.equal(withJosa('서버 개발자', '과', '와'), '서버 개발자와');
});

test('경험 카드와 이어지는 공고는 그 경험을 이유로 먼저 보여 준다', () => {
  const cards = [{ title: '동아리 예약 서비스 중복 예약 해결', skills: ['MySQL', 'Spring'] }, { title: '카페 아르바이트', skills: [] }];
  const j = withExperienceReason({ ...job({ postingText: 'Spring Boot와 MySQL로 주문 시스템 개발' }), reasons: ['찾고 있는 서버 개발자 자리예요'] }, cards);
  assert.equal(j.reasons[0], '"동아리 예약 서비스 중복 예약…" 경험을 살릴 수 있어요');
  assert.equal(withExperienceReason({ ...job({ postingText: '', role: '홀 서빙' }), reasons: undefined as string[] | undefined }, cards).reasons, undefined);
});
