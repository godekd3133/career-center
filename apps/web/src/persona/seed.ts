import {
  computeGrowth,
  growthLevel,
  localDay,
  SHOP_PRICE,
  unlockedItems,
  updateWeaknessFromPace,
  updateWeaknessMap,
  type Goal,
  type InterviewSession,
  type Quest,
  type WeaknessMap,
} from '@cc/core';
import type { Avatar, PaceRecord, Settings } from '../lib/store.ts';
import { CARD, CJ_POSTING, CJ_RESEARCH, LG_POSTING, LG_RESEARCH, MUSINSA_POSTING, MUSINSA_RESEARCH, OTTOGI_POSTING, OTTOGI_RESEARCH, personaCards, personaProfile } from './people.ts';
import { SCRIPT } from './script.ts';
import { personaGrowth } from './growthSeed.ts';

/**
 * 김지원의 3~4주 기록을 앱 저장소 모양 그대로 만든다. 날짜는 모두 오늘에서 센 상대값이라 언제 열어도 D-day가 살아 있다.
 * 키와 모양은 lib/store.ts(KEYS)와 @cc/core 타입을 그대로 따른다.
 */

const GOAL = { cj: 'p-goal-cj', lg: 'p-goal-lg', musinsa: 'p-goal-musinsa', ottogi: 'p-goal-ottogi' } as const;

export interface PersonaData {
  /** 앱 기록 저장소(kv)에 넣을 값 */
  kv: Record<string, unknown>;
}

export function buildPersona(now = new Date()): PersonaData {
  /** age일 전 hh:mm (기기 시간대). 나이가 음수면 앞날 */
  const at = (age: number, hh = 22, mm = 30) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - age, hh, mm).toISOString();
  const day = (age: number) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - age, 12));

  // ── 연습한 날: 지난주 3일, 이번 주 최대 4일 (월요일부터 센다), 그 앞은 이틀 간격 ──
  const m = (now.getDay() + 6) % 7; // 오늘이 이번 주 몇 번째 날인지 (월 0)
  const thisWeek = m >= 4 ? (m === 4 ? [4, 3, 2, 1] : [m, 4, 2, 1]) : Array.from({ length: m + 1 }, (_, i) => m - i);
  const lastWeek = [m + 6, m + 4, m + 2];
  const olderCount = SCRIPT.length - lastWeek.length - thisWeek.length;
  const older = Array.from({ length: olderCount }, (_, i) => m + 8 + (olderCount - 1 - i) * 2);
  const ages = [...older, ...lastWeek, ...thisWeek];
  // 오늘 한 연습은 지금보다 앞선 시각으로 (밤에 쓰는 사람이지만 미래 시각이 되지 않게)
  const sessionAt = (age: number, i: number) => (age === 0 ? new Date(now.getTime() - 90 * 60_000).toISOString() : at(age, 22 + (i % 2), i % 2 ? 5 : 40));

  // 무신사 1차 면접: 5번째 연습(전날 30분) 다음 날 오후
  const musinsaInterviewAge = ages[4] - 1;
  const cjCreatedAge = ages[3];

  const cards = personaCards((a) => at(a, 21, 10));
  const profile = personaProfile(cards, (a) => at(a, 21, 30));

  const ctx = (i: number) => ({
    at: sessionAt(ages[i], i),
    musinsa: { id: GOAL.musinsa, posting: MUSINSA_POSTING, research: MUSINSA_RESEARCH },
    cj: { id: GOAL.cj, posting: CJ_POSTING, research: CJ_RESEARCH, notes: CJ_NOTES },
  });
  const chrono: InterviewSession[] = SCRIPT.map((make, i) => make(ctx(i)));
  // 앱은 최신 면접을 맨 앞에 둔다
  const sessions = [...chrono].reverse();

  // ── 약점 지도와 말속도 훈련: 오래된 것부터 앱과 같은 계산으로 쌓는다 ──
  const pace: PaceRecord[] = [
    { at: at(ages[1] - 0, 23, 20), spm: 372 },
    { at: at(ages[3], 23, 15), spm: 356 },
    { at: at(ages[7], 23, 10), spm: 338 },
    { at: at(ages[10], 23, 5), spm: 326 },
  ];
  let weakness: WeaknessMap = {};
  const events = [...chrono.map((s) => ({ at: s.createdAt, s })), ...pace.map((p) => ({ at: p.at, p }))].sort((a, b) => a.at.localeCompare(b.at));
  for (const e of events) {
    if ('s' in e && e.s) weakness = updateWeaknessMap(weakness, e.s.answers, e.at);
    else if ('p' in e && e.p) weakness = updateWeaknessFromPace(weakness, e.p.spm, e.at);
  }

  // ── 목표 ──
  const cj: Goal = {
    id: GOAL.cj,
    company: 'CJ제일제당',
    role: '마케팅 (브랜드 매니저)',
    postingText: CJ_POSTING,
    extraNotes: CJ_NOTES,
    interviewDate: day(-2),
    interviewTime: '10:00',
    interviewRound: '1차 면접',
    interviewFormat: '실무진 면접',
    posting: { source: '잡코리아', url: 'https://recruit.cj.net', deadline: day(cjCreatedAge - 4), location: '서울 중구', role: '마케팅 (브랜드 매니저) 신입', career: '신입', skills: ['데이터 분석', 'SNS 마케팅', '브랜드 기획'] },
    createdAt: at(cjCreatedAge, 21, 50),
    research: CJ_RESEARCH,
    roadmap: {
      createdAt: at(cjCreatedAge, 22, 0),
      gaps: [
        { target: '소비자 데이터로 문제를 찾고 해결한 경험', meaning: '숫자를 보고 문제를 찾아 실제로 바꿔 본 경험을 원해요', kind: 'requirement', tier: 'required', sourceQuote: '소비자 데이터를 바탕으로 문제를 찾고 해결해 본 경험이 있는 분', coverage: 'covered', cardIds: [CARD.academy], comment: '빵집 인스타그램에서 영수증 시간대로 문제를 찾은 경험이 딱 맞아요.' },
        { target: '여러 부서와 협업해 끝까지 이끈 경험', meaning: '여러 사람과 함께 일을 끝까지 마무리해 본 경험을 원해요', kind: 'requirement', tier: 'required', sourceQuote: '여러 부서와 협업해 일을 끝까지 이끌어 본 분', coverage: 'weak', cardIds: [CARD.club], comment: '동아리 회장 경험이 있지만 결과가 흐려요.' },
        { target: 'SNS 콘텐츠 운영 경험', meaning: '디지털 채널을 직접 운영해 본 경험이면 좋아요', kind: 'requirement', tier: 'recommended', sourceQuote: '디지털 마케팅, SNS 콘텐츠 운영 경험이 있는 분', coverage: 'covered', cardIds: [CARD.intern, CARD.academy], comment: '인턴과 학회 경험이 있어요.' },
        { target: '식품, 유통 산업에 대한 관심', meaning: '식품 시장을 꾸준히 지켜본 흔적이 있으면 좋아요', kind: 'requirement', tier: 'recommended', sourceQuote: '식품, 유통 산업에 관심이 많은 분', coverage: 'weak', cardIds: [CARD.survey], comment: '편의점 디저트 설문이 있지만 식품 브랜드를 따로 본 기록은 없어요.' },
        { target: '창의', meaning: '익숙한 브랜드에서도 새 방법을 찾는 모습을 봐요', kind: 'trait', tier: 'recommended', sourceQuote: null, coverage: 'weak', cardIds: [CARD.contest], comment: '공모전 경험이 있지만 결과가 등수뿐이에요.' },
        { target: '정직', meaning: '숫자를 있는 그대로 말하는 태도를 봐요', kind: 'trait', tier: 'recommended', sourceQuote: null, coverage: 'covered', cardIds: [CARD.cafe], comment: '실패를 숨기지 않고 말한 경험이 있어요.' },
      ],
    },
    reverseQuestions: [
      { question: '신입 브랜드 매니저가 첫해에 가장 많이 하는 일은 무엇인가요?', why: '입사 후 모습을 구체적으로 그리고 있다는 인상을 줘요.', picked: true },
      { question: '비비고 해외 캠페인에서 숫자로 가장 많이 보는 것은 무엇인가요?', why: '데이터로 일하는 사람이라는 인상을 줘요.', picked: true },
      { question: '팀에서 실험을 제안하면 어떤 과정을 거쳐 해 보게 되나요?', why: '작게 해 보는 태도를 보여 줘요.', picked: true },
      { question: '이 직무에서 오래 일한 분들의 공통점은 무엇인가요?', why: '오래 다닐 마음을 보여 줘요.', picked: false },
    ],
    answers: {
      intro30: { text: '안녕하세요, 고객이 왜 사는지를 숫자로 찾는 마케터 김지원입니다. 동네 빵집 인스타그램을 6주 만에 팔로워 3,400명으로 키웠습니다.', keywords: ['숫자로 찾는 마케터', '빵집 3,400명'], updatedAt: at(ages[7], 21, 40) },
      intro60: { text: '안녕하세요, 고객이 왜 사는지를 숫자로 찾는 마케터 김지원입니다. 학회에서 동네 빵집 인스타그램을 맡아 영수증 시간대를 보고 올리는 시간을 바꿨고, 6주 만에 팔로워가 3,400명이 됐습니다. 카페 아르바이트에서는 요일별 발주표로 버리는 우유를 3분의 1로 줄였습니다. CJ제일제당에서 비비고처럼 오래 사랑받는 브랜드를 키우고 싶습니다.', keywords: ['숫자로 찾는 마케터', '영수증 시간대', '발주표', '비비고'], updatedAt: at(ages[7], 21, 45) },
      motivation: { text: '비비고처럼 오래된 한식을 세계 브랜드로 만든 회사라서 지원했습니다. 저는 작은 빵집 계정에서 고객 시간대를 찾아 반응을 세 배로 키웠습니다. 이 방식을 더 큰 식품 브랜드에서 해 보고 싶습니다.', keywords: ['비비고', '고객 시간대', '세 배'], updatedAt: at(ages[8], 21, 40) },
    },
    formRewrite: {
      updatedAt: at(cjCreatedAge - 1, 23, 0),
      items: [
        {
          id: 'p-cj-form-1',
          question: 'CJ제일제당에 지원한 동기와 입사 후 이루고 싶은 목표를 적어 주세요.',
          limit: 700,
          unit: 'withSpaces',
          text: '비비고 만두가 해외 마트 냉동 칸에 놓인 사진을 보고, 오래된 한식도 고객을 제대로 알면 세계 브랜드가 된다는 걸 느꼈습니다. 저는 학회에서 동네 빵집 인스타그램을 맡아 영수증 시간대를 보고 올리는 시간을 바꿨고, 6주 만에 팔로워를 1,200명에서 3,400명으로 늘렸습니다. 이 경험으로 고객이 언제, 왜 사는지를 숫자로 찾는 일이 제게 가장 잘 맞는다는 걸 알았습니다. 입사 후에는 맡은 브랜드의 판매 데이터와 리뷰를 매주 읽고, 작은 실험을 제안해 숫자로 돌아보는 브랜드 매니저가 되겠습니다. 모든 고객의 입맛을 사로잡는 브랜드를 만들겠습니다.',
          usedFacts: ['경영학회 로컬 베이커리 인스타그램 캠페인'],
          missing: '',
          writtenAt: at(cjCreatedAge - 1, 22, 40),
        },
        {
          id: 'p-cj-form-2',
          question: '여러 사람과 협업해 목표를 이룬 경험을 적어 주세요.',
          limit: 600,
          unit: 'withSpaces',
          text: '밴드 동아리 회장을 맡았을 때 선배들이 졸업하면서 부원이 아홉 명까지 줄었습니다. 저는 공연 영상을 30초로 잘라 신입 모집 홍보에 쓰고, 악기를 처음 잡는 사람을 위한 입문반을 만들었습니다. 입문반 운영은 부원들과 요일을 나눠 맡았습니다. 우리 동아리는 학교에서 가장 분위기 좋은 동아리가 되었습니다.',
          usedFacts: ['밴드 동아리 회장'],
          missing: '늘어난 부원 수처럼 셀 수 있는 결과가 있으면 더 좋아요.',
          writtenAt: at(cjCreatedAge - 1, 22, 50),
        },
      ],
    },
    probeMap: {
      letters: {
        'form-p-cj-form-1': {
          aiAt: at(ages[10], 23, 30),
          baseline: { count: 4, withAi: true, at: at(ages[10], 23, 30) },
          ai: [
            { kind: 'bigWord', quote: '모든 고객의 입맛을 사로잡는 브랜드를 만들겠습니다.', mark: '모든 고객의 입맛', reason: '누구를 위한 브랜드인지 흐려서 면접관이 되물어요.', questions: ['가장 먼저 사로잡고 싶은 고객은 누구인가요?'], from: 'ai' },
            { kind: 'we', quote: '저는 학회에서 동네 빵집 인스타그램을 맡아 영수증 시간대를 보고 올리는 시간을 바꿨고, 6주 만에 팔로워를 1,200명에서 3,400명으로 늘렸습니다.', mark: '영수증 시간대를 보고', reason: '팀 4명이 한 일 중 내 몫이 어디까지인지 물어요.', questions: ['영수증 시간대는 누가 보자고 했나요?', '팀에서 반대 의견은 없었나요?'], from: 'ai' },
          ],
        },
        'form-p-cj-form-2': {
          aiAt: at(ages[10], 23, 30),
          baseline: { count: 3, withAi: true, at: at(ages[10], 23, 30) },
          ai: [
            { kind: 'bigWord', quote: '우리 동아리는 학교에서 가장 분위기 좋은 동아리가 되었습니다.', mark: '가장 분위기 좋은 동아리', reason: '무엇으로 알 수 있는지 셀 수 있는 결과가 없어요.', questions: ['분위기가 좋아졌다는 걸 무엇으로 알 수 있었나요?'], from: 'ai' },
          ],
        },
      },
    },
    application: { status: 'applied', at: at(cjCreatedAge - 2, 23, 10), result: 'pass' },
    schedule: [{ id: 'p-cj-ev-1', kind: '인적성 검사', date: day(ages[5]), time: '10:00' }],
  };

  const lgApplied = Math.max(ages[7], 5);
  const lg: Goal = {
    id: GOAL.lg,
    company: 'LG생활건강',
    role: '마케팅 (화장품 브랜드)',
    postingText: LG_POSTING,
    extraNotes: '',
    interviewDate: '',
    posting: { source: '사람인', url: 'https://careers.lg.com', deadline: day(lgApplied - 1), location: '서울 종로구', role: '마케팅 (화장품 브랜드) 신입', career: '신입', skills: ['브랜드 기획', '데이터 분석'] },
    createdAt: at(lgApplied + 4, 21, 40),
    research: LG_RESEARCH,
    roadmap: {
      createdAt: at(lgApplied + 4, 21, 55),
      gaps: [
        { target: '고객 관점에서 문제를 정의하고 해결한 경험', meaning: '고객이 겪는 불편을 먼저 찾고 풀어 본 경험을 원해요', kind: 'requirement', tier: 'required', sourceQuote: '고객 관점에서 문제를 정의하고 해결해 본 분', coverage: 'covered', cardIds: [CARD.intern], comment: '댓글 질문으로 콘텐츠를 바꾼 인턴 경험이 맞아요.' },
        { target: '뷰티 산업 SNS 운영 경험', meaning: '뷰티 계정을 직접 운영해 봤으면 좋아요', kind: 'requirement', tier: 'recommended', sourceQuote: '화장품, 뷰티 산업 SNS 운영 경험이 있는 분', coverage: 'covered', cardIds: [CARD.intern], comment: '스킨케어 스타트업 인턴이 있어요.' },
        { target: '데이터 분석 도구', meaning: '엑셀이나 GA 같은 도구를 다룰 수 있으면 좋아요', kind: 'requirement', tier: 'recommended', sourceQuote: '데이터 분석 도구를 다룰 수 있는 분', coverage: 'weak', cardIds: [CARD.survey], comment: 'GAIQ 자격은 있지만 실제로 쓴 경험 카드가 약해요.' },
      ],
    },
    formRewrite: {
      updatedAt: at(lgApplied + 1, 23, 0),
      items: [
        {
          id: 'p-lg-form-1',
          question: '고객 관점에서 문제를 해결한 경험을 적어 주세요.',
          limit: 500,
          unit: 'withSpaces',
          text: '스킨케어 스타트업 인턴 때 제품 사진 위주 게시물의 저장 수가 낮았습니다. 댓글에 달린 질문을 모아 보니 고객은 제품보다 내 피부에 맞는 루틴을 궁금해했습니다. 그래서 피부 고민별 "한 줄 루틴" 카드뉴스를 매주 2개씩 만들었고, 저장 수가 이전 게시물 평균보다 2배 가까이 늘었습니다.',
          usedFacts: ['뷰티 스타트업 SNS 운영 인턴'],
          missing: '',
          writtenAt: at(lgApplied + 1, 22, 40),
        },
      ],
    },
    application: { status: 'applied', at: at(lgApplied, 22, 10) },
  };

  const mDay = day(musinsaInterviewAge);
  const musinsaCreated = ages[1] + 2;
  const musinsa: Goal = {
    id: GOAL.musinsa,
    company: '무신사',
    role: '브랜드 마케터',
    postingText: MUSINSA_POSTING,
    extraNotes: '',
    interviewDate: mDay,
    interviewTime: '14:00',
    interviewRound: '1차 면접',
    interviewFormat: '실무진 면접',
    posting: { source: '원티드', url: 'https://corp.musinsa.com', deadline: day(musinsaCreated - 3), location: '서울 성동구', role: '브랜드 마케터 (신입)', career: '신입', skills: ['콘텐츠 기획', 'SNS 마케팅'] },
    createdAt: at(musinsaCreated, 21, 30),
    research: MUSINSA_RESEARCH,
    roadmap: {
      createdAt: at(musinsaCreated, 21, 45),
      gaps: [
        { target: '콘텐츠 성과를 숫자로 설명하기', meaning: '반응을 숫자로 말할 수 있는지 봐요', kind: 'requirement', tier: 'required', sourceQuote: '콘텐츠 성과를 숫자로 설명할 수 있는 분', coverage: 'covered', cardIds: [CARD.intern], comment: '인턴 저장 수 경험이 있어요.' },
        { target: 'SNS 계정 운영 경험', meaning: '계정을 직접 운영해 봤으면 좋아요', kind: 'requirement', tier: 'recommended', sourceQuote: 'SNS 계정 운영 경험이 있는 분', coverage: 'covered', cardIds: [CARD.intern], comment: '인턴 경험이 있어요.' },
      ],
    },
    application: { status: 'applied', at: at(musinsaCreated - 1, 22, 0), result: 'pass' },
    debriefs: [
      {
        id: 'p-debrief-musinsa',
        date: mDay,
        round: '1차 면접',
        format: '실무진 면접',
        questions: [
          { text: '1분 자기소개 부탁드립니다.', felt: 'good' },
          { text: '무신사 스탠다드의 고객은 누구라고 생각하세요?', felt: 'good' },
          { text: '인턴 때 저장 수가 늘었다고 했는데, 무엇과 비교한 숫자인가요?', felt: 'meh' },
          { text: '최근 본 패션 브랜드 캠페인 중 아쉬웠던 것은요?', felt: 'meh' },
          { text: '29CM와 무신사의 고객은 어떻게 다를까요?', felt: 'meh' },
        ],
        outcome: 'fail',
        note: '저장 수 비교 방법을 또 바로 말하지 못했다. 29CM 질문은 준비를 안 했다.',
      },
    ],
    retro: {
      outcome: 'fail',
      debriefId: 'p-debrief-musinsa',
      createdAt: at(Math.max(musinsaInterviewAge - 3, ages[6]), 22, 0),
      answers: [
        { question: '가장 아쉬웠던 순간은 언제였어요?', answer: '저장 수를 무엇과 비교했는지 물었을 때요. 연습 때 답을 만들어 놓고도 긴장해서 또 "두 배쯤"이라고만 했어요.' },
        { question: '연습했던 게 통한 곳도 있었어요?', answer: '자기소개랑 고객 질문은 연습한 대로 숫자로 말했어요.' },
        { question: '다음 공고에서 먼저 바꾸고 싶은 건요?', answer: '서류에 쓴 숫자는 다 비교 방법까지 적어 두기요.' },
      ],
      report: {
        headline: '연습한 질문은 통했고, 서류 숫자를 설명하는 자리에서 한 번 더 막혔어요.',
        gaps: [
          { practiced: '꼬리질문 숫자 답을 다시 답하기로 만들어 뒀어요', real: '실제 면접에서 같은 질문에 다시 "두 배쯤"이라고 답했어요', realQuote: '긴장해서 또 "두 배쯤"이라고만 했어요', lesson: '다시 답한 문장을 한 번 더 소리 내어 굳혀야 실전에서 나와요.' },
          { practiced: '무신사 스탠다드 고객 질문을 준비했어요', real: '29CM와 무신사 고객 차이를 물었어요', realQuote: '29CM 질문은 준비를 안 했다', lesson: '회사의 다른 브랜드도 한 줄씩 정리해 두면 좋아요.' },
        ],
        worked: ['자기소개를 숫자로 시작했어요', '고객 질문에 사이즈 후기 장면으로 답했어요'],
        takeaways: [
          { title: '서류 숫자마다 비교 방법 적어 두기', how: '경험 카드 결과 칸에 무엇과 비교한 숫자인지 한 줄씩 더해요.' },
          { title: '다시 답한 문장은 다른 날 한 번 더', how: '면접 전날 30분 연습에서 지난번 다시 답한 질문을 한 번 더 넣어요.' },
          { title: '회사의 브랜드를 모두 한 줄씩', how: '회사 알아보기의 제품 목록을 보고 브랜드마다 고객 한 줄을 적어요.' },
        ],
        nextQuestions: [
          { question: '저장 수가 늘었다는 건 무엇과 비교한 건가요?', why: '이번 면접에서 가장 아쉬웠던 질문이에요.' },
          { question: '우리 회사 브랜드 중 하나를 골라 고객을 설명해 주세요.', why: '29CM 질문처럼 다른 브랜드를 물을 수 있어요.' },
        ],
        closing: '떨어진 게 아니라 다음 면접에서 막힐 곳 하나를 미리 찾은 거예요.',
      },
    },
  };

  const ottogi: Goal = {
    id: GOAL.ottogi,
    company: '오뚜기',
    role: '마케팅',
    postingText: OTTOGI_POSTING,
    extraNotes: '',
    interviewDate: '',
    posting: { source: '잡코리아', url: 'https://www.ottogi.co.kr', deadline: day(-12), location: '서울 강남구', role: '마케팅 신입', career: '신입', skills: ['브랜드 관리', '시장 조사'] },
    createdAt: at(0, Math.max(0, now.getHours() - 1), 0),
    research: OTTOGI_RESEARCH,
  };

  // 목록 순서: 급한 것부터 (앱은 저장 순서를 그대로 보여 준다)
  const goals = [cj, lg, ottogi, musinsa];

  // ── 준비 과제 ──
  const quest = (p: Partial<Quest> & Pick<Quest, 'id' | 'goalId' | 'title' | 'category' | 'target'>): Quest => ({
    why: '',
    doneWhen: '',
    tier: 'recommended',
    sourceQuote: null,
    links: [],
    effort: '하루',
    status: 'accepted',
    createdAt: at(cjCreatedAge, 22, 5),
    ...p,
  });
  const quests: Quest[] = [
    quest({ id: 'p-q-cj-1', goalId: GOAL.cj, title: '동아리 회장 경험에 셀 수 있는 결과 채우기', category: 'experience', target: '여러 부서와 협업해 끝까지 이끈 경험', tier: 'required', sourceQuote: '여러 부서와 협업해 일을 끝까지 이끌어 본 분', why: '공고가 "끝까지 이끌어 본 분"을 찾아요. 결과가 있어야 이 요건을 채워요.', doneWhen: '늘어난 부원 수나 공연 횟수를 적은 글', round: '면접', effort: '30분', status: 'done', doneAt: at(ages[9], 21, 50), submission: { kind: 'experience', text: '동아리 기록을 다시 찾아보니 그 학기 신입이 14명 들어왔고, 처음으로 정기 공연을 두 번 열었어요. 입문반은 부원 셋이 요일을 나눠 맡았어요.', url: '' } }),
    quest({ id: 'p-q-cj-2', goalId: GOAL.cj, title: '비비고 해외 SNS 계정 콘텐츠 10개 분석하기', category: 'portfolio', target: '식품, 유통 산업에 대한 관심', why: '식품 브랜드를 직접 들여다본 흔적이 면접에서 관심을 보여 줘요.', doneWhen: '분석 문서 링크와 세 줄 요약', round: '면접', effort: '2시간', status: 'done', doneAt: at(ages[8], 23, 20), submission: { kind: 'portfolio', url: 'https://www.notion.so/bibigo-sns-demo', summary: '비비고 미국 계정 게시물 10개를 저장 수로 정리했어요. 요리 과정을 보여 주는 영상이 제품 사진보다 반응이 좋았어요.', role: '혼자 분석', period: '하루' } }),
    quest({ id: 'p-q-cj-3', goalId: GOAL.cj, title: '"음", "어" 없이 1분 자기소개 3번', category: 'practice', target: '"음", "어" 같은 말버릇', weaknessKey: 'speech:filler', why: '생각할 때 "음" 대신 1초 쉬는 습관을 들이면 답변이 훨씬 단단하게 들려요.', doneWhen: '이 과제를 담은 뒤 모의면접 한 번 하기', effort: '10분', status: 'done', doneAt: sessions.find((s) => s.id === 'p-s09')!.createdAt, submission: { kind: 'practice', sessionId: 'p-s09' }, createdAt: at(ages[7], 21, 0) }),
    quest({ id: 'p-q-cj-4', goalId: GOAL.cj, title: '인턴 저장 수를 비교 방법과 함께 정리하기', category: 'study', target: '정직', why: '무신사 면접에서 막혔던 질문이에요. 숫자와 비교 방법을 같이 말해야 믿음을 줘요.', doneWhen: '비교한 게시물과 평균을 적은 글', round: '면접', effort: '30분', status: 'accepted' }),
    quest({ id: 'p-q-cj-5', goalId: GOAL.cj, title: '마지막 문장을 결과로 끝내는 경험 답변 2개 말하기', category: 'practice', target: '결과를 말하지 않음', weaknessKey: 'content:result', why: '무엇이 달라졌는지 말해야 경험이 성과로 들려요.', doneWhen: '이 과제를 담은 뒤 모의면접 한 번 하기', effort: '10분', status: 'accepted', createdAt: at(ages[10], 23, 40) }),
    quest({ id: 'p-q-lg-1', goalId: GOAL.lg, title: 'GA4로 개인 블로그 방문 분석해 보기', category: 'study', target: '데이터 분석 도구', why: '자격은 있지만 써 본 경험이 있어야 면접에서 말할 수 있어요.', doneWhen: '배운 것 정리', effort: '2시간', status: 'suggested', createdAt: at(lgApplied + 4, 22, 0) }),
    quest({ id: 'p-q-mu-1', goalId: GOAL.musinsa, title: '무신사 스탠다드 리뷰 100개 읽고 고객 고민 정리', category: 'study', target: '콘텐츠 성과를 숫자로 설명하기', why: '고객 질문에 실제 리뷰로 답할 수 있어요.', doneWhen: '배운 것 정리', effort: '1시간', status: 'done', createdAt: at(musinsaCreated, 21, 50), doneAt: at(ages[2], 21, 30), submission: { kind: 'study', learned: '리뷰 100개 중 37개가 사이즈 이야기였어요. 특히 "한 치수 크게"라는 말이 많아서, 사이즈 고민을 풀어 주는 콘텐츠가 필요하다고 느꼈어요.', url: '' } }),
  ];
  // ── 나의 성장: 키울 공고, 적합도 기록, 이번 주 하나 (cc.growth.v1) ──
  const { growth, quest: weekQuest } = personaGrowth({ now, at, cards, goals });
  quests.push(weekQuest);

  // ── 햄스터: 받은 아이템과 성장 단계는 기록에서 계산한다 ──
  const bought = ['heartpin', 'book', 'acornpin'];
  const input = { profile, quests, sessions, goals };
  const unlocked = unlockedItems(input).map((w) => w.id);
  const stats = computeGrowth({ sessions, cards, quests, goals });
  const stage = growthLevel(stats).stage;
  const owned = [...new Set([...unlocked, ...bought])];
  const avatar: Avatar = {
    look: 'c',
    equip: { hat: owned.includes('headset') ? 'headset' : undefined, pin: 'acornpin', hand: 'book', bg: owned.includes('cafe') ? 'cafe' : 'room' },
    seen: owned,
    owned,
    lastStage: stage,
    peakStage: stage,
  };

  const settings: Settings = {
    provider: 'demo',
    providerChosen: false,
    speakQuestions: true,
    handsFree: false,
    coachTone: 'cheer',
    dailyTime: '22:30',
    onboarded: true,
    firstRunAt: at(ages[0] + 1, 21, 0),
    jobAlerts: true,
    savedDeadlineAlerts: true,
    dailyAsked: true,
    quietWork: { start: '09:00', end: '18:00' },
  };

  return {
    kv: {
      'cc.profile.v1': profile,
      'cc.sessions.v1': sessions,
      'cc.settings.v1': settings,
      'cc.goals.v1': goals,
      'cc.quests.v1': quests,
      'cc.weakness.v1': weakness,
      'cc.avatar.v1': avatar,
      'cc.pace.v1': pace,
      'cc.inbox.v1': [],
      'cc.growth.v1': growth,
    },
  };
}

/** 쓴 해바라기씨가 모은 씨앗보다 많지 않은지 (시연 데이터 점검용) */
export const boughtPrice = (ids: string[]) => ids.reduce((n, id) => n + (SHOP_PRICE[id] ?? 0), 0);

export const CJ_NOTES = '학회 선배에게 들은 질문: 최근 인상 깊었던 식품 광고와 이유를 말해 주세요. 비비고를 해외에 더 알리려면 무엇을 하겠어요?';
