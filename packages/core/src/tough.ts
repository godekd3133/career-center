import { z } from 'zod';
import type { InterviewQuestion } from './schemas.ts';
import type { Profile } from './types.ts';

/**
 * 나만의 곤란한 질문: 공백기, 계약 만료, 짧은 근무, 전공 변경처럼 내 이력 때문에 받을 만한 곤란한 질문을 AI가 고르고,
 * 모의면접 질문 세트로 바꿔 바로 연습한다.
 * - 어떤 질문이 나올지는 AI가 정한다. 여기서는 이력 요약 만들기, 이력이 비었는지 보기, 면접 질문으로 바꾸기만 한다
 * - 결혼, 나이, 가족처럼 물어서는 안 되는 질문은 연습 질문으로 만들지 않고 짧은 대처 안내만 보여 준다
 */

export const ToughKind = z.enum(['gap', 'contract-end', 'short-tenure', 'major-change', 'job-hops', 'grades', 'career-change', 'posting-gap', 'other']);
export type ToughKind = z.infer<typeof ToughKind>;

export const ToughQuestions = z.object({
  questions: z
    .array(
      z.object({
        id: z.string(),
        kind: ToughKind.catch('other').describe('gap 공백기, contract-end 계약 만료, short-tenure 짧은 근무, major-change 전공과 다른 직무, job-hops 잦은 이직, grades 학점, career-change 다른 직무 지원 이유, posting-gap 공고 요건에 비해 비는 경험, other 이력 속 일을 파고드는 질문'),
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
  other: '경험 파고들기',
};

/** 물어서는 안 되는 질문(결혼, 나이, 가족 같은 직무와 상관없는 개인 정보)을 받았을 때의 짧은 안내 */
export const OFF_LIMITS_TIP = {
  title: '결혼, 나이, 가족 질문을 받았다면',
  lines: [
    '이런 질문은 일과 상관이 없어서 면접에서 묻지 않는 게 원칙이에요. 그래서 연습 질문에는 넣지 않았어요.',
    '그래도 받았다면 짧게 넘기고 일 이야기로 돌아오면 돼요. "일하는 데 지장은 없어요. 그보다 제가 해 온 일을 말씀드리면…"처럼요.',
    '답하기 싫다면 "개인적인 부분이라 답을 아껴도 될까요?"라고 정중하게 말해도 괜찮아요.',
  ],
};

// 물어서는 안 되는 질문 (채용절차법, 고령자고용법상 직무와 무관한 개인 정보)
const OFF_LIMITS = /결혼|배우자|남자\s*친구|여자\s*친구|애인|연애|자녀|아이(는|를|가)|출산|임신|육아|나이|연세|몇\s*살|종교|부모님|가족|형제|고향|출신\s*지역|재산|외모|키가|몸무게/;

/** 연습 질문으로 만들면 안 되는 질문인지 */
export function isOffLimitsQuestion(text: string): boolean {
  return OFF_LIMITS.test(text);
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
      category: q.kind === 'career-change' || q.kind === 'major-change' ? 'motivation' : 'experience',
      intent: [q.intent.trim(), q.direction.length ? `좋은 답의 방향: ${q.direction.join(' → ')}` : '', q.avoid.trim() ? `피할 답: ${q.avoid.trim()}` : '', '변명처럼 길어지지 않고, 사실을 짧게 인정한 뒤 배운 점과 지금 지원으로 이어 가는지 봐 주세요.']
        .filter(Boolean)
        .join(' '),
      traitsProbed: ['솔직함', '자기 이해'],
      timeLimitSec: 60,
      fromPastQuestion: false,
      basis: q.why.trim() || null,
      askedBy: null,
    }));
}
