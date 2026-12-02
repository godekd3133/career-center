import { computeGrowth, growthLevel, localDay, unlockedItems, updateWeaknessFromPace, updateWeaknessMap, type Goal, type InterviewSession, type Quest, type WeaknessMap } from '@cc/core';
import type { Avatar, PaceRecord, Settings } from '../../lib/store.ts';
import type { PersonaData } from '../seed.ts';
import { CARD, DAANGN_POSTING, DAANGN_RESEARCH, KAKAO_POSTING, KAKAO_RESEARCH, NAVER_POSTING, NAVER_RESEARCH, personaCards, personaProfile, TOSS_POSTING, TOSS_RESEARCH } from './people.ts';
import { DEV_SCRIPT } from './script.ts';
import { devGrowth } from './growthSeed.ts';

/**
 * 신입 백엔드 이도윤의 3~4주 기록 (VITE_CC_PERSONA=dev). 모양은 persona/seed.ts와 같고 날짜는 모두 오늘에서 센 상대값이다.
 * 토스 1차 면접에서 떨어지고, 지금은 이틀 뒤 당근 1차 면접을 준비한다.
 */

const GOAL = { daangn: 'd-goal-daangn', naver: 'd-goal-naver', toss: 'd-goal-toss', kakao: 'd-goal-kakao' } as const;

export const DAANGN_NOTES = '동아리 선배에게 들은 질문: 동네 단위로 트래픽이 몰리면 어떻게 대비하겠어요? 최근에 읽은 기술 글 중 기억에 남는 것을 말해 주세요.';

export function buildDevPersona(now = new Date()): PersonaData {
  const at = (age: number, hh = 22, mm = 30) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - age, hh, mm).toISOString();
  const day = (age: number) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - age, 12));

  // ── 연습한 날: 지난주 3일, 이번 주 최대 4일, 그 앞은 이틀 간격 (persona/seed.ts와 같다) ──
  const m = (now.getDay() + 6) % 7;
  const thisWeek = m >= 4 ? (m === 4 ? [4, 3, 2, 1] : [m, 4, 2, 1]) : Array.from({ length: m + 1 }, (_, i) => m - i);
  const lastWeek = [m + 6, m + 4, m + 2];
  const olderCount = DEV_SCRIPT.length - lastWeek.length - thisWeek.length;
  const older = Array.from({ length: olderCount }, (_, i) => m + 8 + (olderCount - 1 - i) * 2);
  const ages = [...older, ...lastWeek, ...thisWeek];
  const sessionAt = (age: number, i: number) => (age === 0 ? new Date(now.getTime() - 90 * 60_000).toISOString() : at(age, 22 + (i % 2), i % 2 ? 5 : 40));

  // 토스 1차 면접: 4번째 연습(전날 30분) 다음 날 오후
  const tossInterviewAge = ages[3] - 1;
  const daangnCreatedAge = ages[4];

  const cards = personaCards((a) => at(a, 21, 10));
  const profile = personaProfile(cards, (a) => at(a, 21, 30));

  const ctx = (i: number) => ({
    at: sessionAt(ages[i], i),
    toss: { id: GOAL.toss, posting: TOSS_POSTING, research: TOSS_RESEARCH },
    daangn: { id: GOAL.daangn, posting: DAANGN_POSTING, research: DAANGN_RESEARCH, notes: DAANGN_NOTES },
  });
  const chrono: InterviewSession[] = DEV_SCRIPT.map((make, i) => make(ctx(i)));
  const sessions = [...chrono].reverse();

  const pace: PaceRecord[] = [
    { at: at(ages[1], 23, 20), spm: 374 },
    { at: at(ages[3], 23, 15), spm: 356 },
    { at: at(ages[6], 23, 10), spm: 336 },
    { at: at(ages[8], 23, 5), spm: 324 },
  ];
  let weakness: WeaknessMap = {};
  const events = [...chrono.map((s) => ({ at: s.createdAt, s })), ...pace.map((p) => ({ at: p.at, p }))].sort((a, b) => a.at.localeCompare(b.at));
  for (const e of events) {
    if ('s' in e && e.s) weakness = updateWeaknessMap(weakness, e.s.answers, e.at);
    else if ('p' in e && e.p) weakness = updateWeaknessFromPace(weakness, e.p.spm, e.at);
  }

  // ── 목표 ──
  const daangn: Goal = {
    id: GOAL.daangn,
    company: '당근',
    role: '백엔드 엔지니어',
    postingText: DAANGN_POSTING,
    extraNotes: DAANGN_NOTES,
    interviewDate: day(-2),
    interviewTime: '10:00',
    interviewRound: '1차 면접',
    interviewFormat: '기술 면접',
    posting: { source: '원티드', url: 'https://about.daangn.com', deadline: day(daangnCreatedAge - 4), location: '서울 서초구', role: '백엔드 엔지니어 (신입)', career: '신입', skills: ['Java', 'Kotlin', 'MySQL', 'Redis', 'Kafka'] },
    createdAt: at(daangnCreatedAge, 21, 50),
    research: DAANGN_RESEARCH,
    roadmap: {
      createdAt: at(daangnCreatedAge, 22, 0),
      gaps: [
        { target: '성능 문제를 직접 찾아 고친 경험', meaning: '느린 곳을 재고 원인을 찾아 실제로 고쳐 본 경험을 원해요', kind: 'requirement', tier: 'required', sourceQuote: '성능 문제를 직접 찾아 고쳐 본 분', coverage: 'covered', cardIds: [CARD.capstone], comment: '예약 목록 조회를 2.4초에서 0.3초로 줄인 경험이 딱 맞아요.' },
        { target: '코드 리뷰로 함께 일한 경험', meaning: '동료와 코드를 주고받으며 일해 봤는지 봐요', kind: 'requirement', tier: 'required', sourceQuote: '동료와 코드 리뷰로 함께 일해 본 분', coverage: 'weak', cardIds: [CARD.study], comment: '스터디장 경험이 있지만 결과가 흐려요.' },
        { target: 'Java, Kotlin, Go로 서버 개발', meaning: '셋 중 하나로 서버를 만들어 봤으면 돼요', kind: 'requirement', tier: 'required', sourceQuote: 'Java, Kotlin, Go 중 하나로 서버를 만들어 본 분', coverage: 'covered', cardIds: [CARD.capstone, CARD.intern], comment: 'Spring Boot로 만든 경험이 둘 있어요.' },
        { target: '인덱스와 쿼리 튜닝', meaning: '실행 계획을 보고 쿼리를 고쳐 봤으면 좋아요', kind: 'requirement', tier: 'recommended', sourceQuote: '데이터베이스 인덱스와 쿼리 튜닝 경험이 있는 분', coverage: 'covered', cardIds: [CARD.capstone], comment: '복합 인덱스와 fetch join 경험이 있어요.' },
        { target: 'Redis, Kafka 같은 미들웨어', meaning: '미들웨어를 실제로 써 봤으면 좋아요', kind: 'requirement', tier: 'recommended', sourceQuote: 'Redis, Kafka 같은 미들웨어를 써 본 분', coverage: 'weak', cardIds: [CARD.hackathon], comment: 'Redis는 해커톤에서 썼고 Kafka는 아직이에요.' },
        { target: '투명한 소통', meaning: '내가 한 것과 팀이 한 것을 있는 그대로 말하는 태도를 봐요', kind: 'trait', tier: 'recommended', sourceQuote: null, coverage: 'covered', cardIds: [CARD.hackathon], comment: '실패를 숨기지 않고 말한 경험이 있어요.' },
      ],
    },
    reverseQuestions: [
      { question: '신입 백엔드 엔지니어가 첫 석 달 동안 주로 맡는 일은 무엇인가요?', why: '입사 후 모습을 구체적으로 그리고 있다는 인상을 줘요.', picked: true },
      { question: '성능 개선을 할 때 팀이 가장 먼저 보는 숫자는 무엇인가요?', why: '재 보고 일하는 사람이라는 인상을 줘요.', picked: true },
      { question: '코드 리뷰는 보통 어떤 방식으로 하나요?', why: '함께 일하는 방식에 관심이 있다는 걸 보여 줘요.', picked: true },
      { question: '이 팀에서 오래 일한 분들의 공통점은 무엇인가요?', why: '오래 다닐 마음을 보여 줘요.', picked: false },
    ],
    answers: {
      intro30: { text: '안녕하세요, 느린 곳을 숫자로 찾는 백엔드 개발자 이도윤입니다. 예약 목록 조회를 2.4초에서 0.3초로 줄였습니다.', keywords: ['숫자로 찾는 개발자', '2.4초에서 0.3초'], updatedAt: at(ages[6], 21, 40) },
      intro60: { text: '안녕하세요, 느린 곳을 숫자로 찾는 백엔드 개발자 이도윤입니다. 캡스톤 예약 서비스에서 슬로우 쿼리 로그로 원인을 찾아 조회 시간을 2.4초에서 0.3초로 줄였습니다. 인턴 때는 정산 배치를 42분에서 19분으로 줄였습니다. 당근에서 이웃이 몰리는 순간에도 버티는 서버를 만들고 싶습니다.', keywords: ['숫자로 찾는 개발자', '슬로우 쿼리 로그', '42분에서 19분', '몰리는 순간'], updatedAt: at(ages[6], 21, 45) },
      motivation: { text: '동네라는 작은 단위로 많은 이웃이 동시에 쓰는 서비스라서 지원했습니다. 저는 학교 예약 서비스에서 몰리는 조회를 2.4초에서 0.3초로 줄였습니다. 이 일을 더 큰 서비스에서 해 보고 싶습니다.', keywords: ['동네 단위', '몰리는 조회', '더 큰 서비스'], updatedAt: at(ages[7], 21, 40) },
    },
    formRewrite: {
      updatedAt: at(daangnCreatedAge - 1, 23, 0),
      items: [
        {
          id: 'd-dg-form-1',
          question: '당근에 지원한 동기와 입사 후 이루고 싶은 목표를 적어 주세요.',
          limit: 700,
          unit: 'withSpaces',
          text: '시험 기간마다 멈추던 학교 스터디룸 예약 서비스를 고치면서, 몰리는 순간을 버티는 일이 제게 가장 잘 맞는다는 걸 알았습니다. 저는 팀 프로젝트에서 슬로우 쿼리 로그를 보고 예약 목록 조회를 2400ms에서 300ms로 줄였고, 한 학기 동안 학생 600명이 이 서비스를 썼습니다. 당근은 동네라는 작은 단위로 많은 이웃이 동시에 쓰는 서비스라서, 제가 학교에서 해 본 일을 더 큰 규모로 해 볼 수 있다고 생각했습니다. 입사 후에는 맡은 기능의 응답 시간을 매주 재 보고, 고칠 곳 하나를 제안해 숫자로 돌아보는 엔지니어가 되겠습니다. 어떤 트래픽에도 흔들리지 않는 서비스를 만들겠습니다.',
          usedFacts: ['캡스톤 스터디룸 예약 서비스 조회 속도 개선'],
          missing: '',
          writtenAt: at(daangnCreatedAge - 1, 22, 40),
        },
        {
          id: 'd-dg-form-2',
          question: '동료와 함께 문제를 해결한 경험을 적어 주세요.',
          limit: 600,
          unit: 'withSpaces',
          text: '개발 동아리 백엔드 스터디장을 맡았을 때 스터디원이 중간에 자꾸 빠졌습니다. 저는 매주 작은 API 하나씩 만들어 서로 코드 리뷰하는 방식으로 바꿨습니다. 리뷰 순서는 스터디원들과 돌아가며 맡았습니다. 우리 스터디는 동아리에서 가장 분위기 좋은 스터디가 되었습니다.',
          usedFacts: ['개발 동아리 백엔드 스터디장'],
          missing: '끝까지 남은 인원이나 만든 API 수처럼 셀 수 있는 결과가 있으면 더 좋아요.',
          writtenAt: at(daangnCreatedAge - 1, 22, 50),
        },
      ],
    },
    probeMap: {
      letters: {
        'form-d-dg-form-1': {
          aiAt: at(ages[5], 23, 30),
          baseline: { count: 4, withAi: true, at: at(ages[5], 23, 30) },
          ai: [
            { kind: 'we', quote: '저는 팀 프로젝트에서 슬로우 쿼리 로그를 보고 예약 목록 조회를 2400ms에서 300ms로 줄였고, 한 학기 동안 학생 600명이 이 서비스를 썼습니다.', mark: '슬로우 쿼리 로그를 보고', reason: '팀 4명이 한 일 중 내 몫이 어디까지인지 물어요.', questions: ['슬로우 쿼리 로그는 누가 보자고 했나요?', '팀에서 다른 방법을 내놓은 사람은 없었나요?'], from: 'ai' },
            { kind: 'bigWord', quote: '어떤 트래픽에도 흔들리지 않는 서비스를 만들겠습니다.', mark: '어떤 트래픽에도', reason: '얼마나 많은 트래픽을 말하는지 흐려서 면접관이 되물어요.', questions: ['초당 요청이 몇 개쯤일 때를 생각했나요?'], from: 'ai' },
          ],
        },
        'form-d-dg-form-2': {
          aiAt: at(ages[5], 23, 30),
          baseline: { count: 3, withAi: true, at: at(ages[5], 23, 30) },
          ai: [
            { kind: 'bigWord', quote: '우리 스터디는 동아리에서 가장 분위기 좋은 스터디가 되었습니다.', mark: '가장 분위기 좋은 스터디', reason: '무엇으로 알 수 있는지 셀 수 있는 결과가 없어요.', questions: ['분위기가 좋아졌다는 걸 무엇으로 알 수 있었나요?'], from: 'ai' },
          ],
        },
      },
    },
    application: { status: 'applied', at: at(daangnCreatedAge - 2, 23, 10), result: 'pass' },
    schedule: [{ id: 'd-dg-ev-1', kind: '과제 제출', date: day(ages[5]), time: '14:00' }],
  };

  const naverApplied = Math.max(ages[6], 5);
  const naver: Goal = {
    id: GOAL.naver,
    company: '네이버',
    role: '백엔드 개발',
    postingText: NAVER_POSTING,
    extraNotes: '',
    interviewDate: '',
    posting: { source: '사람인', url: 'https://recruit.navercorp.com', deadline: day(naverApplied - 1), location: '경기 성남시', role: '백엔드 개발 신입', career: '신입', skills: ['자료구조', '알고리즘', '대용량 데이터'] },
    createdAt: at(naverApplied + 4, 21, 40),
    research: NAVER_RESEARCH,
    roadmap: {
      createdAt: at(naverApplied + 4, 21, 55),
      gaps: [
        { target: 'CS 기초', meaning: '자료구조, 운영체제, 네트워크 기초를 실제로 써 봤는지 봐요', kind: 'requirement', tier: 'required', sourceQuote: '자료구조와 알고리즘, 운영체제, 네트워크 기초가 탄탄한 분', coverage: 'covered', cardIds: [CARD.os], comment: '스레드 풀 웹 서버 과제가 맞아요.' },
        { target: '대용량 데이터', meaning: '많은 데이터를 다뤄 봤으면 좋아요', kind: 'requirement', tier: 'recommended', sourceQuote: '대용량 데이터를 다뤄 본 분', coverage: 'weak', cardIds: [CARD.intern], comment: '정산 배치가 가장 가깝지만 규모가 흐려요.' },
        { target: '오픈소스 기여', meaning: '오픈소스에 기여해 봤으면 좋아요', kind: 'requirement', tier: 'recommended', sourceQuote: '오픈소스에 기여해 본 분', coverage: 'none', cardIds: [], comment: '아직 기여한 경험이 없어요.' },
      ],
    },
    application: { status: 'applied', at: at(naverApplied, 22, 10) },
  };

  const tDay = day(tossInterviewAge);
  const tossCreated = ages[1] + 2;
  const toss: Goal = {
    id: GOAL.toss,
    company: '토스',
    role: 'Server Developer',
    postingText: TOSS_POSTING,
    extraNotes: '',
    interviewDate: tDay,
    interviewTime: '14:00',
    interviewRound: '1차 면접',
    interviewFormat: '기술 면접',
    posting: { source: '토스 채용', url: 'https://toss.im/career', deadline: day(tossCreated - 3), location: '서울 강남구', role: 'Server Developer (신입)', career: '신입', skills: ['Java', 'Kotlin', 'Spring', '배치'] },
    createdAt: at(tossCreated, 21, 30),
    research: TOSS_RESEARCH,
    roadmap: {
      createdAt: at(tossCreated, 21, 45),
      gaps: [
        { target: '개선 결과를 숫자로 설명하기', meaning: '고친 뒤 무엇이 얼마나 나아졌는지 말할 수 있는지 봐요', kind: 'requirement', tier: 'required', sourceQuote: '개선한 결과를 숫자로 설명할 수 있는 분', coverage: 'covered', cardIds: [CARD.capstone], comment: '조회 속도 개선 숫자가 있어요.' },
        { target: '배치, 정산 시스템', meaning: '배치를 다뤄 봤으면 좋아요', kind: 'requirement', tier: 'recommended', sourceQuote: '배치, 정산 시스템을 다뤄 본 분', coverage: 'covered', cardIds: [CARD.intern], comment: '인턴 정산 배치 경험이 있어요.' },
      ],
    },
    application: { status: 'applied', at: at(tossCreated - 1, 22, 0), result: 'pass' },
    debriefs: [
      {
        id: 'd-debrief-toss',
        date: tDay,
        round: '1차 면접',
        format: '기술 면접',
        questions: [
          { text: '1분 자기소개 부탁드립니다.', felt: 'good' },
          { text: '본인이 만든 것 중 가장 자랑하고 싶은 코드는 무엇인가요?', felt: 'good' },
          { text: '인턴 때 배치 시간이 줄었다고 했는데, 무엇과 비교한 숫자인가요?', felt: 'meh' },
          { text: '장애나 버그를 직접 해결한 경험을 말해 주세요.', felt: 'good' },
          { text: '트랜잭션 격리 수준을 하나 골라 설명해 주세요.', felt: 'meh' },
        ],
        outcome: 'fail',
        note: '배치 숫자를 또 바로 말하지 못했다. 격리 수준 질문은 준비를 안 했다.',
      },
    ],
    retro: {
      outcome: 'fail',
      debriefId: 'd-debrief-toss',
      createdAt: at(Math.max(tossInterviewAge - 1, ages[5]), 22, 0),
      answers: [
        { question: '가장 아쉬웠던 순간은 언제였어요?', answer: '배치 시간을 무엇과 비교했는지 물었을 때요. 연습 때 답을 만들어 놓고도 긴장해서 또 "절반쯤"이라고만 했어요.' },
        { question: '연습했던 게 통한 곳도 있었어요?', answer: '자기소개랑 쿠폰 버그 이야기는 연습한 대로 숫자로 말했어요.' },
        { question: '다음 공고에서 먼저 바꾸고 싶은 건요?', answer: '서류에 쓴 숫자는 다 잰 방법까지 적어 두기요. CS 질문도 하루에 하나씩요.' },
      ],
      report: {
        headline: '연습한 질문은 통했고, 서류 숫자를 설명하는 자리에서 한 번 더 막혔어요.',
        gaps: [
          { practiced: '꼬리질문 숫자 답을 다시 답하기로 만들어 뒀어요', real: '실제 면접에서 같은 질문에 다시 "절반쯤"이라고 답했어요', realQuote: '긴장해서 또 "절반쯤"이라고만 했어요', lesson: '다시 답한 문장을 한 번 더 소리 내어 굳혀야 실전에서 나와요.' },
          { practiced: '내 경험 질문을 준비했어요', real: '트랜잭션 격리 수준 같은 CS 질문이 나왔어요', realQuote: '격리 수준 질문은 준비를 안 했다', lesson: '내 경험에 쓰인 기술의 기초 개념도 한 줄씩 정리해 두면 좋아요.' },
        ],
        worked: ['자기소개를 숫자로 시작했어요', '쿠폰 버그를 원인과 결과까지 말했어요'],
        takeaways: [
          { title: '서류 숫자마다 잰 방법 적어 두기', how: '경험 카드 결과 칸에 무엇과 비교한 숫자인지 한 줄씩 더해요.' },
          { title: '다시 답한 문장은 다른 날 한 번 더', how: '면접 전날 30분 연습에서 지난번 다시 답한 질문을 한 번 더 넣어요.' },
          { title: '내 경험 속 기술의 기초 개념', how: '경험 카드에 쓴 기술마다 면접에서 물을 만한 개념을 하나씩 적어요.' },
        ],
        nextQuestions: [
          { question: '배치 시간이 줄었다는 건 무엇과 비교한 건가요?', why: '이번 면접에서 가장 아쉬웠던 질문이에요.' },
          { question: '인덱스를 걸면 쓰기 성능은 어떻게 되나요?', why: '내 경험에 쓴 기술의 기초를 물을 수 있어요.' },
        ],
        closing: '떨어진 게 아니라 다음 면접에서 막힐 곳 하나를 미리 찾은 거예요.',
      },
    },
  };

  const kakao: Goal = {
    id: GOAL.kakao,
    company: '카카오',
    role: '서버 개발',
    postingText: KAKAO_POSTING,
    extraNotes: '',
    interviewDate: '',
    posting: { source: '카카오 채용', url: 'https://careers.kakao.com', deadline: day(-12), location: '경기 성남시', role: '서버 개발 신입', career: '신입', skills: ['서버 개발', '대규모 트래픽'] },
    createdAt: at(0, Math.max(0, now.getHours() - 1), 0),
    research: KAKAO_RESEARCH,
  };

  const goals = [daangn, naver, kakao, toss];

  // ── 준비 과제 ──
  const quest = (p: Partial<Quest> & Pick<Quest, 'id' | 'goalId' | 'title' | 'category' | 'target'>): Quest => ({
    why: '',
    doneWhen: '',
    tier: 'recommended',
    sourceQuote: null,
    links: [],
    effort: '하루',
    status: 'accepted',
    createdAt: at(daangnCreatedAge, 22, 5),
    ...p,
  });
  const quests: Quest[] = [
    quest({ id: 'd-q-dg-1', goalId: GOAL.daangn, title: '스터디장 경험에 셀 수 있는 결과 채우기', category: 'experience', target: '코드 리뷰로 함께 일한 경험', tier: 'required', sourceQuote: '동료와 코드 리뷰로 함께 일해 본 분', why: '공고가 "코드 리뷰로 함께 일해 본 분"을 찾아요. 결과가 있어야 이 요건을 채워요.', doneWhen: '끝까지 남은 인원이나 리뷰한 PR 수를 적은 글', round: '면접', effort: '30분', status: 'done', doneAt: at(ages[7], 21, 50), submission: { kind: 'experience', text: '스터디 저장소를 다시 보니 한 학기 동안 PR 46개에 리뷰가 오갔고, 처음 8명 중 7명이 끝까지 남았어요.', url: '' } }),
    quest({ id: 'd-q-dg-2', goalId: GOAL.daangn, title: '당근 기술 블로그 글 5개 읽고 내 경험과 잇기', category: 'portfolio', target: '인덱스와 쿼리 튜닝', why: '회사가 실제로 푼 문제를 알면 면접에서 내 경험을 그 말로 설명할 수 있어요.', doneWhen: '읽은 글과 세 줄 요약', round: '면접', effort: '2시간', status: 'done', doneAt: at(ages[6], 23, 20), submission: { kind: 'portfolio', url: 'https://www.notion.so/daangn-tech-demo', summary: '글 5개를 읽고 내 예약 서비스와 닮은 문제를 표로 정리했어요. 조회가 몰릴 때 캐시보다 쿼리를 먼저 본 순서가 비슷했어요.', role: '혼자 정리', period: '하루' } }),
    quest({ id: 'd-q-dg-3', goalId: GOAL.daangn, title: '"음", "어" 없이 1분 자기소개 3번', category: 'practice', target: '"음", "어" 같은 말버릇', weaknessKey: 'speech:filler', why: '생각할 때 "음" 대신 1초 쉬는 습관을 들이면 답변이 훨씬 단단하게 들려요.', doneWhen: '이 과제를 담은 뒤 모의면접 한 번 하기', effort: '10분', status: 'done', doneAt: sessions.find((s) => s.id === 'd-s07')!.createdAt, submission: { kind: 'practice', sessionId: 'd-s07' }, createdAt: at(ages[5], 21, 0) }),
    quest({ id: 'd-q-dg-4', goalId: GOAL.daangn, title: '인턴 배치 시간을 잰 방법과 함께 정리하기', category: 'study', target: '투명한 소통', why: '토스 면접에서 막혔던 질문이에요. 숫자와 잰 방법을 같이 말해야 믿음을 줘요.', doneWhen: '잰 기간과 평균을 적은 글', round: '면접', effort: '30분', status: 'accepted' }),
    quest({ id: 'd-q-dg-5', goalId: GOAL.daangn, title: '마지막 문장을 결과로 끝내는 경험 답변 2개 말하기', category: 'practice', target: '결과를 말하지 않음', weaknessKey: 'content:result', why: '무엇이 달라졌는지 말해야 경험이 성과로 들려요.', doneWhen: '이 과제를 담은 뒤 모의면접 한 번 하기', effort: '10분', status: 'accepted', createdAt: at(ages[8], 23, 40) }),
    quest({ id: 'd-q-nv-1', goalId: GOAL.naver, title: '쓰는 라이브러리에 문서 고침 PR 하나 보내기', category: 'study', target: '오픈소스 기여', why: '작은 기여라도 있으면 면접에서 말할 수 있어요.', doneWhen: 'PR 링크', effort: '2시간', status: 'suggested', createdAt: at(naverApplied + 4, 22, 0) }),
    quest({ id: 'd-q-ts-1', goalId: GOAL.toss, title: '정산 배치 로그로 바꾸기 전후 시간 다시 재기', category: 'study', target: '개선 결과를 숫자로 설명하기', why: '배치 질문에 잰 숫자로 답할 수 있어요.', doneWhen: '배운 것 정리', effort: '1시간', status: 'done', createdAt: at(tossCreated, 21, 50), doneAt: at(ages[2], 21, 30), submission: { kind: 'study', learned: '인턴 때 남긴 배치 로그로 일주일 평균을 다시 냈어요. 바꾸기 전 42분, 바꾼 뒤 19분이었어요. 가장 오래 걸린 단계는 한 건씩 저장하는 부분이었어요.', url: '' } }),
  ];
  const { growth, quest: weekQuest } = devGrowth({ now, at, cards, goals });
  quests.push(weekQuest);

  // ── 햄스터 ──
  const bought = ['heartpin', 'book', 'acornpin'];
  const unlocked = unlockedItems({ profile, quests, sessions, goals }).map((w) => w.id);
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
    dailyTime: '23:00',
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
