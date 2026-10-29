/**
 * AI 역량검사의 게임 과제와 비슷한 종류의 짧은 미니게임.
 * 실제 검사의 게임을 옮긴 것이 아니라, 같은 능력(기억, 전환, 감정 읽기, 보상 판단)을 연습하는 원본 게임이다.
 * 판정과 채점은 모두 여기서 결정적으로 한다.
 */
import { rng } from './aptitude.ts';

export type GameId = 'memory' | 'switch' | 'emotion' | 'reward';

export interface GameInfo {
  id: GameId;
  title: string;
  skill: string;
  how: string;
  minutes: number;
}

export const GAMES: GameInfo[] = [
  { id: 'memory', title: '도형 위치 기억', skill: '작업 기억', how: '잠깐 보이는 도형의 자리를 기억했다가 같은 칸을 눌러요. 맞히면 도형이 하나씩 늘어나요.', minutes: 2 },
  { id: 'switch', title: '규칙 바꾸기', skill: '빠른 전환', how: '카드 색에 따라 홀짝을 볼지, 5보다 큰지 볼지 바뀌어요. 바뀐 규칙에 맞춰 빠르게 눌러요.', minutes: 2 },
  { id: 'emotion', title: '감정 맞히기', skill: '감정 읽기', how: '얼굴 표정이나 짧은 상황을 보고 어떤 마음인지 골라요.', minutes: 2 },
  { id: 'reward', title: '보상 고르기', skill: '보상 판단', how: '상자 네 개 중 하나를 골라 코인을 모아요. 어떤 상자는 크게 주지만 크게 잃기도 해요.', minutes: 3 },
];

export const gameInfo = (id: string) => GAMES.find((g) => g.id === id);

const int = (r: () => number, min: number, max: number) => Math.floor(r() * (max - min + 1)) + min;
function shuffle<T>(r: () => number, list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : 0);

// ───────── 도형 위치 기억 ─────────

export const MEMORY_ROUNDS = 8;
export const MEMORY_START = 3;

export function memoryGridSize(level: number): number {
  return level >= 7 ? 5 : 4;
}

/** 이번 판에 보여 줄 칸 번호 (겹치지 않게) */
export function memoryRound(seed: number, round: number, level: number): { size: number; cells: number[] } {
  const size = memoryGridSize(level);
  const r = rng(seed * 97 + round);
  const pool = shuffle(r, Array.from({ length: size * size }, (_, i) => i));
  return { size, cells: pool.slice(0, Math.min(level, size * size - 1)).sort((a, b) => a - b) };
}

export function checkMemory(target: number[], taps: number[]): { ok: boolean; hits: number; misses: number } {
  const t = new Set(target);
  const hits = taps.filter((x) => t.has(x)).length;
  const misses = taps.length - hits;
  return { ok: hits === target.length && misses === 0, hits, misses };
}

export function nextMemoryLevel(level: number, ok: boolean): number {
  return ok ? level + 1 : Math.max(2, level - 1);
}

export interface MemoryLog {
  level: number;
  ok: boolean;
}

export function scoreMemory(log: MemoryLog[]): { best: number; accuracy: number; score: number } {
  const best = Math.max(0, ...log.filter((l) => l.ok).map((l) => l.level));
  const accuracy = log.length ? Math.round((log.filter((l) => l.ok).length / log.length) * 100) : 0;
  // 기억한 최대 개수 8개를 만점으로 본다
  return { best, accuracy, score: Math.min(100, Math.round((best / 8) * 70 + accuracy * 0.3)) };
}

// ───────── 규칙 바꾸기 ─────────

export type SwitchRule = 'parity' | 'size';
export type Side = 'left' | 'right';

export interface SwitchTrial {
  digit: number;
  rule: SwitchRule;
  /** 앞 문제와 규칙이 바뀌었는지 */
  switched: boolean;
}

export const SWITCH_TRIALS = 20;

export const SWITCH_RULE_TEXT: Record<SwitchRule, { name: string; left: string; right: string }> = {
  parity: { name: '홀짝', left: '홀수', right: '짝수' },
  size: { name: '크기', left: '5보다 작아요', right: '5보다 커요' },
};

export function switchTrials(seed: number, n = SWITCH_TRIALS): SwitchTrial[] {
  const r = rng(seed);
  const digits = [1, 2, 3, 4, 6, 7, 8, 9];
  const out: SwitchTrial[] = [];
  let rule: SwitchRule = r() < 0.5 ? 'parity' : 'size';
  for (let i = 0; i < n; i++) {
    // 처음 두 문제는 규칙을 익히게 바꾸지 않는다
    const switched = i >= 2 && r() < 0.4;
    if (switched) rule = rule === 'parity' ? 'size' : 'parity';
    out.push({ digit: digits[int(r, 0, digits.length - 1)], rule, switched });
  }
  return out;
}

export function switchAnswer(t: SwitchTrial): Side {
  if (t.rule === 'parity') return t.digit % 2 === 1 ? 'left' : 'right';
  return t.digit < 5 ? 'left' : 'right';
}

export interface SwitchResponse {
  side: Side | null;
  ms: number;
}

export function scoreSwitch(trials: SwitchTrial[], responses: SwitchResponse[]) {
  const rows = trials.map((t, i) => ({ t, res: responses[i], ok: responses[i]?.side === switchAnswer(t) }));
  const correct = rows.filter((x) => x.ok).length;
  const okMs = (switched: boolean) => rows.filter((x) => x.ok && x.t.switched === switched).map((x) => x.res.ms);
  const stayMs = avg(okMs(false));
  const switchMs = avg(okMs(true));
  const accuracy = trials.length ? Math.round((correct / trials.length) * 100) : 0;
  const avgMs = avg(rows.filter((x) => x.ok).map((x) => x.res.ms));
  // 규칙이 바뀐 문제에서 더 걸린 시간 (전환 비용)
  const switchCost = stayMs && switchMs ? switchMs - stayMs : 0;
  const speed = avgMs ? Math.max(0, Math.min(100, Math.round(((2000 - avgMs) / 1400) * 100))) : 0;
  return { correct, total: trials.length, accuracy, avgMs, switchCost, score: Math.round(accuracy * 0.7 + speed * 0.3) };
}

// ───────── 감정 맞히기 ─────────

export type Emotion = 'joy' | 'sad' | 'angry' | 'surprise' | 'fear' | 'calm';

export const EMOTION_LABEL: Record<Emotion, string> = {
  joy: '기쁨',
  sad: '슬픔',
  angry: '화남',
  surprise: '놀람',
  fear: '두려움',
  calm: '덤덤함',
};

/** 얼굴을 그리는 값. 화면이 SVG로 그린다 */
export interface FaceParams {
  /** 눈썹 안쪽 기울기: +면 안쪽이 내려감(찡그림), -면 안쪽이 올라감(걱정) */
  browTilt: number;
  /** 눈썹 높이: +면 위로 */
  browLift: number;
  /** 눈 크기 0.3~1.4 */
  eyeOpen: number;
  /** 입꼬리: +면 웃음, -면 처짐 */
  mouthCurve: number;
  /** 입 벌림 0~1 */
  mouthOpen: number;
}

const FACES: Record<Emotion, FaceParams> = {
  joy: { browTilt: 0, browLift: 0.2, eyeOpen: 0.55, mouthCurve: 1, mouthOpen: 0.35 },
  sad: { browTilt: -0.9, browLift: 0.1, eyeOpen: 0.7, mouthCurve: -0.8, mouthOpen: 0 },
  angry: { browTilt: 1, browLift: -0.3, eyeOpen: 0.75, mouthCurve: -0.5, mouthOpen: 0.1 },
  surprise: { browTilt: 0, browLift: 1, eyeOpen: 1.4, mouthCurve: 0, mouthOpen: 1 },
  fear: { browTilt: -0.8, browLift: 0.8, eyeOpen: 1.3, mouthCurve: -0.5, mouthOpen: 0.45 },
  calm: { browTilt: 0, browLift: 0, eyeOpen: 0.85, mouthCurve: 0.05, mouthOpen: 0 },
};

/** 이 앱에서 쓴 짧은 상황 */
const STORIES: { text: string; emotion: Emotion }[] = [
  { text: '동료가 내 아이디어를 회의에서 자기 것처럼 말했어요.', emotion: 'angry' },
  { text: '줄을 서 있는데 누가 말없이 앞에 끼어들었어요.', emotion: 'angry' },
  { text: '오래 함께한 팀장님이 다른 회사로 떠난다고 해요.', emotion: 'sad' },
  { text: '정성껏 키우던 화분이 말라 버렸어요.', emotion: 'sad' },
  { text: '기다리던 합격 문자를 받았어요.', emotion: 'joy' },
  { text: '친구가 내가 갖고 싶던 책을 선물해 줬어요.', emotion: 'joy' },
  { text: '문을 열었더니 팀원들이 깜짝 생일 파티를 준비해 두었어요.', emotion: 'surprise' },
  { text: '평소 조용하던 동료가 장기 자랑에서 노래를 아주 잘 불렀어요.', emotion: 'surprise' },
  { text: '내일 처음 맡은 큰 발표가 있는데 준비가 아직 덜 됐어요.', emotion: 'fear' },
  { text: '늦은 밤 골목에서 누가 계속 따라오는 것 같아요.', emotion: 'fear' },
  { text: '오늘도 늘 타던 버스를 타고 출근했어요.', emotion: 'calm' },
  { text: '점심으로 어제와 같은 메뉴를 먹었어요.', emotion: 'calm' },
];

export type EmotionTrial = { kind: 'face'; face: FaceParams; emotion: Emotion; choices: Emotion[] } | { kind: 'story'; text: string; emotion: Emotion; choices: Emotion[] };

export const EMOTION_TRIALS = 12;

export function emotionTrials(seed: number, n = EMOTION_TRIALS): EmotionTrial[] {
  const r = rng(seed);
  const all = Object.keys(FACES) as Emotion[];
  const stories = shuffle(r, STORIES);
  const out: EmotionTrial[] = [];
  for (let i = 0; i < n; i++) {
    const useStory = i % 3 === 2 && stories.length > 0;
    const emotion = useStory ? stories[stories.length - 1].emotion : all[int(r, 0, all.length - 1)];
    const others = shuffle(r, all.filter((e) => e !== emotion)).slice(0, 3);
    const choices = shuffle(r, [emotion, ...others]);
    if (useStory) {
      const s = stories.pop()!;
      out.push({ kind: 'story', text: s.text, emotion: s.emotion, choices });
    } else {
      // 표정 세기를 조금씩 흔들어 매번 같은 얼굴이 나오지 않게 한다
      const base = FACES[emotion];
      const k = 0.75 + r() * 0.35;
      out.push({ kind: 'face', emotion, choices, face: { ...base, browTilt: base.browTilt * k, mouthCurve: base.mouthCurve * k, eyeOpen: Math.max(0.35, base.eyeOpen * (0.92 + r() * 0.14)) } });
    }
  }
  return out;
}

export function scoreEmotion(trials: EmotionTrial[], picks: { emotion: Emotion | null; ms: number }[]) {
  const rows = trials.map((t, i) => ({ t, p: picks[i], ok: picks[i]?.emotion === t.emotion }));
  const correct = rows.filter((x) => x.ok).length;
  const missed = Array.from(new Set(rows.filter((x) => !x.ok).map((x) => x.t.emotion)));
  const accuracy = trials.length ? Math.round((correct / trials.length) * 100) : 0;
  return { correct, total: trials.length, accuracy, avgMs: avg(rows.filter((x) => x.ok).map((x) => x.p.ms)), missed, score: accuracy };
}

// ───────── 보상 고르기 ─────────

export const REWARD_PICKS = 30;
export const REWARD_START = 2000;

/** 상자 성격: 두 개는 크게 주지만 길게 보면 잃고, 두 개는 적게 주지만 길게 보면 남는다 */
type DeckKind = 'bigOften' | 'bigRare' | 'smallOften' | 'smallRare';
const DECK: Record<DeckKind, { gain: number; losses: number[] }> = {
  // 10번 뽑을 때 잃는 양: 앞의 둘은 1250 (10번에 -250), 뒤의 둘은 250 (10번에 +250)
  bigOften: { gain: 100, losses: [150, 200, 250, 300, 350] },
  bigRare: { gain: 100, losses: [1250] },
  smallOften: { gain: 50, losses: [25, 50, 50, 50, 75] },
  smallRare: { gain: 50, losses: [250] },
};
const GOOD: DeckKind[] = ['smallOften', 'smallRare'];

export interface RewardGame {
  /** 화면의 1~4번 상자가 어떤 성격인지 (판마다 섞는다) */
  decks: DeckKind[];
  /** 상자마다 n번째로 뽑았을 때 잃는 양 */
  schedule: number[][];
}

export function rewardGame(seed: number): RewardGame {
  const r = rng(seed);
  const decks = shuffle(r, Object.keys(DECK) as DeckKind[]);
  const schedule = decks.map((d) => {
    const out: number[] = [];
    for (let block = 0; block < 4; block++) {
      const slots = Array.from({ length: 10 }, () => 0);
      const pos = shuffle(r, Array.from({ length: 10 }, (_, i) => i));
      DECK[d].losses.forEach((loss, i) => (slots[pos[i]] = loss));
      out.push(...slots);
    }
    return out;
  });
  return { decks, schedule };
}

/** 상자를 하나 열었을 때. nth는 그 상자를 몇 번째로 여는지 (0부터) */
export function openDeck(game: RewardGame, deck: number, nth: number): { gain: number; loss: number } {
  return { gain: DECK[game.decks[deck]].gain, loss: game.schedule[deck][nth % game.schedule[deck].length] };
}

export function isGoodDeck(game: RewardGame, deck: number): boolean {
  return GOOD.includes(game.decks[deck]);
}

export function scoreReward(game: RewardGame, picks: number[]) {
  const counts = [0, 0, 0, 0];
  let coins = REWARD_START;
  for (const d of picks) {
    const { gain, loss } = openDeck(game, d, counts[d]);
    counts[d] += 1;
    coins += gain - loss;
  }
  const goodRate = (xs: number[]) => (xs.length ? Math.round((xs.filter((d) => isGoodDeck(game, d)).length / xs.length) * 100) : 0);
  const early = goodRate(picks.slice(0, 10));
  const late = goodRate(picks.slice(-10));
  const learned = late - early;
  const score = Math.max(0, Math.min(100, Math.round(late * 0.7 + Math.max(0, learned) * 0.3 + (coins > REWARD_START ? 10 : 0))));
  return { coins, gained: coins - REWARD_START, early, late, learned, score };
}
