import { computeGrowth, growthLevel, localDay, unlockedItems, updateWeaknessFromPace, updateWeaknessMap, type Goal, type InterviewSession, type Quest, type WeaknessMap } from '@cc/core';
import type { Avatar, PaceRecord, Settings } from '../../lib/store.ts';
import type { PersonaData } from '../seed.ts';
import { BGFN_POSTING, BGFN_RESEARCH, CARD, ELAND_POSTING, ELAND_RESEARCH, MODETOUR_POSTING, MODETOUR_RESEARCH, personaCards, personaProfile, SEVEN_POSTING, SEVEN_RESEARCH, VENDYS_POSTING, VENDYS_RESEARCH } from './people.ts';
import { NAHAN_SCRIPT } from './script.ts';
import { nahanGrowth } from './growthSeed.ts';

/**
 * 영업관리 지원자 나한이의 3~4주 기록 (VITE_CC_PERSONA=nahan). 모양은 persona/seed.ts와 같고 날짜는 모두 오늘에서 센 상대값이다.
 * 현대벤디스 서류를 통과해 이틀 뒤 1차 실무진 면접을 준비하고, 코리아세븐 자소서를 쓰는 중이다.
 * 모두투어는 서류에서 떨어졌고, 이랜드리테일과 BGF네트웍스는 결과를 기다린다.
 */

const GOAL = { vendys: 'n-goal-vendys', seven: 'n-goal-seven', bgfn: 'n-goal-bgfn', eland: 'n-goal-eland', modetour: 'n-goal-modetour' } as const;

export function buildNahanPersona(now = new Date()): PersonaData {
  const at = (age: number, hh = 22, mm = 30) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - age, hh, mm).toISOString();
  const day = (age: number) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - age, 12));

  // ── 연습한 날: 지난주 3일, 이번 주 최대 4일, 그 앞은 이틀 간격 (persona/seed.ts와 같다) ──
  const m = (now.getDay() + 6) % 7;
  const thisWeek = m >= 4 ? (m === 4 ? [4, 3, 2, 1] : [m, 4, 2, 1]) : Array.from({ length: m + 1 }, (_, i) => m - i);
  const lastWeek = [m + 6, m + 4, m + 2];
  const olderCount = Math.max(0, NAHAN_SCRIPT.length - lastWeek.length - thisWeek.length);
  const older = Array.from({ length: olderCount }, (_, i) => m + 8 + (olderCount - 1 - i) * 2);
  const ages = [...older, ...lastWeek, ...thisWeek].slice(-NAHAN_SCRIPT.length);
  const sessionAt = (age: number, i: number) => (age === 0 ? new Date(now.getTime() - 90 * 60_000).toISOString() : at(age, 22 + (i % 2), i % 2 ? 5 : 40));

  // 현대벤디스: 첫 연습 이틀 전에 서류 통과, 면접은 이틀 뒤
  const vendysPassAge = ages[0] + 2;
  const vendysAppliedAge = vendysPassAge + 4;

  const cards = personaCards((a) => at(a, 21, 10));
  const profile = personaProfile(cards, (a) => at(a, 21, 30));

  const ctx = (i: number) => ({ at: sessionAt(ages[i], i), vendys: { id: GOAL.vendys, posting: VENDYS_POSTING, research: VENDYS_RESEARCH } });
  const chrono: InterviewSession[] = NAHAN_SCRIPT.map((make, i) => make(ctx(i)));
  const sessions = [...chrono].reverse();

  // 말속도: 처음엔 빠르고 점점 편한 쪽으로
  const pace: PaceRecord[] = [
    { at: at(ages[0], 23, 20), spm: 408 },
    { at: at(ages[2], 23, 15), spm: 384 },
    { at: at(ages[4], 23, 10), spm: 370 },
    { at: at(ages[6], 23, 5), spm: 362 },
  ];
  let weakness: WeaknessMap = {};
  const events = [...chrono.map((s) => ({ at: s.createdAt, s })), ...pace.map((p) => ({ at: p.at, p }))].sort((a, b) => a.at.localeCompare(b.at));
  for (const e of events) {
    if ('s' in e && e.s) weakness = updateWeaknessMap(weakness, e.s.answers, e.at);
    else if ('p' in e && e.p) weakness = updateWeaknessFromPace(weakness, e.p.spm, e.at);
  }

  // ── 목표 ──
  const vendys: Goal = {
    id: GOAL.vendys,
    company: '현대벤디스',
    role: 'B2B 세일즈 매니저',
    postingText: VENDYS_POSTING,
    extraNotes: '',
    interviewDate: day(-2),
    interviewTime: '14:00',
    interviewRound: '1차 면접',
    interviewFormat: '실무진 면접',
    posting: { source: '회사 채용 사이트', url: 'https://www.vendys.co.kr', deadline: null, location: '서울 강남구', role: 'B2B 세일즈 매니저 (경력 무관)', career: '경력 무관 (신입 가능)', skills: ['B2B 세일즈', 'CRM', '파이프라인 관리'] },
    createdAt: at(vendysAppliedAge + 1, 21, 50),
    research: VENDYS_RESEARCH,
    roadmap: {
      createdAt: at(vendysAppliedAge + 1, 22, 0),
      gaps: [
        { target: '파이프라인 관리로 성약', meaning: '영업건을 단계별로 챙겨 도입까지 끌고 간 경험을 원해요', kind: 'requirement', tier: 'required', sourceQuote: '파이프라인 관리로 성약을 이룬 경험', coverage: 'covered', cardIds: [CARD.lead, CARD.upsell], comment: '쿠팡 영업건을 입점까지 이은 흐름과 업셀링 80건 성사가 맞아요.' },
        { target: 'CRM 데이터 분석 기반 세일즈', meaning: '고객 데이터를 보고 누구부터 챙길지 정해 봤는지 봐요', kind: 'requirement', tier: 'required', sourceQuote: 'CRM 데이터 분석 기반 세일즈 경험', coverage: 'covered', cardIds: [CARD.churn], comment: '결제 데이터로 이탈 신호 2개를 정한 경험이 딱 맞아요.' },
        { target: 'B2B 세일즈 경험', meaning: '기업이나 가게 고객에게 솔루션을 팔아 봤는지 봐요', kind: 'requirement', tier: 'required', sourceQuote: 'B2B 세일즈 경험자, 신입 지원 가능', coverage: 'covered', cardIds: [CARD.upsell], comment: '가맹점에 POS 솔루션을 제안한 경험이 있어요.' },
        { target: '유관부서와 영업 전략', meaning: '다른 팀과 함께 영업 방식을 바꿔 봤는지 봐요', kind: 'requirement', tier: 'required', sourceQuote: '마케팅 등 유관부서와 함께 고객 영업 전략 수립', coverage: 'weak', cardIds: [CARD.upsell], comment: '무료체험과 분할납을 유관 부서와 붙인 경험이 있지만 장면이 짧아요.' },
        { target: '동종업계 경험', meaning: '기업 복지나 식대 솔루션을 다뤄 봤으면 좋아요', kind: 'requirement', tier: 'recommended', sourceQuote: '동종업계 경험', coverage: 'none', cardIds: [], comment: '식대 복지 쪽 경험은 아직 없어요.' },
        { target: 'AI 툴 활용', meaning: '업무에 AI 툴을 써 봤으면 좋아요', kind: 'requirement', tier: 'recommended', sourceQuote: 'MS Office, Google Workspace, AI 툴 활용', coverage: 'weak', cardIds: [CARD.auto], comment: '엑셀 VBA 자동화가 가장 가까워요.' },
      ],
    },
    reverseQuestions: [
      { question: '도입한 고객사가 사용량이 줄어들 때 팀은 어떤 숫자를 먼저 보나요?', why: '도입 뒤까지 챙기는 사람이라는 인상을 줘요.', picked: true },
      { question: '신입 세일즈 매니저가 첫 석 달 동안 주로 맡는 고객 규모는 어느 정도인가요?', why: '입사 후 모습을 구체적으로 그리고 있다는 걸 보여 줘요.', picked: true },
      { question: '마케팅 팀과는 어떤 식으로 영업 전략을 함께 세우나요?', why: '공고의 협업 요건에 관심이 있다는 걸 보여 줘요.', picked: true },
      { question: '이 팀에서 성과가 좋은 분들의 공통점은 무엇인가요?', why: '오래 다닐 마음을 보여 줘요.', picked: false },
    ],
    answers: {
      intro30: { text: '안녕하세요, 파트너를 숫자와 기준으로 관리해 온 나한이입니다. 페이히어에서 업셀링 성공률을 12%에서 82.3%로 올렸습니다.', keywords: ['숫자와 기준', '12%에서 82.3%'], updatedAt: at(ages[3], 21, 40) },
      intro60: { text: '안녕하세요, 파트너를 숫자와 기준으로 관리해 온 나한이입니다. 페이히어에서 대형 가맹점 약 100곳을 맡아 이탈 신호 2개를 정하고, 업셀링 성공률을 12%에서 82.3%로 올렸습니다. 지금은 쿠팡이츠에서 에이전시 15곳의 영업건을 검수해 입점까지 잇고 있습니다. 현대벤디스에서도 도입한 고객사가 계속 쓰게 만드는 세일즈 매니저가 되겠습니다.', keywords: ['숫자와 기준', '이탈 신호 2개', '에이전시 15곳', '계속 쓰게'], updatedAt: at(ages[3], 21, 45) },
      motivation: { text: '저는 가맹점에 솔루션을 넣고 계속 쓰게 만드는 일을 해 봤습니다. 식권대장도 기업 고객이 도입한 뒤 계속 쓰게 하는 게 중요한 서비스라서, 이탈 신호를 먼저 잡던 경험을 고객사 관리에 쓰고 싶어 지원했습니다.', keywords: ['계속 쓰게', '이탈 신호', '고객사 관리'], updatedAt: at(ages[4], 21, 40) },
    },
    application: { status: 'applied', at: at(vendysAppliedAge, 23, 10), result: 'pass' },
  };

  const sevenCreated = Math.max(2, ages[4]);
  const seven: Goal = {
    id: GOAL.seven,
    company: '코리아세븐',
    role: '영업관리 (채용연계형 인턴)',
    postingText: SEVEN_POSTING,
    extraNotes: '9월에 코리아세븐 FC에 지원한 적이 있어요. 점포개발과 중복 지원은 안 돼요.',
    interviewDate: '',
    posting: { source: '링커리어', url: 'https://linkareer.com/activity/368170', deadline: day(-8), location: '서울 강동구', role: '2026년 12월 신입사원 채용(채용연계형 인턴) 영업관리', career: '신입', skills: ['점포 영업관리', '가맹경영주 관리'] },
    createdAt: at(sevenCreated, 21, 30),
    research: SEVEN_RESEARCH,
    roadmap: {
      createdAt: at(sevenCreated, 21, 40),
      gaps: [
        { target: '점포 영업관리', meaning: '점포 매출과 운영을 챙겨 봤는지 봐요', kind: 'requirement', tier: 'required', sourceQuote: '편의점 점포 영업관리', coverage: 'covered', cardIds: [CARD.churn, CARD.upsell], comment: '가맹점 매출 기준과 맞춤 제안 경험이 이어져요.' },
        { target: '가맹경영주 관리', meaning: '가맹점주와 관계를 이어 가 봤는지 봐요', kind: 'requirement', tier: 'required', sourceQuote: '가맹경영주 관리', coverage: 'covered', cardIds: [CARD.mega, CARD.churn], comment: '메가스터디 원장 입문교육과 페이히어 재계약 경험이 맞아요.' },
        { target: '변화 적응', meaning: '바뀌는 기준을 따라가 봤는지 봐요', kind: 'trait', tier: 'recommended', sourceQuote: null, coverage: 'covered', cardIds: [CARD.sop], comment: '매주 바뀌는 기준을 SOP 5시트로 붙잡은 경험이 있어요.' },
      ],
    },
    formRewrite: {
      mode: 'form',
      updatedAt: at(1, 23, 0),
      items: [
        {
          id: 'n-7-form-1',
          question: '코리아세븐 영업관리 직무에 지원한 동기와 본인이 갖춘 역량을 적어 주세요.',
          limit: 800,
          unit: 'withSpaces',
          text: '페이히어에서 대형 가맹점 약 100곳을 맡으며, 점포 매출이 꺾이기 전에 먼저 연락하는 일이 영업관리의 시작이라는 걸 배웠습니다. 저는 3일 이상 결제가 없거나 전주 같은 요일보다 매출이 30% 이상 줄어든 가맹점을 위험 신호로 정하고, 신호가 뜬 곳부터 휴무 정보를 확인하고 전화로 원인을 물었습니다. 이미 떠난 족발집은 계속 연락해 재계약까지 이어 갔습니다. 업셀링을 전담할 때는 업종마다 필요한 기기를 묶어 다시 제안해 성공률을 12%에서 82.3%로 올렸습니다. 유통관리사 2급을 따며 점포 운영의 기본도 다졌습니다. 코리아세븐에서 가맹경영주와 같은 숫자를 보며 점포 매출을 함께 키우는 영업관리자가 되겠습니다.',
          usedFacts: ['매출이 꺾이기 전에 먼저 연락하는 이탈 기준 2개', '업종별 패키지 제안으로 업셀링 성공률 12%에서 82.3%로', '유통관리사 2급'],
          missing: 'GS25에서 일한 경험이 있다면 점포 안에서 본 장면 하나를 더하면 좋아요.',
          writtenAt: at(1, 22, 40),
        },
        {
          id: 'n-7-form-2',
          question: '변화하는 환경에 적응해 성과를 낸 경험을 적어 주세요.',
          limit: 600,
          unit: 'withSpaces',
          text: '쿠팡이츠에서 에이전시 영업건을 검수할 때, 검수 기준과 프로모션이 거의 매주 바뀌었고 조회와 반려 응대에는 정해진 SOP가 없었습니다. 저는 리스팅 문의, 조회 문의, 반려 문의, 월간 공지, 에이전시 미팅록을 엑셀 파일 하나에 탭 5개로 나누고, 문의 유형마다 조회 순서와 판단 기준, 예외, 후속 조치를 적었습니다. 기준이 바뀔 때마다 고쳐 써서 같은 문의가 다시 와도 누가 받아도 같은 답을 줄 수 있었습니다. 혼자 맡은 첫 풀근무월인 8월에는 일평균 305.8건으로 팀 1위를 했습니다.',
          usedFacts: ['매주 바뀌는 기준을 SOP 5시트로 붙잡았어요', '혼자 맡은 첫 풀근무월에 팀 1위'],
          missing: '',
          writtenAt: at(1, 22, 50),
        },
      ],
    },
  };

  const bgfn: Goal = {
    id: GOAL.bgfn,
    company: 'BGF네트웍스',
    role: 'CU모바일상품권 기획, 제휴영업',
    postingText: BGFN_POSTING,
    extraNotes: '',
    interviewDate: '',
    posting: { source: '인디스워크', url: 'https://inthiswork.com', deadline: day(0), location: '서울 강남구', role: 'CU모바일상품권 기획, 제휴영업 신입사원 수시채용', career: '신입', skills: ['제휴영업', '데이터 분석'] },
    createdAt: at(8, 22, 0),
    research: BGFN_RESEARCH,
    application: { status: 'applied', at: at(0, Math.max(0, now.getHours() - 2), 10) },
  };

  const eland: Goal = {
    id: GOAL.eland,
    company: '이랜드리테일',
    role: '유통 통합직무 (플로어매니저)',
    postingText: ELAND_POSTING,
    extraNotes: '',
    interviewDate: '',
    posting: { source: '링커리어', url: 'https://linkareer.com/activity/365395', deadline: day(7), location: '전국 점포 및 서울 본사', role: '2027 상반기 신입사원 (유통 통합직무)', career: '신입', skills: ['영업관리', '상권 분석'] },
    createdAt: at(12, 21, 0),
    research: ELAND_RESEARCH,
    application: { status: 'applied', at: at(8, 23, 30) },
    // 사흘 전에 "아직 몰라요"라고 답해 둔 것으로 둔다 (시연 첫 화면에 결과 묻기 창이 뜨지 않게)
    stageSnooze: { kind: 'docResult', until: day(-4) },
  };

  const modetour: Goal = {
    id: GOAL.modetour,
    company: '모두투어네트워크',
    role: '채널제휴영업',
    postingText: MODETOUR_POSTING,
    extraNotes: '여행을 정말 좋아해요. 대리점영업은 지방 배치가 있어 서울 근무인 채널제휴영업을 골랐어요.',
    interviewDate: '',
    posting: { source: '링커리어', url: 'https://linkareer.com/activity/359541', deadline: day(28), location: '서울', role: '신입 공채 채널제휴영업', career: '신입', skills: ['제휴 채널', '프로모션 기획'] },
    createdAt: at(33, 21, 0),
    research: MODETOUR_RESEARCH,
    application: { status: 'applied', at: at(29, 13, 50), result: 'fail' },
  };

  const goals = [vendys, seven, bgfn, eland, modetour];

  // ── 준비 과제 ──
  const quest = (p: Partial<Quest> & Pick<Quest, 'id' | 'goalId' | 'title' | 'category' | 'target'>): Quest => ({
    why: '',
    doneWhen: '',
    tier: 'recommended',
    sourceQuote: null,
    links: [],
    effort: '하루',
    status: 'accepted',
    createdAt: at(vendysPassAge, 22, 5),
    ...p,
  });
  const quests: Quest[] = [
    quest({ id: 'n-q-vd-1', goalId: GOAL.vendys, title: '82.3%를 분모, 분자, 기간과 함께 한 문장으로', category: 'study', target: 'CRM 데이터 분석 기반 세일즈', tier: 'required', sourceQuote: 'CRM 데이터 분석 기반 세일즈 경험', why: '모의면접에서 82.3%를 어떻게 셌는지 묻자 막혔어요. 데이터로 영업하는 자리라 꼭 물어요.', doneWhen: '분모, 분자, 기간을 적은 한 문장', round: '면접', effort: '30분', status: 'done', doneAt: at(ages[4], 21, 50), submission: { kind: 'study', learned: '3개월 동안 업셀링을 제안한 약 100건이 분모, 도입이 성사된 건이 분자예요. 바꾸기 전 12% 정도, 바꾼 뒤 82.3%, 성사 80건 이상.', url: '' } }),
    quest({ id: 'n-q-vd-2', goalId: GOAL.vendys, title: '서류에 쓴 숫자 다섯 개의 기준 정리하기', category: 'study', target: 'CRM 데이터 분석 기반 세일즈', why: '23,492건, 1.46%, 305.8건, 30%도 같은 질문을 받을 수 있어요.', doneWhen: '숫자마다 무엇과 견줬는지 한 줄씩', round: '면접', effort: '30분', status: 'accepted' }),
    quest({ id: 'n-q-vd-3', goalId: GOAL.vendys, title: '식권대장 도입 고객사 사례 세 개 읽고 내 경험과 잇기', category: 'portfolio', target: '동종업계 경험', why: '동종업계 경험이 없으니 고객사가 왜 도입했는지 알아 두면 면접에서 내 경험을 그 말로 설명할 수 있어요.', doneWhen: '사례 세 개와 내 경험 한 줄씩', round: '면접', effort: '1시간', status: 'accepted' }),
    quest({ id: 'n-q-vd-4', goalId: GOAL.vendys, title: '"~것 같습니다" 없이 1분 자기소개 3번', category: 'practice', target: '"~것 같습니다" 같은 흐린 말끝', weaknessKey: 'speech:hedge', why: '내가 한 일을 단정하게 말해야 믿음을 줘요.', doneWhen: '이 과제를 담은 뒤 모의면접 한 번 하기', effort: '10분', status: 'done', doneAt: sessions.find((s) => s.id === 'n-s03')!.createdAt, submission: { kind: 'practice', sessionId: 'n-s03' }, createdAt: at(ages[1], 21, 0) }),
    quest({ id: 'n-q-7-1', goalId: GOAL.seven, title: '세븐일레븐 점포 두 곳 둘러보고 방문 후기 쓰기', category: 'experience', target: '점포 영업관리', why: '세븐일레븐에서 일한 경험은 없어요. 점포를 직접 보고 쓴 후기가 지원동기를 내 이야기로 만들어 줘요.', doneWhen: '본 것과 점주에게 물어본 것 세 줄', round: '서류', effort: '하루', status: 'accepted', createdAt: at(sevenCreated, 21, 50) }),
    quest({ id: 'n-q-7-2', goalId: GOAL.seven, title: 'L-TAB 예시 문항 한 세트 풀기', category: 'study', target: '인적성', why: '서류 다음이 L-TAB이에요.', doneWhen: '푼 세트와 틀린 유형', round: '인적성', effort: '2시간', status: 'suggested', createdAt: at(sevenCreated, 21, 50) }),
  ];
  const { growth, quest: weekQuest } = nahanGrowth({ now, at, cards, goals });
  quests.push(weekQuest);

  // ── 햄스터 ──
  const bought = ['heartpin', 'book'];
  const unlocked = unlockedItems({ profile, quests, sessions, goals }).map((w) => w.id);
  const stats = computeGrowth({ sessions, cards, quests, goals });
  const stage = growthLevel(stats).stage;
  const owned = [...new Set([...unlocked, ...bought])];
  const avatar: Avatar = {
    look: 'b',
    equip: { hat: owned.includes('headset') ? 'headset' : undefined, pin: 'heartpin', hand: 'book', bg: owned.includes('cafe') ? 'cafe' : 'room' },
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
    firstRunAt: at(ages[0] + 4, 21, 0),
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
