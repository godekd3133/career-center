import { docFitScore, filledCount, growthQuest, localDay, weekKey, type Experience, type FitPoint, type GapItem, type Goal, type Quest } from '@cc/core';
import type { GrowthState } from '../lib/growth.ts';
import { CARD } from './people.ts';

/**
 * 나의 성장(cc.growth.v1) 시연 데이터. 키울 공고 두 개와 3~4주에 걸쳐 오르는 적합도 기록, 이번 주 하나 과제.
 * 적합도는 앱과 같은 docFitScore로 잰다. 지난 점수는 그때의 요건 연결(경험 카드가 하나씩 이어지기 전)로 다시 계산한 값이고,
 * 마지막 점수는 지금 데이터 그대로라서 성장 화면을 열어도(recordFits) 덮이지 않는다.
 */

const W1_POSTING = `아모레퍼시픽 브랜드 마케터 (경력 2~3년)
[하는 일]
- 스킨케어 브랜드 캠페인 기획과 운영
- 캠페인 성과 분석과 다음 캠페인 개선

[자격요건]
- 브랜드 캠페인을 기획하고 운영해 본 분
- 데이터로 캠페인 성과를 분석해 본 분
- 유관 부서와 협업해 프로젝트를 이끌어 본 분

[우대사항]
- SNS 콘텐츠 운영 경험이 있는 분
- 구글 애널리틱스, SQL을 다룰 수 있는 분
- 소비자 조사를 직접 해 본 분`;

const W2_POSTING = `농심 2026 하반기 신입사원 채용
[모집 직무] 마케팅 신입

[자격요건]
- 2027년 2월 이전 졸업(예정)자
- 소비자 데이터를 분석해 문제를 찾아 본 분

[우대사항]
- SNS 마케팅 경험이 있는 분
- SQL, 엑셀 등 데이터 분석 도구를 다룰 수 있는 분`;

type Stage = Record<string, { coverage: GapItem['coverage']; cards: string[] }>;

const gap = (target: string, tier: GapItem['tier'], sourceQuote: string, meaning: string, comment: string): Omit<GapItem, 'coverage' | 'cardIds'> => ({ target, meaning, kind: 'requirement', tier, sourceQuote, comment });

const W1_GAPS = [
  gap('브랜드 캠페인 기획과 운영', 'required', '브랜드 캠페인을 기획하고 운영해 본 분', '캠페인을 처음부터 끝까지 맡아 본 경험을 원해요', '학회 캠페인이 가장 가까워요.'),
  gap('데이터로 캠페인 성과 분석', 'required', '데이터로 캠페인 성과를 분석해 본 분', '숫자로 잘된 점과 아쉬운 점을 말할 수 있는지 봐요', '인턴 저장 수 비교가 이어져요.'),
  gap('유관 부서와 협업해 이끈 경험', 'required', '유관 부서와 협업해 프로젝트를 이끌어 본 분', '여러 사람과 일을 끝까지 마무리해 본 경험을 원해요', '동아리 회장 경험이 있어요.'),
  gap('SNS 콘텐츠 운영', 'recommended', 'SNS 콘텐츠 운영 경험이 있는 분', '계정을 직접 운영해 봤으면 좋아요', '인턴 경험이 맞아요.'),
  gap('구글 애널리틱스와 SQL', 'recommended', '구글 애널리틱스, SQL을 다룰 수 있는 분', '데이터를 직접 뽑아 볼 수 있으면 좋아요', 'GAIQ는 있지만 SQL로 한 일은 아직 없어요.'),
  gap('소비자 조사', 'recommended', '소비자 조사를 직접 해 본 분', '고객을 직접 만나거나 설문해 봤으면 좋아요', '공모전 인터뷰와 설문 과제가 있어요.'),
];

const W2_GAPS = [
  gap('소비자 데이터 분석으로 문제 찾기', 'required', '소비자 데이터를 분석해 문제를 찾아 본 분', '숫자로 문제를 찾은 경험을 원해요', '카페 발주표와 빵집 캠페인이 맞아요.'),
  gap('SNS 마케팅', 'recommended', 'SNS 마케팅 경험이 있는 분', 'SNS로 반응을 만들어 봤으면 좋아요', '학회와 인턴 경험이 있어요.'),
  gap('데이터 분석 도구', 'recommended', 'SQL, 엑셀 등 데이터 분석 도구를 다룰 수 있는 분', '도구로 직접 분석해 봤으면 좋아요', '엑셀 피벗은 있고 SQL은 아직이에요.'),
];

/** 오래된 것부터. 경험 카드가 요건에 하나씩 이어지는 흐름 (마지막이 지금) */
const W1_STAGES: Stage[] = [
  { 0: { coverage: 'weak', cards: [CARD.academy] }, 1: { coverage: 'weak', cards: [CARD.intern] }, 2: { coverage: 'none', cards: [] }, 3: { coverage: 'covered', cards: [CARD.intern] }, 4: { coverage: 'none', cards: [] }, 5: { coverage: 'weak', cards: [CARD.contest] } },
  { 0: { coverage: 'weak', cards: [CARD.academy] }, 1: { coverage: 'weak', cards: [CARD.intern] }, 2: { coverage: 'weak', cards: [CARD.club] }, 3: { coverage: 'covered', cards: [CARD.intern] }, 4: { coverage: 'none', cards: [] }, 5: { coverage: 'weak', cards: [CARD.contest] } },
  { 0: { coverage: 'covered', cards: [CARD.academy] }, 1: { coverage: 'weak', cards: [CARD.intern] }, 2: { coverage: 'weak', cards: [CARD.club] }, 3: { coverage: 'covered', cards: [CARD.intern, CARD.academy] }, 4: { coverage: 'none', cards: [] }, 5: { coverage: 'weak', cards: [CARD.contest] } },
  { 0: { coverage: 'covered', cards: [CARD.academy] }, 1: { coverage: 'weak', cards: [CARD.intern] }, 2: { coverage: 'weak', cards: [CARD.club] }, 3: { coverage: 'covered', cards: [CARD.intern, CARD.academy] }, 4: { coverage: 'none', cards: [] }, 5: { coverage: 'covered', cards: [CARD.contest, CARD.survey] } },
];

const W2_STAGES: Stage[] = [
  { 0: { coverage: 'weak', cards: [CARD.cafe] }, 1: { coverage: 'covered', cards: [CARD.academy] }, 2: { coverage: 'none', cards: [] } },
  { 0: { coverage: 'covered', cards: [CARD.cafe, CARD.academy] }, 1: { coverage: 'covered', cards: [CARD.academy] }, 2: { coverage: 'weak', cards: [CARD.survey] } },
];

const roadmapAt = (gaps: typeof W1_GAPS, stage: Stage, createdAt: string) => ({ createdAt, gaps: gaps.map((g, i) => ({ ...g, coverage: stage[i].coverage, cardIds: stage[i].cards })) });

function fitLog(goal: Goal, gaps: typeof W1_GAPS, stages: Stage[], days: string[], cards: Experience[]): FitPoint[] {
  return stages.map((st, i) => {
    const f = docFitScore({ ...goal, roadmap: roadmapAt(gaps, st, goal.createdAt) }, cards)!;
    return { day: days[i], score: f.score, basis: f.basis, filled: filledCount(f.rows) };
  });
}

export function personaGrowth(args: { now: Date; at: (age: number, hh?: number, mm?: number) => string; cards: Experience[]; goals: Goal[] }): { growth: GrowthState; quest: Quest } {
  const { now, at, cards, goals } = args;
  const day = (age: number) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - age, 12));
  const w1Base: Goal = {
    id: 'p-watch-amore',
    company: '아모레퍼시픽',
    role: '브랜드 마케터',
    postingText: W1_POSTING,
    extraNotes: '',
    interviewDate: '',
    createdAt: at(25, 22, 10),
    posting: { source: '원티드', url: 'https://www.apgroup.com', deadline: null, location: '서울 용산구', role: '브랜드 마케터 (경력 2~3년)', career: '경력 2~3년', skills: ['브랜드 캠페인', '데이터 분석', 'SQL', '구글 애널리틱스'] },
  };
  const w2Base: Goal = {
    id: 'p-watch-nongshim',
    company: '농심',
    role: '마케팅',
    postingText: W2_POSTING,
    extraNotes: '',
    interviewDate: '',
    createdAt: at(12, 22, 20),
    posting: { source: '잡코리아', url: 'https://www.nongshim.com', deadline: day(-15), location: '서울 동작구', role: '마케팅 신입', career: '신입', skills: ['데이터 분석', 'SQL', '엑셀'] },
  };
  const w1: Goal = { ...w1Base, roadmap: roadmapAt(W1_GAPS, W1_STAGES[W1_STAGES.length - 1], at(25, 22, 20)) };
  const w2: Goal = { ...w2Base, roadmap: roadmapAt(W2_GAPS, W2_STAGES[W2_STAGES.length - 1], at(12, 22, 30)) };

  const fit: Record<string, FitPoint[]> = {
    [w1.id]: fitLog(w1, W1_GAPS, W1_STAGES, [day(25), day(18), day(10), day(3)], cards),
    [w2.id]: fitLog(w2, W2_GAPS, W2_STAGES, [day(12), day(4)], cards),
  };
  // 진행 중인 목표도 지금 점수 하나씩 (성장 화면을 열 때 같은 값이라 다시 쓰지 않는다)
  for (const g of goals) {
    const f = g.archivedAt ? null : docFitScore(g, cards);
    if (f) fit[g.id] = [{ day: day(1), score: f.score, basis: f.basis, filled: filledCount(f.rows) }];
  }

  // 이번 주 하나: SQL (두 공고 모두 우대에 있고 내 이력서에는 써 본 일이 없음). 진행 중
  const quest = growthQuest({ term: 'SQL', count: 7, total: 12 }, '마케팅', 'p-growth-sql', at(Math.min(2, (now.getDay() + 6) % 7), 22, 50));
  const before: Record<string, number> = { [w1.id]: fit[w1.id].at(-1)!.score, [w2.id]: fit[w2.id].at(-1)!.score };
  const growth: GrowthState = {
    watch: [w1, w2],
    fit,
    week: { week: weekKey(now), questId: quest.id, term: 'SQL', before },
    logs: [],
    // 주 1회 알림은 기본 꺼짐 (weekly 없음). 일하는 중도 아니라서 합격 소개도 없다
    notedWeek: weekKey(now),
  };
  return { growth, quest };
}
