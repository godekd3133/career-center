import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSpeech, computeGrowth, finalizeRoadmap, growthLevel, quoteInPosting, topWeaknesses, updateWeaknessMap, type AnswerRecord, type Experience, type RoadmapPlan } from '../src/index.ts';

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

function answer(fillers: boolean, over: boolean): AnswerRecord {
  const transcript = fillers ? '음 어 음 어 음 어 음 어 저는 개발자입니다' : '저는 개발자입니다';
  const metrics = analyzeSpeech({ transcript, durationMs: over ? 150_000 : 60_000, timeLimitSec: 90 });
  return { questionId: 'q', question: {} as never, transcript, rawTranscript: transcript, segments: [], pauses: [], durationMs: 0, metrics };
}

test('약점 지도: 반복되면 심해지고, 고치면 줄어든다', () => {
  let map = updateWeaknessMap({}, [answer(true, true), answer(true, false)], '2026-10-01T00:00:00Z');
  assert.equal(map['speech:filler'].severity, 100);
  assert.equal(map['speech:overtime'].severity, 50);
  assert.equal(topWeaknesses(map)[0].key, 'speech:filler');
  map = updateWeaknessMap(map, [answer(false, false), answer(false, false), answer(false, false)], '2026-10-02T00:00:00Z');
  assert.equal(map['speech:filler'].severity, 40);
});

test('성장 능력치: 기록에서만 계산되고 과거 시점과 비교 가능', () => {
  const empty = computeGrowth({ sessions: [], cards: [], quests: [] });
  assert.deepEqual(empty, { speaking: 0, fit: 0, experience: 0, execution: 0 });
  const cards: Experience[] = [
    { id: 'a', title: 'A', org: '', period: '', situation: 's', action: 'a', result: '30% 개선', skills: [], createdAt: '2026-10-01T00:00:00Z' },
    { id: 'b', title: 'B', org: '', period: '', situation: '', action: '', result: '', skills: [], createdAt: '2026-10-05T00:00:00Z' },
  ];
  const now = computeGrowth({ sessions: [], cards, quests: [] });
  const past = computeGrowth({ sessions: [], cards, quests: [] }, '2026-10-02T00:00:00Z');
  assert.equal(now.experience, 16 + 6);
  assert.equal(past.experience, 16);
  assert.equal(growthLevel({ speaking: 70, fit: 60, experience: 30, execution: 0 }).stageName, '면접 도전자');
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
