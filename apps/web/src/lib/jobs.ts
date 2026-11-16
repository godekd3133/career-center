import { useEffect, useState } from 'react';
import { companyName, hasInterest, isNewSince, isGoalJob, jobInterest, markStrong, withExperienceReason, planReminders, type Goal, type JobInterest, type JobPosting, type Profile, type ScoredJob } from '@cc/core';
import { readInbox, writeInbox, type InboxItem } from './store.ts';
import { toast } from './celebrate.ts';
import { withSavedDeadlines } from './notify.ts';

/**
 * 채용공고: 찾기, 나에게 맞는 공고 추천, 새 공고 알림함.
 * 추천에는 관심 직무, 기술, 경력 단계만 서버로 보낸다.
 */

export interface SearchFilters {
  career?: string;
  location?: string;
}

// 공고 서버 상태는 1분 동안 나눠 쓴다 (여러 화면이 거의 동시에 물어도 요청은 한 번)
let statusMemo: { at: number; promise: Promise<boolean> } | null = null;
export function jobsAvailable(): Promise<boolean> {
  if (statusMemo && Date.now() - statusMemo.at < 60_000) return statusMemo.promise;
  const promise = fetch('/api/jobs/status')
    .then(async (r) => ((await r.json()) as { available: boolean }).available)
    .catch(() => false);
  statusMemo = { at: Date.now(), promise };
  return promise;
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
  return json<{ jobs: JobPosting[]; next: string | null; total: number; company?: JobPosting[]; careers?: JobPosting[] }>(await fetch(`/api/jobs/search?${p}`));
}

export type CareerGroup = '대기업' | '공공기관' | '외국계' | '스타트업';

/** 회사 채용 사이트(대기업, 공공기관, 외국계, 스타트업)에 지금 열린 공고. pending이면 아직 읽는 중인 회사가 있다 */
export async function careerJobs(group: CareerGroup | '', q = '') {
  return json<{ jobs: JobPosting[]; pending: boolean }>(await fetch(`/api/jobs/careers?${new URLSearchParams({ group, q })}`));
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
export function jobDetail(id: string, budgetMs = 45_000): Promise<JobPosting | null> {
  const hit = details.get(id);
  if (hit) return hit;
  const promise = readDetail(id, budgetMs).then((d) => {
    if (d) ready.set(id, { job: d, at: Date.now() });
    // 원문까지 못 읽었으면 다음에 다시 읽는다
    if (!d?.hasDetail) details.delete(id);
    return d;
  });
  details.set(id, promise);
  return promise;
}

// 공고 상세는 한 번 받으면 다시 묻지 않는다. 받고 있는 중이면 그 요청을 같이 기다린다
const details = new Map<string, Promise<JobPosting | null>>();
const ready = new Map<string, { job: JobPosting; at: number }>();

/**
 * 이미 받아 둔 상세. 시트를 열자마자 본문을 바로 보여 줄 때 쓴다.
 * 원문을 못 읽은 상세도 몇 분은 그대로 써서, 방금 실패한 읽기를 또 기다리게 하지 않는다
 */
export function readyDetail(id: string): JobPosting | null {
  const r = ready.get(id);
  if (!r) return null;
  return r.job.hasDetail || Date.now() - r.at < 3 * 60_000 ? r.job : null;
}

/** 누르기 전에 상세를 미리 받아 둔다. 원문 서버를 한꺼번에 깨우지 않게 몇 개씩 차례로 */
export async function prefetchDetails(ids: string[], at = 2) {
  const queue = ids.filter((id) => !details.has(id));
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) await jobDetail(id);
  };
  await Promise.all(Array.from({ length: at }, worker));
}

async function readDetail(id: string, budgetMs: number): Promise<JobPosting | null> {
  const until = Date.now() + budgetMs;
  const first = await detailOnce(id, budgetMs);
  if (first?.hasDetail) return first;
  const left = until - Date.now();
  if (left < 3000) return first;
  return (await detailOnce(id, left)) ?? first;
}

/** 목표에 담은 공고의 원문(글과 그림)을 다시 읽어 온다. 원문 서버가 잠들어 있으면 오래 걸릴 수 있다 */
export async function postingOriginal(p: { url: string; company: string; role: string }, ms = 50_000): Promise<{ text: string; images: string[] }> {
  const q = new URLSearchParams({ url: p.url, company: p.company, role: p.role });
  const res = await fetch(`/api/jobs/original?${q}`, { signal: AbortSignal.timeout(ms) });
  return json<{ text: string; images: string[] }>(res);
}

export async function recommendJobs(interest: JobInterest): Promise<ScoredJob[]> {
  const res = await fetch('/api/jobs/recommend', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ interest }) });
  return (await json<{ jobs: ScoredJob[] }>(res)).jobs;
}

// 같은 관심사로 몇 분 안에 다시 부르면 지난 결과를 쓴다.
// 응답을 기다리는 promise를 바로 넣어 두어, 동시에 부른 화면들도 요청 하나를 나눠 쓴다
let memo: { key: string; at: number; promise: Promise<ScoredJob[]>; done: boolean } | null = null;
function recommendCached(interest: JobInterest, fresh = false): Promise<ScoredJob[]> {
  const key = JSON.stringify(interest);
  const same = memo && memo.key === key;
  // fresh: 새 공고 확인용. 다 받은 결과는 버리지만, 지금 받고 있는 요청은 같이 기다린다
  if (same && !memo!.done) return memo!.promise;
  if (same && !fresh && Date.now() - memo!.at < 10 * 60_000) return memo!.promise;
  const entry = { key, at: Date.now(), done: false, promise: recommendJobs(interest) };
  memo = entry;
  entry.promise.then(
    () => {
      entry.done = true;
    },
    () => {
      if (memo === entry) memo = null;
    },
  );
  return entry.promise;
}

const goalKey = (goals: Goal[]) => goals.map((g) => g.posting?.url ?? `${g.company}|${g.role}`).join('\n');

/** 나에게 맞는 공고 목록 */
/** 앱을 열 때 맞는 공고를 미리 받아 둔다. 오늘 화면과 알림 확인이 이 결과를 같이 쓴다 */
export function warmJobs(profile: Profile, goals: Goal[]): Promise<unknown> {
  const interest = jobInterest(profile, goals);
  if (!hasInterest(interest)) return Promise.resolve();
  return recommendCached(interest).catch(() => undefined);
}

export function useRecommended(profile: Profile, goals: Goal[]) {
  const interest = jobInterest(profile, goals);
  const key = JSON.stringify(interest);
  const [state, setState] = useState<{ jobs: ScoredJob[] | null; error: string; loading: boolean }>({ jobs: null, error: '', loading: false });
  useEffect(() => {
    if (!hasInterest(interest)) return setState({ jobs: [], error: '', loading: false });
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: '' }));
    recommendCached(interest)
      // 이미 목표로 만든 공고는 다시 추천하지 않는다
      .then((jobs) => alive && setState({ jobs: markStrong(jobs.filter((j) => !isGoalJob(j, goals)).map((j) => withExperienceReason(j, profile.experiences))), error: '', loading: false }))
      .catch((e: Error) => alive && setState({ jobs: null, error: e.message, loading: false }));
    return () => {
      alive = false;
    };
  }, [key, goalKey(goals)]);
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

// "나에게 맞는 공고를 찾았어요"는 하나만 두고 개수와 시각을 바꿔 넣는다
const START_ID = 'jobs-start';
function putStartNote(count: number, at: string) {
  const list = readInbox();
  const prev = list.find((i) => i.id === START_ID || i.id.startsWith(`${START_ID}-`));
  const title = `나에게 맞는 공고 ${count}개를 찾았어요`;
  const note: InboxItem = {
    id: START_ID,
    kind: 'info',
    at,
    title,
    body: '앞으로 맞는 공고가 새로 올라오면 여기로 알려 드릴게요.',
    url: '#/jobs',
    // 이미 읽은 알림은 개수가 바뀔 때만 다시 안 읽음으로 둔다
    ...(prev?.read && prev.title === title ? { read: true } : {}),
  };
  writeInbox([note, ...list.filter((i) => i.id !== START_ID && !i.id.startsWith(`${START_ID}-`))]);
}

/** 예전에 관심사가 바뀔 때마다 쌓인 "공고를 찾았어요" 알림을 가장 최근 것 하나로 줄인다 */
function tidyStartNotes() {
  const list = readInbox();
  const old = list.filter((i) => i.id.startsWith(`${START_ID}-`));
  if (!old.length) return;
  const latest = list.filter((i) => i.id === START_ID || old.includes(i)).sort((a, b) => b.at.localeCompare(a.at))[0];
  const rest = list.filter((i) => i.id !== START_ID && !old.includes(i));
  // 그중 하나라도 읽었으면 읽은 것으로 둔다
  const read = list.some((i) => (i.id === START_ID || old.includes(i)) && i.read);
  writeInbox([...rest, { ...latest, id: START_ID, ...(read ? { read: true } : {}) }].sort((a, b) => b.at.localeCompare(a.at)));
}

function addInbox(items: InboxItem[]) {
  if (!items.length) return;
  const list = readInbox();
  const ids = new Set(list.map((i) => i.id));
  writeInbox([...items.filter((i) => !ids.has(i.id)), ...list]);
}

let running = false;
let deferred: (() => void) | null = null;
/**
 * 앱을 열 때와 켜 둔 동안 30분마다 부른다.
 * - 지난 확인 뒤에 새로 모인, 나와 맞는 공고를 알림함에 넣는다
 * - 그사이 시간이 된 면접 알림도 알림함에 남긴다
 * 처음이거나 관심 직무가 바뀌면 지금 공고를 기준으로 삼고, 찾은 개수만 알려 준다.
 */
export async function checkInbox(profile: Profile, goals: Goal[], dailyTime?: string | null, jobsOn = true) {
  if (running) return;
  tidyStartNotes();
  // 시작 흐름에서 칩을 고르는 동안은 관심사가 계속 바뀌니, 흐름을 마치고 나서 확인한다
  // (앱은 관심사가 바뀔 때마다 부르니, 마지막으로 받은 값으로 확인하면 된다)
  if (location.hash.startsWith('#/start')) {
    const first = !deferred;
    deferred = () => void checkInbox(profile, goals, dailyTime, jobsOn);
    if (first)
      window.addEventListener('hashchange', function later() {
        if (location.hash.startsWith('#/start')) return;
        window.removeEventListener('hashchange', later);
        const run = deferred;
        deferred = null;
        run?.();
      });
    return;
  }
  running = true;
  try {
    const now = new Date();
    const watch = readWatch();
    const since = watch ? new Date(watch.checkedAt) : now;
    const interestKey = JSON.stringify(jobInterest(profile, goals));
    // 화면을 자주 오가도 10분 안에는 다시 확인하지 않는다 (관심 직무가 바뀐 경우는 바로 확인)
    if (watch && watch.interestKey === interestKey && now.getTime() - since.getTime() < 10 * 60_000) return;

    // 그사이 지난 예약 알림
    // 저장한 공고 마감 알림도 같은 날 목표 마감 알림과 합쳐서 남긴다
    const due = withSavedDeadlines(planReminders(goals, { dailyTime }, since), goals, 60, since).filter((r) => Date.parse(r.at) <= now.getTime());
    addInbox(due.map((r) => ({ id: `r-${r.id}`, kind: 'reminder', at: r.at, title: r.title, body: r.body, url: r.url })));

    const interest = jobInterest(profile, goals);
    if (!jobsOn || !hasInterest(interest)) return writeWatch({ checkedAt: now.toISOString(), interestKey: '', seen: watch?.seen ?? [] });
    const key = JSON.stringify(interest);
    const jobs = (await recommendCached(interest, true)).map((j) => withExperienceReason(j, profile.experiences));
    const seen = new Set(watch?.seen ?? []);

    if (!watch || watch.interestKey !== key) {
      const mine = jobs.filter((j) => !isGoalJob(j, goals));
      if (mine.length) putStartNote(mine.length, now.toISOString());
    } else {
      const fresh = jobs.filter((j) => j.score >= 30 && !isGoalJob(j, goals) && !seen.has(j.id) && isNewSince(j, since.getTime())).slice(0, 10);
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
