import { test } from 'node:test';
import assert from 'node:assert/strict';
import { careerOf, interestQueries, cleanTitle, dedupeJobs, postingPeriod, sizeHint, sortJobs, filled, isGoalJob, roleKeyword, roleTitle, seniorTitle, withExperienceReason, withJosa, dday, minYears, rankJobs, scoreJob, type JobInterest, type JobPosting } from '../src/index.ts';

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

test('dday: 마감 시각을 알면 그 시각이 지나면 마감, 정렬에서도 빠진다', () => {
  const day = (h: number, m = 0) => new Date(2026, 9, 16, h, m);
  const six = job({ id: 'six', deadline: '2026-10-16', deadlineTime: '18:00' });
  assert.equal(dday(six, day(17, 59)), '오늘 마감');
  assert.equal(dday(six, day(18, 1)), '마감');
  // 원문에서 읽은 시각도 본다
  const text = job({ id: 'text', deadline: '2026-10-16', postingText: '접수기간 : 10.13 ~ 10.16(금) 18:00' });
  assert.equal(dday(text, day(19)), '마감');
  // 시각을 모르면 밤 12시까지
  assert.equal(dday(job({ id: 'night', deadline: '2026-10-16' }), day(23, 30)), '오늘 마감');
  assert.equal(dday('2026-10-16', day(19)), '오늘 마감');
  assert.equal(dday(six, new Date(2026, 9, 15, 20)), 'D-1');
  const ids = sortJobs([six, job({ id: 'night', deadline: '2026-10-16' })], 'deadline', me, day(19)).map((j) => j.id);
  assert.deepEqual(ids, ['night']);
  assert.equal(scoreJob(six, me, day(19)).score, -100);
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

test('roleKeyword: 공고 제목에서 직무 이름만', () => {
  assert.equal(roleKeyword('[신입] Java/Spring 웹 개발자'), 'Java/Spring 웹 개발자');
  assert.equal(roleKeyword('백엔드 개발자 (전환형 인턴)'), '백엔드 개발자');
  assert.equal(roleKeyword('서버 개발자 채용'), '서버 개발자');
  assert.equal(roleKeyword('[신입]'), '[신입]');
});

test('scoreJob: 신입에게 연차 높은 공고와 시니어 직함은 추천하지 않는다', () => {
  assert.equal(scoreJob(job({ career: '11년~20년' }), me, now).score, 0);
  assert.equal(scoreJob(job({ career: '3년~10년' }), me, now).score, 0);
  assert.equal(scoreJob(job({ role: 'Staff 서버 개발자', career: '' }), me, now).score, 0);
  assert.equal(scoreJob(job({ role: '서버 개발 Manager', career: '' }), me, now).score, 0);
  // 주니어는 3년까지 본다
  assert.ok(scoreJob(job({ career: '3년~10년' }), { ...me, careerStage: 'junior' }, now).score >= 20);
  // 경력 단계를 안 정했으면 거르지 않는다
  assert.ok(scoreJob(job({ career: '11년~20년' }), { ...me, careerStage: '' }, now).score >= 20);
  assert.ok(seniorTitle('Senior Backend Engineer'));
  assert.ok(seniorTitle('게임 서버 팀장'));
  assert.ok(!seniorTitle('Product Manager'));
  assert.ok(seniorTitle('Group Product Manager (Retail Product)'));
  assert.ok(seniorTitle('Senior Product Manager'));
  assert.ok(!seniorTitle('Java/Spring 웹 개발자'));
});

test('scoreJob: 영문 직무도 조사 없이 자연스러운 이유', () => {
  const s = scoreJob(job({ role: 'ML 엔지니어', fields: ['AI'], postingText: '' }), { ...me, roles: ['AI/ML'], skills: [] }, now);
  assert.ok(s.reasons.includes('찾고 있는 AI/ML 일과 가까워요'));
  assert.ok(!s.reasons.some((r) => r.includes('ML와')));
});

test('isGoalJob: 목표로 만든 공고는 원문 주소나 회사와 직무로 알아본다', () => {
  const posting = job({ company: '(주)넥슨', role: '[신입] Java/Spring 웹 개발자', url: 'https://ex.com/1' });
  // 다른 사이트에 올라온 같은 공고
  assert.ok(isGoalJob(posting, [{ company: '넥슨', role: 'Java/Spring 웹 개발자', posting: { source: 'x', url: 'https://ex.com/9', deadline: null } }]));
  // 같은 주소, 같은 직무
  assert.ok(isGoalJob(posting, [{ company: '넥슨', role: 'Java/Spring 웹 개발자', posting: { source: 'x', url: 'https://ex.com/1', deadline: null } }]));
  assert.ok(!isGoalJob(posting, [{ company: '넥슨', role: '게임 기획자' }]));
});

test('isGoalJob: 같은 공고의 다른 직무, 신입과 경력은 따로 만든다', () => {
  const goal = { company: '넥슨', role: '서버 개발자', posting: { source: 'x', url: 'https://ex.com/1', deadline: null, role: '[신입] 서버 개발자', career: '신입' } };
  // 그림 공고에서 다른 직무를 고른 경우 (주소는 같다)
  assert.ok(!isGoalJob(job({ company: '넥슨', role: '클라이언트 개발자', url: 'https://ex.com/1' }), [goal]));
  // 직무 키워드만 같은 다른 직무
  assert.ok(!isGoalJob(job({ company: '넥슨', role: '서버 개발자 (게임 플랫폼)', url: 'https://ex.com/2' }), [goal]));
  // 신입 공고로 만든 목표가 있어도 경력 공고는 따로
  assert.ok(!isGoalJob(job({ company: '넥슨', role: '[경력] 서버 개발자', url: 'https://ex.com/3', career: '경력 3년 이상' }), [goal]));
  // 같은 신입 공고가 다른 사이트에 올라온 경우는 같은 목표
  assert.ok(isGoalJob(job({ company: '(주)넥슨', role: '[신입] 서버 개발자', url: 'https://ex.com/4', career: '신입' }), [goal]));
  // 경력 무관은 갈리지 않는다
  assert.ok(isGoalJob(job({ company: '넥슨', role: '서버 개발자', url: 'https://ex.com/5', career: '경력무관' }), [goal]));
});

test('roleTitle: 앞 꼬리표만 뗀다', () => {
  assert.equal(roleTitle('[신입] Java/Spring 웹 개발자'), 'Java/Spring 웹 개발자');
  assert.equal(roleTitle('[경력][서울] 백엔드 개발자 (Kotlin)'), '백엔드 개발자 (Kotlin)');
  assert.equal(roleTitle('서버 개발자'), '서버 개발자');
  assert.equal(roleTitle('[신입]'), '[신입]');
});

test('filled: 빈 칸 표시는 빈 문자열로', () => {
  assert.equal(filled('미입력'), '');
  assert.equal(filled(' - '), '');
  assert.equal(filled(undefined), '');
  assert.equal(filled('서울 강남구'), '서울 강남구');
});

test('정렬: 추천순, 마감 임박순, 기업 규모순, 마감은 빼기', () => {
  const a = job({ id: 'a', deadline: '2026-11-30', size: '중소기업', collectedAt: '2026-10-15T00:00:00Z' });
  const b = job({ id: 'b', deadline: '2026-10-20', size: '대기업', role: '홀 서빙', fields: [], postingText: '', collectedAt: '2026-10-14T00:00:00Z' });
  const c = job({ id: 'c', deadline: null, size: null, collectedAt: '2026-10-16T00:00:00Z' });
  const gone = job({ id: 'x', deadline: '2026-10-01' });
  const ids = (s: Parameters<typeof sortJobs>[1]) => sortJobs([a, b, c, gone], s, me, now).map((j) => j.id);
  assert.deepEqual(ids('deadline'), ['b', 'a', 'c']);
  assert.deepEqual(ids('size'), ['b', 'a', 'c']);
  assert.deepEqual(ids('newest'), ['c', 'a', 'b']);
  assert.equal(ids('fit').at(-1), 'b', '맞지 않는 공고는 추천순 맨 뒤');
});

test('공고 기간과 규모 짐작', () => {
  assert.equal(postingPeriod({ postedAt: '2026-10-16T07:00:00+09:00', collectedAt: '', deadline: '2026-11-14' }, now), '10월 16일 ~ 11월 14일');
  assert.equal(postingPeriod({ postedAt: '2026-10-16T07:00:00+09:00', collectedAt: '', deadline: null }, now), '10월 16일부터 상시');
  assert.equal(sizeHint('한국소재융합연구원'), '공공기관');
  assert.equal(sizeHint('(주)케이티아이에스'), '대기업', 'KT 계열사');
  assert.equal(sizeHint('(주)쎈큐'), null);
  assert.equal(sizeHint('삼성전자'), '대기업');
  assert.equal(sizeHint('아람북스'), null);
});

test('isNewSince: 회사 채용 사이트 공고는 올린 날짜 단위로, 날짜를 모르면 새 공고가 아니다', async () => {
  const { isNewSince } = await import('../src/jobs.ts');
  const since = Date.parse('2026-10-19T03:00:00+09:00');
  assert.ok(isNewSince({ id: 'career-samsung-1', postedAt: '2026-10-19T00:00:00+09:00', collectedAt: '2026-10-19T00:00:00+09:00' }, since));
  assert.ok(!isNewSince({ id: 'career-samsung-2', postedAt: '2026-10-18T00:00:00+09:00', collectedAt: '' }, since));
  assert.ok(!isNewSince({ id: 'career-wd-kla-1', postedAt: '', collectedAt: '' }, since));
  assert.ok(isNewSince({ id: 'saramin-1', postedAt: '', collectedAt: '2026-10-19T04:00:00+09:00' }, since));
});

test('경력 조건: 사이트 값과 제목 중 엄격한 쪽, 직무가 안 맞으면 기술 하나로는 추천하지 않는다', () => {
  assert.equal(careerOf('신입/경력', '[하이엠솔루텍] 기술영업 담당자 모집(경력)'), '경력');
  assert.equal(careerOf('신입/경력', '백엔드 개발 리더 (5년 이상)'), '5년↑');
  assert.equal(careerOf('경력', '신입 환영'), '경력');
  const job = (role: string, extra: Partial<JobPosting> = {}): JobPosting => ({ id: role, company: 'A', role, location: '', employment: '', career: '', fields: [], skills: [], source: '', url: '', deadline: null, postedAt: '', collectedAt: '', color: '', postingText: '', hasDetail: false, ...extra });
  const da = { roles: ['데이터 분석'], skills: ['SQL'], careerStage: 'new-grad' } as JobInterest;
  assert.equal(scoreJob(job('셀러 세일즈 매니저', { postingText: 'SQL 활용' }), da).score, 0, '기술 하나만 맞음');
  assert.ok(scoreJob(job('데이터 분석가 신입'), da).score >= 20);
  assert.ok(scoreJob(job('물류 데이터 관리'), da).score < 20, '낱말 하나만 맞으면 낮게');
  assert.equal(scoreJob(job('국방전문분석관(박사)'), da).score, 0);
  const jr = { roles: ['백엔드'], skills: ['Java'], careerStage: 'junior' } as JobInterest;
  assert.equal(scoreJob(job('백엔드 개발 전환형 인턴'), jr).score, 0);
  assert.equal(scoreJob(job('백엔드 개발 리더 (5년 이상)', { career: '신입/경력' }), jr).score, 0);
  const sales = { roles: ['영업관리'], skills: ['커뮤니케이션'], careerStage: 'new-grad' } as JobInterest;
  assert.ok(scoreJob(job('브랜드커뮤니케이션팀 인바운드 영업'), sales).score < 20, '팀 이름의 커뮤니케이션은 기술로 치지 않는다');
  assert.equal(dedupeJobs([job('[버즈빌] Analytics Engineer (경력 5년 이상)', { id: 'a', company: 'Buzzvil' }), job('Analytics Engineer', { id: 'b', company: '버즈빌' })]).length, 1);
  assert.equal(dedupeJobs([job('백엔드(결제)', { id: 'a' }), job('백엔드(정산)', { id: 'b' })]).length, 2);
});

test('직무 다른 이름, 경력무관과 연차 범위, 태그만 맞는 공고, 회사 이름 앞붙음 중복', () => {
  const job = (role: string, extra: Partial<JobPosting> = {}): JobPosting => ({ id: role, company: 'A', role, location: '', employment: '', career: '', fields: [], skills: [], source: '', url: '', deadline: null, postedAt: '', collectedAt: '', color: '', postingText: '', hasDetail: false, ...extra });
  const be = { roles: ['백엔드 개발'], skills: ['Java'], careerStage: 'junior' } as JobInterest;
  assert.ok(scoreJob(job('Back-end Developer (주니어)'), be).score >= 45);
  assert.ok(scoreJob(job('카카오모빌리티 서버 개발자'), be).score >= 45);
  assert.equal(careerOf('', '영업관리 채용 (경력무관)'), '경력무관');
  assert.equal(careerOf('', 'Data Scientist 3-7년'), '3년↑');
  const da = { roles: ['데이터 분석'], skills: ['SQL'], careerStage: 'new-grad' } as JobInterest;
  assert.ok(scoreJob(job('데이터 라벨링 알바', { fields: ['데이터 분석가'] }), da).score < 20);
  assert.ok(scoreJob(job('콘텐츠 운영', { fields: ['데이터 분석가'] }), da).score < 20, '분류 태그만 맞으면 낮게');
  assert.ok(scoreJob(job('데이터분석 신입'), da).score >= 45, '띄어쓰기가 달라도');
  const sales = { roles: ['영업관리'], skills: ['엑셀'], careerStage: 'new-grad' } as JobInterest;
  assert.ok(!scoreJob(job('영업부문 신입', { company: '(주)엑셀바이오', postingText: '(주)엑셀바이오에서 함께할 분' }), sales).reasons.some((r) => r.includes('엑셀')));
  assert.equal(dedupeJobs([job('[공동체] 카카오모빌리티 백엔드 개발자', { id: 'a', company: '카카오모빌리티' }), job('백엔드 개발자', { id: 'b', company: '카카오모빌리티' })]).length, 1);
  assert.deepEqual(interestQueries({ roles: ['데이터 분석'], skills: [], careerStage: '', location: '' } as JobInterest).slice(0, 2), ['데이터 분석', '데이터분석']);
});

test('해외 근무 공고는 추천하지 않는다', () => {
  const j = (role: string, location: string, source = '') => ({ id: role, company: 'A', role, location, employment: '', career: '', fields: [], skills: [], source, url: '', deadline: null, postedAt: '', collectedAt: '', color: '', postingText: '', hasDetail: false }) as JobPosting;
  const da: JobInterest = { roles: ['데이터 분석'], skills: [], careerStage: 'new-grad', location: '' };
  assert.equal(scoreJob(j('ANALYTICS ENGINEER*IN (m/w/d)', 'Hamburg', 'Arbeitnow'), da).score, 0);
  assert.equal(scoreJob(j('Data Analyst', 'Berlin'), da).score, 0);
  assert.ok(scoreJob(j('Data Analyst', '서울'), da).score > 0);
  assert.ok(scoreJob(j('Data Analyst', 'Seoul, South Korea'), da).score > 0);
});

test('게임 세부 직무: 클라이언트, 서버, 기획이 각자 맞는 공고를 앞에 둔다', async () => {
  const { ROLE_MATCH, roleSynonyms, gameJob, roleSearch } = await import('../src/index.ts');
  const j = (role: string, extra: Partial<JobPosting> = {}): JobPosting => ({ id: role, company: 'A', role, location: '', employment: '', career: '', fields: [], skills: [], source: '', url: '', deadline: null, postedAt: '', collectedAt: '', color: '', postingText: '', hasDetail: false, ...extra });
  const pick = (role: string): JobInterest => ({ roles: [role], skills: [], careerStage: 'new-grad', location: '' });
  const cli = pick('게임 클라이언트 개발');
  const srv = pick('게임 서버 개발');
  const plan = pick('게임 기획');

  // 서버 개발: 게임 서버와 서버 프로그래머는 그 자리로, 게임 회사 아닌 백엔드는 가까운 일로 (예전엔 토스 백엔드가 "게임 서버 개발 자리"로 나왔다)
  const gs = scoreJob(j('[로드나인] 서버 프로그래머', { company: '엔엑스쓰리게임즈' }), srv);
  assert.match(gs.reasons[0], /찾고 있는 게임 서버 개발 자리예요/);
  const be = scoreJob(j('Server Developer (Platform)', { company: '토스' }), srv);
  assert.ok(be.score > 0 && be.score < gs.score);
  assert.match(be.reasons[0], /게임 서버 개발 일과 가까워요/);
  assert.ok(scoreJob(j('[메이플스토리] 백엔드 개발자', { company: '㈜넥슨코리아' }), srv).score > be.score, '게임 회사 백엔드가 더 앞');
  assert.ok(scoreJob(j('게임 클라이언트 개발자'), srv).score < 20, '클라이언트 자리는 서버 쪽에 넣지 않는다');

  // 클라이언트: Unity, 언리얼은 게임 공고일 때만, 영어는 낱말로 (community에 unity가 걸리지 않게)
  assert.ok(scoreJob(j('[대구] C# Unity 게임 클라이언트 개발자'), cli).score >= 45);
  assert.ok(scoreJob(j('[프로젝트 A] 콘솔 액션 클라이언트 프로그래머 모집'), cli).score >= 45);
  assert.ok(scoreJob(j('Unity 개발자', { company: '㈜넷마블' }), cli).score >= 20);
  assert.ok(scoreJob(j('Unity 개발자 (디지털트윈)', { company: '스마트팩토리' }), cli).score < 20);
  assert.ok(scoreJob(j('Community Manager', { company: '㈜넷마블' }), cli).score < 20);
  assert.ok(scoreJob(j('[로드나인] 서버 프로그래머', { company: '엔엑스쓰리게임즈' }), cli).score < 20, '서버 자리는 클라이언트 쪽에 넣지 않는다');

  // 기획: 시스템 기획은 게임 회사일 때만 가까운 일
  assert.ok(scoreJob(j('[DRIMAGE-K스튜디오] 게임 기획(밸런스)'), plan).score >= 45);
  assert.ok(scoreJob(j('[던전앤파이터] 시스템 기획', { company: '㈜네오플' }), plan).score >= 30);
  assert.ok(scoreJob(j('생산시스템 기획 운영 담당', { company: '대한제조' }), plan).score < 20);

  // 검색어: 꼬리 "개발"을 뺀 말로 (검색은 낱말이 모두 든 공고만 찾는다)
  assert.deepEqual(interestQueries(cli).slice(0, 2), ['게임 클라이언트', '클라이언트 프로그래머']);
  assert.ok(interestQueries(srv).includes('백엔드'));
  assert.equal(roleSearch('게임 서버 개발')[0], '게임 서버');
  assert.equal(roleSearch('백엔드 개발')[0], '백엔드 개발');

  // 세부 직무 이름은 제 묶음으로 찾고, 다른 분야 직무가 게임 묶음에 잘못 걸리지 않는다
  for (const role of Object.keys(ROLE_MATCH)) assert.equal(roleSynonyms(role)[0], role);
  assert.ok(!roleSynonyms('게임 서버 개발').includes('backend'));
  for (const role of ['백엔드 개발', '서버 개발자', 'UX/UI 디자인', '콘텐츠 기획', '데이터 분석', '퍼포먼스 마케팅', 'QA', 'PM', '영상 PD', 'CS 운영'])
    assert.ok(!roleSynonyms(role).some((w) => /게임/.test(w)), role);
  assert.ok(gameJob(j('백엔드 개발자', { company: '(주)크래프톤' })));
  assert.ok(!gameJob(j('백엔드 개발자', { company: '토스' })));
});

test('예전에 고른 넓은 "게임 개발"도 게임 개발 공고를 계속 찾는다', () => {
  const j = (role: string): JobPosting => ({ id: role, company: 'A', role, location: '', employment: '', career: '', fields: [], skills: [], source: '', url: '', deadline: null, postedAt: '', collectedAt: '', color: '', postingText: '', hasDetail: false });
  const old: JobInterest = { roles: ['게임 개발'], skills: [], careerStage: 'new-grad', location: '' };
  assert.ok(scoreJob(j('모바일게임 개발자 전 분야 모집'), old).score >= 45);
  assert.ok(scoreJob(j('[로드나인] 서버 프로그래머'), old).score >= 45);
  assert.ok(scoreJob(j('캐주얼 게임 클라이언트 개발자 채용'), old).score >= 45);
  assert.ok(interestQueries(old).includes('게임 개발'));
});

test('학원 강사와 튜터 공고는 그 직무로 잡지 않는다 (교육 분야를 고른 사람에게는 그대로)', async () => {
  const { teachingJob } = await import('../src/index.ts');
  const j = (role: string, company = 'A'): JobPosting => ({ id: role, company, role, location: '', employment: '', career: '', fields: [], skills: [], source: '', url: '', deadline: null, postedAt: '', collectedAt: '', color: '', postingText: '', hasDetail: false });
  const art: JobInterest = { roles: ['게임 원화'], skills: [], careerStage: 'new-grad', location: '' };
  for (const [role, company] of [
    ['게임원화 강사 채용 [SBS아카데미 게임학원 부산점]', '㈜에스씨에이게임부산'],
    ['[게임원화/일러스트/웹툰] 아트트리와 함께하실 강사님을 모집합니다.', '아트트리아카데미학원'],
    ['SBS아카데미 게임학원 수원 교육부 원화 강사채용', '㈜에스씨에이게임 수원'],
  ])
    assert.equal(scoreJob(j(role, company), art).score, 0, role);
  // 진짜 원화 자리는 그대로
  assert.ok(scoreJob(j('(신입가능) 캐릭터 원화 디자이너 모집합니다.', '㈜퍼니팩'), art).score >= 45);
  const da: JobInterest = { roles: ['데이터 분석'], skills: [], careerStage: 'new-grad', location: '' };
  assert.equal(scoreJob(j('[내일배움캠프] 온라인 튜터 (데이터 분석)', '팀스파르타㈜'), da).score, 0);
  assert.equal(scoreJob(j('[국비지원] 데이터 분석 교육생 모집'), da).score, 0);
  assert.equal(scoreJob(j('데이터 분석 수강생 모집'), da).score, 0);
  // 학원이 낸 공고라도 마케팅이나 상담 일은 가르치는 자리가 아니다
  assert.ok(!teachingJob(j('온라인 퍼포먼스 마케터 채용', '해커스어학원')));
  assert.ok(!teachingJob(j('신입 멘토링 제공 백엔드 개발자')));
  // 교육 분야를 고른 사람에게는 강사 공고도 보인다
  const teacher: JobInterest = { roles: ['강사'], skills: [], careerStage: 'new-grad', location: '' };
  assert.ok(scoreJob(j('게임원화 강사 채용', 'SBS아카데미게임학원'), teacher).score >= 20);
});

test('경력 조건: 년차와 범위 표기도 읽어 신입에게 경력 공고를 보이지 않는다', async () => {
  const { careerFits } = await import('../src/index.ts');
  assert.equal(careerOf('', '2D 모바일 게임 클라이언트 개발자 모집(3년차 이상)'), '3년↑');
  assert.equal(careerOf('', '[보안] 정보보호 전략 기획 (6년차 이상)'), '6년↑');
  assert.equal(careerOf('', '백엔드 개발자 경력 3년차'), '3년↑');
  assert.equal(careerOf('', '서버 개발자 (2~5년차)'), '2년↑');
  assert.equal(careerOf('', '프론트엔드 개발자 주니어(1~3년)'), '1년↑');
  assert.equal(careerOf('', 'UE5 클라이언트 프로그래머 (7년)'), '7년↑');
  assert.equal(careerOf('', '백엔드 5년차↑'), '5년↑');
  assert.equal(careerOf('', '커머스 시니어 백엔드 개발자'), '경력');
  assert.equal(careerOf('', '코스메틱 BX 디자이너(Sr.)'), '경력');
  // 신입도 받는다고 적었으면 신입에게 보인다
  assert.equal(careerOf('', '[아키텍트] 클라이언트 프로그래머 채용 (신입/경력 3년차)'), '신입, 경력');
  assert.equal(careerOf('', '(신입가능) 캐릭터 원화 디자이너'), '신입');
  assert.equal(careerOf('', '백엔드 개발자 (신입/경력)'), '신입, 경력');
  assert.equal(careerOf('', '[신입] 2026년 하반기 공개채용'), '신입');
  assert.equal(careerOf('', '영업관리 (경력무관)'), '경력무관');
  // "이하"는 최소 연차가 아니다
  assert.equal(careerOf('', 'Server Developer (3년 이하)'), '');
  assert.equal(careerOf('', 'Data Analyst 3년차 이하'), '');

  const j = (role: string, career = ''): JobPosting => ({ id: role, company: 'A', role, location: '', employment: '', career, fields: [], skills: [], source: '', url: '', deadline: null, postedAt: '', collectedAt: '', color: '', postingText: '', hasDetail: false });
  const be: JobInterest = { roles: ['백엔드 개발'], skills: [], careerStage: 'new-grad', location: '' };
  assert.equal(scoreJob(j('백엔드 개발자 (3년차 이상)'), be).score, 0);
  assert.equal(scoreJob(j('백엔드 개발자 2~5년차'), be).score, 0);
  assert.equal(scoreJob(j('백엔드 개발자 주니어(1~3년)'), be).score, 0);
  assert.ok(scoreJob(j('백엔드 개발자 (경력무관)'), be).score >= 45);
  assert.ok(scoreJob(j('백엔드 개발자 (신입/경력)'), be).score >= 45);
  assert.ok(scoreJob(j('백엔드 개발자 신입 가능'), be).score >= 45);
  // 경력 3년차 사람에게는 그대로 보인다
  assert.ok(scoreJob(j('백엔드 개발자 (3년차 이상)'), { ...be, careerStage: 'mid' }).score >= 45);

  // 목록 거르기: 사이트가 경력을 비워 둔 공고도 제목으로 거른다
  assert.ok(!careerFits(j('백엔드 개발자 (3년차 이상)'), '신입'));
  assert.ok(careerFits(j('백엔드 개발자 (3년차 이상)'), '경력'));
  assert.ok(careerFits(j('백엔드 개발자', '경력무관'), '신입'));
  assert.ok(careerFits(j('백엔드 개발자', '신입/경력'), '신입'));
  assert.ok(careerFits(j('백엔드 개발자'), '신입'), '모르면 남긴다');
});

test('다른 분야 세부 직무: 데이터 분석, 임베디드, 풀스택, 데이터 PM, 운영 기획, 프로덕트 디자인, BX, 모션, 3D, 그로스', async () => {
  const { ROLE_MATCH, roleSynonyms } = await import('../src/index.ts');
  const j = (role: string, company = 'A'): JobPosting => ({ id: role, company, role, location: '', employment: '', career: '', fields: [], skills: [], source: '', url: '', deadline: null, postedAt: '', collectedAt: '', color: '', postingText: '', hasDetail: false });
  const pick = (role: string): JobInterest => ({ roles: [role], skills: [], careerStage: 'new-grad', location: '' });
  const hit = (role: string, title: string, min = 45) => assert.ok(scoreJob(j(title), pick(role)).score >= min, `${role} ← ${title}`);
  const miss = (role: string, title: string) => assert.ok(scoreJob(j(title), pick(role)).score < 20, `${role} ✕ ${title}`);

  hit('데이터 분석', 'Data Analyst (Growth)');
  hit('데이터 분석', '비즈니스 분석가 (BA)');
  hit('데이터 사이언티스트', '[AI Lab] Data Scientist');
  hit('데이터 사이언티스트', '데이터 과학자 신입');
  hit('임베디드 개발', '임베디드 SW 개발자 (신입)');
  hit('임베디드 개발', 'MCU 펌웨어 개발');
  hit('임베디드 개발', 'Firmware Engineer');
  hit('풀스택 개발', '풀스택 개발자 (React, Node.js)');
  hit('풀스택 개발', 'Full Stack Engineer');
  hit('풀스택 개발', '웹 개발자 신입', 20);
  hit('데이터 PM', '데이터 PM (데이터 플랫폼)');
  hit('데이터 PM', '데이터 기획자');
  hit('운영 기획', '서비스 운영 기획 담당자');
  hit('운영 기획', 'Business Operations 담당자');
  hit('프로덕트 디자인', 'Product Designer (커머스)');
  hit('프로덕트 디자인', '프로덕트 디자이너 신입');
  hit('프로덕트 디자인', 'UX/UI 디자이너', 20);
  hit('BX 디자인', 'BX 디자이너 (브랜드 경험)');
  hit('BX 디자인', '브랜드 디자이너', 20);
  hit('모션 디자인', '모션그래픽 디자이너');
  hit('모션 디자인', 'Motion Designer');
  hit('3D 디자인', '3D 디자이너 (제품 렌더링)');
  hit('3D 디자인', '3D 그래픽 디자이너');
  hit('그로스 마케팅', '그로스 마케터 (앱)');
  hit('CRM 마케팅', 'CRM 기획 담당자');
  hit('CRM 마케팅', 'CRM 마케터');

  miss('임베디드 개발', '백엔드 개발자');
  miss('데이터 PM', '데이터 엔지니어');
  miss('프로덕트 디자인', '산업 디자이너 (가전)');
  miss('CRM 마케팅', 'Software Engineer, Backend - 비즈프로필 CRM');
  miss('모션 디자인', '게임 애니메이터');

  // 검색어는 국내 공고에서 쓰는 이름으로, 붙여 쓴 꼴도 함께
  assert.deepEqual(interestQueries(pick('데이터 분석')).slice(0, 2), ['데이터 분석', '데이터분석']);
  assert.ok(interestQueries(pick('임베디드 개발')).includes('펌웨어'));
  assert.ok(interestQueries(pick('프로덕트 디자인')).includes('프로덕트 디자이너'));
  // 새 직무 이름이 원래 있던 직무 묶음을 가로채지 않는다
  assert.ok(!roleSynonyms('UX/UI 디자인').includes('product design'));
  assert.ok(!roleSynonyms('브랜드 디자인').includes('bx 디자이너'));
  assert.ok(roleSynonyms('퍼포먼스 마케팅').includes('마케터'));
  assert.ok(roleSynonyms('백엔드 개발').includes('backend'));
  for (const role of ['데이터 분석', '데이터 사이언티스트', '임베디드 개발', '풀스택 개발', '데이터 PM', '운영 기획', '프로덕트 디자인', 'BX 디자인', '모션 디자인', '3D 디자인', '그로스 마케팅', 'CRM 마케팅']) {
    assert.ok(ROLE_MATCH[role], role);
    assert.ok(!roleSynonyms(role).some((w) => /게임/.test(w)), role);
  }
});

test('찾는 직무가 여럿이면 공고 제목과 가장 가까운 직무로 이유를 단다', () => {
  const j = (role: string): JobPosting => ({ id: role, company: 'A', role, location: '', employment: '', career: '', fields: [], skills: [], source: '', url: '', deadline: null, postedAt: '', collectedAt: '', color: '', postingText: '', hasDetail: false });
  const roles = (...r: string[]): JobInterest => ({ roles: r, skills: [], careerStage: 'new-grad', location: '' });
  const why = (title: string, i: JobInterest) => scoreJob(j(title), i).reasons[0];
  const mkt = roles('브랜드 마케팅', '콘텐츠 마케팅', '마케팅');
  assert.equal(why('태국 콘텐츠 마케터 (계약직)', mkt), '찾고 있는 콘텐츠 마케팅 자리예요');
  assert.equal(why('글로벌 마케팅 외국인 인턴', mkt), '찾고 있는 마케팅 자리예요');
  assert.equal(why('브랜드 마케터 (화장품)', mkt), '찾고 있는 브랜드 마케팅 자리예요');
  // 브랜드 마케팅만 찾을 때 콘텐츠 마케터는 "그 자리"가 아니라 가까운 일
  assert.equal(why('콘텐츠 마케터', roles('브랜드 마케팅')), '찾고 있는 브랜드 마케팅 일과 가까워요');
});
