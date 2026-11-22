import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSpeech,
  cleanStructureQuestions,
  computeGrowth,
  firstMockTarget,
  firstScreenFor,
  interviewDayTask,
  interviewOver,
  interviewsTaken,
  isCheckItem,
  observeAnswer,
  parseStructure,
  readmeSkeleton,
  recommendMock,
  retractFeedback,
  sessionChecks,
  splitChecks,
  splitReadmeParts,
  structureContext,
  structureSessionQuestions,
  todayTasks,
  updateWeaknessMap,
  INTERVIEW_TAKEN_XP,
  type AnswerRecord,
  type Goal,
  type InterviewSession,
} from '../src/index.ts';

const goal = (patch: Partial<Goal> = {}): Goal => ({ id: 'g1', company: '판교게임즈', role: 'Unity 클라이언트 개발자', postingText: '', extraNotes: '', interviewDate: '', createdAt: '2026-10-01T00:00:00Z', ...patch });

// ───────── 기술 평가를 틀리지 않게 ─────────

test('확인해 볼 것: 머리말 모양이 조금 달라도 골라내고, 고칠 것과 나눈다', () => {
  assert.equal(isCheckItem('확인해 볼 것: Unity GC가 세대별인지'), true);
  assert.equal(isCheckItem('확인해볼것 : Incremental GC'), true);
  assert.equal(isCheckItem('"편해서요"라고 하셨는데 단점도 말해 주세요'), false);
  assert.equal(isCheckItem('확인해 볼 것:'), false);
  const r = splitChecks(['결론부터 말해 주세요', '확인해 볼 것: Unity의 GC 방식', '[확인해 볼 것] C# 버전별 record']);
  assert.deepEqual(r.fixes, ['결론부터 말해 주세요']);
  assert.deepEqual(r.checks, ['Unity의 GC 방식', 'C# 버전별 record']);
});

const answer = (transcript: string, feedback?: Partial<NonNullable<AnswerRecord['feedback']>>, extra: Partial<AnswerRecord> = {}): AnswerRecord => {
  const metrics = analyzeSpeech({ transcript, durationMs: 60_000, timeLimitSec: 90, verbatim: true });
  return {
    questionId: 'q1',
    question: { id: 'q1', text: '유니티 GC는 어떻게 동작해요?', category: 'technical' } as never,
    transcript,
    rawTranscript: transcript,
    segments: [],
    pauses: [],
    durationMs: 60_000,
    metrics,
    typed: true,
    feedback: feedback ? ({ improvements: [], consistencyIssues: [], traitFit: [], structure: { hasSituation: true, hasAction: true, hasResult: true, comment: '' }, ...feedback } as never) : undefined,
    ...extra,
  };
};

test('공부 목록: 면접의 확인해 볼 것을 모으고, 틀렸다고 표시한 평가는 뺀다', () => {
  const s = {
    answers: [
      answer('세대별이에요', { improvements: ['확인해 볼 것: Unity GC가 세대별인지'] }),
      { ...answer('Boehm이에요', { improvements: ['확인해 볼 것: Incremental GC'] }), questionId: 'q2', feedbackDisputed: '2026-10-20' },
      { ...answer('또', { improvements: ['확인해 볼 것: Unity GC가 세대별인지'] }), questionId: 'q3' },
    ],
  } as unknown as InterviewSession;
  assert.deepEqual(
    sessionChecks(s).map((c) => c.text),
    ['Unity GC가 세대별인지'],
  );
});

test('이 평가 틀렸어요: 평가에서 나온 약점은 관측하지 않고, 이미 넣은 표시는 거둔다', () => {
  const a = answer('제가 한 일은 풀링입니다. 그래서 줄었습니다.', { consistencyIssues: [{ answerSays: 'x', documentSays: 'y', risk: 'z' }] });
  const before = updateWeaknessMap({}, [a], '2026-10-19T00:00:00Z');
  assert.equal(before.consistency.hits, 1);
  const disputed = { ...a, feedbackDisputed: '2026-10-20T00:00:00Z' };
  assert.equal(observeAnswer(disputed).some((o) => o.key === 'consistency'), false);
  const after = retractFeedback(before, disputed);
  assert.equal(after.consistency.hits, 0);
  assert.equal(after.consistency.severity, 0);
  // 글 습관처럼 앱이 잰 것은 그대로
  assert.deepEqual(after['writing:filler'], before['writing:filler']);
});

// ───────── 구조 설명 연습 ─────────

test('구조 글 읽기: 화살표, 쉼표, 이어진 화살표, 괄호와 // 메모', () => {
  const edges = parseStructure('BattleManager -> EnemySpawner, UIManager\nGameManager(싱글톤) → BattleManager // 씬마다 하나\n그냥 설명 줄\nA -> B -> C');
  assert.deepEqual(edges[0], { from: 'BattleManager', to: ['EnemySpawner', 'UIManager'], note: '' });
  assert.equal(edges[1].from, 'GameManager');
  assert.deepEqual(edges[1].to, ['BattleManager']);
  assert.match(edges[1].note, /싱글톤/);
  assert.match(edges[1].note, /씬마다 하나/);
  assert.deepEqual(
    edges.slice(2).map((e) => [e.from, e.to]),
    [
      ['A', ['B']],
      ['B', ['C']],
    ],
  );
  assert.match(structureContext(edges, '졸작'), /^프로젝트: 졸작\nBattleManager -> EnemySpawner, UIManager/);
});

test('구조 질문 다듬기: 적지 않은 화살표는 버리고, 같은 화살표는 한 번, 왜부터', () => {
  const edges = parseStructure('BattleManager -> EnemySpawner, UIManager');
  const out = cleanStructureQuestions(
    [
      { kind: 'change', from: 'BattleManager', to: 'EnemySpawner', question: '적 종류가 늘면 어디를 고쳐요?', intent: '변경' },
      { kind: 'why', from: 'BattleManager', to: 'UIManager', question: 'BattleManager가 UIManager를 직접 부르는 이유가 있어요?', intent: '방향' },
      { kind: 'why', from: 'UIManager', to: 'BattleManager', question: '반대 방향은요?', intent: '없는 화살표' },
      { kind: 'alternative', from: 'BattleManager', to: 'UIManager', question: '이벤트로 했다면요?', intent: '같은 화살표' },
      { kind: 'why', from: 'SoundManager', to: 'UIManager', question: '없는 클래스', intent: '' },
    ],
    edges,
  );
  assert.deepEqual(
    out.map((q) => [q.kind, q.from, q.to]),
    [
      ['why', 'BattleManager', 'UIManager'],
      ['change', 'BattleManager', 'EnemySpawner'],
    ],
  );
  const qs = structureSessionQuestions(out);
  assert.equal(qs[0].category, 'technical');
  assert.equal(qs[0].basis, 'BattleManager -> UIManager');
});

// ───────── 서류 합격 직후 첫 화면 ─────────

test('첫 화면: 면접 날짜가 생겼거나 막 만든 목표이고 아직 연습 전일 때만', () => {
  const today = new Date(2026, 9, 20, 12);
  const research = { pastQuestions: [{ question: 'GC 설명해 보세요', source: '잡플래닛 면접 후기', year: 2025 }, { question: '추정 질문', source: 'AI 추정' }] } as never;
  const passed = firstScreenFor(goal({ interviewDate: '2026-10-24', research }), [], today);
  assert.equal(passed?.reason, 'passed');
  assert.equal(passed?.daysLeft, 4);
  assert.equal(passed?.tech, true);
  // 출처 없는 기출은 보이지 않는다
  assert.deepEqual(passed?.past.map((p) => p.question), ['GC 설명해 보세요']);
  assert.match(passed!.past[0].note, /2025년 잡플래닛/);
  assert.equal(firstScreenFor(goal({ createdAt: '2026-10-19T09:00:00Z' }), [], today)?.reason, 'new');
  assert.equal(firstScreenFor(goal(), [], today), null);
  const practiced = [{ goalId: 'g1', kind: 'goal', questions: [{ id: 'q1' }], answers: [{}] }] as unknown as InterviewSession[];
  assert.equal(firstScreenFor(goal({ interviewDate: '2026-10-24' }), practiced, today), null);
  assert.equal(firstScreenFor(goal({ interviewDate: '2026-10-24', archivedAt: '2026-10-20' }), [], today), null);
  assert.deepEqual(firstMockTarget({ tech: true }), { interviewType: 'technical', questionCount: 3, format: 'one', interviewerStyle: 'warm' });
});

test('추천 모의면접: 목표의 면접 종류가 기술 면접이면 직무 위주 질문', () => {
  assert.equal(recommendMock(goal({ interviewFormat: '기술 면접' }), [], new Date(2026, 9, 20)).type, 'technical');
});

// ───────── README 뼈대 ─────────

test('README 뼈대: 카드에 있는 것만, 없는 건 (채울 것), 자소서 말투는 뺀다', () => {
  const card = { title: '탑다운 슈팅 졸업작품', org: '팀 4명', period: '2025년', role: '클라이언트', action: '팀워크를 발휘하여 적 스폰을 오브젝트 풀로 바꿨습니다. 전투 UI를 만들었어요.', result: '', skills: ['Unity', 'C#'] };
  const md = readmeSkeleton(card, splitReadmeParts('전투 시스템, UI'));
  assert.match(md, /^## 내가 맡은 부분/);
  assert.match(md, /- 프로젝트: 탑다운 슈팅 졸업작품 \(팀 4명, 2025년\)/);
  assert.match(md, /- 기술: Unity, C#/);
  assert.match(md, /### 전투 시스템\n\n<!--[^\n]*-->\n- 적 스폰을 오브젝트 풀로 바꿨음\n- 전투 UI를 만듦/);
  assert.match(md, /### UI\n\n- \(채울 것\)/);
  assert.match(md, /### 결과\n\n- \(채울 것\)/);
  assert.doesNotMatch(md, /팀워크/);
  // 맡은 부분을 안 적으면 예시 이름을 괄호로
  assert.match(readmeSkeleton({ ...card, role: '', skills: [] }), /- 역할: \(채울 것\)[\s\S]*### \(맡은 부분 1, 예: 전투 시스템\)/);
});

// ───────── 면접 본 날의 햄스터 ─────────

test('면접을 보고 오면 실행력이 조금 오른다 (붙든 떨어지든)', () => {
  const now = new Date(2026, 9, 20, 18);
  assert.equal(interviewOver('2026-10-20', '14:00', new Date(2026, 9, 20, 14, 30)), false);
  assert.equal(interviewOver('2026-10-20', '14:00', now), true);
  assert.equal(interviewOver('2026-10-21', undefined, now), false);
  const goals = [
    { id: 'g1', interviewDate: '2026-10-20', interviewTime: '14:00', debriefs: [] },
    { id: 'g2', interviewDate: '', debriefs: [{ date: '2026-10-10', round: '1차 면접' }, { date: '2026-10-01', round: '서류' }] },
  ] as never[];
  assert.equal(interviewsTaken(goals, now), 2);
  const base = computeGrowth({ sessions: [], cards: [], quests: [] });
  const grown = computeGrowth({ sessions: [], cards: [], quests: [], goals }, now.toISOString());
  assert.equal(grown.execution - base.execution, 2 * INTERVIEW_TAKEN_XP);
});

test('면접 본 날 할 일은 받은 질문 적어 두기 하나만, 위로 말 없이', () => {
  const now = new Date(2026, 9, 20, 18);
  const g = goal({ interviewDate: '2026-10-20', interviewTime: '14:00', research: {} as never });
  const tasks = todayTasks({ goals: [g, goal({ id: 'g2', company: '다른 곳' })], cards: [], quests: [], sessions: [], weakness: {}, today: now });
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].title, '받은 질문 적어 두기');
  assert.equal(tasks[0].quiet, true);
  assert.match(tasks[0].detail, /말로 털어놓아도/);
  assert.doesNotMatch(`${tasks[0].detail} ${tasks[0].say}`, /괜찮아요|잘될|수고/);
  // 면접 전이거나 복기를 남겼으면 평소 할 일
  assert.equal(interviewDayTask([g], new Date(2026, 9, 20, 10)), null);
  assert.equal(interviewDayTask([{ ...g, debriefs: [{ id: 'd', date: '2026-10-20', round: '1차 면접', questions: [], outcome: 'waiting', note: '' }] }], now), null);
});
