import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSpeech, computeGrowth, finalizeRoadmap, GROWTH_FULL_AT, growthLevel, postingSectionOf, quoteInPosting, todayTasks, topWeaknesses, updateWeaknessMap, writingHabits, type AnswerRecord, type Experience, type RoadmapPlan } from '../src/index.ts';

const posting = `[자격요건]
- Java 또는 Kotlin 기반 서버 개발 경험 2년 이상
- RDBMS 설계 및 쿼리 튜닝 경험
[우대사항]
- 대용량 트래픽 처리 경험`;

test('필수 라벨: 공고 원문에 있는 문장만 인정', () => {
  assert.ok(quoteInPosting('Java 또는 Kotlin 기반 서버 개발 경험 2년 이상', posting));
  assert.ok(quoteInPosting('- RDBMS 설계 및 쿼리 튜닝 경험.', posting), '기호 차이 무시');
  assert.ok(!quoteInPosting('AWS 자격증 보유자', posting), '공고에 없는 문장');
  assert.ok(!quoteInPosting(null, posting));
  assert.ok(!quoteInPosting('경험', posting), '너무 짧은 인용');
});

test('finalizeRoadmap: 출처 없는 필수는 권장으로 강등, 카드 연결 검증', () => {
  let n = 0;
  const cards: Experience[] = [{ id: 'c1', title: '쇼핑몰 API 서버', org: '', period: '', situation: '', action: 'Kotlin으로 개발', result: '', skills: [] }];
  const plan: RoadmapPlan = {
    requirements: [
      { text: 'Kotlin 서버 개발 2년', kind: 'requirement', sourceQuote: 'Java 또는 Kotlin 기반 서버 개발 경험 2년 이상', meaning: '' },
      { text: 'AWS 자격증', kind: 'requirement', sourceQuote: 'AWS 자격증 필수', meaning: '' },
      { text: '주도성', kind: 'trait', sourceQuote: null, meaning: '' },
    ],
    gaps: [
      { target: 'Kotlin 서버 개발 2년', coverage: 'covered', cardTitles: ['쇼핑몰 API 서버'], comment: '' },
      { target: '주도성', coverage: 'covered', cardTitles: ['없는 카드'], comment: '' },
    ],
    quests: [
      { title: 'AWS SAA 취득', doneWhen: '', why: '', category: 'cert', target: 'AWS 자격증', sourceQuote: 'AWS 자격증 필수', links: [{ title: 'x', url: 'javascript:alert(1)' }], effort: '1달', round: '서류' },
      { title: '쿼리 튜닝 글 쓰기', doneWhen: '', why: '', category: 'portfolio', target: 'Kotlin 서버 개발 2년', sourceQuote: 'RDBMS 설계 및 쿼리 튜닝 경험', links: [], effort: '1주', round: '면접' },
    ],
  };
  const { roadmap, quests } = finalizeRoadmap(plan, { id: 'g', postingText: posting }, cards, () => `q${++n}`);
  assert.equal(roadmap.gaps[0].tier, 'required');
  assert.deepEqual(roadmap.gaps[0].cardIds, ['c1']);
  assert.equal(roadmap.gaps[1].tier, 'recommended', '공고에 없는 인용');
  assert.equal(roadmap.gaps[2].coverage, 'weak', '존재하지 않는 카드로 covered 불가');
  assert.equal(quests[0].title, '쿼리 튜닝 글 쓰기', '필수가 앞에 정렬');
  assert.equal(quests[0].tier, 'required');
  assert.equal(quests[1].tier, 'recommended');
  assert.equal(quests[1].links.length, 0, 'http(s)가 아닌 링크 제거');
});

const javaPosting = `[자격요건]
- 학력 : 고졸 이상 (전공 무관)
- 관련 교육 이수
- 맡은 업무를 끝까지 책임지고 완수하는 성실함과 꼼꼼함을 갖춘 분

[우대사항]
- Spring / Spring Boot, MyBatis를 사용해 본 경험 (학습·개인 프로젝트 포함)
- 남이 작성한 코드를 읽고 수정해 본 경험
- 인근 거주 또는 이주 가능자 / 장기 근무를 생각하는 분`;

test('우대사항 구역의 인용은 필수가 아니라 권장', () => {
  assert.equal(postingSectionOf('관련 교육 이수', javaPosting), 'required');
  assert.equal(postingSectionOf('남이 작성한 코드를 읽고 수정해 본 경험', javaPosting), 'preferred');
  assert.equal(postingSectionOf('대용량 트래픽 처리 경험', posting), 'preferred');
  assert.equal(postingSectionOf('관련 교육 이수', '- 관련 교육 이수'), null, '머리글이 없으면 모름');
  for (const head of ['■ 우대 조건', '우대 요건', '이런 경험이 있다면', 'Preferred']) {
    assert.equal(postingSectionOf('남이 작성한 코드를 읽고 수정해 본 경험', `지원자격\n- 성실한 분\n${head}\n- 남이 작성한 코드를 읽고 수정해 본 경험`), 'preferred', head);
  }
  for (const head of ['필수 요건', '자격 사항', '지원자격']) {
    assert.equal(postingSectionOf('관련 교육 이수', `${head}\n- 관련 교육 이수\n[우대사항]\n- 장기 근무`), 'required', head);
  }

  let n = 0;
  const plan: RoadmapPlan = {
    requirements: [
      { text: '관련 교육 이수', kind: 'requirement', sourceQuote: '관련 교육 이수', meaning: '' },
      { text: '남의 코드 읽기', kind: 'requirement', sourceQuote: '남이 작성한 코드를 읽고 수정해 본 경험', meaning: '' },
      { text: '머리글 없는 요건', kind: 'requirement', sourceQuote: '학력 : 고졸 이상 (전공 무관)', meaning: '' },
    ],
    gaps: [],
    quests: [
      { title: '오픈소스 코드 고쳐 보기', doneWhen: '', why: '', category: 'portfolio', target: '남의 코드 읽기', sourceQuote: '남이 작성한 코드를 읽고 수정해 본 경험', links: [], effort: '1주', round: '면접' },
      { title: '국비 교육 수료', doneWhen: '', why: '', category: 'study', target: '관련 교육 이수', sourceQuote: '관련 교육 이수', links: [], effort: '3달', round: '서류' },
    ],
  };
  const { roadmap, quests } = finalizeRoadmap(plan, { id: 'g', postingText: javaPosting }, [], () => `q${++n}`);
  assert.equal(roadmap.gaps[0].tier, 'required');
  assert.equal(roadmap.gaps[1].tier, 'recommended');
  assert.equal(roadmap.gaps[1].sourceQuote, '남이 작성한 코드를 읽고 수정해 본 경험', '권장이어도 출처는 남긴다');
  assert.equal(roadmap.gaps[2].tier, 'required');
  assert.equal(quests[0].title, '국비 교육 수료');
  assert.equal(quests[0].tier, 'required');
  assert.equal(quests[1].tier, 'recommended');

  const noHeads = finalizeRoadmap(plan, { id: 'g', postingText: javaPosting.replace(/\[.+\]\n/g, '') }, [], () => 'x');
  assert.ok(noHeads.quests.every((q) => q.tier === 'recommended'), '머리글이 없으면 무엇이 필수인지 몰라 모두 권장');
  assert.ok(noHeads.roadmap.gaps.every((g) => g.tier === 'recommended'));

  // 연습 과제는 자격요건 문장을 인용해도 필수가 아니다
  const practice = finalizeRoadmap(
    { ...plan, quests: [{ title: '답변 두 개 녹음해 보기', doneWhen: '', why: '', category: 'practice', target: '관련 교육 이수', sourceQuote: '관련 교육 이수', links: [], effort: '1일', round: '면접' }] },
    { id: 'g', postingText: javaPosting },
    [],
    () => 'p',
  );
  assert.equal(practice.quests[0].tier, 'recommended');
  // 필수 빈 곳을 겨냥하지 않은 과제도 필수가 아니다
  const offTarget = finalizeRoadmap(
    { ...plan, quests: [{ title: '가게 검수 시트 만들기', doneWhen: '', why: '', category: 'portfolio', target: '엉뚱한 목표', sourceQuote: '관련 교육 이수 아님', links: [], effort: '1일', round: '서류' }] },
    { id: 'g', postingText: javaPosting },
    [],
    () => 'p',
  );
  assert.equal(offTarget.quests[0].tier, 'recommended');
});

function answer(fillers: boolean, over: boolean): AnswerRecord {
  const transcript = fillers ? '음 어 음 어 음 어 음 어 저는 결제 시스템을 만드는 개발자입니다' : '저는 결제 시스템을 만드는 개발자입니다';
  const metrics = analyzeSpeech({ transcript, durationMs: over ? 150_000 : 60_000, timeLimitSec: 90, verbatim: true });
  return { questionId: 'q', question: {} as never, transcript, rawTranscript: transcript, segments: [], pauses: [], durationMs: 0, metrics };
}

test('약점 지도: 반복되면 심해지고, 고치면 줄어든다', () => {
  let map = updateWeaknessMap({}, [answer(true, true), answer(true, false)], '2026-10-01T00:00:00Z');
  assert.equal(map['speech:filler'].severity, 100);
  assert.equal(map['speech:overtime'].severity, 50);
  assert.equal(topWeaknesses(map).length, 0, '두 번 본 것으로는 상위 약점에 올리지 않는다');
  assert.equal(topWeaknesses(updateWeaknessMap(map, [answer(true, false)], '2026-10-01T01:00:00Z'))[0].key, 'speech:filler');
  map = updateWeaknessMap(map, [answer(false, false), answer(false, false), answer(false, false)], '2026-10-02T00:00:00Z');
  assert.equal(map['speech:filler'].severity, 40);
});

test('성장 능력치: 기록에서만 계산되고 과거 시점과 비교 가능', () => {
  const empty = computeGrowth({ sessions: [], cards: [], quests: [] });
  assert.deepEqual(empty, { speaking: 0, fit: 0, experience: 0, execution: 0 });
  const cards: Experience[] = [
    { id: 'a', title: 'A', org: '', period: '', situation: '동아리 회계 장부가 매달 맞지 않던 상황이었어요', action: '영수증을 매주 모아 엑셀로 대조하는 규칙을 만들었어요', result: '장부 오차가 30% 줄었어요', skills: [], createdAt: '2026-10-01T00:00:00Z' },
    { id: 'b', title: 'B', org: '', period: '', situation: '동아리 행사 준비를 처음 맡았던 상황이었어요', action: '', result: '', skills: [], createdAt: '2026-10-05T00:00:00Z' },
    // 한 글자씩만 채운 카드는 세지 않는다
    { id: 'c', title: 'a', org: '', period: '', situation: 'a', action: 'a', result: '1', skills: [], createdAt: '2026-10-05T00:00:00Z' },
  ];
  const now = computeGrowth({ sessions: [], cards, quests: [] });
  const past = computeGrowth({ sessions: [], cards, quests: [] }, '2026-10-02T00:00:00Z');
  assert.equal(now.experience, 16 + 8);
  assert.equal(past.experience, 16);
  assert.equal(growthLevel({ speaking: 70, fit: 60, experience: 30, execution: 0 }).stageName, '면접 도전자');
});

function session(id: string, createdAt: string, answers: AnswerRecord[]) {
  return { id, createdAt, provider: 'demo', target: {}, insight: {}, questions: [], answers, status: 'completed' } as never;
}
function rated(i: number, delivery: number, fitScore: number, typed = false): AnswerRecord {
  const a = answer(false, false);
  return { ...a, questionId: `q${i}`, typed, metrics: { ...a.metrics, deliveryScore: delivery }, feedback: { fitScore } as never };
}

test('성장 능력치: 첫 답변 하나로 크게 뛰지 않고 연습한 만큼 오른다', () => {
  const one = computeGrowth({ sessions: [session('s1', '2026-10-01T00:00:00Z', [rated(0, 85, 80)])], cards: [], quests: [] });
  assert.ok(one.speaking <= 10 && one.fit <= 10, `답변 하나: ${JSON.stringify(one)}`);
  assert.equal(growthLevel(one).stage, 0);
  const many = Array.from({ length: GROWTH_FULL_AT }, (_, i) => rated(i, 85, 80));
  const full = computeGrowth({ sessions: [session('s1', '2026-10-01T00:00:00Z', many)], cards: [], quests: [] });
  assert.deepEqual([full.speaking, full.fit], [85, 80], '충분히 연습하면 평균 그대로');
  const half = computeGrowth({ sessions: [session('s1', '2026-10-01T00:00:00Z', many.slice(0, Math.floor(GROWTH_FULL_AT / 2)))], cards: [], quests: [] });
  assert.ok(half.speaking > one.speaking && half.speaking < full.speaking);
});

test('성장 능력치: 말하기는 말로 답한 답변만, 어제와 비교도 된다', () => {
  const typedOnly = computeGrowth({ sessions: [session('s1', '2026-10-01T00:00:00Z', [rated(0, 90, 80, true), rated(1, 90, 80, true)])], cards: [], quests: [] });
  assert.equal(typedOnly.speaking, 0, '짧게 쓴 글 답변으로는 말하기가 오르지 않는다');
  assert.ok(typedOnly.fit > 0, '내용 평가는 글로 답해도 반영');
  const sessions = [
    session('s2', '2026-10-05T00:00:00Z', Array.from({ length: 5 }, (_, i) => rated(i, 80, 70))),
    session('s1', '2026-10-01T00:00:00Z', Array.from({ length: 5 }, (_, i) => rated(i, 60, 50))),
  ];
  const now = computeGrowth({ sessions, cards: [], quests: [] });
  const past = computeGrowth({ sessions, cards: [], quests: [] }, '2026-10-02T00:00:00Z');
  assert.ok(now.speaking > past.speaking && now.fit > past.fit);
  assert.equal(past.speaking, Math.round(60 * 5 / GROWTH_FULL_AT));
});

test('실행력은 결과물을 낸 퀘스트만 센다, 제출하면 갭이 채워진다', async () => {
  const { applyQuestToGaps } = await import('../src/index.ts');
  const base = { id: 'q', goalId: 'g', title: 't', why: '', doneWhen: '', tier: 'recommended' as const, category: 'cert' as const, target: 'SQL', sourceQuote: null, links: [], effort: '', status: 'done' as const, createdAt: '2026-10-01T00:00:00Z', doneAt: '2026-10-02T00:00:00Z' };
  assert.equal(computeGrowth({ sessions: [], cards: [], quests: [base] }).execution, 0);
  const withProof = { ...base, submission: { kind: 'cert' as const, name: 'SQLD', date: '2026-09' } };
  assert.equal(computeGrowth({ sessions: [], cards: [], quests: [withProof] }).execution, 12);
  const roadmap = { createdAt: '', gaps: [{ target: 'SQL', meaning: '', kind: 'requirement' as const, tier: 'required' as const, sourceQuote: null, coverage: 'none' as const, cardIds: [], comment: '' }] };
  assert.equal(applyQuestToGaps(roadmap, withProof).gaps[0].coverage, 'covered');
});

test('면접 전날 핵심 카드와 복기 연습 질문', async () => {
  const { buildEveCard, debriefPracticeQuestions } = await import('../src/index.ts');
  const goal = {
    id: 'g', company: 'A', role: 'B', postingText: '', extraNotes: '', interviewDate: '', createdAt: '',
    debriefs: [{ id: 'd', date: '', round: '1차 면접' as const, outcome: 'fail' as const, note: '', questions: [{ text: '왜 우리 회사인가요?', felt: 'meh' as const }, { text: '자기소개', felt: 'good' as const }] }],
    reverseQuestions: [{ question: '팀 온보딩은 어떻게 하나요?', why: '', picked: true }, { question: '연봉은요?', why: '', picked: false }],
  };
  const cards: Experience[] = [{ id: 'c', title: '재고 개선', org: '', period: '', situation: '폐기가 많음', action: '체크표 도입', result: '폐기 감소', skills: [] }];
  const eve = buildEveCard(goal, cards, [], {});
  assert.equal(eve.stories[0].title, '재고 개선');
  assert.ok(eve.expected.includes('왜 우리 회사인가요?'));
  assert.deepEqual(eve.reverse, ['팀 온보딩은 어떻게 하나요?']);
  const qs = debriefPracticeQuestions(goal);
  assert.equal(qs.length, 1);
  assert.equal(qs[0].text, '왜 우리 회사인가요?');
});

test('알림 예약: 지난 시간은 빼고 일주일 안만', async () => {
  const { planReminders } = await import('../src/index.ts');
  const now = new Date('2026-10-16T09:00:00');
  const goal = { id: 'g', company: '넥슨', role: '', postingText: '', extraNotes: '', interviewDate: '2026-10-18', interviewTime: '14:00', createdAt: '' };
  const r = planReminders([goal], { dailyTime: '08:00' }, now);
  const ids = r.map((x) => x.id);
  assert.ok(ids.includes('eve-g') && ids.includes('warm-g') && ids.includes('debrief-g'));
  assert.ok(!ids.includes('daily-2026-10-16'), '오늘 8시는 이미 지남');
  assert.ok(ids.includes('daily-2026-10-17'));
});

test('D-day 계획: 남은 날에 맞는 오늘 할 일', async () => {
  const { ddayPlan } = await import('../src/index.ts');
  const today = new Date('2026-10-16T09:00:00Z');
  const goal = { id: 'g', company: 'A', role: 'B', postingText: '', extraNotes: '', interviewDate: '2026-10-19', createdAt: '' };
  const plan = ddayPlan(goal, [], today)!;
  assert.equal(plan.daysLeft, 3);
  assert.equal(plan.todayStep?.action, 'research', '앞 단계를 안 했으면 그것부터');
  const ready = { ...goal, research: {} as never, roadmap: {} as never, answers: { intro60: { text: '', keywords: [], updatedAt: '' }, motivation: { text: '', keywords: [], updatedAt: '' } } };
  assert.equal(ddayPlan(ready, [], today)!.todayStep?.action, 'deep');
});

test('이력서 초안: 고른 항목만, 다시 누르면 빠짐', async () => {
  const { emptyProfile, toggleResume, resumeLines, inResume } = await import('../src/index.ts');
  let p: import('../src/index.ts').Profile = { ...emptyProfile(), certifications: [{ name: 'SQLD', date: '2026-09' }], experiences: [{ id: 'c1', title: '재고 개선', org: '편의점', period: '2025', situation: '', action: '체크표 도입', result: '폐기 감소', skills: [] }] };
  assert.equal(resumeLines(p).certs.length, 0, '고르기 전에는 비어 있음');
  p = toggleResume(toggleResume(p, 'cert', 'SQLD'), 'experience', 'c1');
  const r = resumeLines(p);
  assert.deepEqual(r.certs, ['SQLD (2026-09)']);
  assert.deepEqual(r.experiences[0].bullets, ['체크표 도입', '폐기 감소']);
  p = toggleResume(p, 'cert', 'SQLD');
  assert.ok(!inResume(p, 'cert', 'SQLD'));
});

test('결과 비교: 양쪽이 두 번씩 쌓여야 비교한다', async () => {
  const { compareOutcomes } = await import('../src/index.ts');
  const mk = (outcome: 'pass' | 'fail', sessions: number) => ({ goal: {} as never, outcome, round: null, practice: { sessions, delivery: 70, content: 70, fit: 70, questsDone: 1 } });
  assert.equal(compareOutcomes([mk('pass', 3), mk('fail', 1)]).ready, false);
  assert.equal(compareOutcomes([mk('pass', 3), mk('fail', 1)]).need, 2);
  const r = compareOutcomes([mk('pass', 4), mk('pass', 2), mk('fail', 1), mk('fail', 1)]);
  assert.equal(r.ready, true);
  assert.equal(r.pass!.sessions, 3);
});

test('햄스터 꾸미기: 기록으로만 아이템을 얻는다', async () => {
  const { unlockedItems, validEquip, emptyProfile } = await import('../src/index.ts');
  const base = { profile: emptyProfile(), quests: [], sessions: [], goals: [] };
  assert.deepEqual(unlockedItems(base).map((w) => w.id), ['room'], '처음엔 공부방 배경만');
  const card = { id: 'c', title: 't', org: '', period: '', situation: '', action: '', result: '', skills: [] };
  const withCard = { ...base, profile: { ...emptyProfile(), experiences: [card] } };
  assert.ok(unlockedItems(withCard).some((w) => w.id === 'coffee'));
  const certQuest = { id: 'q', goalId: 'g', title: '', why: '', doneWhen: '', tier: 'recommended' as const, category: 'cert' as const, target: '', sourceQuote: null, links: [], effort: '', status: 'done' as const, createdAt: '', submission: { kind: 'cert' as const, name: 'SQLD', date: '' } };
  assert.ok(unlockedItems({ ...base, quests: [certQuest] }).some((w) => w.id === 'certframe'));
  assert.deepEqual(validEquip({ hand: 'coffee', hat: 'gradcap' }, withCard), { hand: 'coffee' }, '없는 아이템은 벗긴다');
  const typedSession = { id: 's', createdAt: '2026-10-01T00:00:00Z', answers: [{ ...answer(false, false), typed: true }] } as never;
  assert.ok(!unlockedItems({ ...base, sessions: [typedSession] }).some((w) => w.id === 'mic'), '글로만 답한 면접으로는 마이크를 받지 않는다');
  const spokenSession = { id: 's', createdAt: '2026-10-01T00:00:00Z', answers: [answer(false, false)] } as never;
  assert.ok(unlockedItems({ ...base, sessions: [spokenSession] }).some((w) => w.id === 'mic'));
});

test('성장 능력치: 길게 쓴 글 답변은 습관을 고친 만큼 낮은 비중으로 인정한다', () => {
  const clean = '그 프로젝트에서 제가 배포 과정을 직접 정리했고 테스트를 자동으로 돌리는 도구를 만들었어요. 그 결과 배포 시간이 30분에서 10분으로 줄었어요. 팀원들도 같은 방법을 쓰게 됐어요.';
  const messy = '음 그 프로젝트에서 뭐랄까, 배포를 좀 정리했던 것 같아요. 어 테스트도 돌렸던 것 같고 팀원들이 괜찮다고 했던 것 같아요. 아마 조금은 나아진 듯해요.';
  const typedAnswers = (text: string) => Array.from({ length: GROWTH_FULL_AT }, (_, i) => ({ ...rated(i, 90, 80, true), transcript: text }));
  const good = computeGrowth({ sessions: [session('s1', '2026-10-01T00:00:00Z', typedAnswers(clean))], cards: [], quests: [] });
  const bad = computeGrowth({ sessions: [session('s1', '2026-10-01T00:00:00Z', typedAnswers(messy))], cards: [], quests: [] });
  assert.ok(good.speaking > 0 && good.speaking <= 30, `글만으로는 30점까지: ${good.speaking}`);
  assert.ok(bad.speaking < good.speaking, '군말과 흐린 말끝이 많으면 덜 오른다');
  const spokenMany = computeGrowth({ sessions: [session('s1', '2026-10-01T00:00:00Z', Array.from({ length: GROWTH_FULL_AT }, (_, i) => rated(i, 85, 80)))], cards: [], quests: [] });
  assert.ok(spokenMany.speaking > good.speaking, '말로 답한 것이 더 크게 오른다');
});

test('글 습관: 글에서도 분명한 군말과 흐린 말끝만 센다', () => {
  const h = writingHabits('음 저는 그 프로젝트에서 어 뭐랄까, 그... 팀장을 맡았던 것 같아요. 아마 잘한 듯해요.');
  assert.deepEqual(h.fillers.map((f) => f.word).sort(), ['그', '뭐랄까', '어', '음'].sort());
  assert.equal(h.hedgeCount, 3);
  assert.equal(h.hasResult, false);
  const plain = writingHabits('저는 그 팀에서 저 일을 맡았고, 그 결과 오류가 절반으로 줄었습니다. 아마존 서비스를 썼습니다.');
  assert.equal(plain.fillerTotal, 0, '"그 팀", "저 일"은 군말이 아니다');
  assert.equal(plain.hedgeCount, 0, '"아마존"은 흐린 말끝이 아니다');
  assert.equal(plain.hasResult, true);
});

test('약점 지도: 글로 답한 문항은 말버릇과 시간을 재지 않는다', () => {
  const typed = { ...answer(true, true), typed: true };
  const map = updateWeaknessMap({}, [typed], '2026-10-01T00:00:00Z');
  assert.equal(map['speech:filler'], undefined);
  assert.equal(map['speech:overtime'], undefined);
  assert.ok(map['speech:hedge'], '흐린 말끝은 글에서도 본다');
  assert.equal(map['writing:filler'].hits, 1, '글에 쓴 "음", "어"는 글 군말로 따로 센다');
  assert.equal(map['content:result'].hits, 1, '평가가 없어도 결과 문장이 없는 건 본다');
});

test('오늘 할 일: 경험 카드가 생기면 목표 정하기를 먼저, 관심 직무가 있으면 공고로', () => {
  const card = { id: 'c', title: 't', org: '', period: '', situation: '', action: '', result: '', skills: [], traits: [], createdAt: '' } as never;
  const base = { goals: [], quests: [], sessions: [], weakness: {} };
  assert.equal(todayTasks({ ...base, cards: [] }).map((t) => t.kind)[0], 'discovery');
  const one = todayTasks({ ...base, cards: [card], hasJobInterest: true });
  assert.equal(one[0].kind, 'goal');
  assert.equal(one[0].href, '#/jobs');
  assert.equal(one[1].kind, 'discovery');
});

const arambooks = `[주요 업무]
- 자사 쇼핑몰과 사내 시스템 개발 및 운영
- 신규 서비스 기획 단계부터 참여해 화면과 API 구현
- 레거시 코드 개선과 배포 자동화
[자격요건]
개발 및 운영( 1명 )
- Java 또는 PHP로 웹 서비스를 개발해 본 경험
- Git으로 협업해 본 경험
[우대사항]
- AWS 운영 경험
[채용 절차]
- 서류 전형 후 1차 실무 면접`;

test('필수는 자격요건 구역에만, 주요 업무와 절차와 모집 인원은 아니다', async () => {
  const { isHeadcountLine } = await import('../src/index.ts');
  assert.equal(postingSectionOf('신규 서비스 기획 단계부터 참여해 화면과 API 구현', arambooks), 'other');
  assert.equal(postingSectionOf('Java 또는 PHP로 웹 서비스를 개발해 본 경험', arambooks), 'required');
  assert.equal(postingSectionOf('AWS 운영 경험', arambooks), 'preferred');
  assert.equal(postingSectionOf('서류 전형 후 1차 실무 면접', arambooks), 'other');
  for (const head of ['담당 업무', '■ 근무 조건', '복리후생', '전형 절차:']) {
    assert.equal(postingSectionOf('주 5일 사무실로 출근해 일해요', `[자격요건]\n- 성실한 분\n${head}\n- 주 5일 사무실로 출근해 일해요`), 'other', head);
  }
  assert.ok(isHeadcountLine('개발 및 운영( 1명 )'));
  assert.ok(!isHeadcountLine('Git으로 협업해 본 경험'));

  let n = 0;
  const plan: RoadmapPlan = {
    requirements: [
      { text: '쇼핑몰 개발 운영', kind: 'requirement', sourceQuote: '자사 쇼핑몰과 사내 시스템 개발 및 운영', meaning: '' },
      { text: '개발 및 운영 인원', kind: 'requirement', sourceQuote: '개발 및 운영( 1명 )', meaning: '' },
      { text: '웹 서비스 개발', kind: 'requirement', sourceQuote: 'Java 또는 PHP로 웹 서비스를 개발해 본 경험', meaning: '' },
    ],
    gaps: [],
    quests: [
      { title: '쇼핑몰 만들어 보기', doneWhen: '', why: '', category: 'portfolio', target: '쇼핑몰 개발 운영', sourceQuote: '자사 쇼핑몰과 사내 시스템 개발 및 운영', links: [], effort: '2주', round: '서류' },
      { title: '인원 과제', doneWhen: '', why: '', category: 'study', target: '개발 및 운영 인원', sourceQuote: '개발 및 운영( 1명 )', links: [], effort: '', round: '서류' },
    ],
  };
  const { roadmap, quests } = finalizeRoadmap(plan, { id: 'g', postingText: arambooks }, [], () => `q${++n}`);
  assert.deepEqual(roadmap.gaps.map((g) => g.target), ['쇼핑몰 개발 운영', '웹 서비스 개발'], '모집 인원 줄은 요건에서 빠진다');
  assert.deepEqual(roadmap.gaps.map((g) => g.tier), ['recommended', 'required']);
  assert.ok(quests.every((q) => q.tier === 'recommended'), '주요 업무와 인원 줄은 필수가 아니다');
});

test('과제를 끝내면 겨냥한 빈 곳이 채워지고 바뀐 만큼 알려 준다', async () => {
  const { applyQuestToGaps, gapChange } = await import('../src/index.ts');
  const gap = (target: string, sourceQuote: string | null) => ({ target, meaning: '', kind: 'requirement' as const, tier: 'required' as const, sourceQuote, coverage: 'none' as const, cardIds: [] as string[], comment: '' });
  const roadmap = { createdAt: '', gaps: [gap('Java 웹 개발 경험', 'Java 또는 PHP로 웹 서비스를 개발해 본 경험'), gap('주도성', null)] };
  const quest = { id: 'q', goalId: 'g', title: '미니 프로젝트', why: '', doneWhen: '', tier: 'required' as const, category: 'portfolio' as const, target: 'Java 웹 서비스 개발', sourceQuote: 'Java 또는 PHP로 웹 서비스를 개발해 본 경험', links: [], effort: '', status: 'done' as const, createdAt: '' };
  const card: Experience = { id: 'c9', title: '미니 프로젝트', org: '', period: '', situation: 's', action: 'a', result: '', skills: [] };
  const after = applyQuestToGaps(roadmap, { ...quest, submission: { kind: 'portfolio', url: 'https://x', summary: '', role: '', period: '' } }, card);
  assert.equal(after.gaps[0].coverage, 'covered', '요건 이름이 달라도 같은 공고 인용이면 채운다');
  assert.deepEqual(after.gaps[0].cardIds, ['c9']);
  assert.equal(after.gaps[1].coverage, 'none');
  assert.deepEqual(gapChange(roadmap, after), { covered: 1, improved: 1 });
  const study = applyQuestToGaps(roadmap, { ...quest, category: 'study', submission: { kind: 'study', learned: '세 줄', url: '' } });
  assert.equal(study.gaps[0].coverage, 'weak', '배운 것 정리는 조금 약함까지');
  assert.deepEqual(gapChange(roadmap, study), { covered: 0, improved: 1 });
  assert.equal(applyQuestToGaps(roadmap, { ...quest, target: '없는 요건', sourceQuote: null }, card), roadmap, '겨냥한 곳이 없으면 그대로');
});

test('지원 기록: 면접 날짜를 비워 두어도 그동안 한 연습을 센다', async () => {
  const { outcomesByGoal } = await import('../src/index.ts');
  const goal = { id: 'g', company: 'A', role: 'B', postingText: '', extraNotes: '', interviewDate: '', createdAt: '', debriefs: [{ id: 'd', date: '', round: '1차 면접' as const, outcome: 'pass' as const, note: '', questions: [] }] };
  const sessions = [{ ...(session('s1', '2026-10-05T00:00:00Z', [rated(0, 80, 70)]) as object), goalId: 'g' }] as never[];
  const quests = [{ id: 'q', goalId: 'g', title: 't', why: '', doneWhen: '', tier: 'recommended' as const, category: 'study' as const, target: 'x', sourceQuote: null, links: [], effort: '', status: 'done' as const, createdAt: '', doneAt: '2026-10-06T00:00:00Z' }];
  const [o] = outcomesByGoal([goal], sessions, quests);
  assert.equal(o.practice.sessions, 1);
  assert.equal(o.practice.questsDone, 1);
  assert.equal(o.outcome, 'pass');
});

test('조사: 괄호 설명은 빼고 받침에 맞춰 붙인다', async () => {
  const { joinWithJosa, plainLabel } = await import('../src/index.ts');
  assert.equal(plainLabel('고객 중심(Customer First)'), '고객 중심');
  assert.equal(joinWithJosa(['도전', '고객 중심(Customer First)'], '을', '를'), '도전, 고객 중심을');
  assert.equal(joinWithJosa(['협업', '책임감 (Ownership)'], '을', '를'), '협업, 책임감을');
  assert.equal(joinWithJosa(['주도성'], '을', '를'), '주도성을');
  assert.equal(joinWithJosa(['소통'], '을', '를'), '소통을');
  assert.equal(joinWithJosa(['배려'], '을', '를'), '배려를');
});

test('실행력: 한 글자 제출은 인정하지 않고, 하루에 세 개까지만 센다', async () => {
  const { submissionOk } = await import('../src/index.ts');
  assert.equal(submissionOk({ kind: 'study', learned: 'a', url: '' }), false);
  assert.equal(submissionOk({ kind: 'cert', name: 'a', date: '2026-10' }), false);
  assert.equal(submissionOk({ kind: 'cert', name: '정보처리기사', date: '2026-10' }), true);
  const learned = 'SQL 조인 종류와 인덱스가 조회 속도에 미치는 영향을 정리하고 예제 쿼리 열 개를 직접 풀어 봤어요';
  const quest = (i: number, day: string) => ({ id: `q${i}`, goalId: 'g', title: 't', why: '', doneWhen: '', round: '면접', tier: 'recommended', category: 'study', target: '', sourceQuote: null, links: [], effort: '', status: 'done', createdAt: day, doneAt: day, submission: { kind: 'study', learned, url: '' } }) as never;
  const sameDay = Array.from({ length: 5 }, (_, i) => quest(i, '2026-10-10T03:00:00Z'));
  assert.equal(computeGrowth({ sessions: [], cards: [], quests: sameDay }).execution, 36);
  const junk = [{ ...(quest(9, '2026-10-11T03:00:00Z') as object), submission: { kind: 'study', learned: 'a', url: '' } }] as never[];
  assert.equal(computeGrowth({ sessions: [], cards: [], quests: junk }).execution, 0);
});

test('오늘의 3분 면접: 아쉬운 질문을 달력 날짜로 간격 반복해 다시 묻고, 놓친 차례는 따라잡고, 익히면 그만 묻는다', async () => {
  const { dailyQuestion } = await import('../src/index.ts');
  const q = { id: 'q1', text: '갈등을 해결한 경험을 말해 주세요', category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null } as never;
  const tried = (score: number) => ({ ...answer(false, false), question: q, feedback: { contentScore: score } as never });
  const at = (iso: string, score: number) => session(iso, iso, [tried(score)]);
  const local = (y: number, m: number, d: number, h: number) => new Date(y, m - 1, d, h);
  const weak = [at(local(2026, 10, 18, 23).toISOString(), 50)];
  const isReview = (r: { reason: string }) => r.reason.includes('아쉬웠던');
  assert.ok(isReview(dailyQuestion(weak, {}, local(2026, 10, 19, 9))), '다음 날 아침에도 묻는다');
  assert.ok(isReview(dailyQuestion(weak, {}, local(2026, 10, 23, 9))), '그날 안 열었어도 나중에 묻는다');
  const again = [...weak, at(local(2026, 10, 19, 10).toISOString(), 65)];
  assert.ok(!isReview(dailyQuestion(again, {}, local(2026, 10, 20, 9))), '조금 나아지면 이틀 뒤');
  assert.ok(isReview(dailyQuestion(again, {}, local(2026, 10, 21, 9))));
  const better = [...weak, at(local(2026, 10, 19, 10).toISOString(), 80)];
  assert.ok(!isReview(dailyQuestion(better, {}, local(2026, 10, 21, 9))), '좋아지면 더 길게 둔다');
  assert.ok(isReview(dailyQuestion(better, {}, local(2026, 10, 22, 9))), '좋아져도 한 번은 잊지 않았는지 다시 본다');
  const learned = [...better, at(local(2026, 10, 22, 10).toISOString(), 85)];
  assert.ok(!isReview(dailyQuestion(learned, {}, local(2026, 11, 30, 9))), '두 번 잘 답하면 그만');
});

test('면접 당일: 맨 위는 아침 10분 연습, 복기는 뒤에. 다음 날부터 복기가 맨 앞', async () => {
  const { localDay } = await import('../src/index.ts');
  // 오전 9시로 고정한다 (면접 시각이 지나면 받은 질문 적어 두기 하나만 남는다)
  const morning = new Date();
  morning.setHours(9, 0, 0, 0);
  const today = localDay(morning);
  const yesterday = localDay(new Date(morning.getTime() - 86400000));
  const goal = (date: string) => ({ id: 'g', company: 'A', role: 'B', postingText: '', extraNotes: '', interviewDate: date, createdAt: '' }) as never;
  const day0 = todayTasks({ goals: [goal(today)], cards: [], quests: [], sessions: [], weakness: {}, today: morning });
  assert.equal(day0[0].kind, 'dday');
  assert.match(day0[0].title, /아침 10분/);
  assert.equal(day0[0].href, '#/morning/g');
  assert.ok(day0.findIndex((t) => t.kind === 'debrief') > 0);
  const after = todayTasks({ goals: [goal(yesterday)], cards: [], quests: [], sessions: [], weakness: {}, today: morning });
  assert.equal(after[0].kind, 'debrief');
});

test('일정: 전날엔 30분 연습부터, 서류 마감 안내와 알림, 지원 표시하면 멈춘다', async () => {
  const { ddayPlan, deadlineGuide, planReminders } = await import('../src/index.ts');
  const goal = { id: 'g', company: 'A', role: 'B', postingText: '', extraNotes: '', interviewDate: '2026-10-19', createdAt: '' };
  assert.equal(ddayPlan(goal, [], new Date(2026, 9, 18, 9))!.todayStep?.action, 'rehearsal', '전날은 밀린 일보다 30분 연습');
  const rehearsed = [{ id: 's', goalId: 'g', createdAt: '2026-10-18T10:00:00.000Z', questions: [], answers: [], rehearsal: { step: 'done' } }] as never;
  assert.equal(ddayPlan(goal, rehearsed, new Date(2026, 9, 18, 9))!.steps.find((s) => s.offset === 1)?.done, true, '30분 연습을 끝내면 전날 할 일도 끝');
  const posted = { ...goal, interviewDate: '', posting: { source: 'x', url: 'u', deadline: '2026-10-22' } };
  assert.match(deadlineGuide(posted, new Date(2026, 9, 19, 9))!.title, /D-3 자소서/);
  assert.equal(deadlineGuide(posted, new Date(2026, 9, 23, 9))!.daysLeft, -1);
  assert.equal(deadlineGuide({ ...posted, application: { status: 'applied', at: '' } }, new Date(2026, 9, 19, 9)), null);
  const ids = planReminders([posted], {}, new Date(2026, 9, 18, 9)).map((r) => r.id);
  // 마감 뒤에는 냈는지 묻는 알림이 이어진다
  assert.deepEqual(ids, ['doc3-g', 'doc1-g', 'doc0-g', 'stage-applied-g-0', 'stage-applied-g-1']);
  const tasks = todayTasks({ goals: [{ ...posted, posting: { ...posted.posting, deadline: localDayOf(2) } }], cards: [], quests: [], sessions: [], weakness: {} });
  assert.equal(tasks[0].kind, 'deadline');
});

function localDayOf(plusDays: number) {
  const d = new Date(Date.now() + plusDays * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

test('전형 일정: 사흘 안이면 오늘 할 일, 전날 밤과 시작 전 알림. 한 번뿐인 알림은 60일 앞까지', async () => {
  const { planReminders } = await import('../src/index.ts');
  const plus = (n: number) => {
    const d = new Date(Date.now() + n * 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const goal = { id: 'g', company: 'A', role: 'B', postingText: '', extraNotes: '', interviewDate: plus(40), createdAt: '', schedule: [{ id: 'e1', kind: '인적성 검사' as const, date: plus(2), time: '14:00' }] };
  const tasks = todayTasks({ goals: [goal], cards: [], quests: [], sessions: [], weakness: {} });
  const t = tasks.find((x) => x.title.includes('인적성'));
  assert.ok(t);
  assert.equal(t!.href, '#/practice/aptitude');
  const ids = planReminders([goal], {}).map((r) => r.id);
  assert.ok(ids.includes('ev-eve-e1') && ids.includes('ev-warm-e1'));
  assert.ok(ids.includes('eve-g'), '40일 뒤 면접 전날 알림도 미리 예약');
  assert.equal(planReminders([goal], { dailyTime: '20:00', dailyDays: 0 }).filter((r) => r.id.startsWith('daily-')).length, 0);
});
