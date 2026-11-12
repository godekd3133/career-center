import type { Slot, WardrobeInput, WardrobeItem } from './wardrobe.ts';

/**
 * 햄스터 상점. 돈으로 사지 않고 연습하며 모은 해바라기씨로 꾸미기 아이템을 산다.
 * 씨앗도 아이템처럼 실제 준비 기록에서 계산한다(접속이나 클릭만으로는 생기지 않는다).
 * 산 아이템은 받은 아이템 목록(owned)에 남기고, 쓴 씨앗은 산 아이템 값의 합으로 센다.
 * 기록을 모두 지우면 씨앗과 산 아이템도 처음으로 돌아간다.
 */

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export const SEASON_LABEL: Record<Season, string> = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };

/** 3~5월 봄, 6~8월 여름, 9~11월 가을, 12~2월 겨울 (기기 날짜로 센다) */
export function seasonOf(now: Date = new Date()): Season {
  const m = now.getMonth() + 1;
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

/** 이번 시즌이 끝나기까지 남은 날 (마지막 날이면 1) */
export function seasonDaysLeft(now: Date = new Date()): number {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  // 다음 시즌이 시작하는 달 (1월부터 센 달 번호, 12월은 다음 해 3월)
  const nextStart = m <= 2 ? new Date(y, 2, 1) : m >= 12 ? new Date(y + 1, 2, 1) : new Date(y, Math.floor((m - 3) / 3) * 3 + 5, 1);
  const today = new Date(y, now.getMonth(), now.getDate());
  return Math.round((nextStart.getTime() - today.getTime()) / 86_400_000);
}

export interface ShopItem extends WardrobeItem {
  price: number;
  /** 시즌 한정이면 그 시즌에만 살 수 있다. 산 아이템은 시즌이 지나도 남는다 */
  season?: Season;
}

const shop = (id: string, name: string, slot: Slot, price: number, story: string, season?: Season): ShopItem => ({
  id,
  name,
  slot,
  price,
  season,
  story,
  how: season ? `${SEASON_LABEL[season]}에 상점에서 살 수 있어요` : `상점에서 해바라기씨 ${price}개로 살 수 있어요`,
  unlocked: () => false,
});

export const SHOP_ITEMS: ShopItem[] = [
  shop('heartpin', '하트 배지', 'pin', 60, '마음에 쏙 드는 배지를 달았어요.'),
  shop('book', '든든한 책', 'hand', 80, '읽을거리를 챙겼어요. 쉬는 틈에 한 장씩 넘겨요.'),
  shop('bowtie', '물방울 나비넥타이', 'neck', 90, '단정하고 귀여운 나비넥타이예요.'),
  shop('balloon', '보라 풍선', 'hand', 100, '풍선처럼 마음이 둥실 떠올라요.'),
  shop('sunglasses', '동글 선글라스', 'eyes', 120, '오늘은 조금 멋 부려 봐요.'),
  shop('bunnyband', '토끼 머리띠', 'hat', 150, '귀가 두 쌍이 됐어요. 더 잘 들을 수 있겠어요.'),
  shop('crown', '작은 왕관', 'hat', 300, '꾸준히 모은 씨앗으로 왕관을 썼어요. 오늘의 주인공이에요.'),

  shop('cherrypin', '벚꽃 머리핀', 'hat', 120, '봄바람이 살랑 불어요.', 'spring'),
  shop('tulip', '노란 튤립', 'hand', 90, '노란 튤립 한 송이를 들었어요.', 'spring'),
  shop('cherry', '벚꽃길', 'bg', 260, '꽃잎이 흩날리는 길을 걸어요.', 'spring'),

  shop('strawhat', '밀짚모자', 'hat', 140, '햇볕이 쨍한 날엔 밀짚모자예요.', 'summer'),
  shop('watermelon', '수박 한 조각', 'hand', 80, '시원한 수박으로 더위를 식혀요.', 'summer'),
  shop('icecream', '딸기 아이스크림', 'hand', 90, '녹기 전에 한 입 먹어요.', 'summer'),
  shop('beach', '여름 바닷가', 'bg', 260, '파도 소리를 들으며 쉬어 가요.', 'summer'),

  shop('pumpkinhat', '호박 털모자', 'hat', 150, '동글동글 호박 모자를 썼어요.', 'autumn'),
  shop('maple', '단풍잎', 'hand', 70, '빨갛게 물든 단풍잎을 주웠어요.', 'autumn'),
  shop('acornpin', '도토리 배지', 'pin', 80, '햄스터는 역시 도토리예요.', 'autumn'),
  shop('checkscarf', '체크 목도리', 'neck', 130, '선선한 바람엔 체크 목도리예요.', 'autumn'),
  shop('autumn', '단풍 숲길', 'bg', 260, '낙엽이 바스락거리는 숲길이에요.', 'autumn'),

  shop('santahat', '산타 모자', 'hat', 160, '올해도 열심히 했으니 선물을 받을 차례예요.', 'winter'),
  shop('earmuffs', '폭신 귀마개', 'hat', 130, '귀가 따뜻해졌어요.', 'winter'),
  shop('snowglobe', '스노볼', 'hand', 120, '흔들면 눈이 내려요.', 'winter'),
  shop('snowpin', '눈송이 배지', 'pin', 70, '반짝이는 눈송이를 달았어요.', 'winter'),
  shop('snow', '눈 오는 마을', 'bg', 260, '창문마다 불이 켜진 겨울 마을이에요.', 'winter'),
];

export const SHOP_PRICE: Record<string, number> = Object.fromEntries(SHOP_ITEMS.map((s) => [s.id, s.price]));

/** 해바라기씨를 얼마나 주는지. 실제로 해낸 일마다 준다 */
export const SEED_RULES = {
  card: 10,
  goal: 10,
  interview: 20,
  answer: 5,
  quest: 25,
  debate: 30,
  debrief: 50,
} as const;

/** 지금까지 모은 해바라기씨 (기록에서 계산) */
export function seedsEarned(i: WardrobeInput): number {
  const finished = i.sessions.filter((s) => s.answers.length > 0);
  // 같은 질문을 다시 답한 것은 한 번만 센다. 면접 한 번에 열 개까지
  const answers = finished.reduce((n, s) => n + Math.min(10, new Set(s.answers.map((a) => a.questionId)).size), 0);
  return (
    i.profile.experiences.length * SEED_RULES.card +
    i.goals.length * SEED_RULES.goal +
    finished.length * SEED_RULES.interview +
    answers * SEED_RULES.answer +
    i.quests.filter((q) => q.status === 'done' && q.submission).length * SEED_RULES.quest +
    i.goals.reduce((n, g) => n + (g.debates ?? []).length, 0) * SEED_RULES.debate +
    i.goals.reduce((n, g) => n + (g.debriefs ?? []).length, 0) * SEED_RULES.debrief
  );
}

/** 산 아이템에 쓴 해바라기씨 */
export function seedsSpent(owned: string[] = []): number {
  return [...new Set(owned)].reduce((n, id) => n + (SHOP_PRICE[id] ?? 0), 0);
}

export function seedBalance(i: WardrobeInput, owned: string[] = []): number {
  return Math.max(0, seedsEarned(i) - seedsSpent(owned));
}

/** 지금 살 수 있는 상품: 상시 상품과 이번 시즌 상품 */
export function shopOnSale(now: Date = new Date()): ShopItem[] {
  const season = seasonOf(now);
  return SHOP_ITEMS.filter((s) => !s.season || s.season === season);
}

export type BuyCheck = { ok: true } | { ok: false; reason: 'owned' | 'season' | 'seeds' | 'unknown' };

export function canBuy(id: string, i: WardrobeInput, owned: string[] = [], now: Date = new Date()): BuyCheck {
  const item = SHOP_ITEMS.find((s) => s.id === id);
  if (!item) return { ok: false, reason: 'unknown' };
  if (owned.includes(id)) return { ok: false, reason: 'owned' };
  if (item.season && item.season !== seasonOf(now)) return { ok: false, reason: 'season' };
  if (seedBalance(i, owned) < item.price) return { ok: false, reason: 'seeds' };
  return { ok: true };
}
