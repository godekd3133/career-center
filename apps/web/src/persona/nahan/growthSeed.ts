import { docFitScore, filledCount, growthQuest, localDay, weekKey, type Experience, type FitPoint, type GapItem, type Goal, type Quest } from '@cc/core';
import type { GrowthState } from '../../lib/growth.ts';
import { CARD } from './people.ts';

/**
 * 나한이의 나의 성장(cc.growth.v1). 키울 공고 두 개(아카이브에 모은 신성통상, 쿠팡이츠서비스 공고)와 3주에 걸쳐 오르는 적합도 기록, 이번 주 하나 과제.
 * 적합도는 앱과 같은 docFitScore로 잰다 (persona/growthSeed.ts와 같은 방식).
 */

const W1_POSTING = `신성통상 영업관리팀 신입, 경력 (강동 본사)
[담당업무]
- OLZEN 영업관리
- 유통망 매출 관리
- 판매, 공급 미수 관리
- 예산과 판관비 관리

[자격요건]
- 대졸 학사 이상 (27년 2월 졸업예정자 포함)
- 신입 또는 관련 경력 2년 이하
- 엑셀 함수와 데이터 관리 능숙
- 기본 경리, 회계 업무 지식
- 꼼꼼함과 책임감
- 원활한 소통과 협업`;

const W2_POSTING = `쿠팡이츠서비스 배달 현황 운영관리 담당자
[담당업무]
- 실시간 배달 지역 모니터링으로 배달 지표 관리
- 지역별, 시간별 이슈 대응과 관리
- 이슈 대응 SOP 고도화

[자격요건]
- 교대근무 가능자
- 돌발 상황에서 우선순위를 빠르게 판단해 대응
- 관제 시스템과 운영 툴을 빨리 익히고 데이터로 개선점을 제안

[우대사항]
- 배달 플랫폼, 물류 관제, 퀵커머스 등 실시간 현장 운영이나 CS 대응 경험
- 엑셀이나 SQL로 운영 지표를 분석해 프로세스를 개선한 경험`;

type Stage = Record<string, { coverage: GapItem['coverage']; cards: string[] }>;

const gap = (target: string, tier: GapItem['tier'], sourceQuote: string, meaning: string, comment: string): Omit<GapItem, 'coverage' | 'cardIds'> => ({ target, meaning, kind: 'requirement', tier, sourceQuote, comment });

const W1_GAPS = [
  gap('유통망 매출 관리', 'required', '유통망 매출 관리', '거래처 매출을 숫자로 챙겨 본 경험을 원해요', '페이히어 가맹점 매출 기준이 이어져요.'),
  gap('엑셀 함수와 데이터 관리', 'required', '엑셀 함수와 데이터 관리 능숙', '엑셀로 데이터를 다뤄 봤는지 봐요', '주소 23,492건 일괄 변환이 맞아요.'),
  gap('경리, 회계 기초', 'required', '기본 경리, 회계 업무 지식', '미수와 판관비를 읽을 기초가 있는지 봐요', '아직 이어지는 경험이 없어요.'),
  gap('꼼꼼함과 책임감', 'required', '꼼꼼함과 책임감', '맡은 일을 끝까지 챙기는지 봐요', '멈춘 영업건을 입점까지 끌고 간 경험이 맞아요.'),
];

const W2_GAPS = [
  gap('우선순위를 빠르게 판단', 'required', '돌발 상황에서 우선순위를 빠르게 판단해 대응', '급한 일부터 고르는 기준이 있는지 봐요', '이탈 신호 기준이 맞아요.'),
  gap('데이터로 개선점 제안', 'required', '관제 시스템과 운영 툴을 빨리 익히고 데이터로 개선점을 제안', '운영 데이터를 보고 고칠 곳을 내 봤는지 봐요', '자동화 시트가 가까워요.'),
  gap('SOP 고도화', 'required', '이슈 대응 SOP 고도화', 'SOP를 만들고 고쳐 봤는지 봐요', 'SOP 5시트가 딱 맞아요.'),
  gap('SQL로 운영 지표 분석', 'recommended', '엑셀이나 SQL로 운영 지표를 분석해 프로세스를 개선한 경험', 'SQL로 지표를 뽑아 봤으면 좋아요', '엑셀은 있고 SQL은 아직이에요.'),
];

/** 오래된 것부터. 경험이 요건에 하나씩 이어지는 흐름 (마지막이 지금) */
const W1_STAGES: Stage[] = [
  { 0: { coverage: 'weak', cards: [CARD.churn] }, 1: { coverage: 'weak', cards: [CARD.sop] }, 2: { coverage: 'none', cards: [] }, 3: { coverage: 'weak', cards: [CARD.lead] } },
  { 0: { coverage: 'weak', cards: [CARD.churn] }, 1: { coverage: 'covered', cards: [CARD.auto] }, 2: { coverage: 'none', cards: [] }, 3: { coverage: 'weak', cards: [CARD.lead] } },
  { 0: { coverage: 'covered', cards: [CARD.churn, CARD.upsell] }, 1: { coverage: 'covered', cards: [CARD.auto] }, 2: { coverage: 'none', cards: [] }, 3: { coverage: 'covered', cards: [CARD.lead] } },
];

const W2_STAGES: Stage[] = [
  { 0: { coverage: 'weak', cards: [CARD.churn] }, 1: { coverage: 'weak', cards: [CARD.auto] }, 2: { coverage: 'covered', cards: [CARD.sop] }, 3: { coverage: 'none', cards: [] } },
  { 0: { coverage: 'covered', cards: [CARD.churn, CARD.rank] }, 1: { coverage: 'covered', cards: [CARD.auto] }, 2: { coverage: 'covered', cards: [CARD.sop] }, 3: { coverage: 'weak', cards: [CARD.auto] } },
];

const roadmapAt = (gaps: typeof W1_GAPS, stage: Stage, createdAt: string) => ({ createdAt, gaps: gaps.map((g, i) => ({ ...g, coverage: stage[i].coverage, cardIds: stage[i].cards })) });

function fitLog(goal: Goal, gaps: typeof W1_GAPS, stages: Stage[], days: string[], cards: Experience[]): FitPoint[] {
  return stages.map((st, i) => {
    const f = docFitScore({ ...goal, roadmap: roadmapAt(gaps, st, goal.createdAt) }, cards)!;
    return { day: days[i], score: f.score, basis: f.basis, filled: filledCount(f.rows) };
  });
}

export function nahanGrowth(args: { now: Date; at: (age: number, hh?: number, mm?: number) => string; cards: Experience[]; goals: Goal[] }): { growth: GrowthState; quest: Quest } {
  const { now, at, cards, goals } = args;
  const day = (age: number) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - age, 12));
  const w1Base: Goal = {
    id: 'n-watch-shinsung',
    company: '신성통상',
    role: '영업관리',
    postingText: W1_POSTING,
    extraNotes: '',
    interviewDate: '',
    createdAt: at(20, 22, 10),
    posting: { source: '회사 채용 사이트', url: 'https://ssts.ninehire.site/job_posting/IdasYlym', deadline: null, location: '서울 강동구', role: '영업관리팀 신입, 경력', career: '신입 또는 경력 2년 이하', skills: ['엑셀', '매출 관리', '회계 기초'] },
  };
  const w2Base: Goal = {
    id: 'n-watch-coupangeats',
    company: '쿠팡이츠서비스',
    role: '배달 현황 운영관리',
    postingText: W2_POSTING,
    extraNotes: '',
    interviewDate: '',
    createdAt: at(10, 22, 20),
    posting: { source: '사람인', url: 'https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=55568905', deadline: day(-7), location: '서울 강남구', role: '배달 현황 운영관리 담당자', career: '경력무관', skills: ['SOP', '엑셀', 'SQL'] },
  };
  const w1: Goal = { ...w1Base, roadmap: roadmapAt(W1_GAPS, W1_STAGES[W1_STAGES.length - 1], at(20, 22, 20)) };
  const w2: Goal = { ...w2Base, roadmap: roadmapAt(W2_GAPS, W2_STAGES[W2_STAGES.length - 1], at(10, 22, 30)) };

  const fit: Record<string, FitPoint[]> = {
    [w1.id]: fitLog(w1, W1_GAPS, W1_STAGES, [day(20), day(12), day(4)], cards),
    [w2.id]: fitLog(w2, W2_GAPS, W2_STAGES, [day(10), day(3)], cards),
  };
  for (const g of goals) {
    const f = g.archivedAt ? null : docFitScore(g, cards);
    if (f) fit[g.id] = [{ day: day(1), score: f.score, basis: f.basis, filled: filledCount(f.rows) }];
  }

  // 이번 주 하나: SQL (운영관리 공고 우대에 있고 아직 써 본 일이 없음). 진행 중
  const quest = growthQuest({ term: 'SQL', count: 4, total: 12 }, '영업관리', 'n-growth-sql', at(Math.min(2, (now.getDay() + 6) % 7), 22, 50));
  const before: Record<string, number> = { [w1.id]: fit[w1.id].at(-1)!.score, [w2.id]: fit[w2.id].at(-1)!.score };
  const growth: GrowthState = {
    watch: [w1, w2],
    fit,
    week: { week: weekKey(now), questId: quest.id, term: 'SQL', before },
    logs: [],
    notedWeek: weekKey(now),
  };
  return { growth, quest };
}
