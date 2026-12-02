import { RESUME_ACCENTS, type CompanyInsight, type Experience, type Profile } from '@cc/core';

/**
 * 개발자 시연 페르소나 (VITE_CC_PERSONA=dev, 로컬 시연 전용. 일반 빌드에는 들어가지 않는다).
 * 컴퓨터공학과 4학년 신입 백엔드 지원자. 밤에 앱을 쓰고 면접 전날 30분 연습을 한다.
 * 이력, 답변, 공고, 회사 조사 내용은 시연을 위해 지어낸 것이다.
 */

export const PERSONA_NAME = '이도윤';
export const HAMSTER_NAME = '콩떡';

export const CARD = {
  capstone: 'd-card-capstone',
  office: 'd-card-office',
  intern: 'd-card-intern',
  hackathon: 'd-card-hackathon',
  study: 'd-card-study',
  os: 'd-card-os',
} as const;

export function personaCards(createdAt: (age: number) => string): Experience[] {
  return [
    {
      id: CARD.capstone,
      title: '캡스톤 스터디룸 예약 서비스 조회 속도 개선',
      org: '캡스톤디자인 4인 팀',
      period: '2025.03 - 2025.06',
      situation: '학교 스터디룸 예약 서비스를 넷이 만들었어요. 시험 기간처럼 몰리는 시간에 예약 목록 조회가 2.4초씩 걸렸어요.',
      action: '슬로우 쿼리 로그를 뽑아 보니 예약 목록을 부를 때 방마다 쿼리가 따로 나가고 있었어요. 조회를 fetch join 한 번으로 바꾸고 방과 날짜에 복합 인덱스를 걸었어요. 팀원 넷 중 백엔드 둘이었고 저는 예약 기능을 맡았어요.',
      result: '예약 목록 조회 p95가 2.4초에서 0.3초로 줄었고, 한 학기 동안 학생 600명이 썼어요.',
      skills: ['Spring Boot', 'JPA', 'MySQL', 'k6'],
      traits: ['데이터로 판단하기', '끈기'],
      role: '예약 기능 백엔드',
      origin: 'discovery',
      createdAt: createdAt(26),
    },
    {
      id: CARD.office,
      title: '학과 사무실 근로 출결 정리 자동화',
      org: '컴퓨터공학과 사무실 (근로 장학생)',
      period: '2024.03 - 2024.12',
      situation: '매주 교수님 여섯 분의 출결 엑셀을 손으로 합치느라 금요일 오후가 다 갔어요.',
      action: '파이썬 스크립트로 파일을 합치고, 빠진 학번과 겹친 학번을 따로 표시하게 만들었어요.',
      result: '매주 3시간 걸리던 일이 10분으로 줄었어요.',
      skills: ['Python', 'pandas'],
      traits: ['문제 해결', '꼼꼼함'],
      role: '근로 장학생',
      origin: 'discovery',
      createdAt: createdAt(26),
    },
    {
      id: CARD.intern,
      title: '물류 스타트업 백엔드 인턴',
      org: '물류 스타트업 (체험형 인턴)',
      period: '2025.07 - 2025.12',
      situation: '매일 새벽 정산 배치가 오래 걸려서 아침 출근 전에 끝나지 않는 날이 있었어요.',
      action: '배치를 단계별로 시간을 재 보고, 한 건씩 넣던 저장을 묶어서 넣도록 바꿨어요.',
      result: '배치 시간이 절반쯤 줄었어요. 정확한 수치는 다시 확인해야 해요.',
      skills: ['Spring Batch', 'PostgreSQL', 'Docker'],
      traits: ['끈기', '꾸준함'],
      role: '정산 배치 개선',
      origin: 'resume',
      createdAt: createdAt(25),
    },
    {
      id: CARD.hackathon,
      title: '교내 해커톤 선착순 쿠폰 발급 서버',
      org: '교내 해커톤 3인 팀',
      period: '2025.09',
      situation: '시연 때 선착순 쿠폰 100장이 준비한 것보다 7장 더 나갔어요.',
      action: '재고를 읽고 줄이는 사이에 다른 요청이 끼어드는 걸 찾아서, Redis 한 번의 명령으로 줄이도록 바꿨어요. 저는 서버를 맡았어요.',
      result: '동시 요청 1,000개 테스트에서 초과 발급이 0건이 됐어요.',
      skills: ['Redis', 'Node.js', 'k6'],
      traits: ['창의'],
      role: '서버',
      origin: 'manual',
      createdAt: createdAt(24),
    },
    {
      id: CARD.study,
      title: '개발 동아리 백엔드 스터디장',
      org: '교내 개발 동아리',
      period: '2024.03 - 2024.12',
      situation: '스터디원이 중간에 자꾸 빠졌어요.',
      action: '매주 작은 API 하나씩 만들어 서로 코드 리뷰하는 방식으로 바꿨어요.',
      result: '분위기가 많이 좋아졌어요.',
      skills: ['코드 리뷰', 'Git'],
      traits: ['협업', '주도성'],
      role: '스터디장',
      origin: 'discovery',
      createdAt: createdAt(24),
    },
    {
      id: CARD.os,
      title: '운영체제 수업 멀티스레드 웹 서버 과제',
      org: '운영체제 수업 개인 과제',
      period: '2025.04 - 2025.06',
      situation: '한 번에 한 요청만 받는 웹 서버를 여러 요청을 받게 바꾸는 과제였어요.',
      action: 'C로 스레드 풀을 만들고 동시 접속 부하 테스트를 했어요.',
      result: '',
      skills: ['C', '멀티스레드'],
      traits: ['데이터로 판단하기'],
      origin: 'letter',
      createdAt: createdAt(20),
    },
  ];
}

export function personaProfile(cards: Experience[], at: (age: number) => string): Profile {
  return {
    name: PERSONA_NAME,
    careerStage: 'new-grad',
    situation: 'interview',
    desiredRoles: ['백엔드 개발', '서버 개발'],
    strengths: ['느린 곳을 숫자로 찾아요', '작게 고쳐 보고 다시 재요', '끝까지 붙잡아요'],
    workStyle: ['재 보고 정해요', '코드 리뷰를 먼저 청해요'],
    motivation: '사람들이 매일 쓰는 서비스가 몰리는 순간에도 버티게 만드는 백엔드 개발자가 되고 싶어요.',
    experiences: cards,
    skills: ['Java', 'Spring Boot', 'JPA', 'MySQL', 'Redis', 'Docker', 'k6'],
    resumeText: '',
    portfolioText: '',
    certifications: [
      { name: '정보처리기사', date: '2025-09' },
      { name: 'SQLD', date: '2025-06' },
      { name: 'TOEIC 820점', date: '2025-05' },
    ],
    resumeDraft: [
      ...[CARD.capstone, CARD.intern, CARD.hackathon, CARD.office, CARD.study].map((id) => ({ id: `experience-${id}`, kind: 'experience' as const, sourceId: id, addedAt: at(22) })),
      ...['정보처리기사', 'SQLD', 'TOEIC 820점'].map((name) => ({ id: `cert-${name}`, kind: 'cert' as const, sourceId: name, addedAt: at(22) })),
    ],
    resumeInfo: {
      template: 'standard',
      accent: RESUME_ACCENTS[0],
      headline: '백엔드 개발 신입 지원',
      intro: '느린 곳을 숫자로 찾아 고치는 백엔드 개발자예요. 캡스톤 예약 서비스의 조회 시간을 2.4초에서 0.3초로 줄였어요.',
      phone: '010-0000-0000',
      email: 'doyun.demo@example.com',
      link: 'https://github.com/doyun-demo',
      address: '서울',
      birth: '2001',
      education: [{ id: 'd-edu-1', school: '서울한빛대학교', major: '컴퓨터공학과', period: '2020.03 - 2027.02 (졸업 예정)', note: '학점 3.7 / 4.5' }],
      sections: (['intro', 'experience', 'education', 'skills', 'certs', 'strengths'] as const).map((key) => ({ key, on: true, wide: key === 'intro' || key === 'experience' })),
      leadNumbers: true,
      drafted: at(22),
    },
    pastLetters: [
      {
        id: 'd-letter-1',
        company: '라인플러스',
        question: '지원 동기와 입사 후 이루고 싶은 목표를 적어 주세요.',
        text: '저는 수강신청 날마다 멈추는 학교 사이트를 보며 서버가 몰리는 순간을 버티는 일에 관심이 생겼습니다. 운영체제 수업에서 스레드 풀로 웹 서버를 만들고 동시 접속을 늘려 가며 재 본 것이 시작이었습니다. 입사 후에는 많은 사람이 동시에 쓰는 기능을 숫자로 재 보고 고치는 개발자가 되고 싶습니다.',
        importedAt: at(20),
      },
    ],
    prepMinutesPerDay: 30,
    updatedAt: at(1),
  };
}

// ───────── 공고와 회사 알아보기 (시연용으로 지어낸 공고) ─────────

export const DAANGN_POSTING = `당근 2026 하반기 신입 백엔드 엔지니어
[하는 일]
- 중고거래, 동네생활 서비스의 서버 개발과 운영
- 트래픽이 몰리는 기능의 성능 개선

[자격요건]
- 2027년 2월 이전 졸업(예정)자
- Java, Kotlin, Go 중 하나로 서버를 만들어 본 분
- 성능 문제를 직접 찾아 고쳐 본 분
- 동료와 코드 리뷰로 함께 일해 본 분

[우대사항]
- 데이터베이스 인덱스와 쿼리 튜닝 경험이 있는 분
- Redis, Kafka 같은 미들웨어를 써 본 분
- 실제 사용자가 쓴 서비스를 운영해 본 분

[채용 절차]
서류 전형, 코딩 테스트, 기술 면접, 문화 면접`;

export const NAVER_POSTING = `네이버 2026 하반기 신입 백엔드 개발
[하는 일]
- 검색, 커머스 서비스의 백엔드 개발

[자격요건]
- 2027년 2월 이전 졸업(예정)자
- 자료구조와 알고리즘, 운영체제, 네트워크 기초가 탄탄한 분

[우대사항]
- 대용량 데이터를 다뤄 본 분
- 오픈소스에 기여해 본 분`;

export const TOSS_POSTING = `토스 Server Developer (신입)
[하는 일]
- 금융 서비스의 서버 개발
- 장애를 줄이고 숫자로 개선을 확인하는 일

[자격요건]
- 서버 개발 경험이 있는 분
- 개선한 결과를 숫자로 설명할 수 있는 분

[우대사항]
- 배치, 정산 시스템을 다뤄 본 분`;

export const KAKAO_POSTING = `카카오 2026 신입 크루 서버 개발
[하는 일]
- 카카오 서비스의 서버 개발

[자격요건]
- 2027년 2월 이전 졸업(예정)자
- 웹 서비스의 동작 원리를 이해하고 있는 분

[우대사항]
- 대규모 트래픽 처리에 관심이 많은 분
- 영어 문서를 읽는 데 어려움이 없는 분`;

const trait = (t: string, description: string) => ({ trait: t, description, evidence: '', verified: false });

export const DAANGN_RESEARCH: CompanyInsight = {
  companySummary: '당근은 동네 이웃끼리 중고거래와 동네생활 이야기를 나누는 서비스를 운영하는 회사예요.',
  recentNews: [],
  talentTraits: [
    trait('주도성', '맡은 문제를 스스로 정의하고 끝까지 푸는 모습을 봐요.'),
    trait('투명한 소통', '내가 한 것과 팀이 한 것을 있는 그대로 말하는 태도를 봐요.'),
    trait('사용자 중심', '실제 이웃이 겪는 불편에서 출발하는 생각을 봐요.'),
  ],
  roleExpectations: ['서버 성능 개선', '동료와 코드 리뷰', '운영 중 문제를 숫자로 확인하기'],
  pastQuestions: [
    { question: '동네 단위로 트래픽이 몰리면 어떻게 대비하겠어요?', source: '사용자 입력', year: null },
    { question: '최근에 읽은 기술 글 중 기억에 남는 것을 말해 주세요.', source: '사용자 입력', year: null },
  ],
  resultTiming: null,
  products: [
    { name: '중고거래', isNew: false, note: '동네 이웃 사이 중고거래', when: null, source: '당근 홈페이지', url: 'https://about.daangn.com' },
    { name: '동네생활', isNew: false, note: '동네 이야기 게시판', when: null, source: '당근 홈페이지', url: 'https://about.daangn.com' },
    { name: '당근알바', isNew: false, note: '동네 단기 일자리', when: null, source: '당근 홈페이지', url: 'https://about.daangn.com' },
  ],
  sources: [{ title: '당근 팀 소개', url: 'https://about.daangn.com' }],
  caveats: '기출 질문은 동아리 선배에게 들은 거예요. 인재상은 공고와 직무에서 짐작한 거예요.',
};

export const NAVER_RESEARCH: CompanyInsight = {
  companySummary: '네이버는 검색, 커머스, 지도, 웹툰 같은 서비스를 운영하는 회사예요.',
  recentNews: [],
  talentTraits: [trait('기본기', 'CS 기초를 실제 문제에 쓰는 힘을 봐요.'), trait('끈기', '어려운 문제를 오래 붙잡는 태도를 봐요.')],
  roleExpectations: ['자료구조와 알고리즘', '대용량 데이터 처리'],
  pastQuestions: [],
  products: [
    { name: '네이버 검색', isNew: false, note: '검색 포털', when: null, source: '네이버', url: 'https://www.navercorp.com' },
    { name: '네이버 쇼핑', isNew: false, note: '커머스', when: null, source: '네이버', url: 'https://www.navercorp.com' },
  ],
  sources: [{ title: '네이버 채용', url: 'https://recruit.navercorp.com' }],
  caveats: '인재상은 공고와 직무에서 짐작한 거예요.',
};

export const TOSS_RESEARCH: CompanyInsight = {
  companySummary: '토스는 송금, 결제, 증권, 은행 같은 금융 서비스를 한 앱에서 운영하는 회사예요.',
  recentNews: [],
  talentTraits: [trait('숫자로 말하기', '개선을 숫자로 확인하고 설명하는 태도를 봐요.'), trait('빠른 실행', '작게 해 보고 바로 고치는 속도를 봐요.'), trait('책임감', '내가 만든 것을 끝까지 운영하는 모습을 봐요.')],
  roleExpectations: ['서버 개발', '장애 대응', '정산과 배치'],
  pastQuestions: [{ question: '본인이 만든 것 중 가장 자랑하고 싶은 코드는 무엇인가요?', source: '사용자 입력', year: null }],
  products: [
    { name: '토스 송금', isNew: false, note: '간편 송금', when: null, source: '토스', url: 'https://toss.im' },
    { name: '토스페이', isNew: false, note: '간편 결제', when: null, source: '토스', url: 'https://toss.im' },
    { name: '토스증권', isNew: false, note: '증권', when: null, source: '토스', url: 'https://toss.im' },
  ],
  sources: [{ title: '토스 채용', url: 'https://toss.im/career' }],
  caveats: '인재상은 공고와 직무에서 짐작한 거예요.',
};

export const KAKAO_RESEARCH: CompanyInsight = {
  companySummary: '카카오는 카카오톡을 중심으로 여러 생활 서비스를 운영하는 회사예요.',
  recentNews: [],
  talentTraits: [trait('주도성', '스스로 일을 찾는 모습을 봐요.'), trait('협업', '동료와 함께 결론을 내는 태도를 봐요.')],
  roleExpectations: ['서버 개발', '대규모 트래픽 이해'],
  pastQuestions: [],
  products: [{ name: '카카오톡', isNew: false, note: '메신저', when: null, source: '카카오', url: 'https://www.kakaocorp.com' }],
  sources: [{ title: '카카오 채용', url: 'https://careers.kakao.com' }],
  caveats: '인재상은 공고와 직무에서 짐작한 거예요.',
};
