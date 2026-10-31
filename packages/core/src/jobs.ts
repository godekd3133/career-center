import { z } from 'zod';
import type { Goal } from './journey.ts';
import type { Profile } from './types.ts';

/**
 * 채용공고: 추천, 목록, 새 공고 알림.
 * 공고는 YIO가 모은 것을 서버가 읽어 와 이 모양으로 바꿔 준다.
 */

export interface JobPosting {
  id: string;
  company: string;
  /** 회사 이름 머리표 같은 군더더기를 걷어 낸 직무 이름 */
  role: string;
  location: string;
  /** 정규직, 계약직 등 */
  employment: string;
  /** 신입, 3년↑ 등. 모르면 빈 문자열 */
  career: string;
  /** 채용 사이트가 붙인 직무 분류 (개발, 백엔드 개발 등) */
  fields: string[];
  skills: string[];
  source: string;
  url: string;
  deadline: string | null;
  postedAt: string;
  /** 처음 모은 시각. 새 공고인지 가를 때 쓴다 */
  collectedAt: string;
  /** 회사 동그라미 색 */
  color: string;
  postingText: string;
  /** 본문이나 자격요건을 가져왔는지. 없으면 원문을 붙여 넣어야 필수 요건을 짚을 수 있다 */
  hasDetail: boolean;
  /** 공고 본문 그림 (대기업 공고는 내용을 그림으로 올리는 경우가 많다) */
  images?: string[];
  /** 기업 규모. 모르면 없음 */
  size?: CompanySize | null;
}

export type CompanySize = '대기업' | '중견기업' | '중소기업' | '스타트업' | '공공기관' | '외국계';

/** 기업 규모 순서 (정렬용). 모르는 회사는 맨 뒤 */
export const SIZE_ORDER: Record<CompanySize, number> = { 대기업: 0, 공공기관: 1, 외국계: 2, 중견기업: 3, 중소기업: 4, 스타트업: 5 };

// 공정위 대기업집단에 드는 그룹 이름으로 시작하는 회사 (계열사로 보이는 것)
const MAJOR_GROUPS = ['삼성', 'SK', 'LG', '엘지', '롯데', '포스코', 'POSCO', '한화', 'GS', 'HD현대', '현대자동차', '현대모비스', '현대건설', '현대백화점', '현대제철', '기아', '신세계', '이마트', 'CJ', '씨제이', 'KT', '케이티', '카카오', '네이버', 'NAVER', '쿠팡', '두산', 'LS', '효성', '코오롱', '한진', '대한항공', '아모레퍼시픽', '농협', 'NH', '하나', 'KB', '신한', '우리은행', '미래에셋', '셀트리온', 'HMM', '에쓰오일', 'S-OIL', '넥슨', '엔씨소프트', '넷마블', '크래프톤', '하이브', 'KCC', 'OCI', 'DB', 'DL', '영풍', '태광'];
/** 회사 이름만으로 짐작할 수 있는 규모 (공공기관, 큰 그룹 계열사). 모르면 null */
export function sizeHint(company: string): CompanySize | null {
  const n = company.replace(/\(주\)|㈜|주식회사|\s/g, '');
  if (/(공사|공단|진흥원|개발원|평가원|관리원|재단법인|연구원|공기업|청$|시청|구청|도청|대학교병원)/.test(n)) return '공공기관';
  if (MAJOR_GROUPS.some((g) => n.toUpperCase().startsWith(g.toUpperCase()) && n.length <= g.length + 12)) return '대기업';
  return null;
}

export type JobSort = 'fit' | 'newest' | 'deadline' | 'size';

/**
 * 공고 정렬: 추천순(나와 맞는 정도), 최신순, 마감 임박순, 기업 규모순.
 * 마감된 공고는 뺀다. 마감일을 모르는 공고(상시)는 마감 임박순에서 맨 뒤.
 */
export function sortJobs<T extends JobPosting>(jobs: T[], sort: JobSort, interest: JobInterest | null, now = new Date()): T[] {
  const fit = (j: T) => ('score' in j && typeof (j as unknown as ScoredJob).score === 'number' ? (j as unknown as ScoredJob).score : interest ? scoreJob(j, interest, now).score : 0);
  const time = (j: T) => Date.parse(j.collectedAt || j.postedAt) || 0;
  const due = (j: T) => {
    const d = dday(j.deadline, now);
    return d === '상시' ? Infinity : d === '오늘 마감' ? 0 : Number(d.replace('D-', '')) || Infinity;
  };
  const sizeRank = (j: T) => (j.size ? SIZE_ORDER[j.size] : 9);
  const live = jobs.filter((j) => dday(j.deadline, now) !== '마감');
  const by: Record<JobSort, (a: T, b: T) => number> = {
    fit: (a, b) => fit(b) - fit(a) || time(b) - time(a),
    newest: (a, b) => time(b) - time(a),
    deadline: (a, b) => due(a) - due(b) || fit(b) - fit(a),
    size: (a, b) => sizeRank(a) - sizeRank(b) || fit(b) - fit(a),
  };
  return [...live].sort(by[sort]);
}

/** 공고 기간 "10월 16일 ~ 11월 14일". 마감일이 없으면 "10월 16일부터 상시" */
export function postingPeriod(j: Pick<JobPosting, 'postedAt' | 'collectedAt' | 'deadline'>, now = new Date()): string {
  const fmt = (iso: string) => {
    const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.getFullYear() !== now.getFullYear() ? `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일` : `${d.getMonth() + 1}월 ${d.getDate()}일`;
  };
  const start = fmt(j.postedAt || j.collectedAt);
  const end = dday(j.deadline, now) === '상시' ? '' : j.deadline ? fmt(j.deadline) : '';
  if (start && end) return `${start} ~ ${end}`;
  if (start) return `${start}부터 상시`;
  if (end) return `${end}까지`;
  // 올린 날을 모르는 상시 공고 (회사 채용 사이트)
  return dday(j.deadline, now) === '상시' ? '상시 채용' : '';
}

export interface ScoredJob extends JobPosting {
  score: number;
  /** 왜 맞는지 사용자에게 보여 줄 짧은 문장들 */
  reasons: string[];
}

/** 추천에 쓰는 내 정보. 서버에는 이것만 보낸다 */
export const JobInterest = z.object({
  roles: z.array(z.string().max(40)).max(6),
  skills: z.array(z.string().max(30)).max(16),
  careerStage: z.enum(['student', 'new-grad', 'junior', 'mid', 'senior', '']),
  location: z.string().max(20).default(''),
});
export type JobInterest = z.infer<typeof JobInterest>;

/** 화면에 보일 회사 이름: (주), ㈜, 주식회사 같은 법인 표기를 뺀다 */
export function companyName(company: string): string {
  return company.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사|\(재\)|\(사\)/g, '').replace(/\s+/g, ' ').trim() || company.trim();
}

const BLANK = /^(미입력|미정|미기재|없음|정보\s*없음|해당\s*없음|null|undefined|n\/a|-+)$/i;
/** 채용 사이트가 빈 칸에 넣어 두는 말("미입력", "-")은 빈 문자열로 */
export function filled(value: string | null | undefined): string {
  const v = (value ?? '').trim();
  return BLANK.test(v) ? '' : v;
}

/** 받침에 맞춰 조사를 붙인다: withJosa('개발', '과', '와') → '개발과' */
export function withJosa(word: string, batchim: string, none: string): string {
  const w = word.trim();
  const c = w.charCodeAt(w.length - 1);
  if (c >= 0xac00 && c <= 0xd7a3) return w + ((c - 0xac00) % 28 ? batchim : none);
  // 영문이나 숫자로 끝나면 읽는 소리를 알 수 없어 받침 없는 쪽으로 둔다
  return w + none;
}

const uniq = (list: string[]) => [...new Map(list.map((s) => [s.trim().toLowerCase(), s.trim()])).values()].filter(Boolean);

/**
 * 공고 제목에서 직무 이름만 남긴다: "[신입] Java/Spring 웹 개발자 채용 (경력 3년↑)" → "Java/Spring 웹 개발자"
 * 목표의 직무는 공고 제목을 그대로 쓴 경우가 많아서, 추천 검색어와 이유 문장에 쓰기 전에 다듬는다.
 */
export function roleKeyword(role: string): string {
  const t = role
    .replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】/g, ' ')
    .replace(/(신입|경력|인턴|정규직|계약직|채용|모집|구인|공고|담당자?)(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length >= 2 ? t : role.trim();
}

/** 목표에 넣을 직무 이름: 맨 앞의 [신입], [경력] 같은 꼬리표만 뗀다 ("[신입] Java/Spring 웹 개발자" → "Java/Spring 웹 개발자") */
export function roleTitle(role: string): string {
  return role.replace(/^(\s*(\[[^\]]*\]|【[^】]*】))+\s*/, '').trim() || role.trim();
}

/** 프로필과 목표에서 공고 추천에 쓸 관심사를 뽑는다 */
export function jobInterest(profile: Profile, goals: Goal[] = []): JobInterest {
  return {
    roles: uniq([...profile.desiredRoles, ...goals.map((g) => roleKeyword(g.role))]).slice(0, 6),
    // 내가 적은 기술에 경험 카드에서 쓴 기술을 더한다 (지금까지의 경험으로 맞는 공고를 찾는다)
    skills: uniq([...profile.skills, ...profile.experiences.flatMap((c) => c.skills ?? [])]).slice(0, 16),
    careerStage: profile.careerStage,
    location: '',
  };
}

export function hasInterest(i: JobInterest) {
  return i.roles.length > 0 || i.skills.length > 0;
}

/** "[[[DBA/선릉역/즉시]]]" "[쉐어밸류] 백엔드 리더" 같은 제목을 읽기 좋게 */
export function cleanTitle(title: string, company = ''): string {
  const bare = company.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, '').trim();
  let t = title.replace(/\s+/g, ' ').trim();
  // 맨 앞의 [회사명] 머리표는 회사 이름과 겹치니 뺀다
  t = t.replace(/^\[([^\]]+)\]\s*/, (m, inner: string) => (bare && (inner.includes(bare) || bare.includes(inner.trim())) ? '' : m));
  // 제목 맨 앞에 회사 이름을 또 적은 경우
  for (const name of [company.trim(), bare]) if (name && t.startsWith(name) && t.length > name.length + 2) t = t.slice(name.length).trim();
  // 앞 번호("38. ")와 뒤에 붙은 "-회사명"
  t = t.replace(/^\d{1,3}\.\s+/, '');
  for (const name of [company.trim(), bare]) if (name) t = t.replace(new RegExp(`\\s*[-–|]\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(\\(주\\)|㈜)?\\s*$`), '');
  // 겹겹 괄호는 한 겹으로
  t = t.replace(/[[\]]{2,}/g, (m) => (m.includes('[') ? '[' : ']')).replace(/^\[([^\]]+)\]$/, '$1');
  return t.trim() || title.trim();
}

/** 마감까지 남은 날 */
export function dday(deadline: string | null, now = new Date()): string {
  if (!deadline) return '상시';
  const d = new Date(`${deadline.slice(0, 10)}T23:59:59`);
  if (Number.isNaN(d.getTime())) return '상시';
  const days = Math.ceil((d.getTime() - now.getTime()) / 86400000) - 1;
  if (days < 0) return '마감';
  // 1년 넘게 남은 마감일은 사이트가 임시로 넣은 값이라 상시로 본다
  if (days > 365) return '상시';
  if (days === 0) return '오늘 마감';
  return `D-${days}`;
}

const GENERIC = new Set(['개발자', '개발', '담당', '담당자', '채용', '모집', '직원', '신입', '경력', '사원', '정규직', '엔지니어', '매니저', '및', '분야']);
const tokens = (s: string) => {
  const words = s
    .toLowerCase()
    .split(/[\s/,()[\]·.\-_]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !GENERIC.has(t));
  // 붙여 쓴 한글 직무(영업관리, 해외영업)는 앞 두 글자도 본다 (영업관리 → 영업)
  const heads = words.filter((w) => /^[가-힣]{4,}$/.test(w)).map((w) => w.slice(0, 2)).filter((h) => !GENERIC.has(h));
  return [...new Set([...words, ...heads])];
};

/** 경력 표기에서 최소 연차. 신입이나 무관이면 0, 그냥 "경력"이면 1, 모르면 null */
export function minYears(career: string): number | null {
  if (!career) return null;
  if (/신입|무관|인턴|주니어|junior/i.test(career)) return 0;
  const m = career.match(/(\d+)\s*년/);
  if (m) return Number(m[1]);
  return /경력/.test(career) ? 1 : null;
}

/** 채용 사이트가 경력을 비워 두면 제목에서 찾는다 ("6년 이상", "(경력)", "신입") */
export function careerOf(career: string, title: string): string {
  if (career) return career;
  const y = title.match(/(\d+)\s*년\s*(이상|↑)/);
  if (y) return `${y[1]}년↑`;
  if (/신입/.test(title)) return /경력/.test(title) ? '신입, 경력' : '신입';
  if (/경력|시니어|senior|\bsr\.?(\s|$)|리드|lead\b|팀장/i.test(title)) return '경력';
  if (/주니어|junior|\bjr\.?(\s|$)/i.test(title)) return '주니어';
  if (/인턴/.test(title)) return '인턴';
  return '';
}

const STAGE_YEARS: Record<JobInterest['careerStage'], [number, number]> = {
  '': [0, 99],
  student: [0, 0],
  'new-grad': [0, 0],
  junior: [0, 3],
  mid: [2, 8],
  senior: [5, 99],
};

/** Staff, Lead, 팀장처럼 연차가 높은 사람을 찾는 직함인지. Product Manager 같은 직무 이름은 빼고 본다 */
export function seniorTitle(role: string): boolean {
  // Group, Senior, Lead가 붙은 PM은 경력자 자리로 본다
  const t = role.toLowerCase().replace(/(?<!(group|senior|lead|principal|head of)\s+)(product|project|program)\s+manager/g, ' ');
  return /\b(staff|principal|lead|head|director|senior|sr|vp|manager)\b|시니어|리드|팀장|파트장|실장|본부장|수석|책임/.test(t);
}

/** 공고 하나가 나와 얼마나 맞는지. 점수가 낮으면 추천하지 않는다 */
export function scoreJob(job: JobPosting, i: JobInterest, now = new Date()): ScoredJob {
  const reasons: string[] = [];
  let score = 0;
  if (dday(job.deadline, now) === '마감') return { ...job, score: -100, reasons };

  const title = job.role.toLowerCase();
  const fields = job.fields.join(' ').toLowerCase();
  let roleHit = false;
  for (const role of i.roles) {
    const r = role.toLowerCase().trim();
    if (r && title.includes(r)) {
      score += 45;
      reasons.push(`찾고 있는 ${role} 자리예요`);
      roleHit = true;
      break;
    }
  }
  if (!roleHit) {
    for (const role of i.roles) {
      const hit = tokens(role).find((t) => title.includes(t) || fields.includes(t));
      if (hit) {
        score += title.includes(hit) ? 25 : 15;
        // 영문으로 끝나는 직무(AI/ML)도 있어서 조사가 붙지 않는 문장으로 쓴다
        reasons.push(`찾고 있는 ${role} 일과 가까워요`);
        roleHit = true;
        break;
      }
    }
  }

  const hay = `${job.role} ${job.skills.join(' ')} ${job.postingText}`.toLowerCase();
  const skillHits = i.skills.filter((s) => {
    const k = s.toLowerCase();
    return k.length >= 2 ? hay.includes(k) : false;
  });
  if (skillHits.length) {
    score += Math.min(3, skillHits.length) * 9;
    reasons.push(`${skillHits.slice(0, 3).join(', ')} 경험을 살릴 수 있어요`);
  }
  // 직무도 기술도 안 맞으면 추천하지 않는다
  if (!roleHit && !skillHits.length) return { ...job, score: 0, reasons: [] };

  const need = minYears(job.career);
  const [lo, hi] = STAGE_YEARS[i.careerStage];
  // 경력 단계보다 높은 연차를 바라거나, 시니어 직함인 공고는 추천하지 않는다
  if (need !== null && i.careerStage && need > hi) return { ...job, score: 0, reasons: [] };
  if (hi <= 3 && i.careerStage && seniorTitle(job.role)) return { ...job, score: 0, reasons: [] };
  if (need !== null && i.careerStage) {
    if (need === 0 && hi <= 1) {
      score += 15;
      reasons.push('신입도 지원할 수 있어요');
    } else if (need >= lo) score += 8;
  }

  const dd = dday(job.deadline, now);
  if (dd === '오늘 마감' || /^D-[1-3]$/.test(dd)) reasons.push('곧 마감해요');
  // 요건까지 있는 공고는 회사 맞춤 준비에 바로 쓸 수 있어 조금 앞에 둔다
  if (job.hasDetail) score += 6;
  const age = now.getTime() - Date.parse(job.collectedAt || job.postedAt);
  if (age >= 0 && age < 3 * 86400000) {
    score += 5;
    reasons.push('새로 올라왔어요');
  }
  return { ...job, score, reasons };
}

/** 점수순으로 줄 세우고 추천할 만한 것만 남긴다 */
export function rankJobs(jobs: JobPosting[], i: JobInterest, now = new Date(), min = 20): ScoredJob[] {
  return dedupeJobs(jobs)
    .map((j) => scoreJob(j, i, now))
    .filter((j) => j.score >= min)
    .sort((a, b) => b.score - a.score || Number(b.hasDetail) - Number(a.hasDetail) || Date.parse(b.collectedAt || b.postedAt) - Date.parse(a.collectedAt || a.postedAt));
}

const normCompany = (c: string) => c.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사|\s/g, '').toLowerCase();
const normRole = (r: string) => r.replace(/[\s[\]()·,/-]/g, '').toLowerCase();

/**
 * 마지막으로 확인한 때(since) 뒤에 새로 올라온 공고인지.
 * 회사 채용 사이트 공고(career-)는 올린 날짜만 알아서 날짜 단위로 보고, 올린 날을 모르면 새 공고로 치지 않는다.
 */
export function isNewSince(j: Pick<JobPosting, 'id' | 'postedAt' | 'collectedAt'>, since: number): boolean {
  if (j.id.startsWith('career-')) {
    if (!j.postedAt) return false;
    const day = new Date(since + 9 * 3600_000).toISOString().slice(0, 10);
    return j.postedAt.slice(0, 10) >= day;
  }
  return Date.parse(j.collectedAt) > since;
}

/** 회사와 직무 이름이 같은 공고인지 (채용 사이트만 다른 경우) */
export function sameJob(a: Pick<JobPosting, 'company' | 'role'>, b: Pick<JobPosting, 'company' | 'role'>): boolean {
  return normCompany(a.company) === normCompany(b.company) && normRole(a.role) === normRole(b.role);
}

/** 같은 공고가 여러 채용 사이트에 올라오면 하나만 남긴다. 요건까지 있는 쪽을 고른다 */
export function dedupeJobs<T extends JobPosting>(jobs: T[]): T[] {
  const byKey = new Map<string, T>();
  const ids = new Set<string>();
  for (const j of jobs) {
    if (ids.has(j.id)) continue;
    ids.add(j.id);
    const key = `${normCompany(j.company)}|${normRole(j.role)}`;
    const prev = byKey.get(key);
    if (!prev || (!prev.hasDetail && j.hasDetail)) byKey.set(key, j);
  }
  return [...byKey.values()];
}

/**
 * 이 공고에서 살릴 수 있는 내 경험 카드. 카드의 기술이 공고에 나오면 그 카드를 고른다.
 * 서버에는 카드 내용을 보내지 않고, 앱 안에서만 이유 문장을 붙인다.
 */
export function experienceFor(job: JobPosting, cards: { title: string; skills?: string[] }[]): { title: string } | null {
  const hay = `${job.role} ${job.skills.join(' ')} ${job.postingText}`.toLowerCase();
  let best: { title: string; hits: number } | null = null;
  for (const c of cards) {
    const hits = (c.skills ?? []).filter((k) => k.length >= 2 && hay.includes(k.toLowerCase())).length;
    if (hits && (!best || hits > best.hits)) best = { title: c.title, hits };
  }
  return best ? { title: best.title } : null;
}

/** 경험 카드와 이어지는 공고면 그 이유를 맨 앞에 붙인다 */
export function withExperienceReason<T extends JobPosting & { reasons?: string[] }>(job: T, cards: { title: string; skills?: string[] }[]): T {
  const card = experienceFor(job, cards);
  if (!card) return job;
  const title = card.title.length > 18 ? `${card.title.slice(0, 17).trimEnd()}…` : card.title;
  return { ...job, reasons: [`"${title}" 경험을 살릴 수 있어요`, ...(job.reasons ?? [])] };
}

/** 검색어 묶음: 직무마다 하나, 직무가 없으면 기술로 */
export function interestQueries(i: JobInterest): string[] {
  const q = [...i.roles.slice(0, 3)];
  if (q.length < 2) q.push(...i.skills.slice(0, 3 - q.length));
  return uniq(q).slice(0, 4);
}

/** 이미 목표로 만든 공고인지: 원문 주소가 같거나, 회사와 직무 이름이 같다 */
export function isGoalJob(job: Pick<JobPosting, 'company' | 'role' | 'url'>, goals: Pick<Goal, 'company' | 'role' | 'posting'>[]): boolean {
  return goals.some(
    (g) => (!!g.posting?.url && g.posting.url === job.url) || (normCompany(g.company) === normCompany(job.company) && normRole(roleKeyword(g.role)) === normRole(roleKeyword(job.role))),
  );
}

/** 경력 조건으로 거른다. 사이트가 경력을 비워 둔 공고는 남긴다 */
export function careerFits(job: JobPosting, want: string): boolean {
  if (!want) return true;
  const y = minYears(job.career);
  if (y === null) return true;
  if (want === '신입') return y === 0;
  if (want === '경력') return y >= 1 || /경력/.test(job.career);
  return true;
}
