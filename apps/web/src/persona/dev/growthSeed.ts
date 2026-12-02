import { docFitScore, filledCount, growthQuest, localDay, weekKey, type Experience, type FitPoint, type GapItem, type Goal, type Quest } from '@cc/core';
import type { GrowthState } from '../../lib/growth.ts';
import { CARD } from './people.ts';

/**
 * 개발자 페르소나의 나의 성장(cc.growth.v1). 키울 공고 두 개와 3~4주에 걸쳐 오르는 적합도 기록, 이번 주 하나 과제.
 * 적합도는 앱과 같은 docFitScore로 잰다 (persona/growthSeed.ts와 같은 방식).
 */

const W1_POSTING = `쿠팡 백엔드 엔지니어 (경력 2~3년)
[하는 일]
- 주문, 배송 서비스의 백엔드 개발
- 대규모 트래픽 처리와 성능 개선

[자격요건]
- Java나 Kotlin으로 서비스를 운영해 본 분
- 성능 병목을 찾아 개선해 본 분
- 여러 팀과 협업해 기능을 끝까지 출시해 본 분

[우대사항]
- Kafka 같은 메시지 큐를 써 본 분
- 배치, 정산 시스템 경험이 있는 분
- 부하 테스트를 직접 설계해 본 분`;

const W2_POSTING = `우아한형제들 2026 하반기 신입 서버 개발
[모집 직무] 서버 개발 신입

[자격요건]
- 2027년 2월 이전 졸업(예정)자
- 웹 서버를 만들고 문제를 해결해 본 분

[우대사항]
- Kafka, Redis 같은 미들웨어를 써 본 분
- 테스트 코드를 꾸준히 작성해 본 분`;

type Stage = Record<string, { coverage: GapItem['coverage']; cards: string[] }>;

const gap = (target: string, tier: GapItem['tier'], sourceQuote: string, meaning: string, comment: string): Omit<GapItem, 'coverage' | 'cardIds'> => ({ target, meaning, kind: 'requirement', tier, sourceQuote, comment });

const W1_GAPS = [
  gap('Java나 Kotlin으로 서비스 운영', 'required', 'Java나 Kotlin으로 서비스를 운영해 본 분', '실제 사용자가 쓴 서비스를 운영해 봤는지 봐요', '캡스톤 예약 서비스가 가장 가까워요.'),
  gap('성능 병목을 찾아 개선', 'required', '성능 병목을 찾아 개선해 본 분', '느린 곳을 재고 고친 경험을 원해요', '조회 속도 개선이 이어져요.'),
  gap('여러 팀과 협업해 출시', 'required', '여러 팀과 협업해 기능을 끝까지 출시해 본 분', '여러 사람과 기능을 끝까지 낸 경험을 원해요', '스터디장 경험이 있지만 결과가 흐려요.'),
  gap('메시지 큐', 'recommended', 'Kafka 같은 메시지 큐를 써 본 분', '메시지 큐로 일을 나눠 봤으면 좋아요', '아직 써 본 일이 없어요.'),
  gap('배치, 정산 시스템', 'recommended', '배치, 정산 시스템 경험이 있는 분', '배치를 다뤄 봤으면 좋아요', '인턴 정산 배치가 맞아요.'),
  gap('부하 테스트 설계', 'recommended', '부하 테스트를 직접 설계해 본 분', '부하를 걸어 재 봤으면 좋아요', '해커톤과 캡스톤에서 k6를 썼어요.'),
];

const W2_GAPS = [
  gap('웹 서버를 만들고 문제 해결', 'required', '웹 서버를 만들고 문제를 해결해 본 분', '서버를 만들고 문제를 풀어 본 경험을 원해요', '캡스톤과 해커톤이 맞아요.'),
  gap('미들웨어 경험', 'recommended', 'Kafka, Redis 같은 미들웨어를 써 본 분', '미들웨어를 써 봤으면 좋아요', '해커톤에서 Redis를 썼어요.'),
  gap('테스트 코드', 'recommended', '테스트 코드를 꾸준히 작성해 본 분', '테스트를 꾸준히 써 봤으면 좋아요', '테스트 코드를 쓴 경험 카드가 아직 약해요.'),
];

/** 오래된 것부터. 경험 카드가 요건에 하나씩 이어지는 흐름 (마지막이 지금) */
const W1_STAGES: Stage[] = [
  { 0: { coverage: 'weak', cards: [CARD.capstone] }, 1: { coverage: 'weak', cards: [CARD.capstone] }, 2: { coverage: 'none', cards: [] }, 3: { coverage: 'none', cards: [] }, 4: { coverage: 'covered', cards: [CARD.intern] }, 5: { coverage: 'weak', cards: [CARD.hackathon] } },
  { 0: { coverage: 'weak', cards: [CARD.capstone] }, 1: { coverage: 'weak', cards: [CARD.capstone] }, 2: { coverage: 'weak', cards: [CARD.study] }, 3: { coverage: 'none', cards: [] }, 4: { coverage: 'covered', cards: [CARD.intern] }, 5: { coverage: 'weak', cards: [CARD.hackathon] } },
  { 0: { coverage: 'covered', cards: [CARD.capstone] }, 1: { coverage: 'weak', cards: [CARD.capstone] }, 2: { coverage: 'weak', cards: [CARD.study] }, 3: { coverage: 'none', cards: [] }, 4: { coverage: 'covered', cards: [CARD.intern] }, 5: { coverage: 'weak', cards: [CARD.hackathon] } },
  { 0: { coverage: 'covered', cards: [CARD.capstone] }, 1: { coverage: 'covered', cards: [CARD.capstone, CARD.intern] }, 2: { coverage: 'weak', cards: [CARD.study] }, 3: { coverage: 'none', cards: [] }, 4: { coverage: 'covered', cards: [CARD.intern] }, 5: { coverage: 'covered', cards: [CARD.hackathon, CARD.capstone] } },
];

const W2_STAGES: Stage[] = [
  { 0: { coverage: 'weak', cards: [CARD.capstone] }, 1: { coverage: 'covered', cards: [CARD.hackathon] }, 2: { coverage: 'none', cards: [] } },
  { 0: { coverage: 'covered', cards: [CARD.capstone, CARD.hackathon] }, 1: { coverage: 'covered', cards: [CARD.hackathon] }, 2: { coverage: 'weak', cards: [CARD.os] } },
];

const roadmapAt = (gaps: typeof W1_GAPS, stage: Stage, createdAt: string) => ({ createdAt, gaps: gaps.map((g, i) => ({ ...g, coverage: stage[i].coverage, cardIds: stage[i].cards })) });

function fitLog(goal: Goal, gaps: typeof W1_GAPS, stages: Stage[], days: string[], cards: Experience[]): FitPoint[] {
  return stages.map((st, i) => {
    const f = docFitScore({ ...goal, roadmap: roadmapAt(gaps, st, goal.createdAt) }, cards)!;
    return { day: days[i], score: f.score, basis: f.basis, filled: filledCount(f.rows) };
  });
}

export function devGrowth(args: { now: Date; at: (age: number, hh?: number, mm?: number) => string; cards: Experience[]; goals: Goal[] }): { growth: GrowthState; quest: Quest } {
  const { now, at, cards, goals } = args;
  const day = (age: number) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - age, 12));
  const w1Base: Goal = {
    id: 'd-watch-coupang',
    company: '쿠팡',
    role: '백엔드 엔지니어',
    postingText: W1_POSTING,
    extraNotes: '',
    interviewDate: '',
    createdAt: at(25, 22, 10),
    posting: { source: '원티드', url: 'https://www.coupang.jobs', deadline: null, location: '서울 송파구', role: '백엔드 엔지니어 (경력 2~3년)', career: '경력 2~3년', skills: ['Java', 'Kafka', '성능 개선', '부하 테스트'] },
  };
  const w2Base: Goal = {
    id: 'd-watch-woowa',
    company: '우아한형제들',
    role: '서버 개발',
    postingText: W2_POSTING,
    extraNotes: '',
    interviewDate: '',
    createdAt: at(12, 22, 20),
    posting: { source: '잡코리아', url: 'https://career.woowahan.com', deadline: day(-15), location: '서울 송파구', role: '서버 개발 신입', career: '신입', skills: ['Java', 'Kafka', 'Redis'] },
  };
  const w1: Goal = { ...w1Base, roadmap: roadmapAt(W1_GAPS, W1_STAGES[W1_STAGES.length - 1], at(25, 22, 20)) };
  const w2: Goal = { ...w2Base, roadmap: roadmapAt(W2_GAPS, W2_STAGES[W2_STAGES.length - 1], at(12, 22, 30)) };

  const fit: Record<string, FitPoint[]> = {
    [w1.id]: fitLog(w1, W1_GAPS, W1_STAGES, [day(25), day(18), day(10), day(3)], cards),
    [w2.id]: fitLog(w2, W2_GAPS, W2_STAGES, [day(12), day(4)], cards),
  };
  for (const g of goals) {
    const f = g.archivedAt ? null : docFitScore(g, cards);
    if (f) fit[g.id] = [{ day: day(1), score: f.score, basis: f.basis, filled: filledCount(f.rows) }];
  }

  // 이번 주 하나: Kafka (두 공고 모두 우대에 있고 써 본 일이 없음). 진행 중
  const quest = growthQuest({ term: 'Kafka', count: 6, total: 11 }, '백엔드', 'd-growth-kafka', at(Math.min(2, (now.getDay() + 6) % 7), 22, 50));
  const before: Record<string, number> = { [w1.id]: fit[w1.id].at(-1)!.score, [w2.id]: fit[w2.id].at(-1)!.score };
  const growth: GrowthState = {
    watch: [w1, w2],
    fit,
    week: { week: weekKey(now), questId: quest.id, term: 'Kafka', before },
    logs: [],
    notedWeek: weekKey(now),
  };
  return { growth, quest };
}
