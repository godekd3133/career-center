import { useEffect, useMemo } from 'react';
import { canBuy, computeGrowth, detachDrills, growthLevel, hasAnyRecord, isWaitingDoc, localDay, ownedItems, seedBalance, SHOP_ITEMS, validEquip, type BuyCheck, type Goal, type GrowthStats } from '@cc/core';
import { useAvatar, useGoals, useProfile, useQuests, useSessions, useWeakness } from './store.ts';

/** 여정 화면들이 함께 쓰는 데이터와 성장 계산 */
export function useJourney() {
  const [profile, setProfile] = useProfile();
  const [goals, setGoals] = useGoals();
  const [quests, setQuests] = useQuests();
  const [stored] = useSessions();
  // 예전에 목표가 붙은 채 저장된 연습 탭 기록은 목표에서 떼어 보여 준다 (목표 단계와 지원 기록에 섞이지 않게)
  const sessions = useMemo(() => detachDrills(stored), [stored]);
  const [weakness] = useWeakness();
  const [avatar, setAvatar] = useAvatar();
  const cards = profile.experiences;
  // 저장 값이 그대로면 같은 객체라서, 바뀐 때만 다시 계산한다
  const { stats, yesterday } = useMemo(() => {
    // 면접을 보고 온 것도 해낸 일로 친다 (면접 날짜가 지난 목표)
    const input = { sessions, cards, quests, goals };
    return { stats: computeGrowth(input), yesterday: computeGrowth(input, new Date(Date.now() - 24 * 3600_000).toISOString()) };
  }, [sessions, cards, quests, goals]);
  // 한 번 받은 아이템과 가장 높았던 단계는 남겨 둔다. 기록을 모두 지웠으면 처음으로
  const hasRecord = useMemo(() => hasAnyRecord({ profile, quests, sessions, goals }), [profile, quests, sessions, goals]);
  const owned = hasRecord ? avatar?.owned ?? [] : [];
  const peak = hasRecord ? avatar?.peakStage ?? 0 : 0;
  const level = useMemo(() => growthLevel(stats, peak), [stats, peak]);
  const { unlocked, equip, seeds } = useMemo(() => {
    const wardrobeInput = { profile, quests, sessions, goals };
    return { unlocked: ownedItems(wardrobeInput, owned), equip: validEquip(avatar?.equip, wardrobeInput, owned), seeds: hasRecord ? seedBalance(wardrobeInput, owned) : 0 };
  }, [profile, quests, sessions, goals, avatar, hasRecord]);
  /** 상점에서 해바라기씨로 사고 바로 입는다. 산 아이템은 선물 상자로 다시 띄우지 않는다 */
  const buy = (id: string): BuyCheck => {
    const check = canBuy(id, { profile, quests, sessions, goals }, owned);
    if (!check.ok) return check;
    const slot = SHOP_ITEMS.find((s) => s.id === id)!.slot;
    setAvatar((prev) => {
      const base = prev ?? { look: 'a' };
      return { ...base, owned: [...new Set([...(base.owned ?? []), id])], seen: [...new Set([...(base.seen ?? ['room']), id])], equip: { ...equip, [slot]: id } };
    });
    return check;
  };
  useEffect(() => {
    if (!avatar) return;
    // 기록을 모두 지웠으면 처음으로 돌린다. 기록이 없을 때는 새로 받은 것으로 치지 않는다
    if (!hasRecord) {
      if ((avatar.owned?.length ?? 0) > 0 || (avatar.peakStage ?? 0) > 0) setAvatar((prev) => (prev ? { ...prev, owned: [], peakStage: 0 } : prev));
      return;
    }
    const ids = unlocked.map((w) => w.id);
    if (!ids.some((id) => !owned.includes(id)) && level.stage <= peak) return;
    setAvatar((prev) => (prev ? { ...prev, owned: [...new Set([...(prev.owned ?? []), ...ids])], peakStage: Math.max(prev.peakStage ?? 0, level.stage) } : prev));
  }, [avatar, unlocked, level.stage, hasRecord]);
  return { profile, setProfile, goals, setGoals, quests, setQuests, sessions, weakness, avatar, setAvatar, cards, stats, yesterday, level, unlocked, equip, seeds, buy };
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
  // 모의면접을 했으면 과제를 담지 않았어도 면접 보기로 (준비하기에 갇히지 않게)
  if (args.sessionsDone > 0) return 'interview';
  if (args.questsDone + args.questsActive === 0) return 'prepare';
  return 'practice';
}

export type StageProgress = 'done' | 'doing' | 'todo';

/**
 * 단계마다 끝났는지, 하는 중인지. 결과만 있고 할 일이 남았으면 하는 중으로 본다
 * (비교는 했지만 채울 곳이 남음, 과제를 담았지만 아직 안 끝냄).
 */
export function stageProgress(goal: Goal, args: { questsDone: number; questsActive: number; sessionsDone: number }): Record<StageKey, StageProgress> {
  const gaps = goal.roadmap?.gaps ?? [];
  // 기기 날짜로 (toISOString은 UTC라 한국 새벽에 하루 어긋난다)
  const today = localDay();
  const debriefs = goal.debriefs ?? [];
  // 다음 면접 날짜가 잡혀 있으면 그 면접을 보고 복기했는지로 판단한다(지난 차수 복기만으로는 끝이 아니다)
  const interviewed = goal.interviewDate ? goal.interviewDate < today || debriefs.some((d) => d.date >= goal.interviewDate) : debriefs.length > 0;
  return {
    research: goal.research ? 'done' : 'todo',
    compare: !goal.roadmap ? 'todo' : gaps.every((g) => g.coverage === 'covered') ? 'done' : 'doing',
    prepare: args.questsActive > 0 ? 'doing' : args.questsDone > 0 ? 'done' : 'todo',
    practice: args.sessionsDone > 0 ? 'done' : 'todo',
    interview: interviewed ? 'done' : goal.interviewDate ? 'doing' : 'todo',
  };
}

/** 목표 카드에 붙이는 한 줄 상태 */
export function goalStatusLine(goal: Goal, args: { questsDone: number; questsActive: number; sessionsDone: number }): string {
  // 서류를 냈으면 따로 바꾸지 않아도 결과 기다리는 중으로 보인다
  if (isWaitingDoc(goal)) return '결과 기다리는 중';
  if (!goal.research) return '여정 시작 전';
  const total = args.questsDone + args.questsActive;
  if (total) return `준비 과제 ${args.questsDone}/${total}`;
  const now = STAGES.find((s) => s.key === currentStage(goal, args))!;
  return `${now.title} 차례예요`;
}

export function statDelta(now: GrowthStats, before: GrowthStats): Partial<Record<keyof GrowthStats, number>> {
  const out: Partial<Record<keyof GrowthStats, number>> = {};
  (Object.keys(now) as (keyof GrowthStats)[]).forEach((k) => {
    const d = now[k] - before[k];
    if (d !== 0) out[k] = d;
  });
  return out;
}
