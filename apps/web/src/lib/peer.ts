import { useEffect, useState } from 'react';
import {
  isPeerRound,
  latestPeerOutcome,
  localDay,
  peerReqRows,
  pushRankSnap,
  rankChange,
  STRENGTH_KEYS,
  type Debrief,
  type DocFit,
  type Goal,
  type PeerPrepResult,
  type PeerRoundStat,
  type PrepCounts,
  type RankChange,
  type RankSnap,
  type StrengthKey,
  type StrengthResult,
  type StrengthValues,
} from '@cc/core';
import { ensurePass, storedPass } from './plan.ts';
import { kv } from './kv.ts';

/**
 * 다른 지원자와 나누기 (선택 동의, 기본 꺼짐).
 * - 켜면 복기에 적은 받은 질문(서버가 개인정보를 한 번 더 거름)과 결과, 준비한 양(횟수), 서류 점수(숫자 하나),
 *   강점 숫자(답변 채점표 평균, 말하기 지표, 경험 카드 수를 반올림한 것), 공고 요건 줄(공고 문장과 채움 상태),
 *   이 공고의 마지막 결과(전형과 붙음, 떨어짐, 기다림)를 익명으로 보낸다
 * - 원문(자소서, 이력서, 답변 글)은 보내지 않는다
 * - 끄면 이 기기가 나눈 것을 서버에서 지운다
 * 동의 여부와 지난 순위 기록은 이 기기에만 둔다. 서버는 이 기기의 이용권으로 기여를 알아본다.
 */

const KEY = 'cc.peer.v1';
const EVENT = 'cc:peer';
const PASS_KEY = 'cc.pass.v1';

interface PeerState {
  /** null이면 아직 묻지 않음 */
  consent: boolean | null;
  /** 복기 id → 마지막으로 보낸 내용 (같은 것을 다시 보내지 않게) */
  sent: Record<string, string>;
  /** 목표 id → 마지막으로 보낸 준비한 양과 그날 */
  prep: Record<string, string>;
  /** 목표 id → 서류 점수 기록 (지난번보다 올랐는지) */
  fit: Record<string, { basis: string; score: number; prev: number | null }>;
  /** 강점 숫자를 보낸 적이 있는지 */
  strength?: boolean;
  /** 순위 기록 (날짜와 상위 몇 %). 열쇠는 강점 항목(StrengthKey)이나 `overall:목표 id` */
  ranks?: Record<string, RankSnap[]>;
}

function read(): PeerState {
  try {
    const s = JSON.parse(kv.getItem(KEY) || 'null') as Partial<PeerState> | null;
    return { consent: s?.consent ?? null, sent: s?.sent ?? {}, prep: s?.prep ?? {}, fit: s?.fit ?? {}, strength: !!s?.strength, ranks: s?.ranks ?? {} };
  } catch {
    return { consent: null, sent: {}, prep: {}, fit: {}, ranks: {} };
  }
}
function write(next: PeerState) {
  try {
    kv.setItem(KEY, JSON.stringify(next));
  } catch {
    /* 저장 공간이 없으면 이번 실행 동안만 */
  }
  window.dispatchEvent(new Event(EVENT));
}

export const peerConsent = () => read().consent;

export function usePeerConsent(): boolean | null {
  const [v, setV] = useState(peerConsent);
  useEffect(() => {
    const on = () => setV(peerConsent());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return v;
}

async function call<T>(path: string, body: unknown, withPass = true, retry = true): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (withPass) headers['x-cc-pass'] = await ensurePass();
  const res = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && withPass && retry) {
    try {
      localStorage.removeItem(PASS_KEY);
    } catch {
      /* 그대로 둔다 */
    }
    return call(path, body, withPass, false);
  }
  if (!res.ok) throw new Error((data as { error?: string }).error || '잠시 후 다시 해 주세요.');
  return data as T;
}

/** 복기 하나를 나눈다. 동의했을 때만, 바뀐 것만 보낸다. 실패해도 조용히 넘어간다 */
export async function shareDebrief(goal: Goal, d: Debrief): Promise<void> {
  const s = read();
  if (!s.consent || !isPeerRound(d.round) || !d.questions.length || !goal.company.trim()) return;
  const body = { company: goal.company, round: d.round, questions: d.questions.map((q) => q.text).slice(0, 30), outcome: d.outcome };
  const sig = JSON.stringify(body);
  if (s.sent[d.id] === sig) return;
  try {
    await call('/api/peer/contribute', body);
    const now = read();
    write({ ...now, sent: { ...now.sent, [d.id]: sig } });
  } catch {
    /* 다음에 저장할 때 다시 보낸다 */
  }
}

/** 동의를 켜거나 끈다. 끄면 서버에서 이 기기가 나눈 것을 지운다 */
export async function setPeerConsent(on: boolean): Promise<void> {
  const s = read();
  if (!on) {
    // 아직 나눈 적이 없으면 지울 것도 없다
    if (s.consent || Object.keys(s.sent).length || Object.keys(s.prep).length || s.strength) await call('/api/peer/forget', {});
    // 나눈 것으로 받은 순위 기록도 함께 지운다
    write({ ...s, consent: false, sent: {}, prep: {}, strength: false, ranks: {} });
    return;
  }
  write({ ...s, consent: true });
}

/** 서버에 지울 것이 있는지: 동의했거나 나눈 적이 있고, 서버가 이 기기를 알아볼 이용권이 남아 있을 때 */
export function hasPeerShared(): boolean {
  const s = read();
  return !!storedPass() && !!(s.consent || Object.keys(s.sent).length || Object.keys(s.prep).length || s.strength);
}

/** 모두 삭제할 때: 서버에 나눈 것을 지운다 (나눈 적이 없으면 묻지 않는다). 실패하면 던진다 */
export async function forgetPeer(): Promise<void> {
  if (hasPeerShared()) await call('/api/peer/forget', {});
}

const lookups = new Map<string, Promise<PeerRoundStat[]>>();
/** 이 회사의 익명 기출 (5명 넘게 본 전형만). 못 받아 오면 빈 목록 */
export function peerQuestions(company: string): Promise<PeerRoundStat[]> {
  const key = company.trim();
  if (!key) return Promise.resolve([]);
  let p = lookups.get(key);
  if (!p) {
    p = call<{ rounds: PeerRoundStat[] }>('/api/peer/lookup', { company: key }, false)
      .then((r) => r.rounds ?? [])
      .catch(() => {
        lookups.delete(key);
        return [];
      });
    lookups.set(key, p);
  }
  return p;
}

export function usePeerQuestions(company: string): PeerRoundStat[] {
  const [rounds, setRounds] = useState<PeerRoundStat[]>([]);
  useEffect(() => {
    let live = true;
    void peerQuestions(company).then((r) => live && setRounds(r));
    return () => {
      live = false;
    };
  }, [company]);
  return rounds;
}

/** POST /api/peer/prep 응답 (packages/core/src/peerPosting.ts의 PeerPrepResult) */
export type PrepResult = PeerPrepResult;

/**
 * 준비한 양, 서류 점수, 공고 요건 줄, 이 공고의 마지막 결과를 내고 순위를 받는다. 동의했을 때만.
 * 요건 줄은 서류 채점표(fit.rows)의 공고 요건 문장과 채움 상태, 결과는 가장 최근 복기에서 꺼낸다.
 * 종합 자리(overall)를 받으면 순위 기록(`overall:목표 id`)에 남긴다.
 */
export async function submitPrep(goal: Goal, counts: PrepCounts, fit: DocFit | null): Promise<PrepResult | null> {
  if (!read().consent || !goal.company.trim()) return null;
  const r = await call<PrepResult>('/api/peer/prep', {
    company: goal.company,
    role: goal.role ?? '',
    counts,
    docFit: fit?.score ?? null,
    reqs: peerReqRows(fit),
    outcome: latestPeerOutcome(goal),
    interviewDate: goal.interviewDate || null,
  });
  const now = read();
  const next: PeerState = { ...now, prep: now.prep[goal.id] ? now.prep : { ...now.prep, [goal.id]: localDay() } };
  write(r.overall ? withRanks(next, { [`overall:${goal.id}`]: r.overall.top }) : next);
  return { ...r, reqs: r.reqs ?? [], overall: r.overall ?? null, passed: r.passed ?? null, pace: r.pace ?? null, paceCurve: r.paceCurve ?? null, company: r.company ?? null };
}

/** 강점 숫자를 내고 항목마다 순위를 받는다. 동의했을 때만 */
export async function submitStrength(family: string | null, values: StrengthValues): Promise<StrengthResult | null> {
  if (!read().consent || !Object.keys(values).length) return null;
  const r = await call<StrengthResult>('/api/peer/strength', { family, values });
  const tops: Record<string, number> = {};
  for (const k of STRENGTH_KEYS) {
    const t = r.ranks[k]?.top;
    if (typeof t === 'number') tops[k] = t;
  }
  if (typeof r.overall?.top === 'number') tops[STANDING_KEY] = r.overall.top;
  write(withRanks({ ...read(), strength: true }, tops));
  return { ...r, overall: r.overall ?? null, rival: r.rival ?? null };
}

/** 강점 항목을 묶은 종합 자리의 순위 기록 열쇠 */
export const STANDING_KEY = 'standing';

/**
 * 저장하지 않고 순위만 본다: 면접 한 번의 답만으로 잰 숫자를 다른 지원자와 견줄 때. 동의했을 때만.
 * 옛 서버(이 길이 없음)나 실패면 null
 */
export async function peekStrength(family: string | null, values: StrengthValues): Promise<StrengthResult | null> {
  if (!read().consent || !Object.keys(values).length) return null;
  try {
    return await call<StrengthResult>('/api/peer/strength/peek', { family, values });
  } catch {
    return null;
  }
}

// ───────── 순위 변화 (이 기기에만) ─────────

/** 오늘 순위를 기록에 넣은 새 상태 (같은 날은 바꿔 쓴다) */
function withRanks(s: PeerState, tops: Record<string, number>, day = localDay()): PeerState {
  const ranks = { ...(s.ranks ?? {}) };
  for (const [k, top] of Object.entries(tops)) ranks[k] = pushRankSnap(ranks[k] ?? [], { day, top });
  return { ...s, ranks };
}

/** 순위 하나를 기록에 넣는다 (화면이 따로 받은 순위를 남길 때) */
export function recordRank(key: string, top: number, day = localDay()): void {
  write(withRanks(read(), { [key]: top }, day));
}

/** 이 열쇠의 순위 기록 (오래된 것부터) */
export function rankHistory(key: string): RankSnap[] {
  return read().ranks?.[key] ?? [];
}

/** 7일 넘게 지난 기록과 견준 순위 변화. 견줄 기록이 없으면 null. 문구는 rankChangeLine, strengthChangeLine, overallChangeLine */
export function rankChangeOf(key: string): RankChange | null {
  return rankChange(rankHistory(key));
}

/** 강점 항목마다 순위 변화 (견줄 기록이 있는 항목만) */
export function strengthRankChanges(): Partial<Record<StrengthKey, RankChange>> {
  const out: Partial<Record<StrengthKey, RankChange>> = {};
  for (const k of STRENGTH_KEYS) {
    const c = rankChangeOf(k);
    if (c) out[k] = c;
  }
  return out;
}

/** 이 목표의 종합 자리 순위 변화 */
export const overallRankChange = (goalId: string) => rankChangeOf(`overall:${goalId}`);

/** 서류 점수를 기록하고 지난번 점수를 돌려준다. 입력이 같으면 기록을 바꾸지 않는다 (이 기기에만 둔다) */
export function trackDocFit(goalId: string, fit: DocFit): number | null {
  const s = read();
  const prev = s.fit[goalId];
  if (prev?.basis === fit.basis) return prev.prev;
  const before = prev ? prev.score : null;
  try {
    kv.setItem(KEY, JSON.stringify({ ...s, fit: { ...s.fit, [goalId]: { basis: fit.basis, score: fit.score, prev: before } } }));
  } catch {
    /* 기록하지 못하면 지난번 점수를 보여 주지 않는다 */
  }
  return before;
}
