import { RESUME_ACCENTS, type CompanyInsight, type Experience, type Profile } from '@cc/core';

/**
 * 시연용 페르소나 (로컬 시연 전용, 일반 빌드에는 들어가지 않는다).
 * 사용자 인터뷰에서 나온 사람: 마케팅 직무 신입 취준생, 밤에만 앱을 쓰고 면접 전날 밤 30분 연습을 좋아한다.
 * 이력, 답변, 회사 조사 내용은 시연을 위해 지어낸 것이다.
 */

export const PERSONA_NAME = '김지원';
/** 햄스터 이름. 앱 저장소에 이름 칸이 아직 없어서 띠에만 보여 준다 */
export const HAMSTER_NAME = '도토리';

export const CARD = {
  academy: 'p-card-academy',
  cafe: 'p-card-cafe',
  intern: 'p-card-intern',
  contest: 'p-card-contest',
  club: 'p-card-club',
  survey: 'p-card-survey',
} as const;

export function personaCards(createdAt: (age: number) => string): Experience[] {
  return [
    {
      id: CARD.academy,
      title: '경영학회 로컬 베이커리 인스타그램 캠페인',
      org: '경영학회 MARK',
      period: '2025.03 - 2025.06',
      situation: '학회 실전 프로젝트로 동네 베이커리 "온기제과"의 인스타그램을 맡았어요. 팔로워가 적고 게시물 반응이 거의 없었어요.',
      action: '영수증 시간대를 보고 주 고객이 근처 직장인이라는 걸 확인했어요. 점심 직전 11시에 "오늘 갓 구운 빵" 릴스를 올리는 일정으로 바꾸고, 팀원 넷 중 콘텐츠 기획과 일정 관리를 맡았어요.',
      result: '6주 만에 팔로워가 1,200명에서 3,400명으로 늘고, 릴스에 걸어 둔 쿠폰이 87번 쓰였어요.',
      skills: ['SNS 콘텐츠 기획', '인스타그램 인사이트', '캔바'],
      traits: ['데이터로 판단하기', '실행력'],
      role: '콘텐츠 기획, 일정 관리',
      origin: 'discovery',
      createdAt: createdAt(26),
    },
    {
      id: CARD.cafe,
      title: '카페 아르바이트 우유 재고 관리 개선',
      org: '동네 개인 카페',
      period: '2024.07 - 2025.02',
      situation: '우유가 자주 남아 유통기한이 지나 버려졌어요. 일주일에 평균 9팩 정도였어요.',
      action: '요일별 판매량을 3주 동안 노트에 적어 보고, 사장님께 요일별 발주표를 만들어 드렸어요.',
      result: '버리는 우유가 일주일에 3팩 정도로 줄었어요.',
      skills: ['엑셀', '재고 관리'],
      traits: ['문제 해결', '꼼꼼함'],
      role: '아르바이트, 발주표 정리',
      origin: 'discovery',
      createdAt: createdAt(26),
    },
    {
      id: CARD.intern,
      title: '뷰티 스타트업 SNS 운영 인턴',
      org: '스킨케어 스타트업 (체험형 인턴)',
      period: '2025.07 - 2025.12',
      situation: '팔로워 8천 명 계정을 맡았는데, 제품 사진 위주라 저장 수가 낮았어요.',
      action: '피부 고민별 "한 줄 루틴" 카드뉴스 시리즈를 제안하고 매주 2개씩 만들었어요. 댓글 질문을 모아 다음 콘텐츠 주제로 썼어요.',
      result: '카드뉴스 저장 수가 예전 게시물보다 2배쯤 늘었어요. 정확한 수치는 다시 확인해야 해요.',
      skills: ['카드뉴스', '메타 인사이트', '댓글 분석'],
      traits: ['고객 이해', '꾸준함'],
      role: 'SNS 콘텐츠 제작',
      origin: 'resume',
      createdAt: createdAt(25),
    },
    {
      id: CARD.contest,
      title: '대학생 광고 공모전 본선 진출',
      org: '대학생 광고 공모전',
      period: '2025.09 - 2025.10',
      situation: '친구 셋과 친환경 세제 브랜드 과제를 골랐어요.',
      action: '리필 매장을 "빈 병 챌린지"로 알리는 숏폼 캠페인을 기획했어요. 저는 소비자 인터뷰 12명을 맡았어요.',
      result: '본선까지 갔어요.',
      skills: ['소비자 인터뷰', '숏폼 기획'],
      traits: ['창의'],
      role: '소비자 인터뷰',
      origin: 'manual',
      createdAt: createdAt(24),
    },
    {
      id: CARD.club,
      title: '밴드 동아리 회장',
      org: '교내 밴드 동아리 소리모아',
      period: '2024.03 - 2024.12',
      situation: '선배들이 졸업하면서 부원이 9명까지 줄었어요.',
      action: '공연 영상을 짧게 잘라 신입 모집 홍보에 쓰고, 처음 악기를 잡는 사람도 들어올 수 있게 입문반을 만들었어요.',
      result: '분위기가 많이 좋아졌어요.',
      skills: ['행사 운영', '숏폼 편집'],
      traits: ['협업', '주도성'],
      role: '회장',
      origin: 'discovery',
      createdAt: createdAt(24),
    },
    {
      id: CARD.survey,
      title: '소비자행동론 편의점 디저트 설문 조사',
      org: '소비자행동론 수업 팀 과제',
      period: '2025.04 - 2025.06',
      situation: '편의점 디저트를 고르는 기준을 알아보는 팀 과제였어요.',
      action: '설문 문항을 만들고 응답 214개를 엑셀 피벗으로 정리했어요.',
      result: '',
      skills: ['설문 설계', '엑셀 피벗'],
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
    desiredRoles: ['브랜드 마케팅', '콘텐츠 마케팅'],
    strengths: ['고객 반응을 숫자로 확인해요', '작게 바로 해 봐요', '끝까지 꾸준히 해요'],
    workStyle: ['데이터를 보고 정해요', '팀 일정을 먼저 챙겨요'],
    motivation: '고객이 왜 사는지를 데이터로 찾아서, 오래 사랑받는 식품 브랜드를 키우는 마케터가 되고 싶어요.',
    experiences: cards,
    skills: ['인스타그램 인사이트', '구글 애널리틱스', '엑셀 피벗', '캔바', '기초 SQL'],
    resumeText: '',
    portfolioText: '',
    certifications: [
      { name: 'GAIQ (구글 애널리틱스 자격)', date: '2025-08' },
      { name: '컴퓨터활용능력 1급', date: '2024-12' },
      { name: 'TOEIC 865점', date: '2025-05' },
    ],
    resumeDraft: [
      ...[CARD.academy, CARD.cafe, CARD.intern, CARD.contest, CARD.club].map((id) => ({ id: `experience-${id}`, kind: 'experience' as const, sourceId: id, addedAt: at(22) })),
      ...['GAIQ (구글 애널리틱스 자격)', '컴퓨터활용능력 1급', 'TOEIC 865점'].map((name) => ({ id: `cert-${name}`, kind: 'cert' as const, sourceId: name, addedAt: at(22) })),
    ],
    resumeInfo: {
      template: 'standard',
      accent: RESUME_ACCENTS[0],
      headline: '브랜드 마케팅 신입 지원',
      intro: '고객 반응을 숫자로 확인하며 작게 바로 해 보는 마케터예요. 동네 베이커리 인스타그램 팔로워를 6주 만에 1,200명에서 3,400명으로 키웠어요.',
      phone: '010-0000-0000',
      email: 'jiwon.demo@example.com',
      link: '',
      address: '서울',
      birth: '2002',
      education: [{ id: 'p-edu-1', school: '서울한빛대학교', major: '경영학과', period: '2021.03 - 2027.02 (졸업 예정)', note: '학점 3.8 / 4.5' }],
      sections: (['intro', 'experience', 'education', 'skills', 'certs', 'strengths'] as const).map((key) => ({ key, on: true, wide: key === 'intro' || key === 'experience' })),
      leadNumbers: true,
      drafted: at(22),
    },
    pastLetters: [
      {
        id: 'p-letter-1',
        company: '롯데칠성음료',
        question: '지원 동기와 입사 후 이루고 싶은 목표를 적어 주세요.',
        text: '저는 편의점 음료 진열대 앞에서 사람들이 무엇을 보고 고르는지 궁금해 마케팅을 공부하게 되었습니다. 소비자행동론 수업에서 편의점 디저트 구매 기준을 설문했을 때, 응답 214개 중 절반 가까이가 "새로 나와서" 골랐다고 답한 것이 기억에 남습니다. 입사 후에는 신제품이 진열대에서 눈에 띄는 순간을 숫자로 확인하고, 그 경험을 다음 제품에 바로 쓰는 마케터가 되고 싶습니다.',
        importedAt: at(20),
      },
    ],
    prepMinutesPerDay: 30,
    updatedAt: at(1),
  };
}

// ───────── 공고와 회사 알아보기 ─────────

export const CJ_POSTING = `CJ제일제당 2026 하반기 신입사원 채용
[모집 직무] 마케팅 (브랜드 매니저) 신입

[주요 업무]
- 식품 브랜드의 시장과 소비자 조사, 브랜드 전략 수립
- 신제품 컨셉 기획과 출시 커뮤니케이션 운영
- 판매 데이터와 소비자 반응을 분석해 마케팅 활동 개선

[자격요건]
- 2027년 2월 이전 졸업(예정)자
- 소비자 데이터를 바탕으로 문제를 찾고 해결해 본 경험이 있는 분
- 여러 부서와 협업해 일을 끝까지 이끌어 본 분

[우대사항]
- 식품, 유통 산업에 관심이 많은 분
- 디지털 마케팅, SNS 콘텐츠 운영 경험이 있는 분
- 영어로 소통할 수 있는 분

[채용 절차]
서류 전형, 인적성 검사, 면접 전형(두 번)`;

export const LG_POSTING = `LG생활건강 2026 하반기 신입사원 채용
[모집 직무] 마케팅 (화장품 브랜드) 신입

[주요 업무]
- 화장품 브랜드의 시장 분석과 브랜드 전략 수립
- 온라인 채널 프로모션 기획과 성과 분석

[자격요건]
- 2027년 2월 이전 졸업(예정)자
- 고객 관점에서 문제를 정의하고 해결해 본 분

[우대사항]
- 화장품, 뷰티 산업 SNS 운영 경험이 있는 분
- 데이터 분석 도구를 다룰 수 있는 분`;

export const MUSINSA_POSTING = `무신사 브랜드 마케터 (신입)
[하는 일]
- 무신사 스탠다드 브랜드 캠페인 기획과 운영
- 콘텐츠 반응 데이터로 다음 캠페인 개선

[자격요건]
- 패션과 브랜드 콘텐츠에 관심이 많은 분
- 콘텐츠 성과를 숫자로 설명할 수 있는 분

[우대사항]
- SNS 계정 운영 경험이 있는 분`;

export const OTTOGI_POSTING = `오뚜기 2026 하반기 신입사원 채용
[모집 직무] 마케팅 신입

[주요 업무]
- 라면, 소스 제품군 브랜드 관리와 프로모션 기획
- 시장 조사와 소비자 트렌드 분석

[자격요건]
- 2027년 2월 이전 졸업(예정)자
- 식품 산업에 관심과 열정이 있는 분

[우대사항]
- 데이터 분석 역량을 갖춘 분
- 영어 가능자`;

const trait = (t: string, description: string, verified: boolean, evidence = verified ? '회사 채용 사이트의 핵심 가치' : '일반적 직무 요구 기반 추정') => ({ trait: t, description, evidence, verified });

export const CJ_RESEARCH: CompanyInsight = {
  companySummary: 'CJ제일제당은 비비고, 햇반, 백설 같은 식품 브랜드와 바이오 사업을 함께 하는 국내 대표 식품 기업이에요. 비비고 만두를 앞세워 해외 매출을 키우고 있어요.',
  recentNews: [],
  talentTraits: [
    trait('정직', '약속을 지키고 숫자를 있는 그대로 말하는 태도를 봐요.', true),
    trait('열정', '맡은 일을 끝까지 해내는 힘을 봐요.', true),
    trait('창의', '익숙한 브랜드에서도 새 방법을 찾는 시도를 봐요.', true),
    trait('존중', '여러 부서와 의견을 맞춰 가는 모습을 봐요.', true),
  ],
  roleExpectations: ['소비자 조사와 데이터 해석', '브랜드 컨셉 기획', '여러 부서와 협업', '실행 뒤 숫자로 돌아보기'],
  pastQuestions: [
    { question: '최근 인상 깊었던 식품 광고와 이유를 말해 주세요.', source: '사용자 입력', year: null },
    { question: '비비고를 해외에 더 알리려면 무엇을 하겠어요?', source: '사용자 입력', year: null },
  ],
  resultTiming: null,
  products: [
    { name: '비비고', isNew: false, note: '만두와 한식 간편식', when: null, source: 'CJ제일제당 홈페이지', url: 'https://www.cj.co.kr' },
    { name: '햇반', isNew: false, note: '즉석밥', when: null, source: 'CJ제일제당 홈페이지', url: 'https://www.cj.co.kr' },
    { name: '백설', isNew: false, note: '양념과 식용유', when: null, source: 'CJ제일제당 홈페이지', url: 'https://www.cj.co.kr' },
    { name: '스팸', isNew: false, note: '통조림 햄', when: null, source: 'CJ제일제당 홈페이지', url: 'https://www.cj.co.kr' },
  ],
  sources: [
    { title: 'CJ 채용 사이트', url: 'https://recruit.cj.net' },
    { title: 'CJ제일제당 홈페이지', url: 'https://www.cj.co.kr' },
  ],
  caveats: '기출 질문은 학회 선배에게 들은 것을 적어 둔 거예요. 면접 방식은 해마다 달라질 수 있어요.',
};

export const LG_RESEARCH: CompanyInsight = {
  companySummary: 'LG생활건강은 후, 숨37 같은 화장품과 엘라스틴, 페리오 같은 생활용품, 음료 사업을 함께 하는 회사예요.',
  recentNews: [],
  talentTraits: [
    trait('고객 가치', '고객이 실제로 얻는 것에서 출발하는 생각을 봐요.', true, 'LG Way의 "고객을 위한 가치창조"'),
    trait('인간 존중', '함께 일하는 사람을 존중하는 태도를 봐요.', true, 'LG Way의 "인간존중의 경영"'),
    trait('도전', '익숙하지 않은 채널에도 먼저 해 보는 태도를 봐요.', false),
  ],
  roleExpectations: ['브랜드 전략 이해', '온라인 프로모션 기획', '성과 데이터 분석'],
  pastQuestions: [],
  products: [
    { name: '후', isNew: false, note: '한방 화장품', when: null, source: 'LG생활건강 홈페이지', url: 'https://www.lghnh.com' },
    { name: '숨37', isNew: false, note: '발효 화장품', when: null, source: 'LG생활건강 홈페이지', url: 'https://www.lghnh.com' },
    { name: '엘라스틴', isNew: false, note: '샴푸', when: null, source: 'LG생활건강 홈페이지', url: 'https://www.lghnh.com' },
  ],
  sources: [{ title: 'LG생활건강 홈페이지', url: 'https://www.lghnh.com' }],
  caveats: '인재상 중 "도전"은 직무에서 흔히 보는 모습으로 짐작한 거예요.',
};

export const MUSINSA_RESEARCH: CompanyInsight = {
  companySummary: '무신사는 패션 플랫폼 무신사와 29CM, 자체 브랜드 무신사 스탠다드를 운영하는 회사예요.',
  recentNews: [],
  talentTraits: [
    trait('고객 이해', '패션 고객이 무엇에 반응하는지 아는 감각을 봐요.', false),
    trait('빠른 실행', '작게 해 보고 숫자로 고치는 속도를 봐요.', false),
    trait('브랜드 감각', '브랜드 톤을 지키는 콘텐츠를 봐요.', false),
  ],
  roleExpectations: ['캠페인 기획', '콘텐츠 성과 분석', '패션 트렌드 이해'],
  pastQuestions: [{ question: '무신사 스탠다드의 고객은 누구라고 생각하세요?', source: '사용자 입력', year: null }],
  products: [
    { name: '무신사 스토어', isNew: false, note: '패션 쇼핑 플랫폼', when: null, source: '무신사 홈페이지', url: 'https://www.musinsa.com' },
    { name: '29CM', isNew: false, note: '감도 높은 편집숍', when: null, source: '29CM', url: 'https://www.29cm.co.kr' },
    { name: '무신사 스탠다드', isNew: false, note: '자체 기본 의류 브랜드', when: null, source: '무신사 홈페이지', url: 'https://www.musinsa.com' },
  ],
  sources: [{ title: '무신사 채용 페이지', url: 'https://corp.musinsa.com' }],
  caveats: '인재상은 공고와 직무에서 짐작한 거예요.',
};

export const OTTOGI_RESEARCH: CompanyInsight = {
  companySummary: '오뚜기는 진라면, 오뚜기 카레, 3분 요리, 케챂과 마요네즈로 알려진 식품 회사예요.',
  recentNews: [],
  talentTraits: [
    trait('정직', '기본을 지키는 태도를 봐요.', false),
    trait('고객 중심', '오래 쓰는 고객의 습관을 이해하는 힘을 봐요.', false),
    trait('열정', '식품 산업에 대한 관심을 봐요.', false),
  ],
  roleExpectations: ['브랜드 관리', '프로모션 기획', '시장과 트렌드 조사'],
  pastQuestions: [],
  products: [
    { name: '진라면', isNew: false, note: '대표 라면', when: null, source: '오뚜기 홈페이지', url: 'https://www.ottogi.co.kr' },
    { name: '오뚜기 카레', isNew: false, note: '카레 분말과 레토르트', when: null, source: '오뚜기 홈페이지', url: 'https://www.ottogi.co.kr' },
    { name: '3분 요리', isNew: false, note: '데워 먹는 간편식', when: null, source: '오뚜기 홈페이지', url: 'https://www.ottogi.co.kr' },
  ],
  sources: [{ title: '오뚜기 홈페이지', url: 'https://www.ottogi.co.kr' }],
  caveats: '인재상은 공고와 직무에서 짐작한 거예요.',
};
