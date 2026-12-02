import { defaultResumeInfo, resumeSectionOrder, type ResumeInfo } from './resume.ts';
import { toolSuggestions } from './onboarding.ts';
import type { Experience, Profile } from './types.ts';

/**
 * 질문에 답하며 이력서 초안 만들기. 시작 흐름 끝에서 이어지고, 건너뛰면 오늘 화면 첫 할 일로 뜬다.
 * 한 화면에 질문 하나: 고르기(하나), 여러 개 고르기, 짧게 쓰기(칸 여러 개), 풀어 쓰기.
 * 답은 내가 쓴 그대로 이력서 칸에 들어가고, 경험 하나는 AI가 있으면 카드 모양으로만 다듬는다 (없는 말은 넣지 않는다).
 */

export interface ResumeAnswers {
  level: string;
  status: string;
  school: string;
  major: string;
  period: string;
  activities: string[];
  pick: string;
  org: string;
  when: string;
  situation: string;
  action: string;
  result: string;
  skills: string[];
  certs: string[];
  phone: string;
  email: string;
  intro: string;
}

export type ResumeAnswerKey = keyof ResumeAnswers;

export function emptyResumeAnswers(): ResumeAnswers {
  return { level: '', status: '', school: '', major: '', period: '', activities: [], pick: '', org: '', when: '', situation: '', action: '', result: '', skills: [], certs: [], phone: '', email: '', intro: '' };
}

export type ResumeStepKind = 'single' | 'multi' | 'fields' | 'long';

/** 질문 위에 작게 붙이는 답하는 방법 */
export const RESUME_STEP_KIND_LABEL: Record<ResumeStepKind, string> = {
  single: '하나 고르기',
  multi: '여러 개 고르기',
  fields: '짧게 쓰기',
  long: '풀어 쓰기',
};

export interface ResumeField {
  key: ResumeAnswerKey;
  label: string;
  placeholder: string;
  inputMode?: 'tel' | 'email' | 'text';
}

export interface ResumeStep {
  id: string;
  kind: ResumeStepKind;
  /** 고르기와 풀어 쓰기가 답을 넣는 곳 */
  key?: ResumeAnswerKey;
  /** 여러 개 고르기에서 직접 써서 더할 수 있는지 */
  custom?: boolean;
}

const NO_SCHOOL = '적지 않을래요';
const NO_ACTIVITY = '아직 없어요';

const LEVELS = ['고등학교', '전문대학', '대학교', '대학원', NO_SCHOOL];
const STATUSES = ['재학 중', '휴학 중', '졸업 예정', '졸업'];
const ACTIVITIES = ['회사 경력', '인턴', '아르바이트', '팀 프로젝트', '개인 프로젝트', '동아리', '학회', '공모전', '봉사활동', '교환학생', NO_ACTIVITY];
/** 직무를 안 골랐을 때 보여 줄 흔한 도구 */
const COMMON_TOOLS = ['엑셀', '파워포인트', '워드', '구글 시트', '노션', '포토샵', '피그마', '파이썬'];
const CERTS = ['컴퓨터활용능력 1급', '컴퓨터활용능력 2급', '토익', '오픽', '한국사능력검정시험', '운전면허'];

/** 고른 활동마다 어디서 했는지 칸의 예시 */
const ORG_EXAMPLE: Record<string, string> = {
  '회사 경력': '예: 주식회사 OO, 마케팅팀',
  인턴: '예: OO전자 인사팀',
  아르바이트: '예: 동네 카페',
  '팀 프로젝트': '예: 캡스톤디자인 수업',
  '개인 프로젝트': '예: 혼자 만든 가계부 앱',
  동아리: '예: 교내 영상 동아리',
  학회: '예: 경영학과 마케팅 학회',
  공모전: '예: OO공사 아이디어 공모전',
  봉사활동: '예: 지역 아동센터',
  교환학생: '예: 독일 OO대학교',
};

/** 무슨 일이었는지 칸의 예시 */
const SITUATION_EXAMPLE: Record<string, string> = {
  '회사 경력': '예: 신규 고객 문의가 몰리는 팀에서 응대 매뉴얼을 맡았어요.',
  인턴: '예: 채용 시즌에 지원서 정리와 면접 일정 잡기를 도왔어요.',
  아르바이트: '예: 주말 손님이 많은 카페에서 마감과 재고를 맡았어요.',
  '팀 프로젝트': '예: 4명이 학교 식당 대기 시간을 줄이는 앱을 만들었고, 저는 화면 설계를 맡았어요.',
  '개인 프로젝트': '예: 매달 쓰는 돈을 정리하려고 가계부 앱을 혼자 만들었어요.',
  동아리: '예: 영상 동아리에서 학과 홍보 영상 촬영을 맡았어요.',
  학회: '예: 학회에서 브랜드 리뉴얼 사례를 분석하는 팀장을 맡았어요.',
  공모전: '예: 3명이 지역 관광 아이디어를 냈고, 저는 자료 조사를 맡았어요.',
  봉사활동: '예: 아동센터에서 초등학생 수학 공부를 도왔어요.',
  교환학생: '예: 한 학기 동안 현지 학생들과 팀 과제를 했어요.',
};

export function hasSchool(a: ResumeAnswers): boolean {
  return !!a.level && a.level !== NO_SCHOOL;
}

export function hasActivity(a: ResumeAnswers): boolean {
  return a.activities.some((x) => x !== NO_ACTIVITY);
}

/** 가장 먼저 보여 줄 경험. 하나만 골랐으면 그것 */
export function pickedActivity(a: ResumeAnswers): string {
  const real = a.activities.filter((x) => x !== NO_ACTIVITY);
  return real.includes(a.pick) ? a.pick : (real[0] ?? '');
}

const STEPS: (ResumeStep & { show?: (a: ResumeAnswers) => boolean })[] = [
  { id: 'level', kind: 'single', key: 'level' },
  { id: 'status', kind: 'single', key: 'status', show: hasSchool },
  { id: 'school', kind: 'fields', show: hasSchool },
  { id: 'activities', kind: 'multi', key: 'activities', custom: true },
  { id: 'pick', kind: 'single', key: 'pick', show: (a) => a.activities.filter((x) => x !== NO_ACTIVITY).length > 1 },
  { id: 'where', kind: 'fields', show: hasActivity },
  { id: 'situation', kind: 'long', key: 'situation', show: hasActivity },
  { id: 'action', kind: 'long', key: 'action', show: hasActivity },
  { id: 'result', kind: 'long', key: 'result', show: hasActivity },
  { id: 'skills', kind: 'multi', key: 'skills', custom: true },
  { id: 'certs', kind: 'multi', key: 'certs', custom: true },
  { id: 'contact', kind: 'fields' },
  { id: 'intro', kind: 'long', key: 'intro' },
];

/** 경험 카드가 있으면 다시 묻지 않는 질문 (해 본 일과 상황, 한 일, 결과는 카드에 이미 있다) */
const EXPERIENCE_STEPS = new Set(['activities', 'pick', 'where', 'situation', 'action', 'result']);

/**
 * 지금 답에 맞는 질문 목록. 학교를 안 적거나 해 본 일이 없으면 그 질문은 건너뛴다.
 * hasCards: 대화나 예전 자소서로 만든 경험 카드가 이미 있으면 경험을 다시 묻지 않는다 (카드가 이력서 경험 칸이 된다)
 */
export function resumeSteps(a: ResumeAnswers, opts: { hasCards?: boolean } = {}): ResumeStep[] {
  return STEPS.filter((s) => (!s.show || s.show(a)) && !(opts.hasCards && EXPERIENCE_STEPS.has(s.id))).map(({ show: _show, ...s }) => s);
}

/** 고르기 질문의 보기 */
export function resumeStepOptions(step: ResumeStep, a: ResumeAnswers, p: Pick<Profile, 'desiredRoles'>): string[] {
  switch (step.id) {
    case 'level':
      return LEVELS;
    case 'status':
      return STATUSES;
    case 'activities':
      return ACTIVITIES;
    case 'pick':
      return a.activities.filter((x) => x !== NO_ACTIVITY);
    case 'skills':
      return toolSuggestions(p.desiredRoles, 10).length ? toolSuggestions(p.desiredRoles, 10) : COMMON_TOOLS;
    case 'certs':
      return CERTS;
    default:
      return [];
  }
}

/** 여러 개 고르기에서 함께 고를 수 없는 보기 ("아직 없어요") */
export function exclusiveOption(step: ResumeStep): string | null {
  return step.id === 'activities' ? NO_ACTIVITY : null;
}

/** 짧게 쓰기 질문의 칸 */
export function resumeStepFields(step: ResumeStep, a: ResumeAnswers): ResumeField[] {
  if (step.id === 'school')
    return [
      { key: 'school', label: '학교 이름', placeholder: a.level === '고등학교' ? '예: OO고등학교' : '예: OO대학교' },
      ...(a.level === '고등학교' ? [] : [{ key: 'major' as const, label: '전공', placeholder: '예: 경영학과' }]),
      { key: 'period', label: '다닌 기간', placeholder: '예: 2019.03~2025.02' },
    ];
  if (step.id === 'where')
    return [
      { key: 'org', label: '어디서', placeholder: ORG_EXAMPLE[pickedActivity(a)] ?? '예: OO회사' },
      { key: 'when', label: '언제', placeholder: '예: 2024.03~2024.08' },
    ];
  if (step.id === 'contact')
    return [
      { key: 'phone', label: '연락처', placeholder: '010-0000-0000', inputMode: 'tel' },
      { key: 'email', label: '이메일', placeholder: 'me@example.com', inputMode: 'email' },
    ];
  return [];
}

/** 햄스터가 묻는 말. 앞에서 답한 것을 짚어 이어 간다 */
export function resumeStepAsk(step: ResumeStep, a: ResumeAnswers, name: string): { say: string; help?: string; placeholder?: string } {
  const you = name ? `${name}님, ` : '';
  const pick = pickedActivity(a);
  switch (step.id) {
    case 'level':
      return { say: `${you}마지막으로 다닌 학교부터 알려 주세요.`, help: '아는 것만 답하고 넘어가도 돼요. 나중에 언제든 고칠 수 있어요.' };
    case 'status':
      return { say: `${a.level}, 지금은 어떤 상태예요?` };
    case 'school':
      return { say: '학교 이름과 다닌 기간을 적어 주세요.', help: '이력서 학력 칸에 그대로 들어가요.' };
    case 'activities':
      return { say: '이력서에 넣을 만한 일을 해 봤나요? 해 본 건 다 골라 주세요.', help: '작아 보여도 괜찮아요. 아르바이트도 이력서에서 힘이 돼요.' };
    case 'pick':
      return { say: '그중 가장 먼저 보여 주고 싶은 건 뭐예요?', help: '하나만 먼저 자세히 적어요. 나머지는 대화로 경험 찾기에서 이어서 채울 수 있어요.' };
    case 'where':
      return { say: `${pick}, 어디서 언제 했어요?` };
    case 'situation':
      return { say: '어떤 일이었고, 나는 무엇을 맡았어요?', placeholder: SITUATION_EXAMPLE[pick] ?? '예: 어떤 상황이었는지, 내 역할은 무엇이었는지' };
    case 'action':
      return { say: '그때 내가 직접 한 일을 알려 주세요.', help: '팀이 한 일 말고 내가 한 일만요. 여러 줄로 나눠 써도 돼요.', placeholder: '예: 손님이 자주 묻는 메뉴를 정리해 계산대 옆에 붙였어요.' };
    case 'result':
      return { say: '그래서 뭐가 달라졌어요?', help: '숫자가 있으면 가장 좋아요. 없으면 들은 말이나 바뀐 점도 괜찮아요.', placeholder: '예: 주문 받는 시간이 한 명당 1분쯤 줄었어요.' };
    case 'skills':
      return { say: '다룰 줄 아는 도구나 기술이 있어요?', help: '수업이나 과제에서 써 본 것도 괜찮아요.' };
    case 'certs':
      return { say: '따 둔 자격증이나 어학 점수가 있어요?', help: '없으면 건너뛰어도 돼요. 점수는 직접 써서 더해 주세요. 예: 토익 850' };
    case 'contact':
      return { say: '회사가 연락할 곳을 적어 주세요.', help: '이 기기에만 저장되고, 이력서 파일을 받을 때만 들어가요.' };
    case 'intro':
      return { say: '마지막이에요. 나를 두세 문장으로 소개해 볼까요?', help: '앞에서 답한 걸 떠올리며 편하게 써 주세요. 이력서 디자인에서 언제든 고칠 수 있어요.', placeholder: introExample(a) };
    default:
      return { say: '' };
  }
}

function introExample(a: ResumeAnswers): string {
  const pick = pickedActivity(a);
  if (pick && a.org.trim()) return `예: ${a.org.trim()}에서 일하며 맡은 일을 끝까지 챙기는 법을 배웠어요. 이 경험을 살려 일하고 싶어요.`;
  return '예: 맡은 일을 끝까지 챙기는 사람이에요. 작은 것도 정리해서 다음 사람이 편하게 쓰도록 만드는 걸 좋아해요.';
}

export function resumeAnswered(step: ResumeStep, a: ResumeAnswers): boolean {
  if (step.kind === 'fields') return resumeStepFields(step, a).some((f) => String(a[f.key]).trim());
  const v = a[step.key!];
  return Array.isArray(v) ? v.length > 0 : !!v.trim();
}

/** 고른 경험 하나를 카드로. AI로 다듬지 않았을 때 쓴 그대로 옮긴다 */
export function answersCard(a: ResumeAnswers, id: string, now: string): Experience | null {
  if (!hasActivity(a) || !(a.situation.trim() || a.action.trim() || a.result.trim())) return null;
  const pick = pickedActivity(a);
  return {
    id,
    title: [a.org.trim(), pick].filter(Boolean).join(' ').slice(0, 30) || pick,
    org: a.org.trim(),
    period: a.when.trim(),
    situation: a.situation.trim(),
    action: a.action.trim(),
    result: a.result.trim() || '(채울 것)',
    skills: [],
    origin: 'manual',
    createdAt: now,
  };
}

/** AI가 카드로 다듬을 때 넘기는 묻고 답한 것 (storyDraft의 turns 모양) */
export function answersTurns(a: ResumeAnswers): { question: string; answer: string }[] {
  const pick = pickedActivity(a);
  return [
    { question: `${pick}, 어디서 언제 했어요?`, answer: [a.org, a.when].filter((x) => x.trim()).join(', ') || pick },
    { question: '어떤 일이었고, 나는 무엇을 맡았어요?', answer: a.situation },
    { question: '그때 내가 직접 한 일을 알려 주세요.', answer: a.action },
    { question: '그래서 뭐가 달라졌어요?', answer: a.result },
  ].filter((t) => t.answer.trim());
}

/** 답을 프로필에 넣는다. 이미 있는 학력, 기술, 자격증은 겹치지 않게 더한다 */
export function applyResumeAnswers(p: Profile, a: ResumeAnswers, card: Experience | null, now: string, eduId: string): Profile {
  const base: ResumeInfo = p.resumeInfo ?? defaultResumeInfo(p);
  const education = [...base.education];
  if (hasSchool(a) && a.school.trim() && !education.some((e) => e.school.trim() === a.school.trim())) {
    education.push({ id: eduId, school: a.school.trim(), major: a.major.trim(), period: a.period.trim(), note: a.status });
  }
  const info: ResumeInfo = {
    ...base,
    sections: resumeSectionOrder(base),
    intro: a.intro.trim() || base.intro,
    phone: a.phone.trim() || base.phone,
    email: a.email.trim() || base.email,
    education,
    drafted: now,
  };
  const certs = [...(p.certifications ?? [])];
  for (const c of a.certs) if (!certs.some((x) => x.name === c)) certs.push({ name: c, date: '' });
  const picked = p.resumeDraft ?? [];
  return {
    ...p,
    resumeInfo: info,
    skills: [...new Set([...p.skills, ...a.skills])],
    certifications: certs,
    experiences: card ? [card, ...p.experiences] : p.experiences,
    // "이력서에 넣기"로 고른 게 이미 있으면 새 카드도 함께 고른다 (아니면 이력서에 안 보인다)
    resumeDraft: card && picked.some((i) => i.kind === 'experience') ? [...picked, { id: `${card.id}-r`, kind: 'experience', sourceId: card.id, addedAt: now }] : p.resumeDraft,
    updatedAt: now,
  };
}

/** 이력서 초안을 이미 만들었거나, 만들 재료(경험 카드, 올린 이력서, 학력)가 있으면 다시 권하지 않는다 */
export function resumeStarted(p: Pick<Profile, 'resumeInfo' | 'experiences' | 'resumeText'>): boolean {
  return !!p.resumeInfo?.drafted || p.experiences.length > 0 || !!p.resumeText.trim() || (p.resumeInfo?.education.length ?? 0) > 0;
}
