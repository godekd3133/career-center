import type { Goal, GapItem, InterviewRound } from './journey.ts';
import { clampPrep, PEER_MIN_PEOPLE, prepScore, PREP_MIN_PEOPLE, PREP_SHOW_TOP_UNTIL, topPercent, type DocFit, type DocFitRank, type PrepCounts, type PrepRank } from './peer.ts';
import { STRENGTH_COPY, STRENGTH_KEYS, type StrengthKey, type StrengthValues } from './peerStrength.ts';

/**
 * 같은 공고(회사+직무)를 준비한 사람들과 더 견줘 보기 (나누기를 켠 사람끼리, 익명 숫자로만).
 * - 요건별 채움: 공고 요건 문장(내 이력이 아니라 공고 글)과 채움 상태만 받는다. 요건마다 다른 사람 몇 %가 채웠는지
 * - 이 공고에서 내 자리: 서류 점수, 준비한 양, 답하는 습관을 한 숫자로 묶어 상위 몇 %인지
 * - 붙은 사람들은 이렇게 준비했어요: 결과가 "붙음"인 사람들의 준비한 양 평균
 * - 순위 변화: 기기에 남긴 지난 순위와 견주기 (서버로 보내지 않는다)
 * 모든 숫자는 PREP_MIN_PEOPLE(또는 PEER_MIN_PEOPLE)명 넘게 모였을 때만 낸다.
 * 합격 가능성은 말하지 않는다. 문구는 늘 누구와 견줬는지 함께 말한다.
 * 서버(apps/server/src/peerQuestions.ts), 웹(apps/web/src/lib/peer.ts), 시드(scripts/seed-peers.ts)가 같은 계산을 쓴다.
 */

// ───────── 요건별 채움 ─────────

/** 한 사람이 보낼 수 있는 요건 줄 수 */
export const PEER_REQ_MAX = 15;
/** 요건 문장 길이 상한 (공고 문장을 줄인 것) */
export const PEER_REQ_TEXT_MAX = 60;
/** 다른 사람 중 이만큼 이하(%)가 채운 요건을 내가 채웠으면 차별점으로 짚는다 */
export const REQ_EDGE_MAX = 35;
/** 다른 사람 중 이만큼 이상(%)이 채운 요건이 나만 비었으면 먼저 채울 것으로 짚는다 */
export const REQ_GAP_MIN = 40;

export type PeerReqState = 'filled' | 'weak' | 'empty';
/** 보내는 요건 한 줄. text는 공고에서 뽑은 요건 문장이다 (내 경험이나 이력서 글이 아님) */
export interface PeerReqRow {
  text: string;
  tier: GapItem['tier'];
  state: PeerReqState;
}
/** 요건 하나를 다른 사람 몇 %가 채웠는지 */
export interface PeerReqShare {
  /** requirementKey(text). 내 요건 줄과 맞출 때 쓴다 */
  key: string;
  /** 이 요건을 보낸 다른 사람 수 (나 빼고) */
  people: number;
  /** 그중 채운 사람 비율 0~100 (5 단위로 반올림) */
  filled: number;
}

// 이런 것이 들어 있으면 요건 줄을 버린다 (공고 문장이라도 연락처나 주소가 섞여 올 수 있다)
const REQ_DROP: RegExp[] = [/[\w.+-]+@[\w-]+\.[\w.-]+/, /(https?:\/\/|www\.)\S+/i, /\d{2,4}[-.\s)]+\d{3,4}[-.\s]+\d{4}/, /\d{5,}/];

/** 요건 문장을 보낼 수 있게 다듬는다. 보낼 수 없으면 null */
export function cleanRequirement(raw: string): string | null {
  const t = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!t || REQ_DROP.some((r) => r.test(t)) || !/[가-힣A-Za-z]/.test(t)) return null;
  return t.length > PEER_REQ_TEXT_MAX ? t.slice(0, PEER_REQ_TEXT_MAX).trim() : t;
}

// 요건 끝에 흔히 붙는 말. 떼고 나면 "SQL 활용 능력"과 "SQL 사용 경험"이 같은 요건이 된다
const REQ_TAIL = /(있으신분|있는분|가능하신분|가능자|가능|우대|보유자|보유|경험자|경험|능력|역량|이해도|이해|지식|숙련자|숙련|활용|사용|관련|기본)$/u;

/**
 * 비슷한 요건을 한 묶음으로 보는 열쇠. AI가 사람마다 조금씩 다르게 뽑은 요건 문장을 맞춘다.
 * 띄어쓰기, 문장부호, 흔한 말끝(경험, 능력, 우대 같은)만 뗀다. 너무 짧아지면 떼기 전으로 둔다.
 */
export function requirementKey(text: string): string {
  let k = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[^\p{L}\p{N}+#]/gu, '');
  for (let i = 0; i < 3; i++) {
    const next = k.replace(REQ_TAIL, '');
    if (next === k || next.length < 2) break;
    k = next;
  }
  return k;
}

/** 서류 채점표에서 보낼 요건 줄 (최대 15줄, 같은 열쇠는 한 번만) */
export function peerReqRows(fit: Pick<DocFit, 'rows'> | null): PeerReqRow[] {
  if (!fit) return [];
  const seen = new Set<string>();
  const out: PeerReqRow[] = [];
  for (const r of fit.rows) {
    const text = cleanRequirement(r.target);
    if (!text) continue;
    const key = requirementKey(text);
    if (key.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push({ text, tier: r.tier, state: r.state });
    if (out.length >= PEER_REQ_MAX) break;
  }
  return out;
}

/** 0~1 비율을 5 단위 %로 */
export const sharePct = (part: number, whole: number) => (whole > 0 ? Math.round(((part / whole) * 100) / 5) * 5 : 0);

export interface ReqPick {
  row: PeerReqRow;
  share: PeerReqShare;
}

/**
 * 차별점 고르기.
 * - edges: 내가 채웠는데 다른 사람은 35% 이하만 채운 요건 (적게 채운 순, 최대 2개)
 * - gap: 내가 비워 둔 요건 중 다른 사람이 가장 많이 채운 것 하나 (40% 이상일 때만)
 */
export function pickReqEdges(mine: PeerReqRow[], shares: PeerReqShare[]): { edges: ReqPick[]; gap: ReqPick | null } {
  const byKey = new Map(shares.map((s) => [s.key, s]));
  const paired: ReqPick[] = mine.flatMap((row) => {
    const share = byKey.get(requirementKey(row.text));
    return share ? [{ row, share }] : [];
  });
  const edges = paired
    .filter((p) => p.row.state === 'filled' && p.share.filled <= REQ_EDGE_MAX)
    .sort((a, b) => a.share.filled - b.share.filled || (a.row.tier === 'required' ? -1 : 1))
    .slice(0, 2);
  // 비어 있는 요건을 먼저, 없으면 약하게 채운 요건에서 다른 사람이 가장 많이 채운 것
  const gapOf = (state: PeerReqRow['state']) =>
    paired
      .filter((p) => p.row.state === state && p.share.filled >= REQ_GAP_MIN)
      .sort((a, b) => b.share.filled - a.share.filled || (a.row.tier === 'required' ? -1 : 1))[0] ?? null;
  const gap = gapOf('empty') ?? gapOf('weak');
  return { edges, gap };
}

/** "이 공고를 준비한 32명 중 20%만 서류에 채운 요건이에요. 나는 채웠어요" */
export function reqEdgeLine(p: ReqPick): string {
  return `${p.row.text}: 이 공고를 준비한 ${p.share.people}명 중 ${p.share.filled}%만 서류에 채운 요건이에요. 나는 채웠어요`;
}

/** "이 공고를 준비한 32명 중 80%가 서류에 채운 요건이에요. 아직 비어 있어요" */
export function reqGapLine(p: ReqPick): string {
  const mine = p.row.state === 'weak' ? '나는 아직 약하게만 채웠어요. 경험을 하나 더 이어 볼까요?' : '나는 아직 비어 있어요. 경험 카드 하나를 이어 볼까요?';
  return `${p.row.text}: 이 공고를 준비한 ${p.share.people}명 중 ${p.share.filled}%가 서류에 채운 요건인데, ${mine}`;
}

/** 요건 하나의 짧은 표기 (채점표 옆에 붙이는 말) */
export function reqShareNote(share: PeerReqShare): string {
  return `이 공고를 준비한 ${share.people}명 중 ${share.filled}%가 채웠어요`;
}

// ───────── 이 공고에서 내 자리 (종합) ─────────

/**
 * 종합 점수의 몫. 서류가 요건을 채운 정도를 가장 무겁게 본다 (공고가 실제로 보는 것).
 * - doc 0.4: 서류 점수 0~100 그대로
 * - prep 0.35: 준비 점수(prepScore)를 PREP_FULL_SCORE에서 100으로 잘라 바꾼 것
 * - habit 0.25: 답하는 습관(강점 숫자)을 항목마다 0~1로 바꾼 평균 x 100 (habitIndex)
 * 없는 몫(나와 비교하기 전, 강점을 안 보냄)은 빼고 남은 몫끼리 다시 나눈다.
 */
export const OVERALL_WEIGHTS = { doc: 0.4, prep: 0.35, habit: 0.25 } as const;
export type OverallPart = keyof typeof OVERALL_WEIGHTS;
/** 준비 점수가 이만큼이면 준비한 양 몫을 다 채운 것으로 본다 (모의면접 15번 + 다시 답하기 30번 + 과제 5개 + 서류 정도) */
export const PREP_FULL_SCORE = 100;

/** 항목마다 0점과 만점으로 보는 값. 낮을수록 좋은 항목은 from이 to보다 크다 */
const HABIT_ANCHOR: Record<StrengthKey, { from: number; to: number }> = {
  answered: { from: 0, to: 3 },
  myPart: { from: 0, to: 3 },
  result: { from: 0, to: 3 },
  reasoning: { from: 0, to: 3 },
  order: { from: 0, to: 3 },
  timeOk: { from: 0, to: 1 },
  fillers: { from: 10, to: 0 },
  startFast: { from: 8, to: 1 },
  cardNumbers: { from: 0, to: 1 },
  cards: { from: 0, to: 12 },
};

/** 답하는 습관 0~100. 보낸 항목이 없으면 null */
export function habitIndex(values: StrengthValues | null | undefined): number | null {
  if (!values) return null;
  const xs = STRENGTH_KEYS.flatMap((k) => {
    const v = values[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) return [];
    const a = HABIT_ANCHOR[k];
    return [Math.max(0, Math.min(1, (v - a.from) / (a.to - a.from)))];
  });
  return xs.length ? Math.round((xs.reduce((n, x) => n + x, 0) / xs.length) * 100) : null;
}

export interface OverallInput {
  docFit: number | null;
  counts: PrepCounts;
  strength: StrengthValues | null;
}
export type OverallParts = Record<OverallPart, number | null>;

/** 몫마다 0~100 */
export function overallParts(x: OverallInput): OverallParts {
  return {
    doc: typeof x.docFit === 'number' ? Math.max(0, Math.min(100, x.docFit)) : null,
    prep: Math.min(100, (prepScore(clampPrep(x.counts)) / PREP_FULL_SCORE) * 100),
    habit: habitIndex(x.strength),
  };
}

/** 종합 점수 0~100 (소수 첫째 자리) */
export function overallScore(x: OverallInput): number {
  const parts = overallParts(x);
  let got = 0;
  let max = 0;
  for (const k of Object.keys(OVERALL_WEIGHTS) as OverallPart[]) {
    const v = parts[k];
    if (v === null) continue;
    got += v * OVERALL_WEIGHTS[k];
    max += OVERALL_WEIGHTS[k];
  }
  return max ? Math.round((got / max) * 10) / 10 : 0;
}

export interface OverallRank {
  /** 이 공고(회사+직무)를 준비한 서로 다른 사람 수 (나 포함) */
  people: number;
  /** 상위 몇 % (5 단위) */
  top: number;
  /** 다른 사람 평균과 견줘 가장 처진 몫. 처진 게 없으면 null */
  lag: OverallPart | null;
}

/** 종합 순위. 처진 몫은 (다른 사람 평균 - 나) x 몫의 무게가 가장 큰 것 */
export function rankOverall(mine: OverallInput, others: OverallInput[]): Omit<OverallRank, 'people'> {
  const top = topPercent(overallScore(mine), others.map(overallScore));
  const me = overallParts(mine);
  const them = others.map(overallParts);
  let lag: OverallPart | null = null;
  let worst = 0;
  for (const k of Object.keys(OVERALL_WEIGHTS) as OverallPart[]) {
    const xs = them.map((p) => p[k]).filter((v): v is number => v !== null);
    if (!xs.length) continue;
    const avg = xs.reduce((n, v) => n + v, 0) / xs.length;
    // 아직 없는 몫은 0으로 보고 견준다 (채우면 바로 오르는 곳)
    const gap = (avg - (me[k] ?? 0)) * OVERALL_WEIGHTS[k];
    if (gap > worst) {
      worst = gap;
      lag = k;
    }
  }
  return { top, lag };
}

export const OVERALL_TITLE = '이 공고에서 내 자리';
export const OVERALL_NOTE = '서류가 요건을 채운 정도, 준비한 양, 답하는 습관을 함께 견준 자리예요. 붙을 가능성을 말하는 숫자는 아니에요.';
export const OVERALL_LAG_ACTION: Record<OverallPart, string> = {
  doc: '서류에서 비어 있는 요건 하나를 경험 카드로 채워 볼까요?',
  prep: '모의면접을 한 번 더 봐 볼까요?',
  habit: '연습 답변 하나를 다시 해 볼까요?',
};

/** "이 공고를 준비한 32명 중 앞쪽 25%에 있어요". 50% 밖이면 그 자리를 그대로 말하고 처진 몫 하나를 권한다 */
export function overallLine(r: OverallRank | null): string | null {
  if (!r || r.people < PREP_MIN_PEOPLE) return null;
  if (r.top <= PREP_SHOW_TOP_UNTIL) return `이 공고를 준비한 ${r.people}명 중 앞쪽 ${r.top}%에 있어요`;
  return `이 공고를 준비한 ${r.people}명 중 앞쪽 ${r.top}%예요. ${OVERALL_LAG_ACTION[r.lag ?? 'prep']}`;
}

// ───────── 붙은 사람들은 이렇게 준비했어요 ─────────

export type PeerOutcomeResult = 'waiting' | 'pass' | 'fail';
/** 이 공고의 마지막 결과 (복기에서) */
export interface PeerOutcome {
  round: InterviewRound;
  result: PeerOutcomeResult;
}

const ROUND_ORDER: InterviewRound[] = ['서류', '인적성', '1차 면접', '2차 면접', '임원 면접'];

/** 복기 중 가장 최근 것의 전형과 결과. 복기가 없으면 null */
export function latestPeerOutcome(goal: Pick<Goal, 'debriefs'>): PeerOutcome | null {
  const ds = [...(goal.debriefs ?? [])].sort((a, b) => a.date.localeCompare(b.date) || ROUND_ORDER.indexOf(a.round) - ROUND_ORDER.indexOf(b.round));
  const last = ds[ds.length - 1];
  return last ? { round: last.round, result: last.outcome } : null;
}

export interface PassedPattern {
  /** role: 같은 회사와 직무, company: 직무를 가리지 않고 같은 회사 (직무 안에서 모자랄 때) */
  scope: 'role' | 'company';
  /** 붙었다고 알려 준 서로 다른 사람 수 (나 빼고) */
  people: number;
  /** 준비한 양 평균 (소수 첫째 자리) */
  avg: { interviews: number; retries: number; quests: number };
  /** 서류 점수 평균. 점수를 낸 사람이 PEER_MIN_PEOPLE명보다 적으면 null */
  docFitAvg: number | null;
  /** 서류를 마친 사람 비율 0~100 (5 단위) */
  docShare: number;
  /** 붙은 사람 중 지금의 나보다 준비를 덜 한 사람 수 (옛 서버는 빠뜨린다) */
  behindMe?: number;
}

/** 붙은 사람들의 준비한 양을 줄인다. people은 부르는 쪽이 서로 다른 사람 수로 센다 */
export function summarizePassed(rows: { counts: PrepCounts; docFit: number | null }[], people: number, scope: PassedPattern['scope']): PassedPattern {
  const cs = rows.map((r) => clampPrep(r.counts));
  const avg = (k: 'interviews' | 'retries' | 'quests') => Math.round((cs.reduce((n, c) => n + c[k], 0) / Math.max(1, cs.length)) * 10) / 10;
  const fits = rows.map((r) => r.docFit).filter((v): v is number => typeof v === 'number');
  return {
    scope,
    people,
    avg: { interviews: avg('interviews'), retries: avg('retries'), quests: avg('quests') },
    docFitAvg: fits.length >= PEER_MIN_PEOPLE ? Math.round(fits.reduce((n, v) => n + v, 0) / fits.length) : null,
    docShare: sharePct(cs.filter((c) => c.doc).length, cs.length),
  };
}

export const PASSED_TITLE = '붙은 사람들은 이렇게 준비했어요';
export const PASSED_NOTE = '나누기를 켜고 붙었다고 알려 준 사람들의 평균이에요. 똑같이 하면 붙는다는 뜻은 아니에요.';

const passedWho = (p: PassedPattern) => `${p.scope === 'role' ? '이 공고' : '이 회사'}에 붙었다고 알려 준 ${p.people}명`;
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

export type PassedKey = 'interviews' | 'retries' | 'quests' | 'docFit' | 'doc';
export interface PassedLine {
  key: PassedKey;
  line: string;
  /** 붙은 사람 평균보다 내가 덜 한 정도 (0이면 같거나 더 함). 무엇부터 할지 고를 때 쓴다 */
  short: number;
}

/** 붙은 사람들의 평균과 내 값을 나란히 놓은 줄들 */
export function passedLines(p: PassedPattern | null, mine: PrepCounts, myFit: number | null): PassedLine[] {
  if (!p || p.people < PEER_MIN_PEOPLE) return [];
  const c = clampPrep(mine);
  const who = passedWho(p);
  const out: PassedLine[] = [
    { key: 'interviews', line: `${who}은 모의면접을 평균 ${fmt(p.avg.interviews)}번 봤어요. 나는 ${c.interviews}번이에요`, short: Math.max(0, p.avg.interviews - c.interviews) * 3 },
    { key: 'retries', line: `${who}은 다시 답하기를 평균 ${fmt(p.avg.retries)}번 했어요. 나는 ${c.retries}번이에요`, short: Math.max(0, p.avg.retries - c.retries) },
    { key: 'quests', line: `${who}은 필수 과제를 평균 ${fmt(p.avg.quests)}개 끝냈어요. 나는 ${c.quests}개예요`, short: Math.max(0, p.avg.quests - c.quests) * 2 },
  ];
  if (p.docFitAvg !== null)
    out.push({
      key: 'docFit',
      line: `${who}의 서류 점수는 평균 ${p.docFitAvg}점이에요. ${myFit === null ? '나는 아직 나와 비교하기 전이에요' : `나는 ${myFit}점이에요`}`,
      short: Math.max(0, p.docFitAvg - (myFit ?? 0)) / 10,
    });
  out.push({ key: 'doc', line: `${who} 중 ${p.docShare}%가 서류를 공고에 맞춰 고쳤어요. ${c.doc ? '나도 마쳤어요' : '나는 아직이에요'}`, short: c.doc ? 0 : (p.docShare / 100) * 5 });
  return out;
}

export const PASSED_ACTION: Record<PassedKey, string> = {
  interviews: '모의면접을 한 번 더 봐 볼까요?',
  retries: '약했던 질문 하나에 다시 답해 볼까요?',
  quests: '남은 필수 과제 하나를 끝내 볼까요?',
  docFit: '서류에서 비어 있는 요건 하나를 채워 볼까요?',
  doc: '서류를 공고에 맞춰 고쳐 볼까요?',
};

/** 붙은 사람들과 가장 크게 차이 나는 것 하나. 모두 같거나 더 했으면 null */
export function passedNext(p: PassedPattern | null, mine: PrepCounts, myFit: number | null): PassedLine | null {
  return passedLines(p, mine, myFit)
    .filter((l) => l.short > 0)
    .sort((a, b) => b.short - a.short)[0] ?? null;
}

// ───────── /api/peer/prep 응답 ─────────

/** POST /api/peer/prep 의 응답. 서버와 웹이 같은 모양을 쓴다 */
export interface PeerPrepResult {
  /** 준비한 양 순위. 같은 묶음 사람이 모자라면 null */
  prep: PrepRank | null;
  /** 서류가 요건을 채운 정도 순위. 같은 묶음 사람이 모자라거나 내 점수가 없으면 null */
  docFit: DocFitRank | null;
  /** 내 요건마다 다른 사람 몇 %가 채웠는지. 그 요건을 보낸 다른 사람이 PREP_MIN_PEOPLE명 넘는 것만 */
  reqs: PeerReqShare[];
  /** 이 공고에서 내 자리 (종합). 같은 묶음 사람이 모자라면 null */
  overall: OverallRank | null;
  /** 붙은 사람들의 준비한 양. 붙었다고 알려 준 사람이 PEER_MIN_PEOPLE명보다 적으면 null */
  passed: PassedPattern | null;
  /** 나와 비슷한 날 면접 보는 사람들과 견준 준비 속도. 면접 날을 안 보냈거나 사람이 모자라면 null (옛 서버는 빠뜨린다) */
  pace?: import('./peerStanding.ts').PrepPace | null;
  /** 면접까지 남은 날이 비슷한 사람들의 준비량 곡선 (옛 서버는 빠뜨린다) */
  paceCurve?: import('./peerVersus.ts').PaceCurve | null;
  /** 직무를 가리지 않고 이 회사를 준비한 사람들 사이 내 자리 (옛 서버는 빠뜨린다) */
  company?: import('./peerVersus.ts').CompanyStanding | null;
}

// ───────── 순위 변화 (기기에만 둔다) ─────────

export interface RankSnap {
  /** 'YYYY-MM-DD' (기기 날짜) */
  day: string;
  /** 그날의 상위 몇 % */
  top: number;
}
export interface RankChange {
  from: number;
  to: number;
  /** 견준 두 기록 사이의 날 수 */
  days: number;
  /** 앞으로 온 만큼 (from - to). 음수면 뒤로 간 것 */
  up: number;
}

/** 순위 기록을 이만큼만 남긴다 */
export const RANK_HISTORY_KEEP = 20;
/** 이보다 오래된 기록은 지운다 (날) */
export const RANK_HISTORY_DAYS = 120;
/** 이만큼 지난 기록과 견준다 (날) */
export const RANK_CHANGE_MIN_DAYS = 7;
/** 이만큼(%)도 안 움직였으면 말하지 않는다 */
export const RANK_CHANGE_MIN_STEP = 5;

const dayNum = (day: string) => {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};

/** 오늘 순위를 기록에 넣는다. 같은 날은 바꿔 쓰고, 오래되거나 넘치는 기록은 지운다 */
export function pushRankSnap(history: RankSnap[], snap: RankSnap): RankSnap[] {
  const today = dayNum(snap.day);
  const rest = history.filter((h) => h.day !== snap.day && today - dayNum(h.day) <= RANK_HISTORY_DAYS && dayNum(h.day) <= today);
  const all = [...rest, snap].sort((a, b) => a.day.localeCompare(b.day));
  if (all.length <= RANK_HISTORY_KEEP) return all;
  // 넘치면 가장 오래된 것 하나와 최근 것들을 남긴다 (일주일 전 기록이 늘 남게)
  return [all[0], ...all.slice(all.length - RANK_HISTORY_KEEP + 1)];
}

/** 가장 최근 기록과, 그보다 7일 넘게 앞선 기록 중 가장 가까운 것을 견준다. 견줄 기록이 없으면 null */
export function rankChange(history: RankSnap[], minDays = RANK_CHANGE_MIN_DAYS): RankChange | null {
  if (history.length < 2) return null;
  const sorted = [...history].sort((a, b) => a.day.localeCompare(b.day));
  const last = sorted[sorted.length - 1];
  const base = [...sorted].reverse().find((h) => dayNum(last.day) - dayNum(h.day) >= minDays);
  if (!base) return null;
  return { from: base.top, to: last.top, days: dayNum(last.day) - dayNum(base.day), up: base.top - last.top };
}

/** 받침이 있으면 true (한글이 아니면 false) */
function hasFinal(word: string): boolean {
  const c = word.trim().slice(-1).charCodeAt(0);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
}
const iGa = (word: string) => `${word}${hasFinal(word) ? '이' : '가'}`;

/** "지난주보다 시간 안에 답하기가 다른 지원자 사이에서 15% 올라왔어요". 조금만 움직였으면 null */
export function rankChangeLine(label: string, c: RankChange | null): string | null {
  if (!c || Math.abs(c.up) < RANK_CHANGE_MIN_STEP) return null;
  const when = c.days < 14 ? '지난주보다' : `${Math.floor(c.days / 7)}주 전보다`;
  if (c.up > 0) return `${when} ${iGa(label)} 다른 지원자 사이에서 ${c.up}% 올라왔어요`;
  return `${when} ${iGa(label)} 다른 지원자 사이에서 ${-c.up}% 내려왔어요. 다른 사람들도 연습하고 있어요`;
}

/** 강점 항목의 순위 변화 한 줄 */
export function strengthChangeLine(key: StrengthKey, c: RankChange | null): string | null {
  return rankChangeLine(STRENGTH_COPY[key].label, c);
}

/** 종합 자리의 순위 변화 한 줄. "지난주보다 이 공고를 준비한 사람 사이에서 10% 앞으로 왔어요" */
export function overallChangeLine(c: RankChange | null): string | null {
  if (!c || Math.abs(c.up) < RANK_CHANGE_MIN_STEP) return null;
  const when = c.days < 14 ? '지난주보다' : `${Math.floor(c.days / 7)}주 전보다`;
  return c.up > 0 ? `${when} 이 공고를 준비한 사람 사이에서 ${c.up}% 앞으로 왔어요` : `${when} 이 공고를 준비한 사람 사이에서 ${-c.up}% 뒤로 갔어요. 다른 사람들도 준비하고 있어요`;
}
