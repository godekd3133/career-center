import { useEffect, useState } from 'react';
import { emptyProfile, filled, roleTitle, type Goal, type JobPosting, type InterviewSession, type Profile, type ProviderId, type Quest, type WeaknessMap } from '@cc/core';

/**
 * 기본 저장소는 이 기기의 브라우저(localStorage). 음성 녹음은 저장하지 않는다.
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
  /** 사용자가 AI 연결을 직접 골랐는지. 안 골랐으면 앱이 쓸 수 있는 AI를 대신 고른다 */
  providerChosen?: boolean;
  /** 나와 맞는 새 공고 알림 (기본 켜짐) */
  jobAlerts?: boolean;
}

export interface TestRecord {
  id: string;
  kind: 'personality' | 'aptitude';
  createdAt: string;
  score: number;
  detail: unknown;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const MTIME_KEY = 'cc.mtime.v1';

/** 항목마다 마지막으로 바뀐 시각 (기기 간 동기화에서 더 최근 쪽을 고를 때 쓴다) */
function touch(key: string, at = new Date().toISOString()) {
  try {
    const m = JSON.parse(localStorage.getItem(MTIME_KEY) || '{}') as Record<string, string>;
    m[key] = at;
    localStorage.setItem(MTIME_KEY, JSON.stringify(m));
  } catch {
    /* noop */
  }
}

function write(key: string, value: unknown, opts: { silent?: boolean; at?: string } = {}) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn('저장 실패', e);
  }
  touch(key, opts.at);
  window.dispatchEvent(new CustomEvent('cc-store', { detail: key }));
  if (!opts.silent) window.dispatchEvent(new CustomEvent('cc-changed', { detail: key }));
}

/** 동기화할 항목 전체와 바뀐 시각 */
export function exportBundle(): Record<string, { value: unknown; at: string }> {
  const m = (() => {
    try {
      return JSON.parse(localStorage.getItem(MTIME_KEY) || '{}') as Record<string, string>;
    } catch {
      return {};
    }
  })();
  const out: Record<string, { value: unknown; at: string }> = {};
  for (const key of Object.values(KEYS)) {
    const value = read<unknown>(key, null);
    if (value !== null) out[key] = { value, at: m[key] ?? new Date(0).toISOString() };
  }
  return out;
}

/** 다른 기기의 묶음과 합친다: 항목마다 더 최근에 바뀐 쪽을 남긴다. 바뀐 항목 수를 돌려준다 */
export function mergeBundle(remote: Record<string, { value: unknown; at: string }>): number {
  const local = exportBundle();
  let changed = 0;
  for (const [key, r] of Object.entries(remote)) {
    if (!Object.values(KEYS).includes(key)) continue;
    const l = local[key];
    if (!l || r.at > l.at) {
      write(key, r.value, { silent: true, at: r.at });
      changed++;
    }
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
      return (JSON.parse(localStorage.getItem(MTIME_KEY) || '{}') as Record<string, string>)[KEYS.goals];
    } catch {
      return undefined;
    }
  })();
  write(KEYS.goals, next, { silent: true, at: at ?? new Date(0).toISOString() });
}

function useStored<T>(key: string, fallback: () => T): [T, (v: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => read(key, fallback()));
  useEffect(() => {
    const onChange = (e: Event) => {
      if ((e as CustomEvent).detail === key) setValue(read(key, fallback()));
    };
    window.addEventListener('cc-store', onChange);
    return () => window.removeEventListener('cc-store', onChange);
  }, [key]);
  const set = (v: T | ((prev: T) => T)) => {
    const next = typeof v === 'function' ? (v as (p: T) => T)(read(key, fallback())) : v;
    write(key, next);
    setValue(next);
  };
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

export function readWeakness(): WeaknessMap {
  return read<WeaknessMap>(KEYS.weakness, {});
}
export function writeWeakness(map: WeaknessMap) {
  write(KEYS.weakness, map);
}

export function saveSession(session: InterviewSession) {
  const list = read<InterviewSession[]>(KEYS.sessions, []);
  const idx = list.findIndex((s) => s.id === session.id);
  if (idx >= 0) list[idx] = session;
  else {
    // 시작만 하고 한 문항도 답하지 않은 면접은 새 면접을 시작할 때 정리한다
    for (let i = list.length - 1; i >= 0; i--) if (list[i].status === 'in-progress' && !list[i].answers.length) list.splice(i, 1);
    list.unshift(session);
  }
  write(KEYS.sessions, list.slice(0, 50));
}

export function getSession(id: string): InterviewSession | undefined {
  return read<InterviewSession[]>(KEYS.sessions, []).find((s) => s.id === id);
}

export function exportAll(): string {
  return JSON.stringify(
    Object.fromEntries(Object.entries(KEYS).map(([k, key]) => [k, read(key, null)])),
    null,
    2,
  );
}

export function deleteAll() {
  Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
  Object.values(KEYS).forEach((k) => window.dispatchEvent(new CustomEvent('cc-store', { detail: k })));
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
