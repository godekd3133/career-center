import { z } from 'zod';
import type { InterviewQuestion } from './schemas.ts';
import type { Profile } from './types.ts';

/**
 * 나만의 곤란한 질문: 공백기, 계약 만료, 짧은 근무, 전공 변경, 이직 이유, 직함과 실제 역할, 영업 실적과 거래처, 근무 조건처럼
 * 내 이력과 지원하는 직무 때문에 받을 만한 곤란한 질문을 AI가 고르고, 모의면접 질문 세트로 바꿔 바로 연습한다.
 * - 어떤 질문이 나올지는 AI가 정한다. 여기서는 이력 요약 만들기, 이력이 비었는지 보기, 근무 조건 질문이 나올 직무인지 보기, 면접 질문으로 바꾸기만 한다
 * - 결혼, 나이, 가족처럼 물어서는 안 되는 질문은 연습 질문으로 만들지 않고 짧은 대처 안내만 보여 준다
 * - 발령, 주말 근무, 출장, 교대, 회식은 직무 조건이라 공고나 직무에 그런 조건이 있을 때 연습 질문으로 넣는다.
 *   술을 얼마나 마시는지 묻는 질문은 넣지 않고, 회식 자리에 대한 질문으로만 다룬다
 */

export const ToughKind = z.enum(['gap', 'contract-end', 'short-tenure', 'major-change', 'job-hops', 'grades', 'career-change', 'posting-gap', 'leaving-reason', 'title-role', 'seniority-depth', 'sales-pressure', 'work-conditions', 'other']);
export type ToughKind = z.infer<typeof ToughKind>;

export const ToughQuestions = z.object({
  questions: z
    .array(
      z.object({
        id: z.string(),
        kind: ToughKind.catch('other').describe('gap 공백기, contract-end 계약 만료, short-tenure 짧은 근무, major-change 전공과 다른 직무, job-hops 잦은 이직, grades 학점, career-change 다른 직무 지원 이유, posting-gap 공고 요건에 비해 비는 경험, leaving-reason 지금 회사를 떠나려는 이유, title-role 직함과 실제로 한 역할이 다름, seniority-depth 연차에 비해 비는 경험, sales-pressure 실적 미달이나 거래처 조건과 갈등 같은 영업 현장 질문, work-conditions 지방 발령이나 주말 근무나 출장이나 교대나 회식 같은 근무 조건, other 이력 속 일을 파고드는 질문'),
        text: z.string().describe('면접관이 실제로 물을 법한 질문 한 문장. 존댓말, 60자 안팎'),
        fromRecord: z.string().describe('이 질문이 나오게 된 내 이력 속 말을 [내 이력]에서 그대로 복사 (예: "생산관리 계약직 (2025.11 ~ 2026.06)")'),
        why: z.string().describe('사용자에게 보여 줄 한 줄. 왜 이 질문이 나올지 해요체로 (예: "계약이 8개월에서 끝나서 이유를 물을 수 있어요")'),
        intent: z.string().describe('면접관이 이 질문으로 정말 알고 싶은 것 한두 문장, 해요체'),
        direction: z.array(z.string()).describe('답의 방향 2~3개. 순서대로 말하면 되게. 사실을 짧게, 배운 점, 지금 지원과 잇기'),
        avoid: z.string().catch('').describe('피하면 좋은 답 한 줄 (예: "회사 탓만 하는 말"). 없으면 빈 문자열'),
      }),
    )
    .describe('이력에 실제로 있는 일에서만 3~5개. 받을 가능성이 높은 순서'),
});
export type ToughQuestions = z.infer<typeof ToughQuestions>;
export type ToughQuestion = ToughQuestions['questions'][number];

export const TOUGH_KIND_LABEL: Record<ToughKind, string> = {
  gap: '공백기',
  'contract-end': '계약 만료',
  'short-tenure': '짧은 근무',
  'major-change': '전공과 다른 길',
  'job-hops': '잦은 이직',
  grades: '학점',
  'career-change': '다른 직무 지원',
  'posting-gap': '공고와 비교',
  'leaving-reason': '이직 이유',
  'title-role': '직함과 실제 역할',
  'seniority-depth': '연차에 맞는 경험',
  'sales-pressure': '실적과 거래처',
  'work-conditions': '근무 조건',
  other: '경험 파고들기',
};

/** 물어서는 안 되는 질문(결혼, 나이, 가족 같은 직무와 상관없는 개인 정보)을 받았을 때의 짧은 안내 */
export const OFF_LIMITS_TIP = {
  title: '결혼, 나이, 가족 같은 질문을 받았다면',
  lines: [
    '이런 질문은 일과 상관이 없어서 면접에서 묻지 않는 게 원칙이에요. 그래서 연습 질문에는 넣지 않았어요.',
    '그래도 받았다면 짧게 넘기고 일 이야기로 돌아오면 돼요. "일하는 데 지장은 없어요. 그보다 제가 해 온 일을 말씀드리면…"처럼요.',
    '답하기 싫다면 "개인적인 부분이라 답을 아껴도 될까요?"라고 정중하게 말해도 괜찮아요.',
    '술을 얼마나 마시는지 묻거나 억지로 권한다면 "자리는 즐겁게 함께해요. 술은 제가 마실 수 있는 만큼만 마셔요"처럼 자리는 함께하되 양은 내가 정한다고 말하면 돼요.',
  ],
};

// 물어서는 안 되는 질문 (채용절차법, 고령자고용법상 직무와 무관한 개인 정보)
const OFF_LIMITS = /결혼|배우자|남자\s*친구|여자\s*친구|애인|연애|자녀|아이(는|를|가)|출산|임신|육아|나이|연세|몇\s*살|종교|부모님|가족|형제|고향|출신\s*지역|재산|외모|키가|몸무게/;

// 음주 자체를 묻는 질문 (회식 참여와 달리 연습 질문으로 넣지 않는다). "기술", "학술"처럼 술이 든 낱말은 빼고 본다
const DRINKING = /주량|음주|소주|맥주|폭탄주|(^|[^기학예수미상마무저서진논구화])술(을|은|이|도|자리에서)?\s*(잘|얼마나|좀|많이|자주|드시|마시|좋아|센|세)/;

/** 연습 질문으로 만들면 안 되는 질문인지 (물어서는 안 되는 개인 정보, 음주 자체를 묻는 질문) */
export function isOffLimitsQuestion(text: string): boolean {
  return OFF_LIMITS.test(text) || DRINKING.test(text);
}

// 지방 발령, 주말 근무, 출장, 회식 같은 근무 조건 질문이 흔한 직무
const SALES_ROLE = /영업|세일즈|sales|\bMD\b|머천다이저|유통|매장\s*관리|점포|가맹|슈퍼바이저|\bSV\b|\bAE\b|key\s*account/i;
const FIELD_ROLE = /생산|제조|공장|품질|설비|공정|물류|현장|건설|시공|플랜트|간호|서비스\s*엔지니어|정비|운영\s*관리/;
// 공고에 적힌 근무 조건
const POSTING_CONDITIONS: [RegExp, string][] = [
  [/지방\s*(근무|발령)|전국\s*(근무|단위)|순환\s*근무|근무지\s*(변경|이동)|발령|지점\s*근무|지역\s*배치/, '지방 발령'],
  [/주말\s*(근무|출근)|토요일\s*근무|휴일\s*근무|주말\s*행사/, '주말 근무'],
  [/교대\s*근무|[23]\s*교대|야간\s*근무|4조\s*3교대/, '교대 근무'],
  [/출장|외근|파견/, '출장'],
];

/**
 * 근무 조건 질문(지방 발령, 주말 근무, 출장, 교대, 회식)을 연습으로 넣을지와 어떤 조건인지.
 * 공고에 그런 조건이 적혀 있거나, 영업이나 현장 직무일 때만 고른다. 아무것도 없으면 빈 배열이라 근무 조건 질문은 만들지 않는다
 */
export function workConditionHints(a: { role?: string; postingText?: string; desiredRoles?: string[] }): string[] {
  const roles = [a.role ?? '', ...(a.desiredRoles ?? [])].join(' ');
  const posting = a.postingText ?? '';
  const out = new Set<string>();
  for (const [re, name] of POSTING_CONDITIONS) if (re.test(posting)) out.add(name);
  if (SALES_ROLE.test(roles)) ['지방 발령', '주말 근무', '출장', '회식'].forEach((x) => out.add(x));
  if (FIELD_ROLE.test(roles)) ['지방 발령', '교대 근무'].forEach((x) => out.add(x));
  if (/회식/.test(posting)) out.add('회식');
  return [...out];
}

const filled = (s?: string) => !!s && s.trim().length > 0;

/**
 * 곤란한 질문을 고를 만큼 이력이 있는지.
 * 경험 카드, 이력서 원문, 학력 중 하나라도 있어야 한다 (희망 직무만으로는 이력에서 나올 질문을 고를 수 없다)
 */
export function toughReady(p: Profile): boolean {
  const cards = p.experiences.filter((e) => filled(e.title) && (filled(e.period) || filled(e.org) || filled(e.situation) || filled(e.action)));
  const school = (p.resumeInfo?.education ?? []).some((e) => filled(e.school));
  return cards.length > 0 || (p.resumeText ?? '').trim().length >= 40 || school;
}

const STAGE_TEXT: Record<Profile['careerStage'], string> = { student: '재학생', 'new-grad': '졸업 예정 또는 갓 졸업한 신입', junior: '경력 1~3년', mid: '경력 4~7년', senior: '경력 8년 이상', '': '' };

/**
 * 곤란한 질문을 고를 때 넘기는 이력 요약.
 * 이름, 생년월일, 연락처, 사진은 넣지 않는다 (나이나 개인 사정을 묻는 질문이 나오지 않게)
 */
export function toughDigest(p: Profile): string {
  const lines: string[] = [];
  if (p.careerStage) lines.push(`경력 단계: ${STAGE_TEXT[p.careerStage]}`);
  if (p.desiredRoles.length) lines.push(`희망 직무: ${p.desiredRoles.join(', ')}`);
  if (p.skills.length) lines.push(`기술/도구: ${p.skills.join(', ')}`);
  if (p.certifications?.length) lines.push(`자격증: ${p.certifications.map((c) => `${c.name}${c.date ? ` (${c.date})` : ''}`).join(', ')}`);
  for (const e of p.resumeInfo?.education ?? []) {
    if (!filled(e.school)) continue;
    lines.push(`학력 - ${[e.school, e.major, e.period].map((x) => x.trim()).filter(Boolean).join(', ')}${filled(e.note) ? ` (${e.note.trim()})` : ''}`);
  }
  for (const e of p.experiences) {
    if (!filled(e.title)) continue;
    const head = [e.org, e.period].map((x) => x.trim()).filter(Boolean).join(', ');
    const body = [e.situation, e.action, e.result].map((x) => x.trim()).filter(Boolean).join(' / ');
    lines.push(`경험 - ${e.title.trim()}${head ? ` (${head})` : ''}${body ? `: ${body}` : ''}`);
  }
  if (p.motivation.trim()) lines.push(`지원 동기/커리어 목표: ${p.motivation.trim()}`);
  if (p.resumeText.trim()) lines.push(`이력서 원문:\n${p.resumeText.trim().slice(0, 8000)}`);
  return lines.join('\n');
}

/** 같은 이력과 공고로 이미 받은 질문인지 알아보는 짧은 값 */
export function toughKey(digest: string, company = '', role = ''): string {
  const text = `${digest}\n${company}\n${role}`;
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return `${text.length}:${h}`;
}

const MOTIVATION_KINDS = new Set<ToughKind>(['career-change', 'major-change', 'leaving-reason']);
const DEFAULT_CHECK = '변명처럼 길어지지 않고, 사실을 짧게 인정한 뒤 배운 점과 지금 지원으로 이어 가는지 봐 주세요.';
/** 답변 평가가 종류마다 무엇을 볼지 */
const KIND_CHECK: Partial<Record<ToughKind, string>> = {
  'leaving-reason': '전 회사 험담이나 꾸민 이유 없이, 사실인 이유를 다음 회사에서 하고 싶은 일 쪽으로 말하는지 봐 주세요. 꼬리질문 한두 번에도 흔들리지 않을 만큼 구체적인지도 봐 주세요.',
  'title-role': '직함을 변명하지 않고, 실제로 맡은 일과 결정한 범위를 예시 하나로 담담하게 보여 주는지 봐 주세요.',
  'seniority-depth': '부족한 경험을 부풀리지 않고, 해 본 것과 아직 안 해 본 것을 나눠 말한 뒤 채울 계획을 말하는지 봐 주세요.',
  'sales-pressure': '결과를 숨기거나 남의 결정을 내 판단처럼 꾸미지 않고, 내가 한 일과 결정한 범위를 정확히 나눠 말하는지 봐 주세요.',
  'work-conditions': '"네, 다 괜찮아요"로만 끝내지 않고, 가능한 범위와 조건을 솔직하게 말한 뒤 적응할 계획이나 마음가짐을 붙이는지 봐 주세요.',
};

/**
 * 곤란한 질문을 모의면접 질문으로 바꾼다.
 * - basis에는 왜 나올지(사용자에게 보이는 한 줄)를, intent에는 면접관이 알고 싶은 것과 답의 방향을 넣는다 (답변 평가가 이걸 보고 짚는다)
 * - 곤란한 질문은 짧고 담백하게 답하는 게 좋아서 권장 시간은 60초
 */
export function toughSessionQuestions(list: ToughQuestion[]): InterviewQuestion[] {
  return list
    .filter((q) => q.text.trim() && !isOffLimitsQuestion(q.text))
    .slice(0, 5)
    .map((q, i) => ({
      id: `tough${i + 1}`,
      text: q.text.trim(),
      category: MOTIVATION_KINDS.has(q.kind) ? 'motivation' : q.kind === 'work-conditions' ? 'culture' : q.kind === 'sales-pressure' ? 'situation' : 'experience',
      intent: [q.intent.trim(), q.direction.length ? `좋은 답의 방향: ${q.direction.join(' → ')}` : '', q.avoid.trim() ? `피할 답: ${q.avoid.trim()}` : '', KIND_CHECK[q.kind] ?? DEFAULT_CHECK]
        .filter(Boolean)
        .join(' '),
      traitsProbed: ['솔직함', '자기 이해'],
      timeLimitSec: 60,
      fromPastQuestion: false,
      basis: q.why.trim() || null,
      askedBy: null,
    }));
}
