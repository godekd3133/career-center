import { daysUntil, localDay } from './date.ts';
import { postingSectionOf, type GapItem, type Goal, type Quest, type Roadmap } from './journey.ts';
import type { Experience, Profile } from './types.ts';

/**
 * 나의 성장: 공고에 나를 맞춰 계속 키워 주는 고리.
 * - 키울 공고: 지금 지원하지 않아도 언젠가 가고 싶은 공고 1~3개. 목표(Goal)와 같은 모양이지만 목표 목록에는 넣지 않고 따로 둔다
 * - 적합도 기록: 서류가 공고 요건을 채운 점수(peer.ts docFitScore)를 날짜별로 남긴다. 입력이 바뀔 때만, 하루 한 번까지
 * - 자주 나오는 요건 중 내가 빈 것: 내 관심 직무 공고들의 자격요건과 우대사항에서 자주 나오는 말을 세고, 내 이력서와 경험 카드에 없는 것
 * - 이번 주 하나: 빈칸 하나를 과제로 담고, 끝내면 경험 카드가 되어 적합도가 오른다
 * - 일하는 중: 한 주에 한 번 "이번 주에 한 일"을 남기고 경험 카드 초안으로 바꾼다 (사용자가 켰을 때만)
 * 당겨 쓰는 앱이다. 알림으로 끌어오지 않고, 면접이나 마감이 잡혀 앱을 열었을 때 쌓인 기록을 보여 준다.
 * 주 1회 알림함 알림은 설정에서 켠 사람만 받는다 (growthNoticeKind).
 * 측정 없는 연출은 하지 않는다. 화면에 보이는 점수와 개수는 모두 실제로 센 값이다.
 */

/** 키울 공고는 세 개까지 */
export const GROWTH_WATCH_MAX = 3;
/** 이번 주 하나 과제가 쓰는 목표 id. 목표 목록에 없는 id라 목표 화면과 오늘 할 일에는 나오지 않는다 */
export const GROWTH_GOAL_ID = 'growth';
/** 자주 나오는 요건을 보여 주려면 이만큼의 공고가 있어야 한다 */
export const COMMON_MIN_POSTINGS = 5;

/** 받침 소리: 0 없음, 1 받침, 2 ㄹ 받침. 영문은 읽는 소리로 (약어는 글자 이름, 낱말은 끝 자음) */
function finalSound(word: string): 0 | 1 | 2 {
  const w = word.trim();
  const c = w.charCodeAt(w.length - 1);
  if (c >= 0xac00 && c <= 0xd7a3) {
    const jong = (c - 0xac00) % 28;
    return jong === 0 ? 0 : jong === 8 ? 2 : 1;
  }
  const tail = w.replace(/[^A-Za-z0-9]+$/, '');
  const last = tail.slice(-1);
  if (/[0-9]/.test(last)) return /[013678]$/.test(last) ? (last === '1' || last === '7' || last === '8' ? 2 : 1) : 0;
  if (/^[A-Z0-9]+$/.test(tail)) return last === 'L' || last === 'R' ? 2 : last === 'M' || last === 'N' ? 1 : 0;
  if (/(l)$/i.test(tail)) return 2;
  return /(n|m|ng)$/i.test(tail) ? 1 : 0;
}

/** 받침에 맞춘 조사. 으로/로는 ㄹ 받침이면 로 */
export function josa(word: string, batchim: string, none: string): string {
  const s = finalSound(word);
  if (batchim === '으로') return word + (s === 1 ? '으로' : '로');
  return word + (s === 0 ? none : batchim);
}

// ───────── 적합도 기록 ─────────

export interface FitPoint {
  /** 기기 날짜 YYYY-MM-DD */
  day: string;
  score: number;
  /** docFitScore의 basis. 같은 입력이면 다시 남기지 않는다 */
  basis: string;
  /** 다 채운 요건 수. 예전 기록에는 없다 */
  filled?: number;
}

/** 다 채운 요건 수 */
export function filledCount(rows: readonly { state: string }[]): number {
  return rows.filter((r) => r.state === 'filled').length;
}

/**
 * 점수 하나를 기록에 더한다. 지난 기록과 입력이 같으면 그대로, 같은 날이면 그날 기록을 바꾼다 (하루 한 번까지).
 * 기록은 최근 120개까지 남긴다.
 */
export function addFitPoint(log: readonly FitPoint[], fit: { score: number; basis: string; rows?: readonly { state: string }[] }, day: string = localDay()): FitPoint[] {
  const last = log[log.length - 1];
  if (last && last.basis === fit.basis) return log as FitPoint[];
  const point: FitPoint = { day, score: fit.score, basis: fit.basis, ...(fit.rows ? { filled: filledCount(fit.rows) } : {}) };
  const next = last && last.day === day ? [...log.slice(0, -1), point] : [...log, point];
  return next.slice(-120);
}

export interface FitTrend {
  /** 견줄 앞 점수와 그때를 부르는 말 ("지난달", "처음") */
  from: { score: number; label: string } | null;
  /** 지금 점수 */
  now: number;
}

const monthOf = (day: string) => day.slice(0, 7);
function prevMonth(day: string): string {
  const [y, m] = day.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * 견줄 두 점수. 지난달 기록이 있으면 지난달 마지막 점수와 이번 달 점수, 없으면 처음 점수와 지금 점수.
 * 기록이 하나뿐이면 from은 null.
 */
export function fitTrend(log: readonly FitPoint[], today: string = localDay()): FitTrend | null {
  if (!log.length) return null;
  const now = log[log.length - 1].score;
  if (log.length < 2) return { from: null, now };
  const thisMonth = monthOf(today);
  const lastMonth = [...log].reverse().find((p) => monthOf(p.day) === prevMonth(today));
  const latestThisMonth = monthOf(log[log.length - 1].day) === thisMonth;
  if (lastMonth && latestThisMonth) return { from: { score: lastMonth.score, label: '지난달' }, now };
  return { from: { score: log[0].score, label: '처음' }, now };
}

/** "지난달 42점에서 이번 달 58점이 됐어요" 같은 한 줄. 견줄 게 없으면 지금 점수만 */
export function fitTrendLine(t: FitTrend | null): string | null {
  if (!t) return null;
  if (!t.from) return `지금 ${t.now}점이에요. 경험 카드가 늘면 다시 재요.`;
  const nowLabel = t.from.label === '지난달' ? '이번 달' : '지금';
  if (t.now > t.from.score) return `${t.from.label} ${t.from.score}점에서 ${nowLabel} ${t.now}점으로 올랐어요`;
  if (t.now === t.from.score) return `${t.from.label}과 같은 ${t.now}점이에요`;
  return `${t.from.label} ${t.from.score}점, ${nowLabel} ${t.now}점이에요`;
}

/**
 * 면접이나 마감이 잡힌 목표에서 보여 줄 한 줄: "이 공고 요건을 지난달보다 2개 더 채웠어요".
 * 견줄 기록은 지난달 마지막 기록, 없으면 오늘 전의 첫 기록. 늘지 않았으면 "6개 중 3개를 채웠어요".
 * 채운 수를 남긴 기록이 없으면 지금 수만 말한다. 요건이 없으면 null.
 */
export function fitGainLine(log: readonly FitPoint[], now: { filled: number; total: number }, today: string = localDay()): string | null {
  if (!now.total) return null;
  const past = log.filter((p) => p.day < today && p.filled !== undefined);
  const lastMonth = [...past].reverse().find((p) => monthOf(p.day) === prevMonth(today));
  const from = lastMonth ? { p: lastMonth, label: '지난달' } : past[0] ? { p: past[0], label: '처음' } : null;
  const gain = from ? now.filled - from.p.filled! : 0;
  if (from && gain > 0) return `이 공고 요건을 ${from.label}보다 ${gain}개 더 채웠어요`;
  return `이 공고 요건 ${now.total}개 중 ${now.filled}개를 채웠어요`;
}

/**
 * 당겨 쓸 때: 면접 날짜가 오늘이거나 뒤에 있는 목표, 없으면 지원 전이고 서류 마감이 오늘이거나 뒤에 있는 목표.
 * 가장 가까운 것 하나. 보관한 목표는 뺀다.
 */
export function scheduledGoal<G extends Pick<Goal, 'id' | 'interviewDate' | 'archivedAt' | 'application' | 'posting'>>(goals: readonly G[], now: Date = new Date()): G | null {
  const live = goals.filter((g) => !g.archivedAt);
  const dated = (g: G): number | null => {
    if (g.interviewDate) {
      const d = daysUntil(g.interviewDate, now);
      return d >= 0 ? d : null;
    }
    const deadline = g.posting?.deadline;
    if (!deadline || g.application) return null;
    const d = daysUntil(deadline, now);
    return d >= 0 ? d : null;
  };
  return (
    live
      .map((g) => ({ g, d: dated(g) }))
      .filter((x): x is { g: G; d: number } => x.d !== null)
      .sort((a, b) => a.d - b.d)[0]?.g ?? null
  );
}

// ───────── 자주 나오는 요건 ─────────

interface Term {
  label: string;
  re: RegExp;
}

/**
 * 공고 요건에 자주 나오고, 이번 주 과제로 채울 수 있는 말. 성격이나 태도("소통", "책임감")는 넣지 않는다.
 * 같은 뜻의 다른 표기는 한 말로 센다.
 */
export const GROWTH_TERMS: Term[] = [
  { label: 'SQL', re: /SQL|쿼리/i },
  { label: 'Python', re: /python|파이썬/i },
  { label: '엑셀', re: /엑셀|excel|스프레드\s*시트|구글\s*시트/i },
  { label: '구글 애널리틱스', re: /\bGA4?\b|구글\s*애널리틱스|google\s*analytics/i },
  { label: '태블로', re: /tableau|태블로/i },
  { label: 'Power BI', re: /power\s*bi/i },
  { label: '데이터 분석', re: /데이터\s*(분석|기반)|data\s*analy|지표\s*분석/i },
  { label: '통계', re: /통계/ },
  { label: 'A/B 테스트', re: /A\s*\/?\s*B\s*테스트|A\s*\/\s*B\s*test/i },
  { label: '퍼포먼스 마케팅', re: /퍼포먼스\s*마케팅|performance\s*marketing|광고\s*(운영|집행)|매체\s*운영/i },
  { label: 'CRM', re: /\bCRM\b/i },
  { label: 'SNS 운영', re: /SNS|소셜\s*미디어|인스타그램|instagram|유튜브|youtube/i },
  { label: '콘텐츠 기획', re: /콘텐츠\s*(기획|제작)|content\s*(planning|creation)/i },
  { label: '카피라이팅', re: /카피\s*라이팅|copywriting|카피\s*작성/i },
  { label: '브랜딩', re: /브랜딩|branding|브랜드\s*(전략|기획)/i },
  { label: '기획서 작성', re: /기획서|제안서|보고서\s*작성|문서\s*작성/ },
  { label: 'PPT', re: /\bPPT\b|파워\s*포인트|powerpoint|키노트|keynote/i },
  { label: '프로젝트 관리', re: /프로젝트\s*(관리|매니징|리딩)|일정\s*관리|project\s*manag/i },
  { label: 'Figma', re: /figma|피그마/i },
  { label: '포토샵', re: /photoshop|포토샵/i },
  { label: '일러스트레이터', re: /illustrator|일러스트레이터/i },
  { label: '영상 편집', re: /영상\s*편집|프리미어|premiere|after\s*effects|애프터\s*이펙트|파이널\s*컷/i },
  { label: 'UX 리서치', re: /UX\s*리서치|사용자\s*(조사|인터뷰|리서치)|user\s*research/i },
  { label: 'Java', re: /\bjava\b(?!\s*script)|자바(?!\s*스크립트)/i },
  { label: 'JavaScript', re: /javascript|자바\s*스크립트|\bJS\b/i },
  { label: 'TypeScript', re: /typescript|타입\s*스크립트/i },
  { label: 'React', re: /react|리액트/i },
  { label: 'Spring', re: /spring|스프링/i },
  { label: 'Node.js', re: /node\.?js|노드/i },
  { label: 'Kotlin', re: /kotlin|코틀린/i },
  { label: 'Swift', re: /\bswift\b|스위프트/i },
  { label: 'C++', re: /C\+\+/i },
  { label: 'Unity', re: /unity|유니티/i },
  { label: 'AWS', re: /\bAWS\b|amazon\s*web/i },
  { label: 'Docker', re: /docker|도커/i },
  { label: 'Kubernetes', re: /kubernetes|쿠버네티스|\bk8s\b/i },
  { label: 'Git', re: /\bgit\b|github|깃허브/i },
  { label: 'Linux', re: /linux|리눅스/i },
  { label: '머신러닝', re: /머신\s*러닝|machine\s*learning|딥\s*러닝|deep\s*learning|\bML\b/i },
  { label: 'API 설계', re: /\bAPI\b|\bREST(ful)?\b/i },
  { label: '영어', re: /영어|english|토익|toeic|오픽|opic|토플|toefl|텝스|teps/i },
  { label: '일본어', re: /일본어|JLPT|JPT/i },
  { label: '중국어', re: /중국어|HSK/i },
  { label: '컴퓨터활용능력', re: /컴활|컴퓨터\s*활용\s*능력/ },
  { label: '운전면허', re: /운전\s*면허/ },
  { label: '포트폴리오', re: /포트폴리오|portfolio/i },
];

const squash = (s: string) => s.replace(/\s+/g, '').toLowerCase();

/** 공고에서 자격요건과 우대사항 줄만. 머리글이 하나도 없는 공고는 본문 전체 */
export function requirementText(postingText: string): string {
  const lines = postingText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let sawHead = false;
  const keep: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // 짧은 줄("- SQL", "우대사항")도 구역을 알 수 있게 뒷줄을 이어 붙여 찾는다 (찾은 자리는 이 줄의 시작)
    const quote = lines.slice(i, i + 4).join('\n').slice(0, 80);
    const section = postingSectionOf(quote, postingText);
    if (section) sawHead = true;
    if (section === 'required' || section === 'preferred') keep.push(line);
  }
  return sawHead ? keep.join('\n') : postingText;
}

export interface PostingLike {
  id: string;
  role?: string;
  postingText: string;
  /** 채용 사이트가 붙인 기술 이름 */
  skills?: string[];
}

/** 공고 하나가 적은 말들 (같은 말은 한 번만) */
export function postingTerms(p: PostingLike, roleWords: readonly string[] = []): Set<string> {
  const text = requirementText(p.postingText ?? '');
  const out = new Set<string>();
  for (const t of GROWTH_TERMS) if (t.re.test(text)) out.add(t.label);
  for (const raw of p.skills ?? []) {
    const s = raw.trim();
    if (!s || s.length > 20) continue;
    const known = GROWTH_TERMS.find((t) => t.re.test(s));
    if (known) {
      out.add(known.label);
      continue;
    }
    // 직무 이름과 같은 말("마케팅" 공고의 "마케팅")은 세지 않는다
    if (roleWords.some((w) => squash(w).includes(squash(s)) || squash(s).includes(squash(w)))) continue;
    out.add(s);
  }
  return out;
}

/** 내 이력서와 경험 카드, 기술, 자격증을 한 덩어리 글로 */
export function myGrowthText(profile: Pick<Profile, 'resumeText' | 'portfolioText' | 'skills' | 'certifications' | 'experiences'>): string {
  return [
    profile.resumeText,
    profile.portfolioText,
    ...(profile.skills ?? []),
    ...(profile.certifications ?? []).map((c) => c.name),
    ...profile.experiences.flatMap((c) => [c.title, c.org, c.situation, c.action, c.result, ...(c.skills ?? [])]),
  ]
    .filter(Boolean)
    .join('\n');
}

/** 내 글에 이 말이 있는지 */
export function hasTerm(term: string, mine: string): boolean {
  const known = GROWTH_TERMS.find((t) => t.label === term);
  if (known) return known.re.test(mine);
  return squash(mine).includes(squash(term));
}

export interface CommonTerm {
  term: string;
  /** 이 말을 적은 공고 수 */
  count: number;
  /** 센 공고 수 */
  total: number;
  have: boolean;
}

/** 공고들에서 자주 나오는 말. 많이 나온 순서, 같으면 이름 순서 */
export function commonTerms(postings: readonly PostingLike[], mine: string, roleWords: readonly string[] = []): CommonTerm[] {
  const seen = new Set<string>();
  const list = postings.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
  const counts = new Map<string, number>();
  for (const p of list) for (const t of postingTerms(p, roleWords)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()]
    .map(([term, count]) => ({ term, count, total: list.length, have: hasTerm(term, mine) }))
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term, 'ko'));
}

/**
 * 자주 나오는 말 중 내 이력서와 경험 카드에 없는 것, 위에서 n개.
 * 공고가 COMMON_MIN_POSTINGS보다 적거나, 두 곳 미만 또는 다섯 곳 중 한 곳 미만이 적은 말은 빼요.
 */
export function missingCommon(postings: readonly PostingLike[], mine: string, roleWords: readonly string[] = [], n = 3): CommonTerm[] {
  const all = commonTerms(postings, mine, roleWords);
  const total = all[0]?.total ?? 0;
  if (total < COMMON_MIN_POSTINGS) return [];
  const floor = Math.max(2, Math.ceil(total * 0.2));
  return all.filter((t) => !t.have && t.count >= floor).slice(0, n);
}

/** "마케팅 공고 20개 중 14개가 SQL을 적었어요" */
export function commonTermLine(t: Pick<CommonTerm, 'term' | 'count' | 'total'>, role = ''): string {
  const head = role.trim() ? `${role.trim()} 공고` : '내 관심 공고';
  return `${head} ${t.total}개 중 ${t.count}개가 ${josa(t.term, '을', '를')} 적었어요`;
}

// ───────── 이번 주 하나 ─────────

/** 그 주의 월요일 날짜 YYYY-MM-DD (기기 시간대). 한 주를 가르는 열쇠로 쓴다 */
export function weekKey(d: Date | string = new Date()): string {
  const t = typeof d === 'string' ? new Date(d) : new Date(d.getTime());
  const back = (t.getDay() + 6) % 7;
  t.setDate(t.getDate() - back);
  return localDay(t);
}

/** 빈칸 하나를 이번 주 과제로. 기존 과제와 같은 모양이라 같은 결과물 내기 화면에서 끝낸다 */
export function growthQuest(t: Pick<CommonTerm, 'term' | 'count' | 'total'>, role: string, id: string, now = new Date().toISOString()): Quest {
  return {
    id,
    goalId: GROWTH_GOAL_ID,
    title: `${josa(t.term, '으로', '로')} 작은 결과물 하나 만들기`,
    why: commonTermLine(t, role),
    doneWhen: `${josa(t.term, '을', '를')} 써서 한 일을 두세 문장으로 적거나 결과물 링크를 남기면 끝나요`,
    round: '서류',
    tier: 'recommended',
    category: 'experience',
    target: t.term,
    sourceQuote: null,
    links: [],
    effort: '이번 주 안에',
    status: 'accepted',
    createdAt: now,
  };
}

/**
 * 끝낸 과제의 경험 카드를 이 말이 들어간 요건에 잇는다.
 * 요건 이름이나 공고 인용에 그 말이 있는 곳만 채움으로 바꾼다. 못 찾으면 그대로 둔다.
 */
export function linkTermCard(roadmap: Roadmap, term: string, card: Pick<Experience, 'id'>): Roadmap {
  const hit = (g: GapItem) => hasTerm(term, [g.target, g.meaning, g.sourceQuote ?? ''].join('\n'));
  if (!roadmap.gaps.some(hit)) return roadmap;
  return {
    ...roadmap,
    gaps: roadmap.gaps.map((g) => (hit(g) ? { ...g, cardIds: g.cardIds.includes(card.id) ? g.cardIds : [...g.cardIds, card.id], coverage: 'covered' } : g)),
  };
}

// ───────── 합격한 뒤 ─────────

/** 마지막 전형에 붙었다고 적은 목표가 있는지 */
export function hiredGoal(goals: readonly Pick<Goal, 'id' | 'company' | 'role' | 'debriefs'>[]): Pick<Goal, 'id' | 'company' | 'role'> | null {
  return goals.find((g) => (g.debriefs ?? []).some((d) => d.outcome === 'pass' && d.final)) ?? null;
}

export interface WorkLog {
  id: string;
  /** weekKey */
  week: string;
  at: string;
  text: string;
  /** 이 글로 만든 경험 카드 */
  cardIds: string[];
}

/** 이번 주에 한 일을 남길 차례인지: 일하는 중이고 이번 주 기록이 없을 때 */
export function workLogDue(working: boolean, logs: readonly Pick<WorkLog, 'week'>[], now: Date = new Date()): boolean {
  return working && !logs.some((l) => l.week === weekKey(now));
}

/**
 * 주 1회 알림함에 남길 것. 설정에서 "일주일에 한 번 알려 주기"를 켠 사람만 (기본은 꺼짐).
 * 일하는 중(사용자가 켠 것)이고 이번 주 기록이 없으면 'log', 키울 공고가 있으면 'pick', 이번 주에 이미 남겼으면 null.
 */
export function growthNoticeKind(args: { on: boolean; watching: boolean; working: boolean; logs: readonly Pick<WorkLog, 'week'>[]; notedWeek?: string }, now: Date = new Date()): 'log' | 'pick' | null {
  if (!args.on) return null;
  if (args.notedWeek === weekKey(now)) return null;
  if (workLogDue(args.working, args.logs, now)) return 'log';
  return args.watching ? 'pick' : null;
}
