import type { Experience, Profile } from './types.ts';

/**
 * 이력서 디자인. 고른 템플릿 모양으로 내 정보와 경험 카드를 보여 준다.
 * 내용은 사용자가 적은 것만 옮기고, AI가 새로 쓰지 않는다 (템플릿은 모양만 바꾼다).
 */

export type ResumeTemplateId = 'standard' | 'simple' | 'point' | 'twocol' | 'modern' | 'timeline' | 'classic' | 'free' | 'career';

export const RESUME_TEMPLATES: { id: ResumeTemplateId; name: string; desc: string; color: boolean }[] = [
  { id: 'standard', name: '표준형', desc: '사진과 표로 정리한 한국 기업 기본 양식', color: false },
  { id: 'simple', name: '심플', desc: '흑백 한 단, 어디에 내도 무난해요', color: false },
  { id: 'point', name: '포인트', desc: '제목에만 색을 넣어 깔끔하게', color: true },
  { id: 'twocol', name: '두 단', desc: '왼쪽에 연락처와 기술, 오른쪽에 경험', color: true },
  { id: 'modern', name: '모던', desc: '색 띠 머리글과 카드로 나눈 경험', color: true },
  { id: 'timeline', name: '타임라인', desc: '경험을 시간 순서 선으로 이어 보여 줘요', color: true },
  { id: 'classic', name: '클래식', desc: '명조체와 가운데 머리글로 단정하게', color: false },
  { id: 'free', name: '자유 구성', desc: '칸 크기와 순서를 내 마음대로', color: true },
  { id: 'career', name: '경력기술서', desc: '프로젝트마다 기간, 역할, 한 일, 성과를 표로', color: false },
];

export const RESUME_ACCENTS = ['#3b5bdb', '#0c8599', '#e8590c', '#7048e8', '#c2255c', '#2b2b2b'];

export type ResumeSectionKey = 'intro' | 'experience' | 'education' | 'skills' | 'certs' | 'strengths';

export const RESUME_SECTION_LABEL: Record<ResumeSectionKey, string> = {
  intro: '자기소개',
  experience: '경험',
  education: '학력',
  skills: '기술',
  certs: '자격증',
  strengths: '강점',
};
const SECTION_KEYS = Object.keys(RESUME_SECTION_LABEL) as ResumeSectionKey[];

export interface ResumeEducation {
  id: string;
  school: string;
  major: string;
  period: string;
  note: string;
}

/** 이력서 디자인에서 고르고 적은 것. 프로필에 함께 저장한다 */
export interface ResumeInfo {
  template: ResumeTemplateId;
  accent: string;
  /** 이름 아래 한 줄 (예: 데이터 분석가 지원) */
  headline: string;
  intro: string;
  phone: string;
  email: string;
  link: string;
  address: string;
  birth: string;
  /** 작게 줄인 증명사진 (data URL) */
  photo?: string;
  education: ResumeEducation[];
  /** 섹션 순서와 켜기, 자유 구성에서 넓게 쓸지 */
  sections: { key: ResumeSectionKey; on: boolean; wide: boolean }[];
  /** 경험마다 성과 숫자가 있는 줄을 앞으로 뺄지 */
  leadNumbers?: boolean;
  /** 질문에 답하며 이력서 초안을 만든 때 (resumeBuilder.ts) */
  drafted?: string;
}

export function defaultResumeInfo(p: Pick<Profile, 'desiredRoles' | 'motivation'>): ResumeInfo {
  return {
    template: 'standard',
    accent: RESUME_ACCENTS[0],
    headline: p.desiredRoles[0] ?? '',
    intro: p.motivation ?? '',
    phone: '',
    email: '',
    link: '',
    address: '',
    birth: '',
    education: [],
    sections: SECTION_KEYS.map((key) => ({ key, on: true, wide: key === 'intro' || key === 'experience' })),
  };
}

/** 예전에 저장한 값에 새로 생긴 섹션이 빠져 있어도 순서를 지키며 채운다 */
export function resumeSectionOrder(info: Pick<ResumeInfo, 'sections'>): ResumeInfo['sections'] {
  const known = info.sections.filter((s, i) => SECTION_KEYS.includes(s.key) && info.sections.findIndex((x) => x.key === s.key) === i);
  const rest = SECTION_KEYS.filter((k) => !known.some((s) => s.key === k)).map((key) => ({ key, on: true, wide: false }));
  return [...known, ...rest];
}

/** 경력기술서 칸. 경험 카드에서 온 항목만 있다 */
export type ResumeEntryParts = { org: string; period: string; role: string; did: string[]; result: string[] };
export type ResumeEntry = { title: string; meta: string; bullets: string[]; link?: string; parts?: ResumeEntryParts };
export type ResumeBlock =
  | { key: ResumeSectionKey; title: string; wide: boolean; kind: 'text'; text: string }
  | { key: ResumeSectionKey; title: string; wide: boolean; kind: 'entries'; entries: ResumeEntry[] }
  | { key: ResumeSectionKey; title: string; wide: boolean; kind: 'tags'; tags: string[] };

export interface ResumeDoc {
  name: string;
  headline: string;
  photo?: string;
  contacts: { label: string; value: string }[];
  sections: ResumeBlock[];
}

/** 이력서에 넣을 경험 카드. "이력서에 넣기"로 고른 게 있으면 그것만, 하나도 없으면 전부 */
export function resumeExperiences(p: Pick<Profile, 'experiences' | 'resumeDraft'>): Experience[] {
  const picked = (p.resumeDraft ?? []).filter((i) => i.kind === 'experience');
  if (!picked.length) return p.experiences;
  return picked.map((i) => p.experiences.find((e) => e.id === i.sourceId)).filter((e): e is Experience => !!e);
}

export function resumeCerts(p: Pick<Profile, 'certifications' | 'resumeDraft'>): { name: string; date: string }[] {
  const all = p.certifications ?? [];
  const picked = (p.resumeDraft ?? []).filter((i) => i.kind === 'cert');
  if (!picked.length) return all;
  return all.filter((c) => picked.some((i) => i.sourceId === c.name));
}

const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

/** 성과 숫자로 보이는 말 (30%, 1.2배, 3만 명, 120건, 2주 등). "2023년" 같은 연도는 넣지 않는다 */
const FIGURE = /\d[\d,.]*\s*(%|퍼센트|%p|배|명|건|개|원|만|억|천|시간|분|초|일|주|개월|위|점|회|곳|팀|x|X|K|M)|\d+\s*(→|->|에서)\s*\d/;
export function hasFigure(text: string): boolean {
  return FIGURE.test(text);
}

/** 글을 문장으로 나눈다. 줄바꿈과 마침표 뒤에서 자른다 */
export function splitSentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?。])\s+/)
    .map((x) => x.trim().replace(/^[-•·ㆍ*]\s*/, ''))
    .filter(Boolean);
}

/** 성과 숫자가 있는 줄을 앞으로. 나머지 순서는 그대로 둔다 */
export function figuresFirst(lines: string[]): string[] {
  return [...lines.filter(hasFigure), ...lines.filter((l) => !hasFigure(l))];
}

/** 경험 카드 한 장을 이력서 항목으로. 숫자 앞으로 보기면 문장마다 나눠 숫자가 있는 문장부터 */
export function experienceEntry(e: Experience, leadNumbers = false): ResumeEntry {
  const clean = (x: string | undefined) => (x ?? '').trim();
  const fields = [e.situation, e.criteria, e.action, e.collab, e.result].map(clean).filter(Boolean);
  const bullets = leadNumbers ? figuresFirst(fields.flatMap(splitSentences)) : fields;
  const did = [e.situation, e.criteria, e.action, e.collab].map(clean).filter(Boolean);
  const result = clean(e.result) ? [clean(e.result)] : [];
  const parts: ResumeEntryParts = leadNumbers
    ? { org: clean(e.org), period: clean(e.period), role: clean(e.role), did: figuresFirst(did.flatMap(splitSentences)), result: figuresFirst(result.flatMap(splitSentences)) }
    : { org: clean(e.org), period: clean(e.period), role: clean(e.role), did, result };
  return { title: e.title.trim(), meta: [e.org, e.period].map(clean).filter(Boolean).join(', '), bullets, link: e.evidenceUrl || undefined, parts };
}

/**
 * 템플릿이 그릴 이력서 내용. 비어 있는 섹션은 넣지 않는다.
 * experienceIds를 주면 그 카드만 그 순서대로 넣는다 (회사마다 순서를 바꾼 버전)
 */
export function buildResume(p: Profile, info: ResumeInfo, opts: { experienceIds?: string[] } = {}): ResumeDoc {
  const contacts = (
    [
      ['연락처', info.phone],
      ['이메일', info.email],
      ['링크', info.link],
      ['주소', info.address],
      ['생년월일', info.birth],
    ] as const
  )
    .filter(([, v]) => v.trim())
    .map(([label, value]) => ({ label, value: value.trim() }));
  const experiences = opts.experienceIds
    ? opts.experienceIds.map((id) => p.experiences.find((e) => e.id === id)).filter((e): e is Experience => !!e)
    : resumeExperiences(p);
  const blocks: ResumeBlock[] = [];
  for (const s of resumeSectionOrder(info)) {
    if (!s.on) continue;
    const base = { key: s.key, title: RESUME_SECTION_LABEL[s.key], wide: s.wide };
    if (s.key === 'intro' && info.intro.trim()) blocks.push({ ...base, kind: 'text', text: info.intro.trim() });
    if (s.key === 'experience') {
      const entries = experiences
        .filter((e) => e.title.trim())
        .map((e) => experienceEntry(e, !!info.leadNumbers));
      if (entries.length) blocks.push({ ...base, kind: 'entries', entries });
    }
    if (s.key === 'education') {
      const entries = info.education
        .filter((e) => e.school.trim())
        .map((e) => ({ title: e.school.trim(), meta: [e.major, e.period].map((x) => x.trim()).filter(Boolean).join(', '), bullets: e.note.trim() ? [e.note.trim()] : [] }));
      if (entries.length) blocks.push({ ...base, kind: 'entries', entries });
    }
    if (s.key === 'skills') {
      const tags = uniq([...p.skills, ...experiences.flatMap((e) => e.skills)]);
      if (tags.length) blocks.push({ ...base, kind: 'tags', tags });
    }
    if (s.key === 'certs') {
      const tags = resumeCerts(p).map((c) => `${c.name}${c.date ? ` (${c.date})` : ''}`);
      if (tags.length) blocks.push({ ...base, kind: 'tags', tags });
    }
    if (s.key === 'strengths') {
      const tags = uniq(p.strengths);
      if (tags.length) blocks.push({ ...base, kind: 'tags', tags });
    }
  }
  return { name: p.name.trim(), headline: info.headline.trim(), photo: info.photo, contacts, sections: blocks };
}

/** 파일 이름과 글 공유에 쓰는 이력서 전체 글 */
export function resumePlainText(doc: ResumeDoc): string {
  const head = [doc.name, doc.headline, doc.contacts.map((c) => `${c.label} ${c.value}`).join('\n')].filter(Boolean).join('\n');
  const body = doc.sections.map((s) => {
    const inner =
      s.kind === 'text' ? s.text : s.kind === 'tags' ? s.tags.join(', ') : s.entries.map((e) => [e.title + (e.meta ? ` (${e.meta})` : ''), ...e.bullets.map((b) => `- ${b}`)].join('\n')).join('\n\n');
    return `[${s.title}]\n${inner}`;
  });
  return [head, ...body].join('\n\n');
}

export type StandardResumePart = 'basic' | 'strengths' | 'experiences' | 'education' | 'motivation';

/**
 * 표준 이력서의 칸들. 공고마다 이력서와 자소서, 면접 질문이 모두 여기서 출발한다.
 * 칸마다 채웠는지와, 다 채운 정도를 함께 돌려준다
 */
export function standardResumeParts(p: Profile): { parts: { key: StandardResumePart; label: string; done: boolean }[]; percent: number; missing: StandardResumePart[] } {
  const parts: { key: StandardResumePart; label: string; done: boolean }[] = [
    { key: 'basic', label: '희망 직무', done: !!p.careerStage && p.desiredRoles.length > 0 },
    { key: 'strengths', label: '강점과 기술', done: p.strengths.length > 0 && p.skills.length > 0 },
    { key: 'experiences', label: '경험 카드', done: p.experiences.length > 0 },
    { key: 'education', label: '학력', done: !!p.resumeInfo?.education.some((e) => e.school.trim()) },
    { key: 'motivation', label: '이루고 싶은 것', done: !!p.motivation.trim() },
  ];
  const done = parts.filter((x) => x.done).length;
  return { parts, percent: Math.round((done / parts.length) * 100), missing: parts.filter((x) => !x.done).map((x) => x.key) };
}
