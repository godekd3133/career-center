import type { Goal } from './journey.ts';
import type { Profile } from './types.ts';
import { type JobInterest } from './jobs.schema.ts';
import { daysUntil, localDay } from './date.ts';
import { deadlineTimeOf } from './deadlineTime.ts';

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
  /** 마감 시각 HH:MM (공고에 적혀 있을 때만). 밤 12시 마감은 23:59 */
  deadlineTime?: string | null;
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
    const d = dday(j, now);
    return d === '상시' ? Infinity : d === '오늘 마감' ? 0 : Number(d.replace('D-', '')) || Infinity;
  };
  const sizeRank = (j: T) => (j.size ? SIZE_ORDER[j.size] : 9);
  const live = jobs.filter((j) => dday(j, now) !== '마감');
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
  /** 추천 중에서도 특히 잘 맞아서 눈에 띄게 보여 줄 공고 */
  strong?: boolean;
}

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

/** 마감일과, 알면 마감 시각 (공고 서버가 읽은 시각이나 원문) */
export type DeadlineLike = { deadline: string | null; deadlineTime?: string | null; postingText?: string };

/**
 * 마감까지 남은 날. 공고를 통째로 넘기면 마감 시각(오후 6시 같은)까지 보고, 그 시각이 지나면 '마감'.
 * 날짜만 넘기면 그날 밤 12시까지로 센다 (ISO 시각이 붙어 있으면 그 시각).
 */
export function dday(deadline: string | null | DeadlineLike, now = new Date()): string {
  const job: DeadlineLike = typeof deadline === 'object' && deadline !== null ? deadline : { deadline };
  if (!job.deadline) return '상시';
  const day = job.deadline.slice(0, 10);
  const [y, m, d] = day.split('-').map(Number);
  const time = deadlineTimeOf(job) ?? '23:59';
  const [hh, mm] = time.split(':').map(Number);
  const end = new Date(y, m - 1, d, hh, mm, time === '23:59' ? 59 : 0);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(end.getTime())) return '상시';
  if (now.getTime() > end.getTime()) return '마감';
  const days = daysUntil(day, now);
  // 1년 넘게 남은 마감일은 사이트가 임시로 넣은 값이라 상시로 본다
  if (days > 365) return '상시';
  if (days <= 0) return '오늘 마감';
  return `D-${days}`;
}

const GENERIC = new Set(['개발자', '개발', '담당', '담당자', '채용', '모집', '직원', '신입', '경력', '사원', '정규직', '엔지니어', '매니저', '및', '분야']);
const roleWords = (s: string) =>
  s
    .toLowerCase()
    .split(/[\s/,()[\]·.\-_]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !GENERIC.has(t));
/** 붙여 쓴 한글 직무(영업관리, 해외영업)의 앞 두 글자 (영업관리 → 영업). 이것만 맞으면 "가까운 일"로만 본다 */
const roleHeads = (s: string) =>
  roleWords(s)
    .filter((w) => /^[가-힣]{4,}$/.test(w))
    .map((w) => w.slice(0, 2))
    .filter((h) => !GENERIC.has(h));

/**
 * 세부 직무를 공고와 맞추는 방법. 게임처럼 한 분야 안에서 일이 크게 갈리는 직무에 쓴다.
 * - search: 공고 검색어 (검색은 낱말이 모두 든 공고만 찾아서 "개발" 같은 꼬리를 뺀 말로)
 * - same: 제목에 있으면 그 직무 자리로 보는 말
 * - near: 제목에 있으면 가까운 일로 보는 말 (게임 서버 개발 → 백엔드)
 * - gameNear: 게임 회사나 게임 공고일 때만 가까운 일로 보는 말 (시스템 기획, Unity, QA)
 */
export interface RoleMatch {
  search: string[];
  same: string[];
  near?: string[];
  gameNear?: string[];
}

export const ROLE_MATCH: Record<string, RoleMatch> = {
  '게임 클라이언트 개발': {
    search: ['게임 클라이언트', '클라이언트 프로그래머', 'Unity'],
    same: ['게임 클라이언트', '클라이언트 프로그래머', '클라이언트 프로그래밍', 'client programmer', 'game client', '유니티 클라이언트', 'unity 클라이언트', '언리얼 클라이언트', 'unreal 클라이언트', 'ue5 클라이언트'],
    gameNear: ['클라이언트', 'client', 'unity', '유니티', 'unreal', '언리얼', 'ue5', 'ue4', '게임 프로그래머', '게임 개발자'],
  },
  '게임 서버 개발': {
    search: ['게임 서버', '서버 프로그래머', '백엔드'],
    same: ['게임 서버', '서버 프로그래머', '서버 프로그래밍', 'game server', '게임 백엔드'],
    near: ['백엔드', 'backend', 'back-end', '서버 개발', '서버개발', 'server developer', 'server engineer', '서버 엔지니어'],
    gameNear: ['서버', 'server', '게임 프로그래머'],
  },
  '게임 엔진 개발': {
    search: ['엔진 프로그래머', '게임 엔진', '툴 프로그래머'],
    same: ['게임 엔진', '엔진 프로그래머', '엔진 개발', '툴 프로그래머', 'engine programmer', 'tool programmer', '렌더링 프로그래머', '그래픽스 프로그래머', '테크니컬 아티스트'],
    gameNear: ['엔진', 'engine', '툴 개발', '렌더링', 'rendering', '그래픽스', 'graphics'],
  },
  '게임 기획': {
    search: ['게임 기획', '시스템 기획', '전투 기획'],
    same: ['게임 기획', '게임기획', '게임 디자이너', 'game designer', '밸런스 기획', '전투 기획', '퀘스트 기획', '내러티브 디자이너'],
    gameNear: ['시스템 기획', '콘텐츠 기획', '컨텐츠 기획', '시나리오', '밸런스', '기획자', '기획'],
  },
  '레벨 디자인': {
    search: ['레벨 디자인', '레벨 기획'],
    same: ['레벨 디자인', '레벨디자인', '레벨 디자이너', 'level designer', 'level design', '레벨 기획', '맵 기획', '월드 디자인'],
    gameNear: ['레벨', 'level', '맵', '월드'],
  },
  '게임 PD': {
    search: ['게임 PD', '프로젝트 매니저'],
    same: ['게임 pd', '게임 프로듀서', '게임 프로젝트 매니저', '개발 pm', 'game producer'],
    gameNear: ['pd', 'pm', '프로듀서', 'producer', '프로젝트 매니저', 'project manager'],
  },
  '게임 사업 PM': {
    search: ['게임 사업', '사업 PM'],
    same: ['게임 사업', '게임사업', '퍼블리싱 pm', '게임 퍼블리싱 사업'],
    gameNear: ['사업 pm', '사업pm', '사업 기획', '사업기획', '사업 개발', '사업개발', '라이브 사업', 'pm', 'business'],
  },
  '게임 원화': {
    search: ['원화', '컨셉 아트'],
    same: ['게임 원화', '캐릭터 원화', '배경 원화', '원화가', '컨셉 아트', '컨셉아트', '컨셉 아티스트', 'concept art', 'concept artist'],
    gameNear: ['원화', '일러스트', '2d 아트', '2d 디자이너'],
  },
  '게임 3D 아트': {
    search: ['3D 그래픽', '3D 모델러'],
    same: ['3d 캐릭터', '3d 배경', '3d 모델러', '3d 모델링', '3d 아티스트', '3d artist', '3d 그래픽', '캐릭터 모델러', '배경 모델러', '3d 아트'],
    gameNear: ['3d', '모델러', '모델링', '배경 아티스트'],
  },
  '게임 애니메이션': {
    search: ['애니메이터', '3D 애니메이터'],
    same: ['게임 애니메이터', '게임 애니메이션', '3d 애니메이터', '캐릭터 애니메이터', '모션 애니메이터'],
    gameNear: ['애니메이터', 'animator', '애니메이션', 'animation', '모션'],
  },
  '게임 UI 디자인': {
    search: ['게임 UI', 'UI 아티스트'],
    same: ['게임 ui', '게임ui', '게임 ux', 'ui 아티스트', 'ui artist', 'gui 디자이너'],
    gameNear: ['ui', 'ux', 'gui', '2d 디자이너'],
  },
  '게임 이펙트': {
    search: ['이펙트 아티스트', 'VFX'],
    same: ['게임 이펙트', '이펙트 아티스트', '이펙트 디자이너', 'vfx 아티스트', 'vfx artist', 'effect artist', 'fx 아티스트'],
    gameNear: ['이펙트', 'vfx', 'fx'],
  },
  '게임 QA': {
    search: ['게임 QA', 'QA 테스터'],
    same: ['게임 qa', '게임qa', '게임 테스터', '게임 테스트', '모바일게임 qa', 'game qa'],
    gameNear: ['qa', '테스터', 'tester', '테스트', '품질'],
  },
  '게임 운영': {
    search: ['게임 운영', '라이브 운영'],
    same: ['게임 운영', '게임운영', '라이브 운영', '게임 마스터', 'live ops', 'liveops', '라이브옵스'],
    gameNear: ['운영', 'gm', '커뮤니티 매니저', 'cs'],
  },
  '게임 데이터 분석': {
    search: ['게임 데이터', '데이터 분석가'],
    same: ['게임 데이터', '게임 분석', '게임 로그 분석'],
    near: ['데이터 분석', '데이터분석', 'data analyst', '데이터 사이언티스트', 'data scientist'],
    gameNear: ['데이터', 'data', '분석'],
  },
  '게임 마케팅': {
    search: ['게임 마케팅', 'UA 마케터'],
    same: ['게임 마케팅', '게임 마케터', '게임마케팅', '게임 퍼블리싱 마케팅', 'ua 마케터', 'ua 마케팅', 'user acquisition'],
    gameNear: ['마케터', '마케팅', 'marketing', 'marketer', '퍼블리싱', '커뮤니티', 'ua'],
  },
  // 예전에 고를 수 있던 넓은 이름. 이미 고른 사람은 게임 개발 공고를 넓게 받는다
  '게임 개발': {
    search: ['게임 개발', '게임 클라이언트', '서버 프로그래머'],
    same: ['게임 개발', '게임개발', '게임 프로그래머', 'game developer', 'game programmer', '게임 클라이언트', '게임 서버', '클라이언트 프로그래머', '서버 프로그래머', '엔진 프로그래머'],
    gameNear: ['클라이언트', '서버', 'unity', '유니티', 'unreal', '언리얼', '엔진'],
  },
  // 개발과 IT
  '데이터 분석': {
    search: ['데이터 분석', '데이터분석', 'Data Analyst'],
    same: ['데이터 분석', '데이터분석', '데이터 분석가', 'data analyst', 'data analytics', 'analytics', '비즈니스 분석가', 'business analyst', 'bi 분석', '프로덕트 분석가', 'product analyst'],
    near: ['데이터 사이언티스트', 'data scientist', '데이터 과학자'],
  },
  '데이터 사이언티스트': {
    search: ['데이터 사이언티스트', 'Data Scientist', '데이터 과학자'],
    same: ['데이터 사이언티스트', 'data scientist', '데이터 과학자', 'ml 사이언티스트', '머신러닝 사이언티스트', 'applied scientist', 'research scientist'],
    near: ['데이터 분석가', 'data analyst', '머신러닝 엔지니어', 'ml engineer', '추천 시스템', '추천시스템'],
  },
  '임베디드 개발': {
    search: ['임베디드', '펌웨어', 'Embedded'],
    same: ['임베디드', 'embedded', '펌웨어', 'firmware', 'bsp', 'mcu', 'rtos', '디바이스 드라이버', '디바이스드라이버', 'fw 개발'],
    near: ['autosar', '제어 sw', '제어 소프트웨어', '차량 sw', '차량용 sw', '하드웨어 제어'],
  },
  '풀스택 개발': {
    search: ['풀스택', 'Full Stack', '웹 개발자'],
    same: ['풀스택', '풀 스택', 'full stack', 'fullstack', 'full-stack'],
    near: ['웹 개발자', '웹개발자', 'web developer', '웹 개발', '웹 서비스 개발'],
  },
  // 기획과 PM
  '데이터 PM': {
    search: ['데이터 PM', '데이터 기획', '데이터 프로덕트'],
    same: ['데이터 pm', 'data pm', '데이터 기획', '데이터 프로덕트 매니저', 'data product manager', '데이터 플랫폼 기획', '데이터 po', 'data po'],
    near: ['데이터 거버넌스', '데이터 전략', 'bi 기획', '데이터 프로덕트'],
  },
  '운영 기획': {
    search: ['운영 기획', '운영기획', '서비스 운영'],
    same: ['운영 기획', '서비스 운영 기획', '서비스 운영', '비즈니스 운영', 'business operations', 'biz ops', 'bizops', '오퍼레이션 기획'],
    near: ['운영 관리', '플랫폼 운영', '콘텐츠 운영', '컨텐츠 운영', '운영 매니저', 'operation manager', 'operations manager'],
  },
  // 디자인
  '프로덕트 디자인': {
    search: ['프로덕트 디자이너', '프로덕트 디자인', 'Product Designer'],
    same: ['프로덕트 디자이너', '프로덕트 디자인', 'product designer', 'product design'],
    near: ['ux 디자이너', 'ui 디자이너', 'ux/ui', 'ui/ux', 'ux 디자인', 'ui 디자인', '서비스 디자이너', 'uxui', 'uiux'],
  },
  'BX 디자인': {
    search: ['BX 디자이너', 'BX 디자인', '브랜드 디자이너'],
    same: ['bx 디자이너', 'bx 디자인', 'bx designer', '브랜드 경험 디자인', 'brand experience'],
    near: ['브랜드 디자이너', '브랜드 디자인', '브랜딩 디자이너', 'brand designer', 'bi 디자인', 'ci 디자인'],
  },
  '모션 디자인': {
    search: ['모션 디자이너', '모션그래픽', '모션 그래픽'],
    same: ['모션 디자이너', '모션 디자인', '모션그래픽', 'motion designer', 'motion graphic', 'motion graphics'],
    near: ['영상 디자이너', '영상 그래픽', '영상 편집 디자이너'],
  },
  '3D 디자인': {
    search: ['3D 디자이너', '3D 그래픽 디자이너', '3D 모델링'],
    same: ['3d 디자이너', '3d 디자인', '3d 그래픽 디자이너', '3d 모델링', '3d 모델러', '3d 아티스트', '3d artist', '3d designer', 'cg 디자이너', '3d 제너럴리스트'],
    near: ['블렌더', 'blender', '시네마4d', 'cinema 4d', 'c4d', '3d 그래픽', '3d 영상'],
  },
  // 마케팅 (CRM 기획은 CRM 마케팅에서 함께 찾는다)
  '그로스 마케팅': {
    search: ['그로스 마케팅', '그로스 마케터', 'Growth Marketing'],
    same: ['그로스 마케팅', '그로스 마케터', 'growth marketing', 'growth marketer', '그로스 해커', 'growth hacker', '그로스 매니저', 'growth manager'],
    near: ['퍼포먼스 마케팅', '퍼포먼스 마케터', 'crm 마케팅', 'crm 마케터', '디지털 마케팅', '디지털 마케터', 'ua 마케터'],
  },
  'CRM 마케팅': {
    search: ['CRM 마케팅', 'CRM 마케터', 'CRM 기획'],
    same: ['crm 마케팅', 'crm 마케터', 'crm 기획', 'crm 매니저', 'crm marketing', 'crm marketer', '리텐션 마케팅', '라이프사이클 마케팅', 'lifecycle marketing'],
    near: ['그로스 마케팅', '그로스 마케터', '퍼포먼스 마케팅', '퍼포먼스 마케터'],
  },
};

/** 게임 회사 이름 (공고 제목에 "게임"이 없어도 게임 일로 본다) */
const GAME_COMPANIES = ['넥슨', '넷마블', '엔씨소프트', 'ncsoft', '크래프톤', 'krafton', '스마일게이트', '펄어비스', '컴투스', '카카오게임즈', '위메이드', '네오위즈', '데브시스터즈', '시프트업', '그라비티', '웹젠', '엔픽셀', '라인게임즈', '111퍼센트', '슈퍼센트', '베이글코드', '드림에이지', '조이시티', '액션스퀘어', '님블뉴런', '매드엔진', '네오플', '띵소프트', '블루홀', '펍지', '라이엇', '블리자드', '에픽게임즈', '유비소프트', '슈퍼캣', '쿡앱스', '엠게임', '한빛소프트', '원더피플', '썸에이지', '하이퍼그리프', '그리프라인', '넷이즈', '호요버스', '데브캣', '레드랩', '엔드림', '플레이위드', '게임즈'];

/** 게임 회사 공고이거나 게임 일을 하는 공고인지 */
export function gameJob(job: Pick<JobPosting, 'company' | 'role' | 'fields' | 'postingText'>): boolean {
  const co = job.company.replace(/\(주\)|㈜|주식회사|\s/g, '').toLowerCase();
  if (GAME_COMPANIES.some((g) => co.includes(g.toLowerCase()))) return true;
  return /게임|game|mmorpg|rpg|콘솔|스팀|steam|인디\s?개발/i.test(`${job.role} ${job.fields.join(' ')} ${job.postingText.slice(0, 1500)}`);
}

/** 제목에 이 말이 있는지. 영어는 낱말 경계로 ("unity"가 "community"에 걸리지 않게), 한글은 띄어쓰기를 무시하고 */
function titleHasTerm(title: string, term: string): boolean {
  const k = term.toLowerCase().trim();
  if (/^[a-z0-9 +#.\-]+$/.test(k)) return new RegExp(`(^|[^a-z0-9])${k.replace(/[+#.\-]/g, '\\$&').replace(/ /g, '\\s*')}($|[^a-z0-9])`).test(title.toLowerCase());
  return squashSpace(title).includes(squashSpace(k));
}

/** 이 직무로 공고를 찾을 검색어. 정해 둔 게 없으면 직무 이름 그대로 */
export function roleSearch(role: string): string[] {
  return ROLE_MATCH[role.trim()]?.search ?? [role.trim()];
}

/**
 * 같은 직무를 부르는 여러 이름. 검색(띄어쓰기가 다르면 다른 결과)과 점수, 회사 채용 사이트 찾기가 함께 쓴다.
 * 맨 앞이 대표 이름. 세부 직무 표(ROLE_MATCH)를 먼저 둬서 "게임 서버 개발"이 백엔드로 잡히지 않게 한다.
 */
export const ROLE_SYNONYMS: string[][] = [
  ...Object.entries(ROLE_MATCH).map(([role, m]) => [role, ...m.same]),
  ['백엔드', 'backend', 'back-end', '서버 개발', '서버개발', 'server developer', 'server engineer'],
  ['프론트엔드', 'frontend', 'front-end', '프론트 개발', '웹 프론트'],
  ['데이터 엔지니어', 'data engineer', '데이터엔지니어'],
  ['마케팅', '마케터', 'marketing', 'marketer', '그로스 마케팅', '퍼포먼스 마케팅'],
  ['영업관리', '영업 관리', '영업지원', '영업 지원', 'sales operations', 'sales ops'],
  ['기술영업', '기술 영업', 'technical sales', 'sales engineer'],
  ['서비스 기획', '서비스기획', '기획자', 'product manager', 'pm', 'po'],
  ['인사', 'hr', '인사담당', 'people', '채용담당'],
  ['회계', '재무회계', 'accounting', '경리'],
  ['디자이너', 'designer', 'ui/ux', 'ux 디자인', 'ui 디자인', '프로덕트 디자이너'],
  ['ai 엔지니어', 'ml engineer', 'machine learning', '머신러닝', 'ai engineer', '인공지능'],
  ['데브옵스', 'devops', 'sre', '인프라 엔지니어'],
  ['qa', '품질보증', 'test engineer', '테스트 엔지니어'],
];
const squashSpace = (s: string) => s.toLowerCase().replace(/[\s\-_/]/g, '');

/** 직무 이름의 다른 이름들 (자기 자신 포함). 표에 없으면 자기 자신만 */
export function roleSynonyms(role: string): string[] {
  const r = squashSpace(role);
  if (!r) return [];
  const group = ROLE_SYNONYMS.find((g) => g.some((w) => squashSpace(w) === r || (r.length >= 3 && r.includes(squashSpace(w)) && squashSpace(w).length >= 3)));
  return [...new Set([role.trim(), ...(group ?? [])])];
}

/** 공고 제목에 이 직무(또는 다른 이름)가 있는지. 띄어쓰기는 무시한다. 짧은 영어 이름(pm, hr, qa)은 낱말 경계로 */
function titleHasRole(title: string, role: string): boolean {
  const t = title.toLowerCase();
  const flat = squashSpace(title);
  return roleSynonyms(role).some((w) => {
    const k = w.toLowerCase();
    if (/^[a-z]{2,3}$/.test(k)) return new RegExp(`(^|[^a-z])${k}($|[^a-z])`).test(t);
    return flat.includes(squashSpace(k));
  });
}

/** 한국 밖에서 일하는 공고인지 (근무지나 제목, 출처로) */
export function foreignJob(job: Pick<JobPosting, 'role' | 'location' | 'source'>): boolean {
  if (/\((m\/w\/d|w\/m\/d|f\/m\/d|m\/f\/d)\)|\*in\b/i.test(job.role)) return true;
  if (/arbeitnow|remotive|weworkremotely/i.test(job.source)) return true;
  const loc = job.location ?? '';
  if (!loc || /[가-힣]/.test(loc) || /korea|seoul|busan|incheon|pangyo|remote/i.test(loc)) return false;
  return /[a-z]/i.test(loc);
}

/** 공고와 맞춰 보지 않는 말: 팀 이름이나 소개 글에 흔히 들어 있어 기술이 맞은 것처럼 보이게 한다 */
const SOFT_SKILLS = new Set(['커뮤니케이션', '소통', '협업', '리더십', '문제해결', '문제 해결', '책임감', '성실', '꼼꼼함', '적극성', '열정']);

/** 기술 이름이 글에 있는지. 짧은 영어 이름(ai, go, r)은 낱말 경계에서만 */
function hasSkill(hay: string, skill: string): boolean {
  const k = skill.toLowerCase().trim();
  if (k.length < 2 || SOFT_SKILLS.has(k)) return false;
  if (/^[a-z0-9+#.]{1,3}$/.test(k)) return new RegExp(`(^|[^a-z0-9])${k.replace(/[+#.]/g, '\\$&')}($|[^a-z0-9])`).test(hay);
  return hay.includes(k);
}

/**
 * 학원 강사, 튜터, 수강생 모집처럼 가르치는 자리인지. "게임원화 강사"가 원화 직무로 잡히지 않게 쓴다.
 * 학원이 낸 공고나 강의 관련 공고라도 마케팅, 상담, 기획, 디자인, 개발 같은 일은 가르치는 자리로 보지 않는다.
 */
export function teachingJob(job: Pick<JobPosting, 'company' | 'role'>): boolean {
  const t = job.role;
  if (/강사|튜터|tutor|instructor|교육생|수강생|훈련생|멘토(?!링)|교수\s*요원/i.test(t)) return true;
  if (!/학원|아카데미|교육센터|직업전문학교|강의/.test(`${t} ${job.company}`)) return false;
  return !/마케팅|마케터|홍보|상담|운영|행정|사무|영업|경영|회계|인사|총무|기획|pm|매니저|디자이너|개발자|엔지니어|프로그래머/i.test(t);
}

/** 가르치는 일을 찾는 사람인지 (교육 분야 직무를 골랐거나 직접 썼을 때) */
const wantsTeaching = (roles: string[]) => roles.some((r) => /강사|교사|교육|튜터|학습|HRD|훈련|멘토/i.test(r));

/** 제목에서 읽은 경력 조건 ("6년 이상", "3년차 이상", "(경력)", "신입") */
function careerFromTitle(title: string): string {
  // "경력무관", "신입/경력 무관"은 누구나
  if (/경력\s*무관|무관/.test(title)) return '경력무관';
  // "신입/경력 3년차", "신입 가능"처럼 신입도 받는다고 적었으면 연차보다 그쪽을 따른다
  const newbie = /신입(?!\s*(제외|불가))/.test(title);
  if (newbie && /경력|(?<!\d)\d{1,2}\s*년/.test(title)) return '신입, 경력';
  // "6년 이상", "3년차 이상", "5년차↑", "3년+"
  const y = title.match(/(?<!\d)(\d{1,2})\s*년\s*차?\s*(이상|↑|\+)/);
  if (y) return `${y[1]}년↑`;
  // "3-7년", "(3~10년)", "2~5년차", "주니어(1~3년)", "2-5" 같은 범위는 최소 연차로
  const range = title.match(/(?:^|[^\d])(\d{1,2})\s*[-~]\s*\d{1,2}\s*(?:년|yrs?|years?|\))/i);
  if (range) return Number(range[1]) === 0 ? '신입, 경력' : `${range[1]}년↑`;
  // "경력 3년차", "3년차", "경력 5년", "(7년)", "5+ years"
  const yrs = title.match(/(?<!\d)(\d{1,2})\s*년\s*차(?!\s*(이하|미만))/) ?? title.match(/경력\s*(\d{1,2})\s*년(?!\s*(이하|미만))/) ?? title.match(/\(\s*(\d{1,2})\s*년\s*\)/) ?? title.match(/(\d{1,2})\s*\+\s*(?:yrs?|years?)/i);
  if (yrs && Number(yrs[1]) > 0) return `${yrs[1]}년↑`;
  if (newbie) return '신입';
  if (/경력|시니어|senior|\bsr\.?(\s|$|\))|리드|lead\b|팀장/i.test(title)) return '경력';
  if (/주니어|junior|\bjr\.?(\s|$)/i.test(title)) return '주니어';
  if (/인턴/.test(title)) return '인턴';
  return '';
}

/** 경력 표기에서 최소 연차. 신입이나 무관이면 0, 그냥 "경력"이면 1, 모르면 null */
export function minYears(career: string): number | null {
  if (!career) return null;
  if (/신입|무관|인턴|주니어|junior/i.test(career)) return 0;
  const m = career.match(/(\d+)\s*년/);
  if (m) return Number(m[1]);
  return /경력/.test(career) ? 1 : null;
}

/**
 * 경력 조건: 채용 사이트 값과 제목을 둘 다 보고 더 엄격한 쪽을 쓴다.
 * 사이트가 "신입/경력"이라 해도 제목이 "(경력)", "5년 이상"이면 제목을 따른다.
 */
export function careerOf(career: string, title: string): string {
  const fromTitle = careerFromTitle(title);
  if (!career) return fromTitle;
  if (!fromTitle) return career;
  const a = minYears(career);
  const b = minYears(fromTitle);
  return b !== null && (a === null || b > a) ? fromTitle : career;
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
  if (dday(job, now) === '마감') return { ...job, score: -100, reasons };

  const title = job.role.toLowerCase();
  const fields = job.fields.join(' ').toLowerCase();
  let roleHit = false;
  // 해외 근무 공고는 뺀다 (독일 채용 사이트 등에서 섞여 들어온다)
  if (foreignJob(job)) return { ...job, score: 0, reasons: [] };
  // 알바, 라벨링 같은 단기 일은 찾는 직무가 그런 일일 때만
  if (/알바|아르바이트|파트타임|파트타이머|라벨링|단기\s?근무/.test(job.role) && !i.roles.some((r) => /알바|아르바이트|파트|라벨링/.test(r))) return { ...job, score: 0, reasons: [] };
  // 학원 강사나 튜터 자리는 가르치는 일을 찾는 사람에게만 ("게임원화 강사"는 원화 자리가 아니다)
  if (teachingJob(job) && !wantsTeaching(i.roles)) return { ...job, score: 0, reasons: [] };
  // 찾는 직무 여럿이 다른 이름(마케터)으로 함께 맞을 수 있어서, 제목과 가장 가까운 직무를 고른다.
  // 직무 이름이 제목에 그대로 있거나 낱말이 모두 있으면 "그 자리", 다른 이름으로만 맞으면 "가까운 일"
  let best: { role: string; strength: number; whole: boolean } | null = null;
  for (const role of i.roles) {
    if (!role.trim() || !titleHasRole(job.role, role)) continue;
    const flatTitle = squashSpace(job.role);
    const ws = roleWords(role);
    const inTitle = (w: string) => flatTitle.includes(squashSpace(w));
    // "브랜드 마케팅"의 마케팅처럼 다른 이름 목록에 든 낱말은 빼고, 직무를 가르는 낱말(브랜드)만 제목에 있는지 본다
    const syn = roleSynonyms(role).slice(1).map(squashSpace);
    const marks = ws.filter((w) => !syn.some((x) => x.includes(squashSpace(w))));
    const exact = inTitle(role);
    // 직무 이름 그대로가 든 다른 이름 묶음(프로덕트 디자인 = Product Designer)은 번역이라 그 이름이 있으면 그 자리다
    const same = ROLE_SYNONYMS.find((g) => g.some((w) => squashSpace(w) === squashSpace(role)));
    const whole = exact || marks.every(inTitle) || !!same?.some((w) => titleHasRole(job.role, w) && inTitle(w));
    const strength = (exact ? 3 : 0) + (whole ? 2 : 0) + (ws.length ? ws.filter(inTitle).length / ws.length : 0);
    if (!best || strength > best.strength) best = { role, strength, whole };
  }
  if (best) {
    score += best.whole ? 45 : 35;
    reasons.push(best.whole ? `찾고 있는 ${best.role} 자리예요` : `찾고 있는 ${best.role} 일과 가까워요`);
    roleHit = true;
  }
  // 세부 직무와 가까운 일 (게임 서버 개발 → 백엔드). 게임 쪽에서만 가까운 말(시스템 기획, Unity)은 게임 회사나 게임 공고일 때만
  if (!roleHit) {
    const game = gameJob(job);
    for (const role of i.roles) {
      const m = ROLE_MATCH[role.trim()];
      if (!m) continue;
      const near = m.near?.some((w) => titleHasTerm(job.role, w));
      if (near || (game && m.gameNear?.some((w) => titleHasTerm(job.role, w)))) {
        score += game ? 30 : 20;
        reasons.push(`찾고 있는 ${role} 일과 가까워요`);
        roleHit = true;
        break;
      }
    }
  }
  // 여러 낱말 직무("데이터 분석")는 낱말이 모두 맞아야 가까운 일로 본다. 일부만 맞거나 앞 두 글자만 맞으면 조금만 더한다
  let partial = false;
  if (!roleHit) {
    for (const role of i.roles) {
      const ws = roleWords(role);
      const has = (t: string) => title.includes(t) || fields.includes(t);
      // 낱말이 모두 제목에 있어야 가까운 일. 채용 사이트의 분류 태그로만 맞으면 조금만 (라벨링 공고에도 "데이터 분석가" 태그가 붙는다)
      // "AI/ML"처럼 빗금으로 묶은 직무는 둘 중 하나만 있어도 된다
      const inTitle = role.includes('/') ? ws.some((t) => title.includes(t)) : ws.every((t) => title.includes(t));
      if (ws.length && inTitle) {
        score += 25;
        // 영문으로 끝나는 직무(AI/ML)도 있어서 조사가 붙지 않는 문장으로 쓴다
        reasons.push(`찾고 있는 ${role} 일과 가까워요`);
        roleHit = true;
        break;
      }
      if (ws.some(has) || roleHeads(role).some(has)) partial = true;
    }
    if (!roleHit && partial) score += 10;
  }

  // 회사 이름은 빼고 본다 ("엑셀바이오"의 엑셀이 기술로 잡히지 않게)
  const hay = `${job.role} ${job.skills.join(' ')} ${job.postingText}`.toLowerCase().split(job.company.toLowerCase()).join(' ');
  const skillHits = i.skills.filter((s) => hasSkill(hay, s));
  if (skillHits.length) {
    score += Math.min(3, skillHits.length) * 9;
    reasons.push(`${skillHits.slice(0, 3).join(', ')} 경험을 살릴 수 있어요`);
  }
  // 직무가 맞지 않으면 기술이 하나 맞는 것만으로는 추천하지 않는다 (SQL 하나로 세일즈 공고가 섞이지 않게)
  // 직무가 전혀 안 맞으면 기술이 셋 이상 맞고 본문까지 있을 때만
  if (!roleHit && !partial && (skillHits.length < 3 || !job.hasDetail)) return { ...job, score: 0, reasons: [] };
  if (!roleHit && !skillHits.length) return { ...job, score: 0, reasons: [] };

  // 경력 조건은 사이트 값과 제목 중 엄격한 쪽 ("신입/경력"이라 해도 제목이 "5년 이상"이면 5년)
  const career = careerOf(job.career, job.role);
  const need = minYears(career);
  const early = i.careerStage === 'student' || i.careerStage === 'new-grad';
  // 경력자에게 인턴 자리, 신입에게 박사 자리는 추천하지 않는다
  if (i.careerStage && !early && /인턴/.test(`${career} ${job.role}`)) return { ...job, score: 0, reasons: [] };
  if (early && /박사/.test(job.role)) return { ...job, score: 0, reasons: [] };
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

  const dd = dday(job, now);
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

/** 점수순 추천에서 찾는 직무와 딱 맞는 위쪽 몇 개만 강하게 추천한다. 다 강조하면 아무것도 눈에 띄지 않아서 */
export function markStrong<T extends ScoredJob>(ranked: T[], n = 2, min = 60): T[] {
  const top = new Set(ranked.filter((j) => j.score >= min).slice(0, n).map((j) => j.id));
  return ranked.map((j) => (top.has(j.id) ? { ...j, strong: true } : j));
}

/** 영어 이름과 한글 이름이 섞여 같은 회사가 두 번 나오지 않게 (Coupang = 쿠팡) */
const COMPANY_ALIAS: Record<string, string> = { coupang: '쿠팡', naver: '네이버', kakao: '카카오', toss: '토스', vivarepublica: '비바리퍼블리카', krafton: '크래프톤', hybe: '하이브', musinsa: '무신사', buzzvil: '버즈빌', moloco: '몰로코', samsung: '삼성', lg: '엘지' };
const normCompany = (c: string) => {
  const k = c.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사|\s/g, '').toLowerCase();
  return COMPANY_ALIAS[k] ?? k;
};
// 직무 이름은 앞뒤 꼬리표([경력], (계약직))와 띄어쓰기를 빼고 견준다
const normRole = (r: string) =>
  r
    .replace(/^\s*\[[^\]]*\]/, '')
    .replace(/[([]\s*(신입|경력|신입\/경력|경력무관|정규직|계약직|인턴|채용연계형|전환형|\d+\s*년\s*이상)[^)\]]*[)\]]/g, '')
    .replace(/[\s·,/\-]/g, '')
    .toLowerCase();

/**
 * 마지막으로 확인한 때(since) 뒤에 새로 올라온 공고인지.
 * 회사 채용 사이트 공고(career-)는 올린 날짜만 알아서 날짜 단위로 보고, 올린 날을 모르면 새 공고로 치지 않는다.
 */
export function isNewSince(j: Pick<JobPosting, 'id' | 'postedAt' | 'collectedAt'>, since: number): boolean {
  if (j.id.startsWith('career-')) {
    if (!j.postedAt) return false;
    // since 시각의 기기 날짜로 견준다 (다른 날짜 계산과 같게)
    const day = localDay(new Date(since));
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
    // "[공동체] 카카오모빌리티 백엔드 개발자"와 "백엔드 개발자"가 같게: 직무 앞의 회사 이름을 뗀다
    const co = normCompany(j.company);
    const role = normRole(j.role);
    const key = `${co}|${role.startsWith(co) && role.length > co.length + 2 ? role.slice(co.length) : role}`;
    const prev = byKey.get(key);
    if (!prev || (!prev.hasDetail && j.hasDetail)) byKey.set(key, j);
  }
  return [...byKey.values()];
}

/**
 * 이 공고에서 살릴 수 있는 내 경험 카드. 카드의 기술이 공고에 나오면 그 카드를 고른다.
 * 서버에는 카드 내용을 보내지 않고, 앱 안에서만 이유 문장을 붙인다.
 */
export function experienceFor(job: Pick<JobPosting, 'role' | 'skills' | 'postingText'>, cards: { title: string; skills?: string[] }[]): { title: string } | null {
  const hay = `${job.role} ${job.skills.join(' ')} ${job.postingText}`.toLowerCase();
  let best: { title: string; hits: number } | null = null;
  for (const c of cards) {
    const hits = (c.skills ?? []).filter((k) => k.length >= 2 && hay.includes(k.toLowerCase())).length;
    if (hits && (!best || hits > best.hits)) best = { title: c.title, hits };
  }
  return best ? { title: best.title } : null;
}

/** 경험 카드와 이어지는 공고면 '"○○" 경험을 살릴 수 있어요'. 이어지는 카드가 없으면 null (목록, 알림, 오늘 화면이 같은 말을 쓴다) */
export function experienceReason(job: Pick<JobPosting, 'role' | 'skills' | 'postingText'>, cards: { title: string; skills?: string[] }[]): string | null {
  const card = experienceFor(job, cards);
  if (!card) return null;
  const title = card.title.length > 18 ? `${card.title.slice(0, 17).trimEnd()}…` : card.title;
  return `"${title}" 경험을 살릴 수 있어요`;
}

/** 경험 카드와 이어지는 공고면 그 이유를 맨 앞에 붙인다 */
export function withExperienceReason<T extends JobPosting & { reasons?: string[] }>(job: T, cards: { title: string; skills?: string[] }[]): T {
  const reason = experienceReason(job, cards);
  if (!reason) return job;
  return { ...job, reasons: [reason, ...(job.reasons ?? [])] };
}

/** 검색어 묶음: 직무마다 하나, 직무가 없으면 기술로 */
export function interestQueries(i: JobInterest): string[] {
  // 검색은 띄어쓰기와 이름이 다르면 다른 결과가 나와서, 직무마다 다른 이름도 하나씩 함께 찾는다 ("데이터 분석"과 "데이터분석")
  const q: string[] = [];
  for (const role of i.roles.slice(0, 3)) {
    // 세부 직무는 정해 둔 검색어로 ("게임 클라이언트 개발" → "게임 클라이언트", "클라이언트 프로그래머"). 직무가 하나면 세 개까지
    const m = ROLE_MATCH[role.trim()];
    if (m) {
      q.push(...m.search.slice(0, i.roles.length === 1 ? 3 : 2));
      continue;
    }
    q.push(role);
    // 띄어 쓴 직무는 붙여 쓴 꼴부터 ("데이터 분석" → "데이터분석"), 아니면 한글 다른 이름 하나
    const flat = role.replace(/\s+/g, '');
    const alt = roleSynonyms(role).find((w) => squashSpace(w) !== squashSpace(role) && /[가-힣]/.test(w));
    q.push(flat !== role ? flat : (alt ?? ''));
  }
  if (i.roles.length < 2) q.push(...i.skills.slice(0, 3 - i.roles.length));
  return uniq(q.filter(Boolean)).slice(0, 6);
}

/** 공고 제목과 경력 칸에서 신입인지 경력인지 (둘 다거나 모르면 '') */
function careerKind(text: string): '신입' | '경력' | '' {
  const junior = /신입/.test(text);
  const senior = /경력(?!\s*무관)/.test(text);
  return junior === senior ? '' : junior ? '신입' : '경력';
}

/**
 * 이미 목표로 만든 공고인지.
 * - 원문 주소가 같으면 직무 이름도 같아야 한다 (그림 공고 하나에 여러 직무가 있으면 직무마다 따로 만든다)
 * - 주소가 다르면 회사와 직무 이름이 같고, 신입과 경력이 갈리지 않아야 한다 (같은 공고가 여러 사이트에 올라온 경우)
 */
export function isGoalJob(
  job: Pick<JobPosting, 'company' | 'role' | 'url'> & { career?: string },
  goals: Pick<Goal, 'company' | 'role' | 'posting'>[],
): boolean {
  const role = normRole(job.role);
  return goals.some((g) => {
    if (normRole(g.posting?.role ?? g.role) !== role) return false;
    if (g.posting?.url && g.posting.url === job.url) return true;
    if (normCompany(g.company) !== normCompany(job.company)) return false;
    const mine = careerKind(`${g.posting?.role ?? ''} ${g.posting?.career ?? ''}`);
    const theirs = careerKind(`${job.role} ${job.career ?? ''}`);
    return !mine || !theirs || mine === theirs;
  });
}

/** 경력 조건으로 거른다. 사이트가 경력을 비워 둔 공고는 남긴다 */
export function careerFits(job: JobPosting, want: string): boolean {
  if (!want) return true;
  // 사이트가 비워 둔 경력도 제목의 "3년차 이상", "(2~5년)"으로 읽는다
  const y = minYears(careerOf(job.career, job.role));
  if (y === null) return true;
  if (want === '신입') return y === 0;
  if (want === '경력') return y >= 1 || /경력/.test(job.career);
  return true;
}
