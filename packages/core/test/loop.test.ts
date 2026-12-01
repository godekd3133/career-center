import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSpeech,
  buildEveCard,
  computeGrowth,
  decideNextOne,
  dailyDoneToday,
  dailyQuestion,
  dailyStreak,
  detachDrills,
  focusCheck,
  goalSessions,
  growthLevel,
  growthMoments,
  isDrill,
  lastNextOne,
  outcomesByGoal,
  ownedItems,
  pickNextOne,
  practiceQuestFor,
  todayTasks,
  updateWeaknessFromPace,
  updateWeaknessMap,
  validEquip,
  weaknessQuestion,
  weekPractice,
  coverLetterText,
  emptyProfile,
  type AnswerRecord,
  type Goal,
  type InterviewQuestion,
  type InterviewSession,
  type Quest,
} from '../src/index.ts';

const q = (id: string, text = `질문 ${id}`): InterviewQuestion => ({ id, text, category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null });

function answer(question: InterviewQuestion, opts: { fillers?: number; over?: boolean; delivery?: number; typed?: boolean } = {}): AnswerRecord {
  const transcript = `${'음 '.repeat(opts.fillers ?? 0)}저는 개발자입니다. 그래서 처리 시간이 30% 줄었습니다.`;
  const metrics = analyzeSpeech({ transcript, durationMs: opts.over ? 150_000 : 60_000, timeLimitSec: 90, verbatim: true });
  return {
    questionId: question.id,
    question,
    transcript,
    rawTranscript: transcript,
    segments: [],
    pauses: [],
    durationMs: 60_000,
    metrics: opts.delivery === undefined ? metrics : { ...metrics, deliveryScore: opts.delivery },
    typed: opts.typed,
  };
}

function session(id: string, createdAt: string, answers: AnswerRecord[], extra: Partial<InterviewSession> = {}): InterviewSession {
  const questions = extra.questions ?? [...new Map(answers.map((a) => [a.questionId, a.question])).values()];
  return { id, createdAt, provider: 'demo', target: {} as never, insight: {} as never, questions, answers, status: 'completed', ...extra };
}

const goal: Goal = { id: 'g1', company: '카카오', role: '서버', postingText: '', extraNotes: '', interviewDate: '', createdAt: '2026-10-01T00:00:00Z', research: { companySummary: '', talentTraits: [], roleExpectations: [], pastQuestions: [], sources: [], caveats: '' } };

test('연습 탭 연습은 목표 단계와 지원 기록에 넣지 않는다 (예전 기록도)', () => {
  const daily = q('daily', '최근에 가장 뿌듯했던 일을 1분 안에 말해 주세요.');
  // 예전에는 연습 탭 3분 면접에도 첫 목표가 붙어 저장됐다
  const legacy = session('old', '2026-10-02T09:00:00Z', [answer(daily)], { goalId: 'g1' });
  const fresh = session('new', '2026-10-03T09:00:00Z', [answer(q('u1'))], { kind: 'drill', drill: 'unknown' });
  const real = session('real', '2026-10-04T09:00:00Z', [answer(q('q1'))], { goalId: 'g1', kind: 'goal' });
  assert.ok(isDrill(legacy) && isDrill(fresh) && !isDrill(real));
  assert.deepEqual(goalSessions([legacy, fresh, real], 'g1').map((s) => s.id), ['real']);

  const onlyDrill = [legacy];
  assert.ok(todayTasks({ goals: [goal], cards: [], quests: [], sessions: onlyDrill, weakness: {} }).some((t) => t.kind === 'interview'), '3분 면접만 했으면 첫 모의면접은 남아 있다');
  assert.equal(outcomesByGoal([goal], onlyDrill, [])[0].practice.sessions, 0);
  assert.deepEqual(buildEveCard(goal, [], onlyDrill, {}).expected, [], '3분 면접 질문은 핵심 카드 예상 질문에 넣지 않는다');

  const detached = detachDrills([legacy, real]);
  assert.equal(detached[0].goalId, undefined);
  assert.equal(detached[1].goalId, 'g1');
  assert.equal(detachDrills([real]).length, 1);
  const same = [real];
  assert.equal(detachDrills(same), same, '바뀐 게 없으면 같은 배열');

  // 약점 지도와 말하기 성장에는 그대로 들어간다
  const growth = computeGrowth({ sessions: [fresh], cards: [], quests: [] });
  assert.ok(growth.speaking > 0);
});

test('다음 한 가지: 이번에 걸린 약점에서 고르고, 다음 면접에서 지켰는지 잰다', () => {
  const q1 = q('q1');
  const first = session('s1', '2026-10-01T09:00:00Z', [answer(q1, { fillers: 8 })]);
  const weakness = updateWeaknessMap({}, first.answers);
  const next = pickNextOne(first, weakness);
  assert.equal(next?.key, 'speech:filler');
  assert.match(next!.title, /1초 쉬기/);
  const done = { ...first, nextOne: next! };
  assert.deepEqual(lastNextOne([done], 'other'), next);
  assert.equal(lastNextOne([done], 's1'), null, '자기 자신은 빼고 찾는다');

  const kept = session('s2', '2026-10-02T09:00:00Z', [answer(q1)], { focus: next! });
  assert.deepEqual(focusCheck(kept), { kept: true, hits: 0, seen: 1 });
  const missed = session('s3', '2026-10-02T09:00:00Z', [answer(q1, { fillers: 8 })], { focus: next! });
  assert.equal(focusCheck(missed)?.kept, false);
  const typed = session('s4', '2026-10-02T09:00:00Z', [answer(q1, { typed: true })], { focus: next! });
  assert.equal(focusCheck(typed), null, '글로 답하면 말버릇은 잴 수 없다');
  assert.equal(pickNextOne(kept, {}), null, '걸린 약점이 없으면 없다');
});

test('아이템: 한 번 받은 건 다음 연습이 아쉬워도 남고, 기록을 모두 지우면 처음으로', () => {
  const q1 = q('q1');
  const sessions = [session('s2', '2026-10-02T00:00:00Z', [answer(q1, { fillers: 1 })]), session('s1', '2026-10-01T00:00:00Z', [answer(q1, { fillers: 8 })])];
  const input = { profile: emptyProfile(), quests: [] as Quest[], sessions, goals: [] as Goal[] };
  const now = ownedItems(input).map((w) => w.id);
  assert.ok(now.includes('roundglasses'), '말버릇이 절반으로 줄어 안경을 받는다');
  // 다음 연습에서 말버릇이 다시 늘어도 이미 받은 안경은 남는다
  const worse = { ...input, sessions: [session('s3', '2026-10-03T00:00:00Z', [answer(q1, { fillers: 8 })]), ...sessions] };
  assert.ok(!ownedItems(worse).some((w) => w.id === 'roundglasses'), '계산만으로는 사라진다');
  assert.ok(ownedItems(worse, now).some((w) => w.id === 'roundglasses'));
  assert.equal(validEquip({ eyes: 'roundglasses' }, worse, now).eyes, 'roundglasses', '입던 옷도 벗기지 않는다');
  // 기록을 모두 지우면 받은 아이템도 처음으로
  const blank = { ...input, sessions: [] };
  assert.deepEqual(ownedItems(blank, now).map((w) => w.id), ['room']);
  assert.deepEqual(validEquip({ eyes: 'roundglasses' }, blank, now), {});
});

test('햄스터 단계는 가장 높았던 단계 아래로 내려가지 않는다', () => {
  const low = { speaking: 10, fit: 0, experience: 0, execution: 0 };
  assert.equal(growthLevel(low).stage, 0);
  assert.equal(growthLevel(low, 2).stage, 2);
  assert.equal(growthLevel(low, 2).stageName, '면접 도전자');
  assert.equal(growthLevel({ speaking: 100, fit: 100, experience: 100, execution: 100 }, 1).stage, 4, '더 높으면 지금 단계');
});

test('3분 면접: 오늘 했으면 끝난 할 일로, 연속 일수, 같은 날 같은 질문은 다시 내지 않는다', () => {
  const today = new Date('2026-10-19T12:00:00+09:00');
  const daily = (day: string, text: string) => session(`d-${day}`, `${day}T10:00:00+09:00`, [answer(q('daily', text))], { kind: 'drill', drill: 'daily' });
  const first = dailyQuestion([], {}, today);
  const sessions = [daily('2026-10-19', first.question.text), daily('2026-10-18', 'a'), daily('2026-10-17', 'b'), daily('2026-10-15', 'c')];
  assert.ok(dailyDoneToday(sessions, today));
  assert.equal(dailyStreak(sessions, today), 3);
  assert.equal(dailyStreak(sessions.slice(1), today), 2, '오늘 아직 안 했으면 어제까지 센다');
  assert.notEqual(dailyQuestion(sessions, {}, today).question.text, first.question.text, '같은 날 같은 질문은 다시 내지 않는다');

  const tasks = todayTasks({ goals: [], cards: [], quests: [], sessions, weakness: {}, today });
  const d = tasks.find((t) => t.kind === 'daily');
  assert.equal(d?.done, true);
  assert.match(d!.detail, /오늘 몫은 끝났어요\. 3일째/);
  const notYet = todayTasks({ goals: [], cards: [], quests: [], sessions: sessions.slice(1), weakness: {}, today });
  assert.equal(notYet.find((t) => t.kind === 'daily')?.done, undefined);
});

test('오늘 할 일: 약점 할 일은 과제와 겹치지 않고, 목표가 많아도 밀려나지 않는다', () => {
  // 세 번은 봐야 상위 약점으로 올린다 (MIN_WEAKNESS_SEEN)
  const s = session('s1', '2026-10-01T09:00:00Z', [1, 2, 3].map((i) => answer(q(`q${i}`), { fillers: 8 })), { goalId: 'g1', kind: 'goal' });
  const weakness = updateWeaknessMap({}, s.answers);
  const goals: Goal[] = ['a', 'b', 'c'].map((id) => ({ ...goal, id, company: id.toUpperCase(), research: undefined }));
  const tasks = todayTasks({ goals, cards: [{} as never, {} as never], quests: [], sessions: [s], weakness });
  assert.ok(tasks.some((t) => t.kind === 'practice'), '목표가 셋이어도 약점 할 일이 남는다');
  assert.equal(tasks[0].title, 'A 회사 알아보기', '단계 이름과 같은 말');
  assert.equal(tasks.find((t) => t.kind === 'practice')?.href, '#/me/weakness');

  const w = weakness['speech:filler'];
  const quest: Quest = { id: 'x', goalId: 'a', ...practiceQuestFor(w), tier: 'recommended', sourceQuote: null, links: [], status: 'accepted', createdAt: '', weaknessKey: w.key };
  const withQuest = todayTasks({ goals, cards: [{} as never, {} as never], quests: [quest], sessions: [s], weakness });
  assert.equal(withQuest.filter((t) => t.title === quest.title).length, 1, '같은 제목 할 일이 두 번 뜨지 않는다');

  const withRoadmap = todayTasks({ goals: [{ ...goal }], cards: [{} as never, {} as never], quests: [], sessions: [], weakness: {} });
  assert.equal(withRoadmap[0].title, '카카오 나와 비교하기');
});

test('오늘 할 일: 체험 모드에서 경험 카드가 없으면 목표 정하기를 먼저, 보관한 목표는 뺀다', () => {
  const base = { goals: [] as Goal[], cards: [], quests: [], sessions: [], weakness: {} };
  assert.deepEqual(todayTasks({ ...base, hasJobInterest: true, provider: 'demo' }).map((t) => t.kind).slice(0, 2), ['goal', 'discovery']);
  assert.deepEqual(todayTasks({ ...base, provider: 'claude-subscription' }).map((t) => t.kind).slice(0, 2), ['discovery', 'goal']);
  const archived: Goal = { ...goal, research: undefined, archivedAt: '2026-10-18T00:00:00Z' };
  assert.ok(!todayTasks({ ...base, goals: [archived] }).some((t) => t.title.includes('카카오')));
});

test('과제 제목과 끝나는 조건이 맞는다: 결과 문장 약점은 말하기 과제', () => {
  const map = updateWeaknessMap({}, [{ ...answer(q('q1'), { typed: true }), transcript: '저는 열심히 했습니다' }]);
  const p = practiceQuestFor(map['content:result']);
  assert.match(p.title, /말하기/);
  assert.match(p.doneWhen, /모의면접/);
});

test('성장: 다시 답해 나아진 만큼 말하기에 들어간다', () => {
  const q1 = q('q1');
  const many = (retry: boolean) =>
    session(
      's',
      '2026-10-01T00:00:00Z',
      Array.from({ length: 15 }, (_, i) => {
        const qq = q(`q${i}`);
        return answer(qq, { delivery: 60 });
      }).concat(retry ? [answer(q('q0'), { delivery: 90 })] : []),
    );
  const before = computeGrowth({ sessions: [many(false)], cards: [], quests: [] });
  const after = computeGrowth({ sessions: [many(true)], cards: [], quests: [] });
  assert.ok(after.speaking > before.speaking, `${before.speaking} → ${after.speaking}`);
  void q1;
});

test('말속도 훈련 결과가 약점 지도에 쌓이고, 편한 속도면 줄어든다', () => {
  let map = updateWeaknessFromPace({}, 420);
  assert.equal(map['speech:pace'].severity, 100);
  map = updateWeaknessFromPace(map, 300);
  assert.equal(map['speech:pace'].severity, 50);
  assert.match(practiceQuestFor(map['speech:pace']).title, /천천히/);
  assert.match(weaknessQuestion(map['speech:pace']).text, /천천히|예시/);
});

test('약점 질문: 같은 날 이미 받은 질문은 피하고, 인재상 약점은 그 모습을 묻는다', () => {
  const today = new Date('2026-10-19T12:00:00+09:00');
  const w = { key: 'speech:filler', label: '"음", "어" 같은 말버릇' };
  const first = weaknessQuestion(w, [], today);
  const done = session('x', '2026-10-19T10:00:00+09:00', [answer({ ...first })]);
  assert.notEqual(weaknessQuestion(w, [done], today).text, first.text);
  assert.match(weaknessQuestion({ key: 'trait:주도성', label: '주도성 보여주기' }).text, /^주도성[이을] /);
});

test('성장 순간: 지난번보다 말버릇이 줄면 잰 값으로 알려 준다', () => {
  const q1 = q('q1');
  const prev = session('p', '2026-10-01T00:00:00Z', [answer(q1, { fillers: 8 })]);
  const now = session('n', '2026-10-02T00:00:00Z', [answer(q1, { fillers: 1 })]);
  const moments = growthMoments(now, [now, prev]);
  assert.ok(moments.some((m) => m.key === 'filler' && /번에서 .*번으로 줄었어요/.test(m.text)), JSON.stringify(moments));
  assert.deepEqual(growthMoments(prev, [prev]).map((m) => m.key), ['first']);
  assert.deepEqual(growthMoments(prev, [now, prev]).map((m) => m.key), ['first'], '나중 기록과는 견주지 않는다');
});

test('다음 한 가지: AI 정리가 정한 행동이 있으면 그것을 이어 쓰고, 지켰는지는 재지 않는다', () => {
  const q1 = q('q1');
  const base = session('s1', '2026-10-01T09:00:00Z', [answer(q1, { fillers: 8 })]);
  const weakness = updateWeaknessMap({}, base.answers);
  const withAi = { ...base, summary: { nextOne: '첫 문장에 결론부터 말하기' } as never };
  const ai = decideNextOne(withAi, weakness);
  assert.deepEqual([ai?.key, ai?.title], ['', '첫 문장에 결론부터 말하기']);
  assert.equal(decideNextOne(base, weakness)?.key, 'speech:filler', '정리가 없으면 약점에서 고른다');
  const next = session('s2', '2026-10-02T09:00:00Z', [answer(q1, { fillers: 8 })], { focus: ai! });
  assert.equal(focusCheck(next), null);
});

test('성장 순간: 기기 받아쓰기라 말버릇을 세지 않은 답은 말버릇을 견주지 않는다', () => {
  const q1 = q('q1');
  const prev = session('p', '2026-10-01T00:00:00Z', [answer(q1, { fillers: 8 })]);
  const now = session('n', '2026-10-02T00:00:00Z', [{ ...answer(q1, { fillers: 0 }), metrics: { ...answer(q1).metrics, wordsMeasured: false } }]);
  assert.ok(!growthMoments(now, [now, prev]).some((m) => m.key === 'filler'));
});

test('3분 면접: 다시 물을 질문이 없으면 실제 면접 복기와 내 자소서 질문부터 낸다', () => {
  const today = new Date('2026-10-19T12:00:00+09:00');
  const withOwn: Goal = {
    ...goal,
    debriefs: [{ id: 'd1', date: '2026-10-17', round: '1차' as never, questions: [{ text: '갈등을 풀었던 경험을 말해 주세요.', felt: 'good' }, { text: '왜 우리 회사인가요?', felt: 'meh' }], outcome: 'waiting', note: '' }],
    docFollowUps: [{ sentence: '처리 시간을 30% 줄였습니다.', question: '30%는 어떻게 쟀나요?', prepare: '' }],
  };
  const first = dailyQuestion([], {}, today, [withOwn]);
  assert.equal(first.question.text, '왜 우리 회사인가요?', '아쉬웠던 실제 질문이 먼저');
  assert.match(first.reason, /카카오 면접에서 아쉬웠던/);
  assert.equal(first.question.basis, '실제 면접에서 받은 질문이에요');

  // 답해 본 질문은 빼고 다음 무리로
  const answered = [session('s1', '2026-10-18T10:00:00+09:00', [answer(q('x', '왜 우리 회사인가요?')), answer(q('y', '갈등을 풀었던 경험을 말해 주세요.'))], { kind: 'goal', goalId: 'g1' })];
  assert.equal(dailyQuestion(answered, {}, today, [withOwn]).question.text, '30%는 어떻게 쟀나요?');

  // 보관한 목표의 질문은 내지 않는다
  const archived = dailyQuestion([], {}, today, [{ ...withOwn, archivedAt: '2026-10-18T00:00:00Z' }]);
  assert.equal(archived.question.basis, null);
});

test('이번 주 연습한 날은 월요일부터 세고 지난주와 비교한다', () => {
  const today = new Date('2026-10-22T12:00:00+09:00'); // 목요일 (10월 19일이 월요일)
  const at = (day: string) => session(day, `${day}T10:00:00+09:00`, [answer(q(day))]);
  const sessions = [at('2026-10-19'), at('2026-10-21'), at('2026-10-21'), at('2026-10-14'), session('empty', '2026-10-20T10:00:00+09:00', [])];
  const w = weekPractice(sessions, today);
  assert.deepEqual(w.days, [true, false, true, false, false, false, false]);
  assert.equal(w.thisWeek, 2);
  assert.equal(w.lastWeek, 1);
});

test('자소서 예상 질문은 양식에 맞춰 쓴 자소서를 읽고 빈 답은 뺀다', () => {
  const text = coverLetterText({
    formRewrite: {
      items: [
        { id: 'a', question: '지원 동기', limit: 500, unit: 'withSpaces', text: '숫자로 고치는 일이 좋아서 지원했습니다.', usedFacts: [], missing: '' },
        { id: 'b', question: '경험', limit: 0, unit: 'withSpaces', text: '  ', usedFacts: [], missing: '' },
      ],
      updatedAt: '',
    },
  });
  assert.match(text, /지원 동기\s+숫자로 고치는 일이 좋아서 지원했습니다\./);
  assert.doesNotMatch(text, /경험/);
});
