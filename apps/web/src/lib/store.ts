import { useEffect, useState } from 'react';
import { emptyProfile, type Goal, type InterviewSession, type Profile, type ProviderId, type Quest, type WeaknessMap } from '@cc/core';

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
};

export interface Avatar {
  /** 캐릭터 모습 a~f */
  look: string;
}

export interface Settings {
  provider: ProviderId;
  speakQuestions: boolean;
  handsFree: boolean;
  /** 코치 말투: 응원형, 담백형, 직설형 */
  coachTone?: 'cheer' | 'plain' | 'direct';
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

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn('저장 실패', e);
  }
  window.dispatchEvent(new CustomEvent('cc-store', { detail: key }));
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
  else list.unshift(session);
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
