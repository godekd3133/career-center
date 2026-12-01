import { useCallback, useSyncExternalStore } from 'react';
import { BACKUP_FIELDS, digestProfile, emptyProfile, withCoverLetter, filled, makeBackup, mergeEntry, parseBackup, MERGE_RULES, pruneClocks, roleTitle, stampClocks, type Bundle, type Clocks, type MergeOptions, type Goal, type JobPosting, type InterviewSession, type Profile, type ProviderId, type Quest, type WeaknessMap } from '@cc/core';
import { toast } from './celebrate.ts';
import { kv, onExternalChange, onPersistFail, openStore } from './kv.ts';
import { serverIso } from './serverClock.ts';
import { pruneAnswerAudio } from './answerAudio.ts';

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
  // 화면이 칸(목표, 공백기, 게임)마다 두는 값. 동기화에서 칸마다 합친다 (core MERGE_RULES)
  tough: 'cc.tough.v1',
  gapAnswer: 'cc.gapAnswer.v1',
  gamesBest: 'cc.games.best.v1',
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
  /** 꼬리질문 깊이: 짧게(하나만), 보통, 깊게(한 단계 더). 없으면 보통 */
  followUpDepth?: 'short' | 'normal' | 'deep';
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
  toast('저장 공간이 부족해요', '방금 바꾼 내용은 저장하지 못했어요. 알림함에서 모두 지우기를 누르거나, 지난 면접 결과 화면 맨 아래에서 기록을 지우면 다시 저장돼요.');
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
  const at = opts.at ?? serverIso();
  const next = compact(key, value);
  const rule = MERGE_RULES[key];
  let prevRaw: string | null = null;
  let prevClockRaw: string | null = null;
  try {
    prevRaw = kv.getItem(key);
    prevClockRaw = kv.getItem(CLOCK_KEY);
    const allClocks = readJson<Record<string, Clocks>>(CLOCK_KEY, {});
    const clocks = opts.items ?? (rule ? stampClocks(rule, read<unknown>(key, null), next, allClocks[key] ?? {}, at) : null);
    const m = readJson<Record<string, string>>(MTIME_KEY, {});
    // 값, 항목별 시계, 바뀐 시각을 한 번에 저장한다 (하나만 저장되면 동기화가 엇갈린다)
    kv.setMany([
      [key, JSON.stringify(next)],
      ...(clocks ? [[CLOCK_KEY, JSON.stringify({ ...allClocks, [key]: pruneClocks(clocks) })] as [string, string]] : []),
      [MTIME_KEY, JSON.stringify({ ...m, [key]: at })],
    ]);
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

/**
 * 설정 중 기기마다 따로 두는 값: 쓸 AI. 휴대폰은 커리어센터 AI, 컴퓨터는 구독처럼 기기마다 쓸 수 있는 AI가 달라서 동기화하지 않는다.
 * 예전 기기가 보낸 설정에 들어 있어도 따르지 않는다
 */
const DEVICE_SETTINGS = ['provider', 'providerChosen'] as const;
const withoutDeviceSettings = (value: unknown): unknown => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const out = { ...(value as Record<string, unknown>) };
  for (const k of DEVICE_SETTINGS) delete out[k];
  return out;
};
/** 들어온 설정에 이 기기의 AI 선택을 다시 붙인다 */
const keepDeviceSettings = (value: unknown): unknown => {
  const base = withoutDeviceSettings(value);
  if (!base || typeof base !== 'object' || Array.isArray(base)) return base;
  const mine = readSettings();
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>), provider: mine.provider };
  if (mine.providerChosen !== undefined) out.providerChosen = mine.providerChosen;
  return out;
};

/** 동기화할 항목 전체와 바뀐 시각, 목록 항목별 시계 */
export function exportBundle(): Bundle {
  const m = readJson<Record<string, string>>(MTIME_KEY, {});
  const clocks = readJson<Record<string, Clocks>>(CLOCK_KEY, {});
  const out: Bundle = {};
  for (const key of Object.values(KEYS)) {
    const raw = read<unknown>(key, null);
    const value = key === KEYS.settings ? withoutDeviceSettings(raw) : raw;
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
    const device = key === KEYS.settings;
    const merged = mergeEntry(key, local[key], device ? { ...r, value: withoutDeviceSettings(r.value) } : r, opts);
    if (!merged) continue;
    const valueChanged = JSON.stringify(merged.value) !== JSON.stringify(local[key]?.value);
    if (write(key, device ? keepDeviceSettings(merged.value) : merged.value, { silent: true, at: merged.at, items: merged.items }) && valueChanged) changed++;
  }
  // 다른 기기에서 예전 모양의 목표가 올 수 있다
  if (changed) tidyGoals();
  // 다른 기기에서 지운 면접과 목표의 초안, 메모를 치운다
  if (changed) sweepOrphansSoon();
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
/** 검사 종류마다 남기는 기록 수. 한 목록을 나눠 쓰니 종류별로 자른다 (적성검사를 많이 해도 게임 기록이 밀려나지 않게) */
const TESTS_PER_KIND = 100;
/** 새 기록을 맨 앞에 넣고 종류별로 최근 것만 남긴다 */
export function addTest(list: TestRecord[], record: TestRecord): TestRecord[] {
  const seen: Partial<Record<TestRecord['kind'], number>> = {};
  return [record, ...list].filter((t) => (seen[t.kind] = (seen[t.kind] ?? 0) + 1) <= TESTS_PER_KIND);
}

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
  // 그 목표의 초안은 되돌리기를 누를 시간이 지난 뒤에 치운다
  sweepOrphansSoon();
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

/**
 * 남기는 면접 기록 수. 예전에는 50개였는데, 매일 3분 면접을 하면 두 달이 안 돼 연속 기록과 해바라기씨가 줄어서 늘렸다.
 * 기록은 IndexedDB에 있어서 공간은 넉넉하고, 단어별 시간(segments)은 compact가 빼고 저장한다
 */
const SESSION_CAP = 150;
/** 기록 수를 넘겨 정리한 면접의 요약. 지금은 몇 개를 정리했는지 알리는 데만 쓴다. 이 기기에만 둔다 */
const DROPPED_KEY = 'cc.sessionsDropped.v1';
interface DroppedSummary {
  count: number;
  /** 정리한 면접에서 답한 질문 수 (면접마다 10개까지) */
  answers: number;
  oldestAt?: string;
  noticed?: boolean;
}

function noteDropped(dropped: InterviewSession[]) {
  const finished = dropped.filter((s) => s.answers.length > 0);
  if (!finished.length) return;
  const prev = read<DroppedSummary>(DROPPED_KEY, { count: 0, answers: 0 });
  const next: DroppedSummary = {
    ...prev,
    count: prev.count + finished.length,
    answers: prev.answers + finished.reduce((n, s) => n + Math.min(10, new Set(s.answers.map((a) => a.questionId)).size), 0),
    oldestAt: [prev.oldestAt, ...finished.map((s) => s.createdAt)].filter((x): x is string => !!x).sort()[0],
  };
  if (!prev.noticed) {
    next.noticed = true;
    toast('오래된 면접 기록을 정리했어요', `면접 기록은 최근 ${SESSION_CAP}개까지 남겨요. 약점 지도와 햄스터 단계는 그대로예요.`, { ms: 8000 });
  }
  try {
    kv.setItem(DROPPED_KEY, JSON.stringify(next));
  } catch {
    /* 요약을 못 남겨도 기록 저장은 그대로 */
  }
}

export function saveSession(session: InterviewSession): boolean {
  const list = read<InterviewSession[]>(KEYS.sessions, []);
  const idx = list.findIndex((s) => s.id === session.id);
  if (idx >= 0) list[idx] = session;
  else {
    // 시작만 하고 한 문항도 답하지 않은 면접은 새 면접을 시작할 때 정리한다
    for (let i = list.length - 1; i >= 0; i--) if (list[i].status === 'in-progress' && !list[i].answers.length) list.splice(i, 1);
    list.unshift(session);
  }
  const ok = write(KEYS.sessions, list.slice(0, SESSION_CAP));
  if (ok && list.length > SESSION_CAP) {
    noteDropped(list.slice(SESSION_CAP));
    sweepOrphansSoon();
  }
  return ok;
}

/** 지운 면접 기록. 되돌리기에 쓴다 */
export interface RemovedSession {
  session: InterviewSession;
  index: number;
}

/** 면접 기록 하나를 지운다. 약점 지도는 이미 쌓인 그대로 둔다. 화면 그림과 발표 메모는 되돌리기 시간이 지난 뒤 치운다 */
export function removeSession(id: string): RemovedSession | null {
  const list = readSessions();
  const index = list.findIndex((s) => s.id === id);
  if (index < 0) return null;
  if (!write(KEYS.sessions, list.filter((s) => s.id !== id))) return null;
  sweepOrphansSoon();
  return { session: list[index], index };
}

/** 지운 면접 기록을 원래 자리에 되살린다 */
export function restoreSession(r: RemovedSession) {
  const list = readSessions();
  if (list.some((s) => s.id === r.session.id)) return;
  write(KEYS.sessions, [...list.slice(0, r.index), r.session, ...list.slice(r.index)]);
}

/**
 * 곤란한 질문, 공백기 답, 게임 최고 점수의 한 칸을 고친다. write를 거쳐야 칸별 시계가 찍혀 다른 기기와 합쳐진다.
 * value가 undefined면 그 칸을 지운다
 */
export function writeSlot(name: 'tough' | 'gapAnswer' | 'gamesBest', slot: string, value: unknown): boolean {
  const all = read<Record<string, unknown>>(KEYS[name], {});
  const next = { ...(all && typeof all === 'object' && !Array.isArray(all) ? all : {}) };
  if (value === undefined) delete next[slot];
  else next[slot] = value;
  return write(KEYS[name], next);
}

export function getSession(id: string): InterviewSession | undefined {
  return read<InterviewSession[]>(KEYS.sessions, []).find((s) => s.id === id);
}

/**
 * 화면들이 kv에 직접 두는 내 글 (예전에는 localStorage에 있었다). 처음 열 때 기록과 함께 IndexedDB로 옮기고, 모두 지우기에도 들어간다
 */
const LOCAL_KEYS = new Set(['cc.peer.v1', 'cc.recallSeen.v1', 'cc.numbers.v1', 'cc.resumeBuilder.v1', 'cc.structureAsk.v1', 'cc.companyReport.v1']);
const LOCAL_PREFIXES = ['cc.draft.', 'cc.ptNotes.', 'cc.formdraft.', 'cc.screens.'];
const isLocalKey = (key: string) => LOCAL_KEYS.has(key) || LOCAL_PREFIXES.some((p) => key.startsWith(p));
/**
 * 그중 백업 파일에도 넣는 것. 빼는 것: 이 기기 이용권에 묶인 다른 지원자와 나누기, 회사에서 확인할 숫자(이 기기에만 둔다),
 * 다시 받을 수 있는 회사 보고서와 화면 그림, 개발 모드 숫자
 */
const BACKUP_LOCAL_KEYS = new Set(['cc.resumeBuilder.v1', 'cc.structureAsk.v1']);
/** 예전 백업 파일은 이 값들을 local 칸에 담았다. 이제는 기록 항목(KEYS)이라 가져올 때 기록으로 쓴다 */
const OLD_LOCAL_RECORDS = new Set<string>([KEYS.tough, KEYS.gapAnswer, KEYS.gamesBest]);
const BACKUP_LOCAL_PREFIXES = ['cc.draft.', 'cc.ptNotes.', 'cc.formdraft.'];
const isBackupLocalKey = (key: string) => BACKUP_LOCAL_KEYS.has(key) || BACKUP_LOCAL_PREFIXES.some((p) => key.startsWith(p));
/** 백업 파일에서 이 글들을 담는 칸. 기록 항목(BACKUP_FIELDS)과 이름이 겹치지 않게 */
const BACKUP_LOCAL_FIELD = 'local';

export function exportAll(): string {
  const data: Record<string, unknown> = Object.fromEntries(Object.entries(KEYS).map(([k, key]) => [k, read(key, null)]));
  const local: Record<string, string> = {};
  for (const key of kv.keys()) {
    if (!isBackupLocalKey(key)) continue;
    const raw = kv.getItem(key);
    if (raw !== null) local[key] = raw;
  }
  if (Object.keys(local).length) data[BACKUP_LOCAL_FIELD] = local;
  return JSON.stringify(makeBackup(data), null, 2);
}

/** 백업 파일의 local 칸 (곤란한 질문과 공백기 답, 초안). 없거나 모양이 틀리면 빈 목록 */
function backupLocalEntries(text: string): [string, string][] {
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    const data = (raw && typeof raw === 'object' && 'data' in raw ? raw.data : raw) as Record<string, unknown> | null;
    const local = data?.[BACKUP_LOCAL_FIELD];
    if (!local || typeof local !== 'object' || Array.isArray(local)) return [];
    return Object.entries(local as Record<string, unknown>).filter((e): e is [string, string] => (isBackupLocalKey(e[0]) || OLD_LOCAL_RECORDS.has(e[0])) && typeof e[1] === 'string');
  } catch {
    return [];
  }
}

/**
 * 백업 파일로 바꾼다. 파일을 먼저 모두 검사하고, 기록과 초안을 한 번에 저장한다.
 * 디스크에 다 저장된 뒤에야 끝나고, 하나라도 저장하지 못하면 아무것도 바꾸지 않는다. 바뀐 항목 이름들을 돌려준다
 */
export async function importAll(text: string): Promise<{ labels: string[] }> {
  const { entries } = parseBackup(text);
  const at = serverIso();
  const allClocks = readJson<Record<string, Clocks>>(CLOCK_KEY, {});
  const mtimes = readJson<Record<string, string>>(MTIME_KEY, {});
  const out: [string, string | null][] = [];
  const touched: string[] = [];
  const labels: string[] = [];
  const put = (key: string, value: unknown) => {
    // 쓸 AI는 이 기기 것을 그대로 둔다 (다른 기기에서 받은 백업일 수 있다)
    const next = compact(key, key === KEYS.settings ? keepDeviceSettings(value) : value);
    const rule = MERGE_RULES[key];
    const clocks = rule ? stampClocks(rule, read<unknown>(key, null), next, allClocks[key] ?? {}, at) : null;
    if (clocks) allClocks[key] = pruneClocks(clocks);
    mtimes[key] = at;
    out.push([key, JSON.stringify(next)]);
    touched.push(key);
  };
  for (const [name, value] of entries) {
    put(KEYS[name as keyof typeof KEYS], value);
    labels.push(BACKUP_FIELDS[name].label);
  }
  const local: [string, string][] = [];
  for (const [key, raw] of backupLocalEntries(text)) {
    if (!OLD_LOCAL_RECORDS.has(key)) {
      local.push([key, raw]);
      continue;
    }
    // 예전 파일의 곤란한 질문, 공백기 답, 게임 점수. 새 칸(entries)에 이미 있으면 그쪽을 따른다
    if (touched.includes(key)) continue;
    try {
      const name = Object.entries(KEYS).find(([, k]) => k === key)![0];
      put(key, JSON.parse(raw));
      labels.push(BACKUP_FIELDS[name].label);
    } catch {
      /* 망가진 옛 값은 건너뛴다 */
    }
  }
  if (local.length) {
    out.push(...local);
    labels.push('연습한 답과 쓰던 초안');
  }
  out.push([CLOCK_KEY, JSON.stringify(allClocks)], [MTIME_KEY, JSON.stringify(mtimes)]);
  const before = out.map(([k]) => [k, kv.getItem(k)] as [string, string | null]);
  try {
    await kv.setManyNow(out);
  } catch (e) {
    console.warn('백업 가져오기 실패', e);
    // IndexedDB는 kv가 이미 되돌렸다. localStorage는 앞에서 쓴 키가 남았을 수 있어 하나씩 되돌린다
    if (kv.mode === 'local') {
      for (const [k, raw] of before) {
        try {
          if (raw === null) kv.removeItem(k);
          else kv.setItem(k, raw);
        } catch {
          /* noop */
        }
      }
    }
    touched.forEach((k) => window.dispatchEvent(new CustomEvent('cc-store', { detail: k })));
    throw new Error('저장 공간이 부족해서 가져오지 못했어요. 지금 기록은 그대로예요.');
  }
  for (const k of touched) {
    window.dispatchEvent(new CustomEvent('cc-store', { detail: k }));
    window.dispatchEvent(new CustomEvent('cc-changed', { detail: k }));
  }
  sweepOrphansSoon();
  return { labels };
}

/**
 * 지운 면접과 목표에 딸린 글을 치운다: 발표 메모(cc.ptNotes.<면접>), 화면 그림(cc.screens.<면접>),
 * 복기와 돌아보기 초안(cc.draft.<종류>.<목표>…), 지원서 고쳐 쓰기 초안(cc.formdraft.<목표>).
 * 앱을 열 때와, 지운 뒤 되돌리기 시간이 지나면 부른다
 */
export function sweepOrphans() {
  const sessions = new Set(readSessions().map((s) => s.id));
  const goals = new Set(readGoals().map((g) => g.id));
  // 지운 면접 기록의 다시 듣기 녹음 (다른 저장소라 따로)
  void pruneAnswerAudio(sessions);
  const gone: [string, null][] = [];
  for (const key of kv.keys()) {
    const parts = key.split('.');
    const sessionId = key.startsWith('cc.ptNotes.') || (key.startsWith('cc.screens.') && key !== 'cc.screens.index') ? key.slice(key.indexOf('.', 3) + 1) : null;
    const goalId = key.startsWith('cc.draft.') ? parts[3] : key.startsWith('cc.formdraft.') ? parts[2] : null;
    if ((sessionId && !sessions.has(sessionId)) || (goalId && !goals.has(goalId))) gone.push([key, null]);
  }
  if (!gone.length) return;
  try {
    kv.setMany(gone);
  } catch {
    /* 다음에 다시 치운다 */
  }
}

let sweepTimer = 0;
/** 되돌리기 알림(6초)이 사라진 뒤에 치운다 */
function sweepOrphansSoon() {
  window.clearTimeout(sweepTimer);
  sweepTimer = window.setTimeout(sweepOrphans, 15_000);
}

/** 이 기기에서 이 앱이 쓰는 값(cc.로 시작하는 키)을 모두 지운다. 동기화와 금고는 sync.ts의 deleteEverything이 함께 처리한다 */
export function clearLocalData() {
  if (kv.mode === 'idb') kv.setMany(kv.keys().filter((k) => k.startsWith('cc.')).map((k) => [k, null]));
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

/** 이 저장소가 쓰는 키. 처음 열 때 localStorage에서 IndexedDB로 옮긴다 (화면들이 직접 두는 글은 위의 LOCAL_KEYS) */
const RECORD_KEYS = new Set<string>([...Object.values(KEYS), PACE_KEY, GROWTH_KEY, MTIME_KEY, CLOCK_KEY]);

/** 앱을 그리기 전에 한 번 부른다 (main.tsx) */
export const openRecords = () =>
  openStore((key) => RECORD_KEYS.has(key) || isLocalKey(key)).then((r) => {
    // 기록을 열지 못해 비어 보이면 치우지 않는다 (남은 초안까지 지우지 않게)
    if (!r.unavailable) sweepOrphans();
    return r;
  });

/** 겹치지 않는 id. crypto.randomUUID가 없는 곳(오래된 브라우저, https가 아닌 주소)에서는 getRandomValues로 만든다 */
export const uid = (): string => {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  if (typeof c?.getRandomValues === 'function') return Array.from(c.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
};
