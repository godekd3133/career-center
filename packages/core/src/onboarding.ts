import type { Profile } from './types.ts';

/**
 * 온보딩 문항. 객관식 위주로 빠르게 답하고, 필요한 곳만 짧은 서술형을 받는다.
 * 결과는 Profile 필드로 바로 들어가 면접 질문 생성과 자소서 정리의 컨텍스트가 된다.
 */

export type OnboardingField = 'careerStage' | 'desiredRoles' | 'strengths' | 'workStyle' | 'skills' | 'motivation' | 'name';

export interface OnboardingStep {
  id: string;
  field: OnboardingField;
  title: string;
  help?: string;
  kind: 'single' | 'multi' | 'text' | 'tags';
  options?: { value: string; label: string }[];
  max?: number;
  placeholder?: string;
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
    id: 'roles',
    field: 'desiredRoles',
    title: '어떤 일을 하고 싶나요?',
    help: '여러 개 골라도 돼요. 없으면 직접 써 주세요.',
    kind: 'tags',
    options: ['백엔드 개발', '프론트엔드 개발', '앱 개발', '게임 클라이언트', '데이터 분석', 'AI/ML', '서비스 기획', '게임 기획', 'UX/UI 디자인', '마케팅', '영업', '인사', '재무와 회계', '사업개발', '경영지원'].map((v) => ({ value: v, label: v })),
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
    title: '주로 쓰는 기술, 도구, 자격증을 적어 주세요',
    help: '쉼표나 Enter로 나눠 주세요. 예: TypeScript, SQL, Figma, 정보처리기사',
    kind: 'tags',
    options: [],
  },
  {
    id: 'motivation',
    field: 'motivation',
    title: '이번 취업이나 이직에서 가장 이루고 싶은 건 뭐예요?',
    help: '한두 문장이면 충분해요. 지원 동기를 물을 때 이 이야기로 시작할 수 있어요.',
    kind: 'text',
    placeholder: '예: 사용자 규모가 큰 서비스에서 성능 문제를 직접 해결해 보고 싶다',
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
    [!!(p.resumeText || p.portfolioText), '이력서 또는 포트폴리오'],
  ];
  const done = checks.filter(([ok]) => ok).length;
  return { percent: Math.round((done / checks.length) * 100), missing: checks.filter(([ok]) => !ok).map(([, l]) => l) };
}
