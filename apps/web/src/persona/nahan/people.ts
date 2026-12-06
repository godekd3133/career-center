import { RESUME_ACCENTS, type CompanyInsight, type Experience, type Profile } from '@cc/core';

/**
 * 영업관리 지원자 나한이 시연 페르소나 (VITE_CC_PERSONA=nahan, 로컬 시연 전용. 일반 빌드에는 들어가지 않는다).
 * 경력, 숫자, 자격, 공고는 사용자의 "나한이 취준 아카이브"와 마스터 포트폴리오에 있는 그대로 옮겼다.
 * 연락처는 시연용으로 바꿨고, 연습 기록(nahan/script.ts)은 시연을 위해 지어낸 것이다.
 * 아카이브의 "쓰지 말 것": 정산, 세금계산서, 계약 업무 / GA 자격을 역량 근거로 / 예전 표기 22,000건, 176%, 81.2% / 동료 이름, 내부 링크
 */

export const PERSONA_NAME = '나한이';
export const HAMSTER_NAME = '보리';

export const CARD = {
  upsell: 'n-card-upsell',
  churn: 'n-card-churn',
  lead: 'n-card-lead',
  sop: 'n-card-sop',
  auto: 'n-card-auto',
  rank: 'n-card-rank',
  mega: 'n-card-mega',
  contest: 'n-card-contest',
} as const;

const PAYHERE = '페이히어';
const COUPANG = '쿠팡(쿠팡이츠)';
const MEGA = '메가스터디교육';

export function personaCards(createdAt: (age: number) => string): Experience[] {
  return [
    {
      id: CARD.upsell,
      title: '업종별 패키지 제안으로 업셀링 성공률 12%에서 82.3%로',
      org: PAYHERE,
      period: '2024.06 - 2024.09',
      role: 'Sales 인턴, 가맹점 관리',
      scope: '대형 가맹점 약 100곳 관리',
      situation: '모든 가맹점에 같은 기능 설명을 했고 업셀링 제안 성공률이 12% 정도에 머물렀어요.',
      criteria: '거절 이유를 다시 들어 보니 비용보다 납부 방식, 기존 기기 소유권 이전, "굳이 필요 없다"는 인식이 컸어요.',
      action: '업셀링을 전담해 가게의 업종과 운영 방식부터 묻고, 도소매, 팝업, 카페, 음식점마다 하드웨어와 소프트웨어를 패키지로 묶어 제안했어요.',
      collab: '유관 부서와 첫 1개월 무료체험을 붙였고, 가맹점 의견을 듣고 일시납을 분할납으로 바꿨어요.',
      result: '3개월 동안 약 100건을 제안해 성공률이 82.3%가 됐고 80건 넘게 성사됐어요.',
      metric: { label: '업셀링 제안 성공률', before: '약 12%', after: '82.3%' },
      skills: ['POS 솔루션 제안', '고객 세분화'],
      traits: ['제안', '협상', '고객 이해'],
      origin: 'resume',
      createdAt: createdAt(24),
    },
    {
      id: CARD.churn,
      title: '매출이 꺾이기 전에 먼저 연락하는 이탈 기준 2개',
      org: PAYHERE,
      period: '2024.06 - 2024.09',
      role: 'Sales 인턴, 가맹점 관리',
      scope: '대형 가맹점 약 100곳 관리',
      situation: '대형 가맹점 약 100곳을 혼자 맡았는데 누구부터 챙길지 기준이 없었어요.',
      criteria: '3일 이상 결제가 없거나, 전주 같은 요일보다 매출이 30% 이상 줄면 위험 신호로 봤어요. 요일마다 매출이 달라서 전주 같은 요일과 견줬어요.',
      action: '연락 전에 휴무 정보부터 찾고, 확인이 안 되면 전화해 임시 휴무인지, 단말기 문제인지, 타사 제품으로 바꿨는지 물었어요.',
      collab: '',
      result: '타사 제품과 함께 쓰던 매장의 이탈을 막았고, 이미 떠난 족발집은 계속 연락해 재계약까지 이어 갔어요.',
      metric: { label: '이탈 신호', before: '', after: '3일 미결제, 매출 -30%' },
      skills: ['결제 데이터 분석', 'Excel'],
      traits: ['분석', '우선순위', '위험 관리'],
      origin: 'resume',
      createdAt: createdAt(24),
    },
    {
      id: CARD.lead,
      title: '협력사 영업건을 입점까지 끌고 가는 흐름',
      org: COUPANG,
      period: '2026.05 - 재직 중',
      role: 'Agency Operation (계약직)',
      scope: '에이전시 15곳 담당',
      situation: '협력사가 가져온 리드가 검수, 등록, 온보딩을 거치는 동안 반려되거나 오래 멈추는 건이 생겼어요.',
      criteria: '1차 검수에서 입점 적합 기준으로 평가하고, 타겟 타입별로 에이전시 지급 금액을 정했어요.',
      action: '영업건을 등록하고 2차 검수 뒤 온보딩으로 넘겼어요. 장기 미라이브와 반려 건은 협력사가 할 일과 내부에서 할 일을 나눠 안내했어요.',
      collab: '에이전시 15곳과 매일 문의, 반려 사유, 보완 사항을 주고받았어요.',
      result: '멈춘 건도 이유를 확인해 입점까지 잇는 담당자가 됐어요.',
      skills: ['리드 검수', '온보딩', '파트너 관리'],
      traits: ['파트너 관리', '실행력'],
      origin: 'resume',
      createdAt: createdAt(23),
    },
    {
      id: CARD.sop,
      title: '매주 바뀌는 기준을 SOP 5시트로 붙잡았어요',
      org: COUPANG,
      period: '2026.05 - 재직 중',
      role: 'Agency Operation (계약직)',
      scope: '에이전시 15곳 담당',
      situation: '프로모션, 검수 기준, 타겟 리드가 거의 매주 바뀌었고 조회와 반려 응대에는 정해진 SOP가 없었어요.',
      criteria: '문의 유형마다 조회 순서, 판단 기준, 예외 사항, 후속 조치를 적었어요.',
      action: '리스팅 문의, 조회 문의, 반려 문의, 월간 공지, 에이전시 미팅록을 엑셀 파일 하나에 탭 5개로 정리하고, 기준이 바뀔 때마다 고쳐 썼어요.',
      collab: '',
      result: '같은 유형의 문의가 다시 오면 기준을 바로 찾아 누가 받아도 같은 답을 줄 수 있었어요.',
      metric: { label: 'SOP', before: '', after: '5시트' },
      skills: ['Excel', '문서화'],
      traits: ['변화 적응', '표준화'],
      origin: 'resume',
      createdAt: createdAt(23),
    },
    {
      id: CARD.auto,
      title: '주소 23,492건을 일괄 변환해 팀과 나눴어요',
      org: COUPANG,
      period: '2026.05 - 재직 중',
      role: 'Agency Operation (계약직)',
      scope: '에이전시 15곳 담당',
      situation: '리드를 검수하기 전에 주소를 지도 검색용으로 하나씩 고치는 일이 반복됐어요.',
      criteria: '영업 가능 여부를 판단하는 검수는 사람이 그대로 하고, 주소 정리만 자동으로 바꾸기로 했어요.',
      action: 'Excel VBA로 "창신1동 → 창신동"처럼 주소를 한꺼번에 바꾸는 시트와, 사업자등록번호의 하이픈과 공백을 지우는 시트를 만들었어요.',
      collab: '바꾼 주소를 팀 공용 데이터로 올리고 시트 두 개를 팀이 같이 쓰게 했어요.',
      result: '리드 주소 23,492건을 일괄 변환했고, 그 뒤 팀 전체 생산성이 1.46% 올랐어요.',
      metric: { label: '일괄 변환한 주소', before: '', after: '23,492건' },
      skills: ['Excel VBA', '데이터 정제'],
      traits: ['자동화', '공유'],
      origin: 'resume',
      createdAt: createdAt(22),
    },
    {
      id: CARD.rank,
      title: '혼자 맡은 첫 풀근무월에 팀 1위',
      org: COUPANG,
      period: '2026.05 - 재직 중',
      role: 'Agency Operation (계약직)',
      scope: '',
      situation: '7월 중순부터 혼자 업무를 맡았어요.',
      criteria: '',
      action: '조회와 리젝을 하루 최대 518건 처리했고, 같은 날 장기 미라이브 122건과 소싱 32건도 맡았어요.',
      collab: '',
      result: '7월 팀 2위, 8월에는 일평균 305.8건으로 팀 1위였어요. 숙련 인력 2명보다 21.7%, 31.8% 많았어요.',
      metric: { label: '8월 일평균 처리', before: '', after: '305.8건' },
      skills: [],
      traits: ['실행력', '빠른 습득'],
      origin: 'resume',
      createdAt: createdAt(22),
    },
    {
      id: CARD.mega,
      title: '상담 스크립트로 신규 원장 입문교육 30% 단축',
      org: MEGA,
      period: '2025.08 - 2025.11',
      role: '가맹영업관리 인턴',
      scope: '하이엠수학, 엠베스트SE 가맹점',
      situation: '신규 원장마다 학습 프로그램 이해도와 상담 경험이 달라 학생, 학부모 상담에 바로 쓸 본사 기준 자료가 필요했어요.',
      criteria: '상담 흐름, 자주 나오는 질문, 안내 사항을 유형별로 나눴어요.',
      action: '하이엠수학 상담 스크립트를 만들고, 원장과 지사장 입문교육 자료를 상담 자료와 이어지게 정리해 교육 진행을 도왔어요. 가맹점 홍보물도 기획했어요.',
      collab: '',
      result: '신규 원장 입문교육 소요시간을 30% 줄였어요.',
      metric: { label: '입문교육 소요시간', before: '', after: '30% 단축' },
      skills: ['교육자료', '판촉자료'],
      traits: ['영업교육', '운영지원'],
      origin: 'resume',
      createdAt: createdAt(21),
    },
    {
      id: CARD.contest,
      title: '강소기업 분석 콘테스트 우수상',
      org: '숭실대학교',
      period: '2023.08',
      role: '팀원',
      scope: '',
      situation: '강소기업 한 곳을 골라 사업과 성장 전략을 분석하는 교내 콘테스트였어요.',
      criteria: '',
      action: '같은 달 DB인재개발원 대학생 경영캠프에서도 문제 인식과 발표 평가 1위를 했어요.',
      collab: '',
      result: '',
      skills: ['기업 분석', '발표'],
      traits: ['문제 정리'],
      origin: 'manual',
      createdAt: createdAt(20),
    },
  ];
}

export function personaProfile(cards: Experience[], at: (age: number) => string): Profile {
  return {
    name: PERSONA_NAME,
    careerStage: 'new-grad',
    situation: 'interview',
    desiredRoles: ['영업관리', 'B2B 영업', '제휴영업'],
    strengths: ['파트너를 숫자 기준으로 챙겨요', '멈춘 건을 끝까지 끌고 가요', '혼자 쓰던 기준을 팀과 나눠요'],
    workStyle: ['기준부터 정하고 움직여요', '시작 전에 우선순위를 정해요'],
    motivation: '가맹점과 협력사를 숫자와 기준으로 관리해 매출과 운영을 함께 챙기는 영업관리자가 되고 싶어요.',
    experiences: cards,
    skills: ['Excel', 'Excel VBA', 'POS 솔루션 제안', '리드 검수', '파트너 관리'],
    resumeText: '',
    portfolioText: '',
    certifications: [
      { name: '유통관리사 2급', date: '2025-12' },
      { name: 'OPIc IH', date: '2025-12' },
      { name: '컴퓨터활용능력 1급', date: '2025-02' },
      { name: 'Google Analytics', date: '2025-03' },
      { name: 'ADsP', date: '2024-11' },
      { name: '한국사능력검정 3급', date: '2022-08' },
    ],
    resumeDraft: [
      ...[CARD.upsell, CARD.churn, CARD.lead, CARD.sop, CARD.auto, CARD.mega].map((id) => ({ id: `experience-${id}`, kind: 'experience' as const, sourceId: id, addedAt: at(21) })),
      ...['유통관리사 2급', 'OPIc IH', '컴퓨터활용능력 1급', 'ADsP'].map((name) => ({ id: `cert-${name}`, kind: 'cert' as const, sourceId: name, addedAt: at(21) })),
    ],
    resumeInfo: {
      template: 'standard',
      accent: RESUME_ACCENTS[0],
      headline: '영업관리 신입 지원',
      intro: '파트너를 숫자와 기준으로 관리해 온 지원자예요. 가맹점 이탈 신호를 먼저 잡고, 협력사 영업건을 입점까지 끌고 가고, 혼자 쓰던 기준을 팀의 기준으로 바꿔 왔어요.',
      phone: '010-0000-0000',
      email: 'nahan.demo@example.com',
      link: '',
      address: '서울',
      birth: '',
      education: [{ id: 'n-edu-1', school: '숭실대학교', major: '경영학부', period: '2025.02 졸업', note: '학점 3.67 / 4.5' }],
      sections: (['intro', 'experience', 'education', 'skills', 'certs', 'strengths'] as const).map((key) => ({ key, on: true, wide: key === 'intro' || key === 'experience' })),
      leadNumbers: true,
      drafted: at(21),
    },
    pastLetters: [
      {
        id: 'n-letter-modetour-2',
        company: '모두투어네트워크',
        question: '직무 역량을 보여 줄 수 있는 경험을 적어 주세요.',
        text: '페이히어에서 대형 가맹점 약 100곳을 맡았을 때, 업셀링 제안 성공률은 12% 정도였습니다. 모든 가맹점에 같은 기능 설명을 했기 때문입니다. 거절 이유를 다시 들어 보니 비용보다 납부 방식과 기존 기기 소유권 이전, "굳이 필요 없다"는 인식이 컸습니다. 저는 업셀링을 전담해 가게의 업종과 운영 방식부터 묻고, 도소매, 팝업, 카페, 음식점마다 하드웨어와 소프트웨어를 묶어 다시 제안했습니다. 유관 부서와 첫 1개월 무료체험을 붙였고, 일시납을 분할납으로 바꿨습니다. 3개월 동안 약 100건을 제안해 성공률을 82.3%까지 올렸습니다.',
        importedAt: at(30),
      },
      {
        id: 'n-letter-modetour-3',
        company: '모두투어네트워크',
        question: '분석력을 발휘한 경험을 적어 주세요.',
        text: '대형 가맹점 약 100곳을 혼자 맡으며 누구부터 챙길지 기준이 필요했습니다. 저는 결제 데이터를 보고 3일 이상 결제가 없거나 전주 같은 요일보다 매출이 30% 이상 줄어든 가맹점을 위험 신호로 정했습니다. 요일마다 매출이 달라 전주 같은 요일과 견줬습니다. 신호가 뜬 곳부터 휴무 정보를 확인하고 전화로 원인을 물었고, 타사 제품과 함께 쓰던 매장의 이탈을 막았습니다.',
        importedAt: at(30),
      },
    ],
    prepMinutesPerDay: 40,
    updatedAt: at(1),
  };
}

// ───────── 공고와 회사 알아보기 (아카이브에 모아 둔 공고 원문 정리) ─────────

export const VENDYS_POSTING = `현대벤디스 B2B 세일즈 매니저 (경력 무관)
[담당업무]
- 식권대장, 복지대장, BPO 등 서비스를 기업 고객에 도입시키는 성약 활동
- 수주를 위한 파이프라인과 CRM 관리, 잠재 고객사 발굴
- 마케팅 등 유관부서와 함께 고객 영업 전략 수립
- 잠재 고객 의견을 모아 서비스 제안 넓히기

[자격요건]
- B2B 세일즈 경험자, 신입 지원 가능
- CRM 데이터 분석 기반 세일즈 경험
- B2B 서비스와 세일즈에 대한 이해나 관심
- 파이프라인 관리로 성약을 이룬 경험
- 원활한 소통

[우대사항]
- 동종업계 경험
- MS Office, Google Workspace, AI 툴 활용

[전형절차]
서류, 1차 실무진 면접, 2차 임원 면접, 최종합격(처우와 입사일 조율). 수습 3개월
근무지: 서울 강남구 봉은사로103길 5`;

export const SEVEN_POSTING = `코리아세븐 2026년 12월 신입사원 채용(채용연계형 인턴) 영업관리
[직무]
- 편의점 점포 영업관리
- 가맹경영주 관리

[지원자격]
- 4년제 대졸 이상
- 2027년 3월 입사 가능
- 인턴 실습 기간 수도권 근무 가능

[전형절차]
서류, L-TAB, 1차 역량면접, 2027년 2월 4주 인턴십, 2차 발표와 인성면접, 건강검진
접수 12/1 ~ 12/14 18:00 (롯데그룹 채용 홈페이지)`;

export const BGFN_POSTING = `BGF네트웍스 CU모바일상품권 기획, 제휴영업 신입사원 수시채용
[담당업무]
- 모바일상품권과 전자식권 사업 운영 전반
- 판매사, 브랜드(프랜차이즈) 등 신규 파트너 발굴과 영업 제휴
- 파트너 제휴 운영과 매출 활성화 관리
- 서비스 개선과 신규 기능 기획
- 매출과 사업 활성화 방안 실행

[자격요건]
- 4년제 대학 졸업 이상
- 모바일상품권, 결제와 핀테크, 플랫폼커머스 등 디지털 서비스에 관심과 이해

[우대사항]
- 데이터 활용, 분석 가능자
- 디지털 결제 서비스 유사 업종 경력자

[전형절차]
서류, 온라인 역량평가, 1차 면접(실무), 2차 면접(임원), 인턴 3개월, 입사. 신입 연봉 3,500만 원
근무지: 서울 강남구 테헤란로 403 (선릉역)`;

export const MODETOUR_POSTING = `모두투어네트워크 신입 공채 영업부문 채널제휴영업
[전형] 채용연계형 인턴
[근무지] 서울 (대리점영업은 서울, 대전, 대구, 부산, 광주 배치 가능)
[마감] 2026-11-08 14:59

[주요업무]
- 제휴처 관리와 신규 채널 발굴: 카드사, 소셜커머스, 온라인몰, 홈쇼핑 등 판매 채널과 관계를 유지하고 새 채널을 찾아 상품을 노출
- 공동 마케팅과 프로모션 기획: 채널 고객의 수요와 유행에 맞춰 상품을 고르고 채널별 노출, 프로모션 진행
- 채널별 실적 분석과 개선: 채널마다 매출, 예약 흐름을 보고 잘되는 곳은 키우고 꺾인 곳은 원인을 찾아 개선

[핵심역량] 협상력, 분석력, 기획력
[인재상] 끝까지 책임지는 실행력

* 공고 상세는 링커리어 원문(linkareer.com/activity/359541)에서 확인했어요. 현장 업무 설명은 모두투어 제휴영업 현직자 답변(코멘토)에서 옮겼어요.`;

export const ELAND_POSTING = `이랜드리테일 2027 상반기 신입사원 (유통 통합직무)
[직무]
- 플로어매니저(영업관리): 지점의 상권과 고객에 맞는 전략을 세우고 실행해 고객 구매를 이끌고 지점 매출을 높임
- 성장 경로: 지점을 책임지는 지점장

[지원자격]
- 리테일 산업에 대한 역량과 열정
- 2027년 1월 입사 및 근무 가능
- 2027년 2월 학사 졸업 예정자 또는 기졸업자

[전형절차]
서류, ESAT(직무역량검사), 면접, RFD(Real Field Day), 최종합격
근무지: 전국 점포 및 서울 본사`;

const trait = (t: string, description: string) => ({ trait: t, description, evidence: '', verified: false });

export const VENDYS_RESEARCH: CompanyInsight = {
  companySummary: '현대벤디스는 기업 식대 복지 솔루션 식권대장과 복지대장을 운영하는 회사로, 현대백화점그룹 계열이에요.',
  recentNews: [],
  talentTraits: [
    trait('데이터 기반 세일즈', 'CRM 데이터를 보고 영업 우선순위를 정하는 모습을 봐요.'),
    trait('끝까지 성약', '파이프라인을 관리해 도입까지 끌고 가는 힘을 봐요.'),
    trait('협업', '마케팅 등 유관부서와 영업 전략을 함께 세우는 태도를 봐요.'),
  ],
  roleExpectations: ['기업 고객 성약', '파이프라인과 CRM 관리', '잠재 고객사 발굴'],
  pastQuestions: [],
  resultTiming: null,
  products: [
    { name: '식권대장', isNew: false, note: '기업 식대 복지 솔루션', when: null, source: '공고', url: 'https://www.vendys.co.kr' },
    { name: '복지대장', isNew: false, note: '기업 복지 포인트 솔루션', when: null, source: '공고', url: 'https://www.vendys.co.kr' },
  ],
  sources: [{ title: '현대벤디스 채용 공고', url: 'https://www.vendys.co.kr' }],
  caveats: '인재상은 공고의 자격요건에서 짐작한 거예요. 기출 질문은 아직 찾지 못했어요.',
};

export const SEVEN_RESEARCH: CompanyInsight = {
  companySummary: '코리아세븐은 편의점 세븐일레븐을 운영하는 롯데그룹 계열 회사예요.',
  recentNews: [],
  talentTraits: [trait('가맹점 상생', '가맹경영주와 함께 점포 매출을 키우는 태도를 봐요.'), trait('현장 실행력', '점포에서 문제를 빨리 찾고 바로 움직이는 모습을 봐요.')],
  roleExpectations: ['점포 영업관리', '가맹경영주 관리'],
  pastQuestions: [],
  products: [{ name: '세븐일레븐', isNew: false, note: '편의점', when: null, source: '공고', url: 'https://www.7-eleven.co.kr' }],
  sources: [{ title: '링커리어 공고', url: 'https://linkareer.com/activity/368170' }],
  caveats: '인재상은 공고와 직무에서 짐작한 거예요.',
};

export const BGFN_RESEARCH: CompanyInsight = {
  companySummary: 'BGF네트웍스는 BGF그룹에서 CU 모바일상품권과 전자식권 사업을 맡은 회사예요.',
  recentNews: [],
  talentTraits: [trait('파트너 발굴', '새 제휴처를 찾고 관계를 이어 가는 힘을 봐요.'), trait('데이터 활용', '매출을 데이터로 보고 활성화 방안을 내는 모습을 봐요.')],
  roleExpectations: ['제휴 파트너 발굴', '제휴 매출 활성화'],
  pastQuestions: [],
  products: [{ name: 'CU 모바일상품권', isNew: false, note: '편의점 모바일상품권', when: null, source: '공고', url: 'https://www.bgfnetworks.com' }],
  sources: [{ title: '인디스워크 공고', url: 'https://inthiswork.com' }],
  caveats: '인재상은 공고와 직무에서 짐작한 거예요.',
};

export const MODETOUR_RESEARCH: CompanyInsight = {
  companySummary: '모두투어네트워크는 패키지 여행 상품을 직접 만들고, 전국 대리점과 카드사, 포인트, 커머스, 홈쇼핑 같은 제휴 채널, 자사몰로 파는 여행사예요.',
  recentNews: [{ title: '2026년 7~9월 현대자동차 블루멤버스 포인트 결제 이벤트를 열었어요', when: '2026-07', url: null }],
  talentTraits: [trait('협상력', '제휴처와 조건을 맞추는 힘을 봐요.'), trait('분석력', '채널별 판매 데이터를 읽는 힘을 봐요.'), trait('기획력', '채널에 맞는 공동 프로모션을 내는 힘을 봐요.'), trait('끝까지 책임지는 실행력', '맡은 일을 끝까지 닫는 태도를 봐요.')],
  roleExpectations: ['제휴처 관리와 신규 채널 발굴', '공동 마케팅과 프로모션 기획', '채널별 실적 분석과 개선'],
  pastQuestions: [],
  businessFacts: [
    { kind: 'performance', text: '2026년 2분기 매출은 422억 원으로 전년보다 6.4% 늘었어요.', when: '2026-08', source: 'MTN', url: null },
    { kind: 'performance', text: '2026년 2분기 영업손익은 -8.6억 원으로 적자로 돌아섰어요.', when: '2026-08', source: 'MTN', url: null },
    { kind: 'issue', text: '전사 프로모션 기간에 예약 유입이 직전 기간의 약 2배로 늘었어요.', when: '2026-08', source: 'MTN', url: null },
    { kind: 'issue', text: '회사는 고부가 상품 확대, 자사몰 강화, B2B 채널 활성화, 판매와 운영 효율화를 해법으로 내놓았어요.', when: '2026-08', source: 'MTN', url: null },
    { kind: 'model', text: '상품은 직접 만들고, 판매는 대리점과 카드사, 포인트, 커머스, 온라인몰, 홈쇼핑 같은 제휴 채널에서 일어나요.', when: null, source: '모두투어 현직자 답변(코멘토)', url: null },
  ],
  products: [{ name: '패키지 여행', isNew: false, note: '대리점, 제휴 채널 판매', when: null, source: '공고', url: 'https://www.modetour.com' }],
  sources: [{ title: '링커리어 공고', url: 'https://linkareer.com/activity/359541' }, { title: 'MTN 2026.08.19 모두투어 2분기 실적 기사', url: '' }],
  caveats: '핵심역량은 현직자 답변에서 들은 거예요. 1차 면접은 여행업 이해도, 직무 준비성, 기본 회화를 본다고 들었어요.',
};

export const ELAND_RESEARCH: CompanyInsight = {
  companySummary: '이랜드리테일은 NC백화점, 뉴코아 아울렛, 2001아울렛을 운영하는 유통 회사예요.',
  recentNews: [],
  talentTraits: [trait('현장 중심', '지점의 상권과 고객을 보고 전략을 세우는 모습을 봐요.'), trait('책임감', '지점 매출을 끝까지 책임지는 태도를 봐요.')],
  roleExpectations: ['지점 매출 관리', '상권과 고객 분석'],
  pastQuestions: [],
  products: [{ name: 'NC백화점', isNew: false, note: '도심형 아울렛 백화점', when: null, source: '공고', url: 'https://www.elandretail.com' }],
  sources: [{ title: '링커리어 공고', url: 'https://linkareer.com/activity/365395' }],
  caveats: '인재상은 공고와 직무에서 짐작한 거예요.',
};
