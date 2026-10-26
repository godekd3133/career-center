import { computeGrowth, growthLevel, unlockedItems, validEquip, type Goal, type GrowthStats } from '@cc/core';
import { useAvatar, useGoals, useProfile, useQuests, useSessions, useWeakness } from './store.ts';

/** 여정 화면들이 함께 쓰는 데이터와 성장 계산 */
export function useJourney() {
  const [profile, setProfile] = useProfile();
  const [goals, setGoals] = useGoals();
  const [quests, setQuests] = useQuests();
  const [sessions] = useSessions();
  const [weakness] = useWeakness();
  const [avatar, setAvatar] = useAvatar();
  const cards = profile.experiences;
  const input = { sessions, cards, quests };
  const stats = computeGrowth(input);
  const yesterday = computeGrowth(input, new Date(Date.now() - 24 * 3600_000).toISOString());
  const level = growthLevel(stats);
  const wardrobeInput = { profile, quests, sessions, goals };
  const unlocked = unlockedItems(wardrobeInput);
  const equip = validEquip(avatar?.equip, wardrobeInput);
  return { profile, setProfile, goals, setGoals, quests, setQuests, sessions, weakness, avatar, setAvatar, cards, stats, yesterday, level, unlocked, equip };
}

export type StageKey = 'research' | 'compare' | 'prepare' | 'practice' | 'interview';

export const STAGES: { key: StageKey; title: string; hint: string }[] = [
  { key: 'research', title: '회사 알아보기', hint: '인재상과 공고 요건을 정리해요' },
  { key: 'compare', title: '나와 비교하기', hint: '내 경험으로 채운 곳과 빈 곳을 봐요' },
  { key: 'prepare', title: '준비하기', hint: '빈 곳을 채울 과제를 골라 하나씩 해요' },
  { key: 'practice', title: '면접 연습', hint: '이 회사 질문으로 소리 내어 연습해요' },
  { key: 'interview', title: '면접 보기', hint: '면접 날짜를 정하고 당일을 준비해요' },
];

export function currentStage(goal: Goal, args: { questsDone: number; questsActive: number; sessionsDone: number }): StageKey {
  if (!goal.research) return 'research';
  if (!goal.roadmap) return 'compare';
  if (args.questsDone + args.questsActive === 0) return 'prepare';
  if (args.sessionsDone === 0) return 'practice';
  return 'interview';
}

export function statDelta(now: GrowthStats, before: GrowthStats): Partial<Record<keyof GrowthStats, number>> {
  const out: Partial<Record<keyof GrowthStats, number>> = {};
  (Object.keys(now) as (keyof GrowthStats)[]).forEach((k) => {
    const d = now[k] - before[k];
    if (d !== 0) out[k] = d;
  });
  return out;
}
