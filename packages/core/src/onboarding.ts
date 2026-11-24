import type { Profile, Situation } from './types.ts';
import type { TodayTask } from './journey.ts';

/**
 * 온보딩 문항. 객관식 위주로 빠르게 답하고, 필요한 곳만 짧은 서술형을 받는다.
 * 결과는 Profile 필드로 바로 들어가 면접 질문 생성과 자소서 정리의 컨텍스트가 된다.
 */

export type OnboardingField = 'careerStage' | 'situation' | 'desiredRoles' | 'strengths' | 'workStyle' | 'skills' | 'motivation' | 'name';

export interface OnboardingStep {
  id: string;
  field: OnboardingField;
  title: string;
  help?: string;
  /** roles: 직군을 먼저 고르고 세부 직무를 고르는 단계 */
  kind: 'single' | 'multi' | 'text' | 'tags' | 'roles';
  options?: { value: string; label: string }[];
  max?: number;
  placeholder?: string;
}

/**
 * 직군 → 세부 직무, 그 직군에서 흔한 도구와 자격증, "이루고 싶은 것" 예시.
 * 직무 이름은 채용 사이트에서 흔히 쓰는 말로 둔다 (공고 추천 검색어로도 쓰인다).
 */
export interface RoleFamily {
  id: string;
  label: string;
  roles: string[];
  tools: string[];
  example: string;
  /** 세부 직무마다 먼저 보여 줄 도구 (게임 서버 개발 → C++, Go). 없으면 직군 도구만 */
  roleTools?: Record<string, string[]>;
  /** 예전에 고를 수 있던 넓은 이름 (게임 개발). 이미 고른 사람은 그대로 두고 세부 직무를 고르라고 권한다 */
  legacy?: string[];
}

export const ROLE_FAMILIES: RoleFamily[] = [
  {
    id: 'dev',
    label: '개발과 IT',
    roles: ['백엔드 개발', '프론트엔드 개발', '풀스택 개발', '앱 개발', '데이터 엔지니어', '데이터 분석', '데이터 사이언티스트', 'AI/ML', '임베디드 개발', 'DevOps', '정보보안', 'QA', 'IT 운영'],
    tools: ['Java', 'Python', 'JavaScript', 'SQL', 'Git', 'AWS', '정보처리기사'],
    roleTools: {
      '풀스택 개발': ['JavaScript', 'TypeScript', 'React', 'Node.js', 'Next.js', 'Spring', 'MySQL', 'AWS'],
      '데이터 분석': ['SQL', 'Python', '엑셀', 'Tableau', 'GA4', '통계', 'A/B 테스트', 'ADsP', 'SQLD'],
      '데이터 사이언티스트': ['Python', 'SQL', 'scikit-learn', 'PyTorch', '통계', 'Spark', 'A/B 테스트'],
      '임베디드 개발': ['C', 'C++', 'RTOS', 'ARM Cortex-M', '임베디드 리눅스', '회로도 분석', '오실로스코프', '임베디드기사'],
    },
    example: '사용자가 많은 서비스의 성능 문제를 직접 해결해 보고 싶어요',
  },
  {
    id: 'game',
    label: '게임',
    roles: ['게임 클라이언트 개발', '게임 서버 개발', '게임 엔진 개발', '게임 기획', '레벨 디자인', '게임 PD', '게임 사업 PM', '게임 원화', '게임 3D 아트', '게임 애니메이션', '게임 UI 디자인', '게임 이펙트', '게임 QA', '게임 운영', '게임 데이터 분석', '게임 마케팅'],
    tools: ['Unity', 'Unreal', 'C++', 'C#', 'Git', '엑셀', '포트폴리오'],
    roleTools: {
      '게임 클라이언트 개발': ['Unity', 'Unreal', 'C#', 'C++', 'Git', 'Lua'],
      '게임 서버 개발': ['C++', 'C#', 'Go', 'Java', 'Node.js', 'MySQL', 'Redis', 'AWS'],
      '게임 엔진 개발': ['C++', 'Unreal', 'DirectX', 'Vulkan', 'HLSL', 'Python'],
      '게임 기획': ['엑셀', '기획서', 'PPT', 'Unity', 'SQL', '게임 분석'],
      '레벨 디자인': ['Unreal', 'Unity', '엑셀', '기획서', '포트폴리오'],
      '게임 PD': ['Jira', 'Confluence', '엑셀', '일정 관리', 'PPT'],
      '게임 사업 PM': ['엑셀', 'SQL', 'PPT', '데이터 분석', '영어', '일본어'],
      '게임 원화': ['포토샵', '클립 스튜디오', '드로잉', '포트폴리오'],
      '게임 3D 아트': ['Maya', '3ds Max', 'ZBrush', 'Blender', 'Substance Painter', '포토샵'],
      '게임 애니메이션': ['Maya', '3ds Max', 'MotionBuilder', 'Spine', 'Unity', 'Unreal'],
      '게임 UI 디자인': ['포토샵', 'Figma', '일러스트레이터', 'Unity', '애프터이펙트'],
      '게임 이펙트': ['Unity', 'Unreal', '애프터이펙트', 'Houdini', '포토샵'],
      '게임 QA': ['엑셀', 'Jira', '테스트 케이스', '버그 리포트', 'SQL'],
      '게임 운영': ['엑셀', 'CS 응대', '커뮤니티 운영', '이벤트 운영', 'SQL'],
      '게임 데이터 분석': ['SQL', 'Python', 'Tableau', '엑셀', '통계', 'A/B 테스트'],
      '게임 마케팅': ['GA4', '메타 광고', '구글 광고', 'AppsFlyer', '엑셀', 'SQL'],
    },
    legacy: ['게임 개발'],
    example: '내가 만든 게임을 많은 사람이 오래 즐기게 하고 싶어요',
  },
  {
    id: 'plan',
    label: '기획과 PM',
    roles: ['서비스 기획', 'PM', 'PO', '데이터 PM', '운영 기획', '게임 기획', '사업 기획', '전략 기획'],
    tools: ['엑셀', 'PPT', 'Figma', 'Jira', 'SQL', '데이터 분석'],
    roleTools: {
      '데이터 PM': ['SQL', '엑셀', 'Tableau', 'Amplitude', 'Jira', 'Confluence', '데이터 분석'],
      '운영 기획': ['엑셀', 'SQL', 'Notion', 'Jira', 'VOC 분석', '운영 정책'],
    },
    example: '사용자 문제를 찾아 제품으로 풀어내는 일을 하고 싶어요',
  },
  {
    id: 'design',
    label: '디자인',
    roles: ['UX/UI 디자인', '프로덕트 디자인', '그래픽 디자인', '브랜드 디자인', 'BX 디자인', '영상 디자인', '모션 디자인', '3D 디자인', '산업 디자인', '패션 디자인'],
    tools: ['Figma', '포토샵', '일러스트레이터', '애프터이펙트', '포트폴리오'],
    roleTools: {
      '프로덕트 디자인': ['Figma', '프로토타이핑', 'ProtoPie', '디자인 시스템', '사용자 리서치', '포트폴리오'],
      'BX 디자인': ['일러스트레이터', '포토샵', 'Figma', '브랜딩', '타이포그래피', '포트폴리오'],
      '모션 디자인': ['애프터이펙트', '프리미어', 'Cinema 4D', 'Blender', '일러스트레이터', '포트폴리오'],
      '3D 디자인': ['Blender', 'Cinema 4D', '3ds Max', 'Maya', 'KeyShot', 'ZBrush', '포트폴리오'],
    },
    example: '쓰는 사람이 편해지는 화면을 만들고 싶어요',
  },
  {
    id: 'marketing',
    label: '마케팅과 홍보',
    roles: ['퍼포먼스 마케팅', '그로스 마케팅', '콘텐츠 마케팅', '브랜드 마케팅', 'CRM 마케팅', '홍보(PR)', '광고 기획'],
    tools: ['GA4', '메타 광고', '엑셀', '콘텐츠 기획', 'SNS 운영', '검색광고마케터'],
    roleTools: {
      '그로스 마케팅': ['GA4', 'SQL', 'AppsFlyer', 'Amplitude', 'A/B 테스트', '메타 광고', '구글 광고'],
      'CRM 마케팅': ['SQL', 'Braze', 'GA4', '엑셀', 'A/B 테스트', '알림톡'],
    },
    example: '숫자로 성과를 증명하는 마케터가 되고 싶어요',
  },
  { id: 'sales', label: '영업', roles: ['영업관리', 'B2B 영업', '법인영업', '기술영업', '해외영업', '영업기획', '매장 관리', '제약영업'], tools: ['엑셀', 'CRM', '운전면허', '컴퓨터활용능력', '영어 회화', '협상'], example: '고객과 오래 신뢰를 쌓으며 매출을 키우는 영업을 하고 싶어요' },
  { id: 'service', label: '고객 상담과 서비스', roles: ['고객 상담', 'CS 운영', '고객 경험(CX)', '항공 서비스', '호텔 서비스'], tools: ['응대 매뉴얼', 'CRM', '외국어', '컴퓨터활용능력'], example: '고객이 다시 찾고 싶은 경험을 만들고 싶어요' },
  { id: 'admin', label: '경영지원', roles: ['총무', '경영지원', '사무 행정', '비서', '법무', '구매 관리'], tools: ['엑셀', 'ERP', '컴퓨터활용능력', '워드프로세서', 'PPT'], example: '회사가 막힘없이 돌아가게 받치는 일을 하고 싶어요' },
  { id: 'hr', label: '인사와 교육', roles: ['인사', 'HRD', '채용 담당', '노무', '조직문화', '교육 운영'], tools: ['엑셀', 'ERP', '공인노무사', '직업상담사', 'PPT'], example: '사람이 성장하는 조직을 만드는 일을 하고 싶어요' },
  { id: 'finance', label: '재무와 회계', roles: ['회계', '재무', '세무', '자금 관리', '감사', 'IR'], tools: ['엑셀', 'ERP', '전산회계', '재경관리사', 'AICPA', '회계관리'], example: '숫자로 회사의 결정을 돕는 일을 하고 싶어요' },
  { id: 'production', label: '생산과 품질', roles: ['생산 관리', '품질 관리', '공정 엔지니어', '설비 관리', '안전 관리', '환경 관리'], tools: ['품질경영기사', '6시그마', 'CAD', '산업안전기사', '엑셀'], example: '불량 없이 잘 만들어지는 현장을 만들고 싶어요' },
  { id: 'rnd', label: '연구개발(R&D)', roles: ['기계 설계', '전기전자 설계', '반도체', '화학 연구', '바이오 연구', '소재 연구'], tools: ['CAD', 'MATLAB', '실험 설계', '논문', '전기기사'], example: '연구한 기술이 제품이 되는 걸 보고 싶어요' },
  { id: 'logistics', label: '물류와 구매', roles: ['물류 관리', 'SCM', '구매', '무역', '유통 관리'], tools: ['엑셀', 'ERP', '물류관리사', '무역영어', '국제무역사'], example: '물건이 제때 정확하게 움직이는 흐름을 만들고 싶어요' },
  { id: 'medical', label: '의료와 보건', roles: ['간호', '의료 행정', '임상 연구', '약사', '물리치료', '보건 관리'], tools: ['면허', '의료 행정 경험', 'EMR', '영어'], example: '환자에게 믿음을 주는 의료인이 되고 싶어요' },
  { id: 'media', label: '미디어와 콘텐츠', roles: ['영상 PD', '에디터', '작가', '기자', '콘텐츠 기획', '방송 제작'], tools: ['프리미어', '포토샵', '글쓰기', '포트폴리오', 'SNS 운영'], example: '많은 사람에게 닿는 이야기를 만들고 싶어요' },
  { id: 'education', label: '교육', roles: ['교사', '강사', '교육 기획', '교육 콘텐츠 개발', '학습 상담'], tools: ['교원자격증', 'PPT', '수업 설계', '상담'], example: '배우는 사람이 달라지는 걸 돕고 싶어요' },
  { id: 'public', label: '공공기관과 공기업', roles: ['사무 행정', '공기업 사무', '공기업 기술', '연구직', '공무원'], tools: ['NCS', '한국사능력검정', '컴퓨터활용능력', '토익'], example: '많은 사람에게 도움이 되는 일을 오래 하고 싶어요' },
  { id: 'banking', label: '금융', roles: ['은행 창구', '자산관리(PB)', '보험 영업', '리스크 관리', '투자 분석', '증권'], tools: ['AFPK', '투자자산운용사', '신용분석사', '엑셀', '은행FP'], example: '고객의 돈을 믿고 맡길 수 있는 금융인이 되고 싶어요' },
];

/** 고른 직무가 들어 있는 직군들 */
export function familiesOf(roles: string[]): RoleFamily[] {
  return ROLE_FAMILIES.filter((f) => [...f.roles, ...(f.legacy ?? [])].some((r) => roles.includes(r)));
}

/** 예전 넓은 이름(게임 개발)만 골라 두고 그 분야의 세부 직무는 아직 안 골랐으면 그 분야. 세부 직무를 고르라고 권할 때 쓴다 */
export function broadRoleFamily(roles: string[]): { family: RoleFamily; role: string } | null {
  for (const f of ROLE_FAMILIES) {
    const role = f.legacy?.find((r) => roles.includes(r));
    if (role && !f.roles.some((r) => roles.includes(r))) return { family: f, role };
  }
  return null;
}

/** 고른 직무의 직군에서 흔한 도구와 자격증 (중복 없이) */
export function toolSuggestions(roles: string[], max = 12): string[] {
  const fams = familiesOf(roles);
  // 고른 세부 직무의 도구를 먼저, 그다음 직군에서 흔한 것
  const byRole = fams.flatMap((f) => roles.flatMap((r) => f.roleTools?.[r] ?? []));
  return [...new Set([...byRole, ...fams.flatMap((f) => f.tools)])].slice(0, max);
}

/** "이루고 싶은 것" 예시: 고른 직군에 맞춰 */
export function motivationExample(roles: string[]): string {
  return familiesOf(roles)[0]?.example ?? '내가 잘하는 일로 사람들에게 도움이 되고 싶어요';
}

export const ONBOARDING_STEPS: OnboardingStep[] = [
  { id: 'name', field: 'name', title: '어떻게 불러드릴까요?', kind: 'text', placeholder: '이름이나 별명 (안 써도 돼요)' },
  {
    id: 'stage',
    field: 'careerStage',
    title: '지금 어떤 단계인가요?',
    kind: 'single',
    options: [
      { value: 'student', label: '재학 중이에요 (인턴, 첫 취업 준비)' },
      { value: 'new-grad', label: '졸업 예정이거나 신입' },
      { value: 'junior', label: '경력 1~3년' },
      { value: 'mid', label: '경력 4~8년' },
      { value: 'senior', label: '경력 9년 이상' },
    ],
  },
  {
    id: 'situation',
    field: 'situation',
    title: '지금 어떤 상황이에요?',
    help: '고른 상황에 맞춰 첫 할 일을 알려 드려요.',
    kind: 'single',
    options: [
      { value: 'interview', label: '면접 날짜가 잡혔어요' },
      { value: 'searching', label: '지원할 곳을 찾고 있어요' },
      { value: 'unsure', label: '아직 뭘 해야 할지 모르겠어요' },
    ],
  },
  {
    id: 'roles',
    field: 'desiredRoles',
    title: '어떤 일을 하고 싶나요?',
    help: '분야를 고르면 세부 직무가 열려요. 여러 개 골라도 되고, 없으면 직접 써 주세요.',
    kind: 'roles',
  },
  {
    id: 'strengths',
    field: 'strengths',
    title: '주변에서 자주 듣는 내 장점은요? (3개까지)',
    kind: 'multi',
    max: 3,
    options: ['끝까지 책임지는 실행력', '빠른 학습', '꼼꼼함', '분석적 사고', '소통과 조율', '리더십', '창의적 아이디어', '고객 관점', '문제 해결', '데이터 기반 판단', '긍정적 태도', '주도성'].map((v) => ({ value: v, label: v })),
  },
  {
    id: 'workstyle',
    field: 'workStyle',
    title: '나는 어떻게 일할 때 편한가요? (3개까지)',
    kind: 'multi',
    max: 3,
    options: ['계획을 세우고 순서대로', '일단 빠르게 시도하고 개선', '혼자 깊게 몰입', '함께 토론하며', '명확한 목표가 있을 때', '자율성이 클 때', '피드백을 자주 주고받으며', '문서로 정리하며'].map((v) => ({ value: v, label: v })),
  },
  {
    id: 'skills',
    field: 'skills',
    title: '잘 다루는 도구나 갖고 있는 자격증이 있나요?',
    help: '고른 직무에서 자주 쓰는 것들을 골라 봤어요. 없으면 직접 써 주세요.',
    kind: 'tags',
    options: [],
  },
  {
    id: 'motivation',
    field: 'motivation',
    title: '이번 취업이나 이직에서 가장 이루고 싶은 건 뭐예요?',
    help: '한두 문장이면 충분해요. 지원 동기를 물을 때 이 이야기로 시작할 수 있어요.',
    kind: 'text',
    placeholder: '예: 내가 잘하는 일로 사람들에게 도움이 되고 싶어요',
  },
];

export function applyOnboardingAnswer(profile: Profile, step: OnboardingStep, value: string | string[]): Profile {
  const next: Profile = { ...profile, updatedAt: new Date().toISOString() };
  switch (step.field) {
    case 'name':
    case 'motivation':
      next[step.field] = String(value);
      break;
    case 'careerStage':
      next.careerStage = String(value) as Profile['careerStage'];
      break;
    case 'situation':
      next.situation = String(value) as Situation;
      break;
    default:
      next[step.field] = Array.isArray(value) ? value : String(value).split(',').map((s) => s.trim()).filter(Boolean);
  }
  return next;
}

/** 경험 정리용 STAR 가이드 질문 */
export const STAR_PROMPTS = {
  situation: '어떤 상황이었나요? (팀 규모, 문제, 왜 중요했는지)',
  action: '내가 직접 한 일은 무엇인가요? (왜, 어떻게 했는지)',
  result: '결과는 어땠나요? (숫자가 있으면 숫자로, 없으면 달라진 점으로)',
};

export function profileCompleteness(p: Profile): { percent: number; missing: string[] } {
  const checks: [boolean, string][] = [
    [!!p.careerStage, '경력 단계'],
    [p.desiredRoles.length > 0, '희망 직무'],
    [p.strengths.length > 0, '강점'],
    [p.skills.length > 0, '기술과 도구'],
    [!!p.motivation, '이루고 싶은 것'],
    [p.experiences.length > 0, '경험 카드'],
    // 질문에 답하며 이력서 초안을 만들었어도 채운 것으로 본다
    [!!(p.resumeText || p.portfolioText || p.resumeInfo?.drafted), '이력서 또는 포트폴리오'],
  ];
  const done = checks.filter(([ok]) => ok).length;
  return { percent: Math.round((done / checks.length) * 100), missing: checks.filter(([ok]) => !ok).map(([, l]) => l) };
}

/** 질문 단계가 비어 있는지 (빈 글이나 빈 목록) */
export function stepFilled(p: Profile, step: OnboardingStep): boolean {
  const v = p[step.field];
  return Array.isArray(v) ? v.length > 0 : !!(typeof v === 'string' ? v.trim() : v);
}

/**
 * 내 정보와 서류를 열 때 먼저 보여 줄 곳: 비어 있는 첫 질문, 질문을 다 채웠으면 서류, 서류까지 있으면 처음 질문.
 */
export function profileStart(p: Profile): { tab: 'quick' | 'docs'; step: number } {
  const step = ONBOARDING_STEPS.findIndex((s) => !stepFilled(p, s));
  if (step >= 0) return { tab: 'quick', step };
  if (!(p.resumeText.trim() || p.portfolioText.trim() || p.resumeInfo?.drafted)) return { tab: 'docs', step: 0 };
  return { tab: 'quick', step: 0 };
}

/**
 * 처음 시작 흐름에서 한 화면에 하나씩 묻는 질문 (이름, 경력 단계, 지금 상황, 관심 분야). 그 뒤에 AI 고르기가 이어진다.
 * 경력 단계는 맞춤 공고의 신입/경력 구분에 바로 쓰인다.
 * 장점, 일하는 방식, 도구, 이루고 싶은 것은 처음에 물으면 쓸 게 없어 위축되기 쉬워서, 나 › 내 정보에서 필요할 때 채운다.
 */
export const START_STEPS: OnboardingStep[] = ['name', 'stage', 'situation', 'roles'].map((id) => ONBOARDING_STEPS.find((s) => s.id === id)!);

/**
 * 시작 흐름에서 고른 상황에 맞춘 첫 할 일. 목표가 하나라도 생기면 목표 여정이 할 일을 정하므로 null.
 * - 면접이 잡힘: 남은 날이 짧으니 그 회사부터 목표로 (면접 날짜를 넣으면 D-day 계획이 붙는다)
 * - 지원할 곳을 찾는 중: 희망 직무가 있으면 맞는 공고부터
 * - 막막함: 기본 순서(대화로 경험 찾기)를 그대로 둔다
 */
export function situationTask(situation: Situation | undefined, goals: readonly unknown[], hasJobInterest: boolean): TodayTask | null {
  if (goals.length) return null;
  if (situation === 'interview')
    return { kind: 'goal', title: '면접 볼 회사 알려 주기', detail: '회사와 면접 날짜를 넣으면 남은 날에 맞춰 준비 순서를 짜 드려요.', href: '#/goal/new', say: '면접이 잡혔다니 축하해요! 어느 회사인지부터 알려 줄래요?' };
  if (situation === 'searching')
    return hasJobInterest
      ? { kind: 'goal', title: '나에게 맞는 공고 보기', detail: '희망 직무에 맞는 공고를 골라 두었어요. 마음에 드는 곳을 목표로 정해요.', href: '#/jobs', say: '희망 직무에 맞는 공고를 모아 왔어요. 같이 골라 볼까요?' }
      : { kind: 'goal', title: '지원할 회사 정하기', detail: '회사와 직무를 정하면 그 회사에 맞춰 준비를 시작해요.', href: '#/goal/new', say: '가 보고 싶은 회사가 있어요? 하나만 정해도 충분해요.' };
  return null;
}
