import { useCallback, useSyncExternalStore } from 'react';
import { BACKUP_FIELDS, digestProfile, emptyProfile, withCoverLetter, filled, makeBackup, mergeEntry, parseBackup, MERGE_RULES, pruneClocks, roleTitle, stampClocks, type Bundle, type Clocks, type MergeOptions, type Goal, type JobPosting, type InterviewSession, type Profile, type ProviderId, type Quest, type WeaknessMap } from '@cc/core';
import { toast } from './celebrate.ts';
import { kv, onExternalChange, onPersistFail, openStore } from './kv.ts';

/**
 * 기본 저장소는 이 기기의 브라우저 IndexedDB(kv.ts)이고, 못 쓰면 localStorage. 음성 녹음은 저장하지 않는다.
 * 서버는 AI 호출만 중계하고 사용자 데이터를 보관하지 않는다.
 */

const KEYS = {
  profile: 'cc.profile.v1',
  sessions: 'cc.sessions.v1',
  settings: 'cc.settings.v1',
  tests: 'cc.tests.v1',
  goals: 'cc.goals.v1',
  quests: 'cc.quests.v1',
  weakness: 'cc.weakness.v1',
  avatar: 'cc.avatar.v1',
  inbox: 'cc.inbox.v1',
  savedJobs: 'cc.savedjobs.v1',
};

export interface Avatar {
  /** 캐릭터 모습 a~f */
  look: string;
  /** 입고 있는 꾸미기 아이템 (슬롯별 아이템 id) */
  equip?: Partial<Record<'hat' | 'eyes' | 'neck' | 'hand' | 'pin' | 'bg', string>>;
  /** 이미 선물로 보여 준 아이템 (새 선물 연출용) */
  seen?: string[];
  /** 마지막으로 축하한 성장 단계 (레벨업 연출용) */
  lastStage?: number;
  /** 한 번 받은 꾸미기 아이템. 다음 연습이 아쉬워도 사라지지 않게 남겨 둔다 */
  owned?: string[];
  /** 지금까지 가장 높았던 성장 단계. 햄스터가 작아지지 않게 */
  peakStage?: number;
}

export interface Settings {
  provider: ProviderId;
  speakQuestions: boolean;
  handsFree: boolean;
  /** 코치 말투: 응원형, 담백형, 직설형 */
  coachTone?: 'cheer' | 'plain' | 'direct';
  /** 매일 3분 면접 알림 시각 HH:MM, 끄면 null */
  dailyTime?: string | null;
  /** 시작 흐름(햄스터 고르기와 첫 질문)을 마쳤는지 */
  onboarded?: boolean;
  /** 앱을 처음 연 날 (ISO). 첫 일주일은 연습 탭과 오늘 화면에 핵심 고리만 보여 준다 (lib/firstWeek.ts) */
  firstRunAt?: string;
  /** 사용자가 AI 연결을 직접 골랐는지. 안 골랐으면 앱이 쓸 수 있는 AI를 대신 고른다 */
  providerChosen?: boolean;
  /** 나와 맞는 새 공고 알림 (기본 켜짐) */
  jobAlerts?: boolean;
  /** 저장한 공고 마감 알림, 하루 한 번까지 (기본 켜짐) */
  savedDeadlineAlerts?: boolean;
  /** 3분 면접을 마친 뒤 매일 알림을 권했는지. 한 번 거절하면 다시 묻지 않는다 */
  dailyAsked?: boolean;
  /** 티 안 나게 알리기: 알림과 홈 화면 위젯에서 회사, 면접 같은 말을 빼요 */
  notifyDiscreet?: boolean;
  /** 알림이 오지 않는 시간대 (근무 시간, 저녁 약속 시간). 끄면 null, 기본 평일만 */
  quietWork?: { start: string; end: string } | null;
  quietEvening?: { start: string; end: string } | null;
  quietWeekends?: boolean;
}

export interface TestRecord {
  id: string;
  /** game이면 detail.game에 게임 id (memory, switch, emotion, reward) */
  kind: 'personality' | 'aptitude' | 'game';
  createdAt: string;
  score: number;
  detail: unknown;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = kv.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const MTIME_KEY = 'cc.mtime.v1';
/** 목록 항목마다 마지막으로 바뀌거나 지운 시각 (동기화에서 id로 합칠 때 쓴다) */
const CLOCK_KEY = 'cc.clock.v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(kv.getItem(key) || 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}

/** 저장 공간이 차서 못 쓸 때 한 번만 알린다 (같은 일로 토스트가 쌓이지 않게) */
let lastFullWarn = 0;
function warnFull() {
  if (Date.now() - lastFullWarn < 10_000) return;
  lastFullWarn = Date.now();
  toast('저장 공간이 부족해요', '방금 바꾼 내용은 저장하지 못했어요. 알림함이나 지난 면접 기록을 지우면 다시 저장돼요.');
}

/** 공고 본문은 앞부분만 남긴다. 열면 원문을 다시 읽어 온다 */
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** 큰 값을 줄여서 저장한다: 단어별 시간(segments)은 평가가 끝나면 다시 쓰지 않고, 공고 본문은 다시 읽을 수 있다 */
function compact(key: string, value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  if (key === KEYS.sessions) {
    return (value as InterviewSession[]).map((s) => (s.answers?.some((a) => a.segments?.length) ? { ...s, answers: s.answers.map((a) => (a.segments?.length ? { ...a, segments: [] } : a)) } : s));
  }
  if (key === KEYS.inbox) {
    return (value as InboxItem[]).map((i) => (i.job && i.job.postingText?.length > 600 ? { ...i, job: { ...i.job, postingText: clip(i.job.postingText, 600) } } : i));
  }
  if (key === KEYS.savedJobs) {
    return (value as JobPosting[]).map((j) => (j.postingText?.length > 3000 ? { ...j, postingText: clip(j.postingText, 3000) } : j));
  }
  return value;
}

/**
 * 저장하고 바뀐 시각을 찍는다. 저장 공간이 부족하면 아무것도 바꾸지 않고 false를 돌려준다.
 * (시각만 새로 찍히면 동기화가 옛 값을 최신으로 알고 다른 기기에 퍼뜨린다)
 */
function write(key: string, value: unknown, opts: { silent?: boolean; at?: string; items?: Clocks } = {}): boolean {
  const at = opts.at ?? new Date().toISOString();
  const next = compact(key, value);
  const rule = MERGE_RULES[key];
  let prevRaw: string | null = null;
  let prevClockRaw: string | null = null;
  try {
    prevRaw = kv.getItem(key);
    prevClockRaw = kv.getItem(CLOCK_KEY);
    const allClocks = readJson<Record<string, Clocks>>(CLOCK_KEY, {});
    const clocks = opts.items ?? (rule ? stampClocks(rule, read<unknown>(key, null), next, allClocks[key] ?? {}, at) : null);
    kv.setItem(key, JSON.stringify(next));
    if (clocks) kv.setItem(CLOCK_KEY, JSON.stringify({ ...allClocks, [key]: pruneClocks(clocks) }));
    const m = readJson<Record<string, string>>(MTIME_KEY, {});
    kv.setItem(MTIME_KEY, JSON.stringify({ ...m, [key]: at }));
  } catch (e) {
    console.warn('저장 실패', e);
    try {
      if (prevRaw === null) kv.removeItem(key);
      else kv.setItem(key, prevRaw);
      if (prevClockRaw === null) kv.removeItem(CLOCK_KEY);
      else kv.setItem(CLOCK_KEY, prevClockRaw);
    } catch {
      /* noop */
    }
    warnFull();
    return false;
  }
  window.dispatchEvent(new CustomEvent('cc-store', { detail: key }));
  if (!opts.silent) window.dispatchEvent(new CustomEvent('cc-changed', { detail: key }));
  return true;
}

/** 동기화할 항목 전체와 바뀐 시각, 목록 항목별 시계 */
export function exportBundle(): Bundle {
  const m = readJson<Record<string, string>>(MTIME_KEY, {});
  const clocks = readJson<Record<string, Clocks>>(CLOCK_KEY, {});
  const out: Bundle = {};
  for (const key of Object.values(KEYS)) {
    const value = read<unknown>(key, null);
    if (value !== null) out[key] = { value, at: m[key] ?? new Date(0).toISOString(), ...(clocks[key] ? { items: clocks[key] } : {}) };
  }
  return out;
}

/**
 * 다른 기기의 묶음과 합친다. 목록은 id로 합치고, 나머지는 더 최근에 바뀐 쪽을 남긴다.
 * preferRemote: 새 기기를 코드로 이을 때 금고 쪽을 따른다. 값이 바뀐 항목 수를 돌려준다
 */
export function mergeBundle(remote: Bundle, opts: MergeOptions = {}): number {
  const local = exportBundle();
  const keys: string[] = Object.values(KEYS);
  let changed = 0;
  for (const [key, r] of Object.entries(remote)) {
    if (!keys.includes(key) || !r || typeof r.at !== 'string') continue;
    const merged = mergeEntry(key, local[key], r, opts);
    if (!merged) continue;
    const valueChanged = JSON.stringify(merged.value) !== JSON.stringify(local[key]?.value);
    if (write(key, merged.value, { silent: true, at: merged.at, items: merged.items }) && valueChanged) changed++;
  }
  // 다른 기기에서 예전 모양의 목표가 올 수 있다
  if (changed) tidyGoals();
  return changed;
}

/**
 * 예전에 공고로 만든 목표를 다듬는다: 직무 앞의 [신입] 꼬리표, 위치 "미입력".
 * 사용자가 바꾼 것이 아니어서 바뀐 시각은 그대로 둔다 (동기화에서 다른 기기의 새 변경을 덮지 않게).
 */
export function tidyGoals() {
  const goals = read<Goal[]>(KEYS.goals, []);
  let dirty = false;
  const next = goals.map((g) => {
    const role = roleTitle(g.role);
    const location = g.posting?.location && filled(g.posting.location);
    if (role === g.role && location === g.posting?.location) return g;
    dirty = true;
    const out = { ...g, role };
    if (g.posting) out.posting = { ...g.posting, location: location || undefined };
    return out;
  });
  if (!dirty) return;
  const at = (() => {
    try {
      return (JSON.parse(kv.getItem(MTIME_KEY) || '{}') as Record<string, string>)[KEYS.goals];
    } catch {
      return undefined;
    }
  })();
  write(KEYS.goals, next, { silent: true, at: at ?? new Date(0).toISOString() });
}

/**
 * 키별 캐시. 같은 키를 쓰는 화면들이 한 번 읽은 값을 나눠 쓰고, 그 키가 바뀔 때만 다시 읽는다.
 * 값이 그대로면 같은 객체를 돌려줘서 구독한 화면이 다시 그려지지 않는다. 받은 값은 고치지 말고 새 값을 써야 한다.
 */
const cache = new Map<string, { value: unknown }>();
const subscribers = new Map<string, Set<() => void>>();
const notify = (key: string) => {
  cache.delete(key);
  subscribers.get(key)?.forEach((fn) => fn());
};
window.addEventListener('cc-store', (e) => notify((e as CustomEvent<string>).detail));
// 다른 탭에서 바꾼 값도 따라간다 (IndexedDB는 kv.ts가 알려 주고, localStorage로 돌 때는 storage 이벤트)
onExternalChange(notify);
// 뒤에서 저장하다 실패하면 kv가 값을 되돌렸으니 화면도 다시 읽게 하고 알린다
onPersistFail((key) => {
  notify(key);
  warnFull();
});
window.addEventListener('storage', (e) => {
  if (e.key === null) [...subscribers.keys()].forEach(notify);
  else if (e.key.startsWith('cc.')) notify(e.key);
});

function useStored<T>(key: string, fallback: () => T): [T, (v: T | ((prev: T) => T)) => void] {
  const subscribe = useCallback(
    (fn: () => void) => {
      if (!subscribers.has(key)) subscribers.set(key, new Set());
      subscribers.get(key)!.add(fn);
      return () => void subscribers.get(key)!.delete(fn);
    },
    [key],
  );
  const value = useSyncExternalStore(subscribe, () => {
    let c = cache.get(key);
    if (!c) {
      c = { value: read<T | null>(key, null) ?? fallback() };
      cache.set(key, c);
    }
    return c.value as T;
  });
  // 고치는 함수에는 캐시가 아닌 새로 읽은 값을 넘긴다 (함수가 받은 값을 고쳐도 다른 화면에 번지지 않게)
  const set = useCallback((v: T | ((prev: T) => T)) => {
    const next = typeof v === 'function' ? (v as (p: T) => T)(read(key, fallback())) : v;
    write(key, next);
  }, [key]);
  return [value, set];
}

export const useProfile = () => useStored<Profile>(KEYS.profile, emptyProfile);
export const useSessions = () => useStored<InterviewSession[]>(KEYS.sessions, () => []);
export const useSettings = () => useStored<Settings>(KEYS.settings, () => ({ provider: 'demo', speakQuestions: true, handsFree: false }));
export const useTests = () => useStored<TestRecord[]>(KEYS.tests, () => []);

export const useGoals = () => useStored<Goal[]>(KEYS.goals, () => []);
export const useQuests = () => useStored<Quest[]>(KEYS.quests, () => []);
export const useWeakness = () => useStored<WeaknessMap>(KEYS.weakness, () => ({}));
export const useAvatar = () => useStored<Avatar | null>(KEYS.avatar, () => null);

/** 말속도 훈련 결과 (1분에 몇 음절). 이 기기에만 두고, 약점 지도에도 함께 쌓는다 */
export interface PaceRecord {
  at: string;
  spm: number;
}
const PACE_KEY = 'cc.pace.v1';
export const usePaceLog = () => useStored<PaceRecord[]>(PACE_KEY, () => []);

/** 나의 성장: 키울 공고, 적합도 기록, 이번 주 하나, 이번 주에 한 일 (lib/growth.ts). 이 기기에만 둔다 */
const GROWTH_KEY = 'cc.growth.v1';
export const useGrowthStored = <T,>(fallback: () => T) => useStored<T>(GROWTH_KEY, fallback);
export const readGrowthStored = <T,>(fallback: T) => read<T>(GROWTH_KEY, fallback);
export const writeGrowthStored = (value: unknown) => write(GROWTH_KEY, value);

/** 알림함 한 칸 */
export interface InboxItem {
  id: string;
  kind: 'job' | 'reminder' | 'info';
  at: string;
  title: string;
  body: string;
  /** 누르면 열 주소. 공고는 job으로 상세를 연다 */
  url?: string;
  job?: JobPosting & { reasons?: string[] };
  read?: boolean;
}

export const useInbox = () => useStored<InboxItem[]>(KEYS.inbox, () => []);
export const useSavedJobs = () => useStored<JobPosting[]>(KEYS.savedJobs, () => []);
export const readSavedJobs = () => read<JobPosting[]>(KEYS.savedJobs, []);
/** 공고 회사 이름 → 회사 정보에서 사용자가 고른 곳 ('none'은 맞는 곳이 없다고 고른 것). 이 기기에만 둔다 */
export const useCompanyPicks = () => useStored<Record<string, string>>('cc.companyPick.v1', () => ({}));
export const readCompanyPicks = () => read<Record<string, string>>('cc.companyPick.v1', {});
export function readInbox(): InboxItem[] {
  return read<InboxItem[]>(KEYS.inbox, []);
}
export function writeInbox(list: InboxItem[]) {
  write(KEYS.inbox, list.slice(0, 200));
}

export function readSettings(): Settings {
  return read<Settings>(KEYS.settings, { provider: 'demo', speakQuestions: true, handsFree: false });
}
export function writeSettings(s: Settings) {
  write(KEYS.settings, s);
}

/** 화면 밖에서 도는 일(목표 준비)이 읽고 고치는 값. 고치면 이 값을 보는 화면도 함께 바뀐다 */
export function readProfile(): Profile {
  return read<Profile | null>(KEYS.profile, null) ?? emptyProfile();
}
export function updateProfile(fn: (p: Profile) => Profile) {
  const prev = readProfile();
  const next = fn(prev);
  if (next !== prev) write(KEYS.profile, next);
}
export function readGoals(): Goal[] {
  return read<Goal[]>(KEYS.goals, []);
}
/** 답을 평가할 때 넘길 내 자료. 목표로 본 면접이면 그 회사에 쓴 자소서를 붙여야 자소서와 다르게 말한 곳을 짚는다 */
export function sessionDigest(profile: Profile, session: Pick<InterviewSession, 'goalId'>): string {
  const goal = session.goalId ? readGoals().find((g) => g.id === session.goalId) : undefined;
  return goal ? withCoverLetter(digestProfile(profile), goal) : digestProfile(profile);
}
export function updateGoals(fn: (list: Goal[]) => Goal[]) {
  write(KEYS.goals, fn(readGoals()));
}
/** 지운 목표와 그 목표의 과제. 되돌리기에 쓴다 */
export interface RemovedGoal {
  goal: Goal;
  index: number;
  quests: Quest[];
}

/** 목표를 지운다. 그 목표의 과제도 함께 지운다 (모의면접 기록은 약점 계산에 쓰여서 남긴다) */
export function removeGoal(id: string): RemovedGoal | null {
  const goals = readGoals();
  const index = goals.findIndex((g) => g.id === id);
  if (index < 0) return null;
  const quests = read<Quest[]>(KEYS.quests, []).filter((q) => q.goalId === id);
  updateGoals((list) => list.filter((g) => g.id !== id));
  if (quests.length) updateQuests((list) => list.filter((q) => q.goalId !== id));
  return { goal: goals[index], index, quests };
}

/** 지운 목표를 원래 자리에 되살린다 */
export function restoreGoal(r: RemovedGoal) {
  updateGoals((list) => (list.some((g) => g.id === r.goal.id) ? list : [...list.slice(0, r.index), r.goal, ...list.slice(r.index)]));
  if (r.quests.length) updateQuests((list) => [...list.filter((q) => !r.quests.some((x) => x.id === q.id)), ...r.quests]);
}

/** 목표를 보관하거나 다시 꺼낸다 */
export function setGoalArchived(id: string, archived: boolean) {
  updateGoals((list) => list.map((g) => (g.id === id ? { ...g, archivedAt: archived ? new Date().toISOString() : undefined } : g)));
}

// 경험 찾기에 다녀온 뒤 돌아갈 목표 (이 탭에서만)
const RETURN_KEY = 'cc.returnGoal';
export function setReturnGoal(goalId: string) {
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify({ goalId }));
  } catch {
    /* noop */
  }
}
export function readReturnGoal(): { goalId: string } | null {
  try {
    return JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null');
  } catch {
    return null;
  }
}
export function clearReturnGoal() {
  try {
    sessionStorage.removeItem(RETURN_KEY);
  } catch {
    /* noop */
  }
}

export function updateQuests(fn: (list: Quest[]) => Quest[]) {
  write(KEYS.quests, fn(read<Quest[]>(KEYS.quests, [])));
}

export function readWeakness(): WeaknessMap {
  return read<WeaknessMap>(KEYS.weakness, {});
}
export function writeWeakness(map: WeaknessMap) {
  write(KEYS.weakness, map);
}

export const readSessions = () => read<InterviewSession[]>(KEYS.sessions, []);

export function saveSession(session: InterviewSession): boolean {
  const list = read<InterviewSession[]>(KEYS.sessions, []);
  const idx = list.findIndex((s) => s.id === session.id);
  if (idx >= 0) list[idx] = session;
  else {
    // 시작만 하고 한 문항도 답하지 않은 면접은 새 면접을 시작할 때 정리한다
    for (let i = list.length - 1; i >= 0; i--) if (list[i].status === 'in-progress' && !list[i].answers.length) list.splice(i, 1);
    list.unshift(session);
  }
  return write(KEYS.sessions, list.slice(0, 50));
}

export function getSession(id: string): InterviewSession | undefined {
  return read<InterviewSession[]>(KEYS.sessions, []).find((s) => s.id === id);
}

export function exportAll(): string {
  return JSON.stringify(makeBackup(Object.fromEntries(Object.entries(KEYS).map(([k, key]) => [k, read(key, null)]))), null, 2);
}

/**
 * 백업 파일로 바꾼다. 파일을 먼저 모두 검사하고, 쓰다가 하나라도 실패하면 바꾼 항목을 모두 되돌린다.
 * 바뀐 항목 이름들을 돌려준다
 */
export function importAll(text: string): { labels: string[] } {
  const { entries } = parseBackup(text);
  const targets = entries.map(([name, value]) => [KEYS[name as keyof typeof KEYS], value] as const);
  const before = targets.map(([key]) => [key, kv.getItem(key)] as const);
  const done: string[] = [];
  for (const [key, value] of targets) {
    if (!write(key, value)) {
      for (const [k, raw] of before) {
        if (!done.includes(k)) continue;
        if (raw !== null) write(k, JSON.parse(raw));
        else {
          kv.removeItem(k);
          window.dispatchEvent(new CustomEvent('cc-store', { detail: k }));
        }
      }
      throw new Error('저장 공간이 부족해서 가져오지 못했어요. 지금 기록은 그대로예요.');
    }
    done.push(key);
  }
  return { labels: entries.map(([name]) => BACKUP_FIELDS[name].label) };
}

/** 이 기기에서 이 앱이 쓰는 값(cc.로 시작하는 키)을 모두 지운다. 동기화와 금고는 sync.ts의 deleteEverything이 함께 처리한다 */
export function clearLocalData() {
  if (kv.mode === 'idb') for (const k of kv.keys()) if (k.startsWith('cc.')) kv.removeItem(k);
  for (const store of [localStorage, sessionStorage]) {
    try {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k?.startsWith('cc.')) keys.push(k);
      }
      keys.forEach((k) => store.removeItem(k));
    } catch {
      /* noop */
    }
  }
  Object.values(KEYS).forEach((k) => window.dispatchEvent(new CustomEvent('cc-store', { detail: k })));
}

/** 이 저장소가 쓰는 키. 처음 열 때 localStorage에서 IndexedDB로 옮긴다 */
const RECORD_KEYS = new Set<string>([...Object.values(KEYS), PACE_KEY, GROWTH_KEY, MTIME_KEY, CLOCK_KEY]);

/** 앱을 그리기 전에 한 번 부른다 (main.tsx) */
export const openRecords = () => openStore((key) => RECORD_KEYS.has(key));

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
