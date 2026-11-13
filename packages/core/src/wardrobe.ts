import type { Goal, Quest } from './journey.ts';
import { localDay } from './date.ts';
import type { InterviewSession, Profile } from './types.ts';
import { deliveryCounts, fillersCount } from './speech.ts';
import { SHOP_ITEMS } from './shop.ts';

/**
 * 햄스터 꾸미기. 아이템은 실제 성장에서만 얻는다(접속이나 클릭만으로는 얻지 않는다).
 * 얻었는지는 기록에서 계산하고, 한 번 받은 아이템 id는 따로 남겨 둔다(ownedItems).
 * 그래서 "첫 연습보다 말버릇 절반"처럼 견주는 아이템도 다음 연습이 아쉬웠다고 사라지지 않는다.
 * 기록을 모두 지우면 받은 아이템도 처음으로 돌아간다.
 */

export type Slot = 'hat' | 'eyes' | 'neck' | 'hand' | 'pin' | 'bg';

export const SLOT_LABEL: Record<Slot, string> = {
  hat: '머리',
  eyes: '눈',
  neck: '목',
  hand: '손',
  pin: '배지',
  bg: '배경',
};

export interface WardrobeInput {
  profile: Profile;
  quests: Quest[];
  sessions: InterviewSession[];
  goals: Goal[];
}

export interface WardrobeItem {
  id: string;
  name: string;
  slot: Slot;
  /** 얻는 방법 (잠겨 있을 때 보여 준다) */
  how: string;
  /** 얻었을 때 축하 문구 */
  story: string;
  unlocked: (i: WardrobeInput) => boolean;
}

const doneOf = (i: WardrobeInput, kind: string) => i.quests.filter((q) => q.status === 'done' && q.submission?.kind === kind).length;
const finished = (i: WardrobeInput) => i.sessions.filter((s) => s.answers.length > 0);
const firstAttempts = (s: InterviewSession) => s.answers.filter((a, k, arr) => arr.findIndex((b) => b.questionId === a.questionId) === k);
/** 말로 답한 첫 답변. 글로 쓴 답변은 말버릇과 전달력을 재지 않는다 */
const spokenAttempts = (s: InterviewSession) => firstAttempts(s).filter((a) => !a.typed);
/** 말로 답한 답변이 있는 면접, 오래된 순 */
const spokenSessions = (i: WardrobeInput) => finished(i).filter((s) => spokenAttempts(s).length > 0).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

/** 첫 모의면접보다 최근 모의면접의 말버릇이 절반 이하로 줄었는지 */
function fillerHalved(i: WardrobeInput): boolean {
  const list = spokenSessions(i);
  if (list.length < 2) return false;
  const rate = (s: InterviewSession) => {
    const xs = spokenAttempts(s).filter(fillersCount);
    return xs.length ? xs.reduce((sum, a) => sum + a.metrics.fillerPerMin, 0) / xs.length : null;
  };
  // 말한 그대로 받아 적은 답변끼리만 비교한다 (브라우저 받아쓰기는 말버릇을 지워 비교할 수 없다)
  const measured = list.filter((s) => rate(s) !== null);
  if (measured.length < 2) return false;
  const first = rate(measured[0])!;
  const last = rate(measured[measured.length - 1])!;
  return first >= 2 && last <= first / 2;
}
/** 첫 모의면접보다 전달력이 15점 이상 올랐는지 */
function deliveryUp(i: WardrobeInput): boolean {
  const list = spokenSessions(i);
  if (list.length < 2) return false;
  const avg = (s: InterviewSession) => {
    const xs = spokenAttempts(s).filter(deliveryCounts);
    return xs.reduce((sum, a) => sum + a.metrics.deliveryScore, 0) / Math.max(1, xs.length);
  };
  const scored = list.filter((s) => spokenAttempts(s).some(deliveryCounts));
  if (scored.length < 2) return false;
  return avg(scored[scored.length - 1]) - avg(scored[0]) >= 15;
}

export const WARDROBE: WardrobeItem[] = [
  { id: 'coffee', name: '든든한 커피', slot: 'hand', how: '첫 경험 카드를 만들면 받아요', story: '첫 이야기를 꺼냈어요. 커피 한 잔 하며 하나 더 찾아봐요!', unlocked: (i) => i.profile.experiences.length >= 1 },
  { id: 'beret', name: '탐험가 베레모', slot: 'hat', how: '경험 카드를 3장 모으면 받아요', story: '꺼낼 이야기가 세 개나 생겼어요. 이제 어떤 질문도 덜 무서워요.', unlocked: (i) => i.profile.experiences.length >= 3 },
  { id: 'mic', name: '첫 무대 마이크', slot: 'hand', how: '말로 답하는 모의면접을 처음 끝까지 하면 받아요', story: '처음으로 끝까지 소리 내어 답했어요. 제일 어려운 첫걸음이었어요.', unlocked: (i) => spokenSessions(i).length >= 1 },
  { id: 'headset', name: '연습벌레 헤드셋', slot: 'hat', how: '모의면접을 다섯 번 하면 받아요', story: '다섯 번이나 연습했어요. 말이 점점 편해지고 있어요.', unlocked: (i) => finished(i).length >= 5 },
  { id: 'roundglasses', name: '또박또박 안경', slot: 'eyes', how: '"음, 어" 말버릇을 첫 연습의 절반으로 줄이면 받아요', story: '말버릇이 절반으로 줄었어요. 귀가 아주 편해졌어요.', unlocked: fillerHalved },
  { id: 'redtie', name: '자신감 넥타이', slot: 'neck', how: '전달력이 첫 연습보다 15점 오르면 받아요', story: '전달력이 눈에 띄게 올랐어요. 면접관도 느낄 거예요.', unlocked: deliveryUp },
  { id: 'certframe', name: '자격증 액자', slot: 'hand', how: '자격증 과제를 끝내고 제출하면 받아요', story: '자격증을 따냈어요. 액자에 걸어 둘 만해요!', unlocked: (i) => doneOf(i, 'cert') >= 1 },
  { id: 'laptop', name: '포트폴리오 노트북', slot: 'hand', how: '포트폴리오 과제를 끝내고 링크를 내면 받아요', story: '보여 줄 결과물이 생겼어요. 이제 말로만 설명하지 않아도 돼요.', unlocked: (i) => doneOf(i, 'portfolio') >= 1 },
  { id: 'scarf', name: '꾸준함 목도리', slot: 'neck', how: '준비 과제를 다섯 개 끝내면 받아요', story: '과제를 다섯 개나 끝냈어요. 꾸준함이 제일 큰 무기예요.', unlocked: (i) => i.quests.filter((q) => q.status === 'done' && q.submission).length >= 5 },
  { id: 'ribbon', name: '토론왕 리본', slot: 'neck', how: '토론 면접을 한 번 끝까지 하면 받아요', story: '여럿이 이야기하는 자리에서도 내 목소리를 냈어요.', unlocked: (i) => i.goals.some((g) => (g.debates ?? []).length > 0) },
  { id: 'badge', name: '면접 다녀온 배지', slot: 'pin', how: '실제 면접을 보고 복기하면 받아요', story: '진짜 면접을 보고 왔어요. 그것만으로도 대단해요.', unlocked: (i) => i.goals.some((g) => (g.debriefs ?? []).length > 0) },
  { id: 'flowercrown', name: '다시 일어선 꽃관', slot: 'hat', how: '아쉬웠던 면접 뒤에 다시 연습하면 받아요', story: '아쉬움을 딛고 다시 연습했어요. 이게 진짜 성장이에요.', unlocked: (i) => i.goals.some((g) => (g.debriefs ?? []).some((d) => d.outcome === 'fail' && finished(i).some((s) => localDay(s.createdAt) > d.date))) },
  { id: 'gradcap', name: '합격 학사모', slot: 'hat', how: '면접에 붙으면 받아요', story: '붙었어요! 여기까지 함께 와서 정말 기뻐요.', unlocked: (i) => i.goals.some((g) => (g.debriefs ?? []).some((d) => d.outcome === 'pass')) },
  { id: 'room', name: '내 공부방', slot: 'bg', how: '처음부터 있어요', story: '', unlocked: () => true },
  { id: 'park', name: '산책 공원', slot: 'bg', how: '목표 회사를 정하면 받아요', story: '목표가 생겼어요. 바람 쐬며 천천히 가 봐요.', unlocked: (i) => i.goals.length >= 1 },
  { id: 'cafe', name: '단골 카페', slot: 'bg', how: '모의면접을 세 번 하면 받아요', story: '연습이 습관이 되고 있어요. 단골 카페가 생겼어요.', unlocked: (i) => finished(i).length >= 3 },
  { id: 'office', name: '면접 대기실', slot: 'bg', how: '면접 날짜를 정하면 받아요', story: '면접 날짜가 잡혔어요. 대기실에서 미리 마음을 가다듬어요.', unlocked: (i) => i.goals.some((g) => !!g.interviewDate) },
  // 상점에서 해바라기씨로 사는 아이템 (shop.ts)
  ...SHOP_ITEMS,
];

export function unlockedItems(input: WardrobeInput): WardrobeItem[] {
  return WARDROBE.filter((w) => w.unlocked(input));
}

/** 기록이 하나라도 남아 있는지. 모두 지웠으면 받은 아이템과 햄스터 단계를 처음으로 돌린다 */
export function hasAnyRecord(i: WardrobeInput): boolean {
  return i.sessions.some((s) => s.answers.length > 0) || i.quests.length > 0 || i.goals.length > 0 || i.profile.experiences.length > 0;
}

/** 지금 기록으로 얻은 아이템에 예전에 받은 아이템을 더한다. 한 번 받은 아이템은 되돌리지 않는다 */
export function ownedItems(input: WardrobeInput, owned: string[] = []): WardrobeItem[] {
  if (!hasAnyRecord(input)) return unlockedItems(input);
  const have = new Set(owned);
  return WARDROBE.filter((w) => have.has(w.id) || w.unlocked(input));
}

export type Equip = Partial<Record<Slot, string>>;

/** 갖고 있지 않은 아이템을 입고 있으면 벗긴다 (기록을 모두 지운 경우) */
export function validEquip(equip: Equip | undefined, input: WardrobeInput, owned: string[] = []): Equip {
  const have = new Set(ownedItems(input, owned).map((w) => w.id));
  const out: Equip = {};
  for (const [slot, id] of Object.entries(equip ?? {})) if (id && have.has(id)) out[slot as Slot] = id;
  return out;
}
