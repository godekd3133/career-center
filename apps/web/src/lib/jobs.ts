import { useEffect, useState } from 'react';
import { companyName, hasInterest, jobInterest, withExperienceReason, planReminders, type Goal, type JobInterest, type JobPosting, type Profile, type ScoredJob } from '@cc/core';
import { readInbox, writeInbox, type InboxItem } from './store.ts';
import { toast } from './celebrate.ts';

/**
 * 채용공고: 찾기, 나에게 맞는 공고 추천, 새 공고 알림함.
 * 추천에는 관심 직무, 기술, 경력 단계만 서버로 보낸다.
 */

export interface SearchFilters {
  career?: string;
  location?: string;
}

export async function jobsAvailable(): Promise<boolean> {
  try {
    const r = await fetch('/api/jobs/status');
    return ((await r.json()) as { available: boolean }).available;
  } catch {
    return false;
  }
}

async function json<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? '공고를 불러오지 못했어요.');
  return data as T;
}

export async function searchJobs(q: string, f: SearchFilters = {}, cursor?: string) {
  const p = new URLSearchParams({ q });
  if (f.career) p.set('career', f.career);
  if (f.location) p.set('location', f.location);
  if (cursor) p.set('cursor', cursor);
  return json<{ jobs: JobPosting[]; next: string | null; total: number }>(await fetch(`/api/jobs/search?${p}`));
}

async function detailOnce(id: string, ms: number): Promise<JobPosting | null> {
  try {
    const res = await fetch(`/api/jobs/detail/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(ms) });
    if (!res.ok) return null;
    return ((await res.json()) as { job: JobPosting }).job;
  } catch {
    return null;
  }
}

/**
 * 공고 상세. 목록에는 없던 자격요건이 붙어 오기도 한다.
 * 원문 서버가 잠들어 있으면 첫 읽기가 빈손으로 끝날 수 있어서, 45초 안에서 한 번 더 읽어 본다.
 */
export async function jobDetail(id: string, budgetMs = 45_000): Promise<JobPosting | null> {
  const until = Date.now() + budgetMs;
  const first = await detailOnce(id, budgetMs);
  if (first?.hasDetail) return first;
  const left = until - Date.now();
  if (left < 3000) return first;
  return (await detailOnce(id, left)) ?? first;
}

export async function recommendJobs(interest: JobInterest): Promise<ScoredJob[]> {
  const res = await fetch('/api/jobs/recommend', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ interest }) });
  return (await json<{ jobs: ScoredJob[] }>(res)).jobs;
}

// 같은 관심사로 몇 분 안에 다시 부르면 지난 결과를 쓴다
let memo: { key: string; at: number; jobs: ScoredJob[] } | null = null;
async function recommendCached(interest: JobInterest, fresh = false) {
  const key = JSON.stringify(interest);
  if (!fresh && memo && memo.key === key && Date.now() - memo.at < 10 * 60_000) return memo.jobs;
  const jobs = await recommendJobs(interest);
  memo = { key, at: Date.now(), jobs };
  return jobs;
}

/** 나에게 맞는 공고 목록 */
export function useRecommended(profile: Profile, goals: Goal[]) {
  const interest = jobInterest(profile, goals);
  const key = JSON.stringify(interest);
  const [state, setState] = useState<{ jobs: ScoredJob[] | null; error: string; loading: boolean }>({ jobs: null, error: '', loading: false });
  useEffect(() => {
    if (!hasInterest(interest)) return setState({ jobs: [], error: '', loading: false });
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: '' }));
    recommendCached(interest)
      .then((jobs) => alive && setState({ jobs: jobs.map((j) => withExperienceReason(j, profile.experiences)), error: '', loading: false }))
      .catch((e: Error) => alive && setState({ jobs: null, error: e.message, loading: false }));
    return () => {
      alive = false;
    };
  }, [key]);
  return { ...state, interest };
}

// ───────── 새 공고 확인과 알림함 ─────────

const WATCH_KEY = 'cc.jobwatch.v1';
interface Watch {
  checkedAt: string;
  interestKey: string;
  seen: string[];
}
function readWatch(): Watch | null {
  try {
    return JSON.parse(localStorage.getItem(WATCH_KEY) || 'null') as Watch | null;
  } catch {
    return null;
  }
}
function writeWatch(w: Watch) {
  try {
    localStorage.setItem(WATCH_KEY, JSON.stringify(w));
  } catch {
    /* noop */
  }
}

function addInbox(items: InboxItem[]) {
  if (!items.length) return;
  const list = readInbox();
  const ids = new Set(list.map((i) => i.id));
  writeInbox([...items.filter((i) => !ids.has(i.id)), ...list]);
}

let running = false;
/**
 * 앱을 열 때와 켜 둔 동안 30분마다 부른다.
 * - 지난 확인 뒤에 새로 모인, 나와 맞는 공고를 알림함에 넣는다
 * - 그사이 시간이 된 면접 알림도 알림함에 남긴다
 * 처음이거나 관심 직무가 바뀌면 지금 공고를 기준으로 삼고, 찾은 개수만 알려 준다.
 */
export async function checkInbox(profile: Profile, goals: Goal[], dailyTime?: string | null, jobsOn = true) {
  if (running) return;
  running = true;
  try {
    const now = new Date();
    const watch = readWatch();
    const since = watch ? new Date(watch.checkedAt) : now;
    const interestKey = JSON.stringify(jobInterest(profile, goals));
    // 화면을 자주 오가도 10분 안에는 다시 확인하지 않는다 (관심 직무가 바뀐 경우는 바로 확인)
    if (watch && watch.interestKey === interestKey && now.getTime() - since.getTime() < 10 * 60_000) return;

    // 그사이 지난 예약 알림
    const due = planReminders(goals, { dailyTime }, since).filter((r) => Date.parse(r.at) <= now.getTime());
    addInbox(due.map((r) => ({ id: `r-${r.id}`, kind: 'reminder', at: r.at, title: r.title, body: r.body, url: r.url })));

    const interest = jobInterest(profile, goals);
    if (!jobsOn || !hasInterest(interest)) return writeWatch({ checkedAt: now.toISOString(), interestKey: '', seen: watch?.seen ?? [] });
    const key = JSON.stringify(interest);
    const jobs = (await recommendCached(interest, true)).map((j) => withExperienceReason(j, profile.experiences));
    const seen = new Set(watch?.seen ?? []);

    if (!watch || watch.interestKey !== key) {
      if (jobs.length)
        addInbox([
          {
            id: `jobs-start-${key.length}-${now.getTime()}`,
            kind: 'info',
            at: now.toISOString(),
            title: `나에게 맞는 공고 ${jobs.length}개를 찾았어요`,
            body: '앞으로 맞는 공고가 새로 올라오면 여기로 알려 드릴게요.',
            url: '#/jobs',
          },
        ]);
    } else {
      const fresh = jobs.filter((j) => j.score >= 30 && !seen.has(j.id) && Date.parse(j.collectedAt) > since.getTime()).slice(0, 10);
      addInbox(
        fresh.map((j) => ({
          id: `job-${j.id}`,
          kind: 'job',
          at: j.collectedAt,
          title: `${companyName(j.company)}에서 ${j.role} 공고가 올라왔어요`,
          body: j.reasons[0] ?? '나와 맞는 공고예요',
          job: j,
        })),
      );
      if (fresh.length) toast(`새 공고 ${fresh.length}개가 왔어요`, '알림함에서 볼 수 있어요');
    }
    writeWatch({ checkedAt: now.toISOString(), interestKey: key, seen: [...jobs.map((j) => j.id), ...seen].slice(0, 800) });
  } catch {
    // 공고 서버가 꺼져 있으면 조용히 넘어가고 다음에 다시 확인한다
  } finally {
    running = false;
  }
}

// ───────── 공고로 목표 만들기 ─────────

const PICK_KEY = 'cc.pickjob';
/** 공고 화면에서 고른 공고를 새 목표 화면으로 넘긴다 */
export function handOffJob(job: JobPosting) {
  try {
    sessionStorage.setItem(PICK_KEY, JSON.stringify(job));
  } catch {
    /* noop */
  }
}
export function takeHandedJob(): JobPosting | null {
  try {
    const raw = sessionStorage.getItem(PICK_KEY);
    sessionStorage.removeItem(PICK_KEY);
    return raw ? (JSON.parse(raw) as JobPosting) : null;
  } catch {
    return null;
  }
}
