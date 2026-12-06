import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeGoals,
  analyzeSpeech,
  companyName,
  emptyProfile,
  foreignJob,
  isDailySession,
  jobInterest,
  nextOneTip,
  practiceDoneBy,
  practiceQuestFor,
  soloPracticeDone,
  todayTasks,
  weaknessHref,
  PRACTICE_GOAL_ID,
  type Quest,
  sameJob,
  sessionWeaknesses,
  speakingWeakness,
  type AnswerRecord,
  type Goal,
  type InterviewSession,
  type WeaknessItem,
  type WeaknessMap,
} from '../src/index.ts';

const item = (key: string, kind: WeaknessItem['kind'], severity = 50, hits = 1): WeaknessItem => ({ key, kind, label: key, severity, hits, seen: 2, lastSeen: '2026-10-20', history: [] });

function answer(id: string, over = false): AnswerRecord {
  const transcript = '저는 고객 문의를 정리해서 처리 시간을 30% 줄였습니다.';
  const metrics = analyzeSpeech({ transcript, durationMs: over ? 200_000 : 60_000, timeLimitSec: 90, verbatim: true });
  const question = { id, text: `${id} 질문`, category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null } as AnswerRecord['question'];
  return { questionId: id, question, transcript, rawTranscript: transcript, segments: [], pauses: [], durationMs: metrics.durationSec * 1000, metrics };
}
const session = (answers: AnswerRecord[], patch: Partial<InterviewSession> = {}): InterviewSession =>
  ({ id: 's', createdAt: '2026-10-20T03:00:00Z', provider: 'demo', target: {}, questions: answers.map((a) => a.question), answers, status: 'completed', ...patch }) as unknown as InterviewSession;

test('speakingWeakness: 인적성 약점은 빼고 면접 답변 약점만', () => {
  const map: WeaknessMap = { 'speech:filler': item('speech:filler', 'speech'), 'apt:math': item('apt:math', 'aptitude') };
  assert.deepEqual(Object.keys(speakingWeakness(map)), ['speech:filler']);
});

test('sessionWeaknesses: 이번 면접에서 걸린 약점을 지도에서 자주 나온 순서로', () => {
  const s = session([answer('a', true), answer('b')]);
  assert.ok(sessionWeaknesses(s, {}).some((w) => w.key === 'speech:overtime'));
  assert.ok(!sessionWeaknesses(session([answer('a')]), {}).some((w) => w.key === 'speech:overtime'));
  const ranked = sessionWeaknesses(s, { 'speech:overtime': item('speech:overtime', 'speech', 90, 4) });
  assert.equal(ranked[0].key, 'speech:overtime');
  assert.equal(ranked[0].severity, 90);
});

test('practiceDoneBy: 과제를 담은 뒤 세 문항 이상, 겨냥한 약점이 다시 안 나왔을 때', () => {
  const quest = { weaknessKey: 'speech:overtime', createdAt: '2026-10-19T00:00:00Z' };
  assert.ok(practiceDoneBy(quest, session([answer('a'), answer('b'), answer('c')])));
  assert.ok(!practiceDoneBy(quest, session([answer('a'), answer('b')])), '두 문항');
  assert.ok(!practiceDoneBy(quest, session([answer('a', true), answer('b'), answer('c')])), '약점이 다시 나옴');
  assert.ok(!practiceDoneBy({ ...quest, createdAt: '2026-10-21T00:00:00Z' }, session([answer('a'), answer('b'), answer('c')])), '과제 담기 전 면접');
  assert.ok(practiceDoneBy({ createdAt: quest.createdAt }, session([answer('a', true), answer('b'), answer('c')])), '약점 없는 과제');
});

const soloQuest = (patch: Partial<Quest> = {}): Quest =>
  ({ id: 'q1', goalId: PRACTICE_GOAL_ID, title: '결론 먼저 말하기', why: '', doneWhen: '', tier: 'recommended', category: 'practice', target: '답변 시간 초과', sourceQuote: null, links: [], effort: '10분', status: 'accepted', createdAt: '2026-10-19T00:00:00Z', weaknessKey: 'speech:overtime', ...patch }) as Quest;

test('soloPracticeDone: 목표 없이 담은 연습 과제만, 목표 과제와 같은 규칙으로', () => {
  const s = session([answer('a'), answer('b'), answer('c')]);
  assert.deepEqual(soloPracticeDone([soloQuest()], s).map((q) => q.id), ['q1']);
  assert.equal(soloPracticeDone([soloQuest({ goalId: 'g1' })], s).length, 0, '목표 과제는 목표 화면이 맡음');
  assert.equal(soloPracticeDone([soloQuest({ status: 'done' })], s).length, 0, '이미 끝남');
  assert.equal(soloPracticeDone([soloQuest()], session([answer('a', true), answer('b'), answer('c')])).length, 0, '약점이 다시 나옴');
});

test('todayTasks: 목표 없이 담은 연습 과제를 약점 할 일 자리에 띄운다', () => {
  const tasks = todayTasks({ goals: [], cards: [], quests: [soloQuest()], sessions: [], weakness: {}, today: new Date('2026-10-20T03:00:00Z') });
  const t = tasks.find((x) => x.kind === 'practice');
  assert.equal(t?.title, '결론 먼저 말하기');
  assert.equal(t?.href, '#/me/weakness/speech%3Aovertime');
});

test('weaknessHref: 말하기 약점은 약점 지도의 그 약점으로', () => {
  assert.equal(weaknessHref('speech:filler'), '#/me/weakness/speech%3Afiller');
});

test('nextOneTip: 정해 둔 말, 인재상, 그 밖에는 연습 과제 제목', () => {
  assert.equal(nextOneTip({ key: 'content:result', label: '' }), '마지막 문장을 결과로 끝내기');
  assert.equal(nextOneTip({ key: 'trait:주도성 (스스로)', label: '' }), '주도성이 드러난 장면 하나 넣기');
  const other = item('content:unknown', 'content');
  assert.equal(nextOneTip(other), practiceQuestFor(other).title);
});

test('isDailySession: 답한 3분 면접만', () => {
  const daily = session([answer('daily')], { kind: 'drill', drill: 'daily' } as Partial<InterviewSession>);
  assert.ok(isDailySession(daily));
  assert.ok(isDailySession(session([answer('daily')])), '옛 기록은 질문 id로');
  assert.ok(!isDailySession({ ...daily, answers: [] }), '답하지 않음');
  assert.ok(!isDailySession(session([answer('weak')], { kind: 'drill', drill: 'weakness' })));
  assert.ok(!isDailySession(session([answer('q1')], { kind: 'goal' } as Partial<InterviewSession>)));
});

test('activeGoals: 보관한 목표는 뺀다', () => {
  const goals = [{ id: 'a' }, { id: 'b', archivedAt: '2026-10-01' }] as Goal[];
  assert.deepEqual(activeGoals(goals).map((g) => g.id), ['a']);
});

test('sameJob: 법인 표기, 영어 이름, 직무 꼬리표가 달라도 같은 공고', () => {
  assert.ok(sameJob({ company: '(주)쿠팡', role: '[경력] 백엔드 개발자' }, { company: 'Coupang', role: '백엔드 개발자' }));
  assert.ok(sameJob({ company: '토스', role: '백엔드 개발자 (정규직)' }, { company: '토스', role: '백엔드개발자' }));
  assert.ok(!sameJob({ company: '토스', role: '백엔드 개발자' }, { company: '토스', role: '프론트엔드 개발자' }));
  assert.ok(!sameJob({ company: '토스', role: '백엔드 개발자' }, { company: '쿠팡', role: '백엔드 개발자' }));
});

test('jobInterest: 희망 직무와 목표 직무, 내 기술과 경험 카드 기술을 겹치지 않게 모은다', () => {
  const profile = { ...emptyProfile(), desiredRoles: ['백엔드 개발자'], skills: ['Kotlin'], careerStage: 'junior' as const, experiences: [{ id: 'e', title: '', org: '', period: '', situation: '', action: '', result: '', skills: ['Kotlin', 'MySQL'] }] };
  const i = jobInterest(profile, [{ role: '[경력] 데이터 엔지니어' } as Goal]);
  assert.deepEqual(i.roles, ['백엔드 개발자', '데이터 엔지니어']);
  assert.deepEqual(i.skills, ['Kotlin', 'MySQL']);
  assert.equal(i.careerStage, 'junior');
  assert.equal(i.location, '');
});

test('foreignJob: 한국 밖 근무지, 해외 채용 사이트, 독일식 제목', () => {
  assert.ok(foreignJob({ role: 'Backend Engineer (m/w/d)', location: '', source: 'wanted' }));
  assert.ok(foreignJob({ role: 'Backend Engineer', location: '', source: 'remotive' }));
  assert.ok(foreignJob({ role: 'Backend Engineer', location: 'Berlin', source: 'wanted' }));
  assert.ok(!foreignJob({ role: '백엔드 개발자', location: '서울 강남구', source: 'wanted' }));
  assert.ok(!foreignJob({ role: 'Backend Engineer', location: 'Seoul', source: 'wanted' }));
  assert.ok(!foreignJob({ role: 'Backend Engineer', location: 'Remote', source: 'wanted' }));
});

test('companyName: 법인 표기를 빼고, 다 빠지면 원래 이름', () => {
  assert.equal(companyName('(주)비바리퍼블리카'), '비바리퍼블리카');
  assert.equal(companyName('주식회사  카카오 '), '카카오');
  assert.equal(companyName('㈜'), '㈜');
});
