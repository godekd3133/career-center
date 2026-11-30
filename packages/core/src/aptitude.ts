import { genDiagram, genFigure, genSpatial, genVerbal, type ChoiceVisual, type Visual } from './figures.ts';

/**
 * 인성검사 / 역량(적성)검사 연습.
 * 인성검사: 리커트 문항 + 역문항 + 일관성 쌍 + 사회적 바람직성(과장 응답) 문항.
 * 적성검사: 수열, 응용 수리, 자료 해석, 언어 추리와 그림 유형(figures.ts)을 시드로 만들어 매번 새 문제를 낸다.
 */

export type PersonalityDimension = 'conscientiousness' | 'openness' | 'extraversion' | 'agreeableness' | 'stability' | 'challenge';

export const DIMENSION_LABEL: Record<PersonalityDimension, string> = {
  conscientiousness: '성실성',
  openness: '개방성',
  extraversion: '외향성',
  agreeableness: '협조성',
  stability: '정서 안정성',
  challenge: '도전 정신',
};

export interface PersonalityItem {
  id: string;
  text: string;
  dimension: PersonalityDimension | 'lie';
  reverse: boolean;
  /** 같은 의미를 다르게 묻는 짝 문항 id. 일관성 계산에 사용 */
  pairId?: string;
}

// prettier-ignore
export const PERSONALITY_ITEMS: PersonalityItem[] = [
  { id: 'c1', text: '맡은 일은 마감 전에 미리 끝내 두는 편이다.', dimension: 'conscientiousness', reverse: false, pairId: 'c5' },
  { id: 'c2', text: '계획을 세우기보다 그때그때 처리하는 것이 편하다.', dimension: 'conscientiousness', reverse: true },
  { id: 'c3', text: '사소한 실수도 다시 확인해서 바로잡는다.', dimension: 'conscientiousness', reverse: false },
  { id: 'c4', text: '해야 할 일을 미루다가 급하게 처리한 적이 많다.', dimension: 'conscientiousness', reverse: true },
  { id: 'c5', text: '일정이 정해지면 여유 있게 끝내려고 한다.', dimension: 'conscientiousness', reverse: false, pairId: 'c1' },
  { id: 'c6', text: '규칙이 비효율적이어도 정해진 절차는 지킨다.', dimension: 'conscientiousness', reverse: false },
  { id: 'o1', text: '새로운 방식으로 일해 보는 것이 즐겁다.', dimension: 'openness', reverse: false, pairId: 'o5' },
  { id: 'o2', text: '익숙한 방법이 있으면 굳이 바꾸고 싶지 않다.', dimension: 'openness', reverse: true },
  { id: 'o3', text: '업무와 직접 관계없는 분야도 찾아서 공부한다.', dimension: 'openness', reverse: false },
  { id: 'o4', text: '다른 사람의 다른 의견을 들으면 생각이 바뀌기도 한다.', dimension: 'openness', reverse: false },
  { id: 'o5', text: '처음 해보는 일을 맡으면 기대가 된다.', dimension: 'openness', reverse: false, pairId: 'o1' },
  { id: 'o6', text: '변화가 잦은 환경은 피곤하게 느껴진다.', dimension: 'openness', reverse: true },
  { id: 'e1', text: '처음 만난 사람과도 쉽게 대화를 시작한다.', dimension: 'extraversion', reverse: false, pairId: 'e5' },
  { id: 'e2', text: '여럿이 모인 자리에서는 주로 듣는 편이다.', dimension: 'extraversion', reverse: true },
  { id: 'e3', text: '회의에서 내 의견을 먼저 꺼내는 편이다.', dimension: 'extraversion', reverse: false },
  { id: 'e4', text: '혼자 일할 때 더 집중이 잘 된다.', dimension: 'extraversion', reverse: true },
  { id: 'e5', text: '낯선 사람에게 먼저 말을 거는 것이 어렵지 않다.', dimension: 'extraversion', reverse: false, pairId: 'e1' },
  { id: 'e6', text: '사람들 앞에서 발표하는 것이 부담스럽지 않다.', dimension: 'extraversion', reverse: false },
  { id: 'a1', text: '동료가 어려워하면 내 일을 잠시 미루고 돕는다.', dimension: 'agreeableness', reverse: false, pairId: 'a5' },
  { id: 'a2', text: '내 생각이 맞다면 팀의 반대가 있어도 밀고 나간다.', dimension: 'agreeableness', reverse: true },
  { id: 'a3', text: '갈등이 생기면 상대 입장부터 이해하려고 한다.', dimension: 'agreeableness', reverse: false },
  { id: 'a4', text: '다른 사람의 실수를 보면 답답함을 숨기기 어렵다.', dimension: 'agreeableness', reverse: true },
  { id: 'a5', text: '팀원이 도움을 요청하면 기꺼이 시간을 낸다.', dimension: 'agreeableness', reverse: false, pairId: 'a1' },
  { id: 'a6', text: '공을 나누는 것보다 내 성과를 드러내는 게 중요하다.', dimension: 'agreeableness', reverse: true },
  { id: 's1', text: '예상치 못한 문제가 생겨도 침착하게 대응한다.', dimension: 'stability', reverse: false, pairId: 's5' },
  { id: 's2', text: '작은 비판에도 하루 종일 신경이 쓰인다.', dimension: 'stability', reverse: true },
  { id: 's3', text: '압박이 큰 상황에서도 판단력이 크게 흔들리지 않는다.', dimension: 'stability', reverse: false },
  { id: 's4', text: '걱정 때문에 잠을 설치는 일이 잦다.', dimension: 'stability', reverse: true },
  { id: 's5', text: '갑작스러운 문제 앞에서도 차분함을 유지하는 편이다.', dimension: 'stability', reverse: false, pairId: 's1' },
  { id: 's6', text: '기분에 따라 일의 능률이 크게 달라진다.', dimension: 'stability', reverse: true },
  { id: 'h1', text: '어려운 목표일수록 더 의욕이 생긴다.', dimension: 'challenge', reverse: false, pairId: 'h5' },
  { id: 'h2', text: '실패할 가능성이 있으면 시작하지 않는 편이다.', dimension: 'challenge', reverse: true },
  { id: 'h3', text: '시키지 않아도 개선할 점을 찾아 먼저 제안한다.', dimension: 'challenge', reverse: false },
  { id: 'h4', text: '책임이 큰 역할은 가능하면 맡고 싶지 않다.', dimension: 'challenge', reverse: true },
  { id: 'h5', text: '달성하기 힘든 목표가 주어지면 오히려 동기부여가 된다.', dimension: 'challenge', reverse: false, pairId: 'h1' },
  { id: 'h6', text: '문제가 보이면 누가 맡을지 정해지기 전에 먼저 움직인다.', dimension: 'challenge', reverse: false },
  { id: 'l1', text: '나는 지금까지 한 번도 거짓말을 한 적이 없다.', dimension: 'lie', reverse: false },
  { id: 'l2', text: '누구에게도 화를 낸 적이 없다.', dimension: 'lie', reverse: false },
  { id: 'l3', text: '약속에 늦은 적이 단 한 번도 없다.', dimension: 'lie', reverse: false },
  { id: 'l4', text: '다른 사람을 부러워해 본 적이 전혀 없다.', dimension: 'lie', reverse: false },
];

export interface PersonalityResult {
  scores: { dimension: PersonalityDimension; label: string; score: number }[];
  consistency: number;
  inconsistentPairs: string[][];
  lieScore: number;
  avgSecPerItem: number;
  warnings: string[];
}

/** answers: 1(전혀 아니다) ~ 5(매우 그렇다) */
export function scorePersonality(answers: Record<string, number>, totalMs: number): PersonalityResult {
  const byDim = new Map<PersonalityDimension, number[]>();
  for (const item of PERSONALITY_ITEMS) {
    const v = answers[item.id];
    if (!v || item.dimension === 'lie') continue;
    const val = item.reverse ? 6 - v : v;
    const list = byDim.get(item.dimension) ?? [];
    list.push(val);
    byDim.set(item.dimension, list);
  }
  const scores = (Object.keys(DIMENSION_LABEL) as PersonalityDimension[]).map((d) => {
    const list = byDim.get(d) ?? [];
    const avg = list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;
    return { dimension: d, label: DIMENSION_LABEL[d], score: Math.round(((avg - 1) / 4) * 100) };
  });

  const seen = new Set<string>();
  const inconsistentPairs: string[][] = [];
  let pairCount = 0;
  let diffSum = 0;
  for (const item of PERSONALITY_ITEMS) {
    if (!item.pairId || seen.has(item.id)) continue;
    seen.add(item.id);
    seen.add(item.pairId);
    const a = answers[item.id];
    const b = answers[item.pairId];
    if (!a || !b) continue;
    pairCount += 1;
    const diff = Math.abs(a - b);
    diffSum += diff;
    if (diff >= 2) {
      const other = PERSONALITY_ITEMS.find((i) => i.id === item.pairId)!;
      inconsistentPairs.push([item.text, other.text]);
    }
  }
  const consistency = pairCount ? Math.round(100 - (diffSum / (pairCount * 4)) * 100) : 100;

  const lieItems = PERSONALITY_ITEMS.filter((i) => i.dimension === 'lie');
  const lieAnswered = lieItems.filter((i) => answers[i.id]);
  const lieScore = lieAnswered.length
    ? Math.round((lieAnswered.reduce((s, i) => s + (answers[i.id] - 1), 0) / (lieAnswered.length * 4)) * 100)
    : 0;

  const answeredCount = Object.keys(answers).length || 1;
  const avgSecPerItem = Math.round((totalMs / answeredCount / 1000) * 10) / 10;

  const warnings: string[] = [];
  if (consistency < 75) warnings.push('비슷한 문항에 다르게 답한 곳이 많아요. 실제 검사에서는 "믿기 어려운 응답"으로 볼 수 있어요.');
  if (lieScore >= 60) warnings.push('"한 번도 ~한 적 없다"에 강하게 "그렇다"고 답했어요. 너무 좋게만 보이려는 걸로 읽힐 수 있어요.');
  if (avgSecPerItem > 8) warnings.push(`한 문항에 평균 ${avgSecPerItem}초 걸렸어요. 실제 검사는 3~5초 안에 바로 답해야 하는 경우가 많아요.`);
  const extremes = Object.values(answers).filter((v) => v === 1 || v === 5).length;
  if (extremes / answeredCount > 0.7) warnings.push('대부분 1이나 5로만 답했어요. 검사에 따라 솔직하지 않은 응답으로 볼 수 있어요.');

  return { scores, consistency, inconsistentPairs, lieScore, avgSecPerItem, warnings };
}

// ───────── 적성(역량) 검사 ─────────

export type AptitudeKind = 'sequence' | 'arithmetic' | 'data' | 'logic' | 'verbal' | 'spatial' | 'figure' | 'diagram';

export const APTITUDE_LABEL: Record<AptitudeKind, string> = {
  sequence: '수열 추리',
  arithmetic: '응용 수리',
  data: '자료 해석',
  logic: '언어 추리',
  verbal: '언어 이해',
  spatial: '공간 지각',
  figure: '도형 추리',
  diagram: '도식 추리',
};

export interface AptitudeQuestion {
  id: string;
  kind: AptitudeKind;
  prompt: string;
  table?: string[][];
  /** 그림 문제의 본문 그림 */
  visual?: Visual;
  /** 보기가 그림일 때 보기마다의 그림. choices는 읽어 주기용 설명이 된다 */
  choiceVisuals?: ChoiceVisual[];
  choices: string[];
  answerIndex: number;
  explanation: string;
}

/** mulberry32: 시드로 재현 가능한 문제 생성 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function int(r: () => number, min: number, max: number): number {
  return Math.floor(r() * (max - min + 1)) + min;
}

/**
 * 숫자 보기를 정답과 같은 자릿수로 맞춘다. "42.300000000000004%"처럼 계산 찌꺼기가 남으면
 * 그 보기만 모양이 달라서 오답이라는 게 바로 보인다.
 */
function tidyChoice(v: number | string, decimals: number): string {
  const m = String(v).match(/^(-?\d+(?:\.\d+)?)(.*)$/);
  if (!m) return String(v);
  // 보기끼리 자릿수를 맞춘다 (12.5%와 13%가 섞이면 모양으로 고를 수 있다)
  return `${Number(m[1]).toFixed(decimals)}${m[2]}`;
}

function shuffleChoices(r: () => number, rawCorrect: number | string, rawDistractors: (number | string)[]): { choices: string[]; answerIndex: number } {
  const decimals = Math.min(2, (String(rawCorrect).match(/^-?\d+\.(\d+)/)?.[1].length ?? 0));
  const correct = tidyChoice(rawCorrect, decimals);
  const distractors = rawDistractors.map((d) => tidyChoice(d, decimals));
  const uniq = Array.from(new Set(distractors.map(String).filter((d) => d !== String(correct)))).slice(0, 4);
  // 보기가 모자라면 정답 숫자에서 떨어진 값으로 채운다 ("12.5%" 같은 접미사 유지)
  const m = String(correct).match(/^(-?\d+(?:\.\d+)?)(.*)$/);
  const base = m ? Number(m[1]) : 0;
  const suffix = m ? m[2] : '';
  for (let step = 1; uniq.length < 4; step++) {
    const candidate = tidyChoice(`${base + step * (decimals ? 3.7 : 4)}${suffix}`, decimals);
    if (candidate !== String(correct) && !uniq.includes(candidate)) uniq.push(candidate);
  }
  const all = [String(correct), ...uniq];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return { choices: all, answerIndex: all.indexOf(String(correct)) };
}

function genSequence(r: () => number, id: string): AptitudeQuestion {
  const type = int(r, 0, 3);
  let seq: number[] = [];
  let explanation = '';
  if (type === 0) {
    const a = int(r, 2, 20);
    const d = int(r, 3, 12);
    seq = Array.from({ length: 6 }, (_, i) => a + d * i);
    explanation = `${d}씩 커지는 수열이에요.`;
  } else if (type === 1) {
    const a = int(r, 1, 5);
    const k = int(r, 2, 3);
    seq = Array.from({ length: 6 }, (_, i) => a * k ** i);
    explanation = `${k}배씩 커지는 수열이에요.`;
  } else if (type === 2) {
    const a = int(r, 1, 10);
    const d0 = int(r, 1, 4);
    const dd = int(r, 1, 3);
    seq = [a];
    for (let i = 1; i < 6; i++) seq.push(seq[i - 1] + d0 + dd * (i - 1));
    explanation = `차이가 ${d0}부터 ${dd}씩 커집니다 (계차수열).`;
  } else {
    const a = int(r, 1, 6);
    const b = int(r, 1, 6);
    seq = [a, b];
    for (let i = 2; i < 6; i++) seq.push(seq[i - 1] + seq[i - 2]);
    explanation = '앞의 두 수를 더하면 다음 수가 돼요.';
  }
  const answer = seq[5];
  const { choices, answerIndex } = shuffleChoices(r, answer, [answer + 1, answer - 2, answer + int(r, 3, 9), answer - int(r, 3, 9), seq[4] * 2]);
  return { id, kind: 'sequence', prompt: `다음 수열의 빈칸에 들어갈 수는? ${seq.slice(0, 5).join(', ')}, ( ? )`, choices, answerIndex, explanation };
}

function genArithmetic(r: () => number, id: string): AptitudeQuestion {
  const type = int(r, 0, 2);
  if (type === 0) {
    const speed1 = int(r, 3, 6) * 10;
    const hours = int(r, 2, 4);
    const dist = speed1 * hours;
    const speed2 = speed1 + int(r, 1, 3) * 10;
    // 왕복 평균 속력
    const avg = Math.round(((2 * dist) / (dist / speed1 + dist / speed2)) * 10) / 10;
    const { choices, answerIndex } = shuffleChoices(r, avg, [(speed1 + speed2) / 2, avg + 2.5, avg - 3.1, speed2 - 5]);
    return {
      id,
      kind: 'arithmetic',
      prompt: `A가 ${dist}km 거리를 갈 때는 시속 ${speed1}km, 돌아올 때는 시속 ${speed2}km로 이동했다. 왕복 평균 속력(km/h)은? (소수 첫째 자리까지)`,
      choices,
      answerIndex,
      explanation: `평균 속력 = 전체 거리 ÷ 전체 시간 = ${2 * dist} ÷ (${dist}/${speed1} + ${dist}/${speed2}) ≈ ${avg}`,
    };
  }
  if (type === 1) {
    const w1 = int(r, 2, 5) * 100;
    const p1 = int(r, 5, 15);
    const w2 = int(r, 1, 4) * 100;
    const p2 = int(r, 16, 30);
    const result = Math.round(((w1 * p1 + w2 * p2) / (w1 + w2)) * 10) / 10;
    const { choices, answerIndex } = shuffleChoices(r, result, [(p1 + p2) / 2, result + 1.5, result - 2, p2 - 3]);
    return {
      id,
      kind: 'arithmetic',
      prompt: `농도 ${p1}% 소금물 ${w1}g과 농도 ${p2}% 소금물 ${w2}g을 섞었다. 섞은 소금물의 농도(%)는? (소수 첫째 자리까지)`,
      choices,
      answerIndex,
      explanation: `소금의 양 ${(w1 * p1) / 100 + (w2 * p2) / 100}g ÷ 전체 ${w1 + w2}g × 100 ≈ ${result}%`,
    };
  }
  const a = int(r, 4, 12);
  const b = int(r, a + 2, a + 12);
  const together = Math.round(((a * b) / (a + b)) * 10) / 10;
  const { choices, answerIndex } = shuffleChoices(r, together, [(a + b) / 2, together + 1.2, together - 0.8, Math.min(a, b) - 1]);
  return {
    id,
    kind: 'arithmetic',
    prompt: `어떤 일을 A 혼자 하면 ${a}일, B 혼자 하면 ${b}일이 걸린다. 둘이 함께 하면 며칠이 걸리는가? (소수 첫째 자리까지)`,
    choices,
    answerIndex,
    explanation: `하루 작업량 1/${a} + 1/${b} → 걸리는 날 = ${a}×${b} ÷ (${a}+${b}) ≈ ${together}일`,
  };
}

function genData(r: () => number, id: string): AptitudeQuestion {
  const years = ['2022', '2023', '2024', '2025'];
  const teams = ['A사업부', 'B사업부', 'C사업부'];
  const values = teams.map(() => years.map(() => int(r, 40, 260)));
  const ti = int(r, 0, 2);
  const y1 = int(r, 0, 2);
  const y2 = y1 + 1;
  const v1 = values[ti][y1];
  const v2 = values[ti][y2];
  const rate = Math.round(((v2 - v1) / v1) * 1000) / 10;
  const { choices, answerIndex } = shuffleChoices(r, `${rate}%`, [`${Math.round(((v2 - v1) / v2) * 1000) / 10}%`, `${rate + 4.2}%`, `${Math.round((rate - 5.5) * 10) / 10}%`, `${v2 - v1}%`]);
  return {
    id,
    kind: 'data',
    prompt: `다음은 사업부별 매출(억 원)이다. ${teams[ti]}의 ${years[y1]}년 대비 ${years[y2]}년 매출 증감률은? (소수 첫째 자리까지)`,
    table: [['구분', ...years], ...teams.map((t, i) => [t, ...values[i].map(String)])],
    choices,
    answerIndex,
    explanation: `(${v2} − ${v1}) ÷ ${v1} × 100 ≈ ${rate}%`,
  };
}

const LOGIC_TEMPLATES: { premises: string[]; correct: string; wrong: string[]; explanation: string }[] = [
  {
    premises: ['기획팀 사람은 모두 회의에 참석했다.', '민수는 회의에 참석하지 않았다.'],
    correct: '민수는 기획팀이 아니다.',
    wrong: ['민수는 기획팀이다.', '회의에 참석한 사람은 모두 기획팀이다.', '기획팀 중 일부는 회의에 불참했다.', '알 수 없다.'],
    explanation: 'P→Q이고 Q가 아니면 P도 아니에요 (대우).',
  },
  {
    premises: ['운동을 하는 사람은 아침 일찍 일어난다.', '아침 일찍 일어나는 사람은 커피를 마시지 않는다.'],
    correct: '운동을 하는 사람은 커피를 마시지 않는다.',
    wrong: ['커피를 마시지 않는 사람은 운동을 한다.', '아침 일찍 일어나는 사람은 운동을 한다.', '운동을 하지 않는 사람은 커피를 마신다.', '커피를 마시는 사람은 아침 일찍 일어난다.'],
    explanation: 'A→B, B→C이면 A→C예요 (삼단논법). 역이나 이는 반드시 참이 아니에요.',
  },
  {
    premises: ['어떤 개발자는 디자인을 한다.', '디자인을 하는 사람은 모두 포토샵을 쓴다.'],
    correct: '어떤 개발자는 포토샵을 쓴다.',
    wrong: ['모든 개발자는 포토샵을 쓴다.', '포토샵을 쓰는 사람은 모두 개발자다.', '디자인을 하는 사람은 개발자다.', '개발자는 디자인을 하지 않는다.'],
    explanation: '일부 A가 B이고 모든 B가 C이면, 일부 A는 C예요.',
  },
  {
    premises: ['A, B, C, D 네 명이 한 줄로 섰다.', 'A는 B보다 앞에 있다.', 'C는 맨 뒤다.', 'D는 A 바로 앞이다.'],
    correct: 'D가 맨 앞이다.',
    wrong: ['A가 맨 앞이다.', 'B가 두 번째다.', 'B가 맨 뒤다.', 'C가 세 번째다.'],
    explanation: 'C가 4번째, D와 A가 붙어 있고 A가 B 앞이라 D, A, B, C 순서예요.',
  },
  {
    premises: ['비가 오면 행사는 실내에서 열린다.', '행사가 실내에서 열리지 않았다.'],
    correct: '비가 오지 않았다.',
    wrong: ['비가 왔다.', '행사가 취소되었다.', '행사는 야외에서 열리지 않았다.', '알 수 없다.'],
    explanation: '조건문의 대우예요. 실내가 아니면 비가 오지 않았어요.',
  },
  {
    premises: ['보고서를 쓴 사람은 모두 발표를 했다.', '발표를 한 사람 중 일부는 질문을 받았다.', '지수는 보고서를 썼다.'],
    correct: '지수는 발표를 했다.',
    wrong: ['지수는 질문을 받았다.', '지수는 질문을 받지 않았다.', '발표를 한 사람은 모두 보고서를 썼다.', '질문을 받은 사람은 모두 보고서를 썼다.'],
    explanation: '보고서를 쓴 사람은 모두 발표를 했으니 지수도 발표를 했어요. 질문을 받았는지는 알 수 없어요.',
  },
  {
    premises: ['A, B, C 중 범인은 한 명이고, 세 사람 중 한 명만 거짓말을 한다.', 'A: "B가 범인이다."', 'B: "C가 범인이다."', 'C: "B는 거짓말을 한다."'],
    correct: 'B가 범인이다.',
    wrong: ['A가 범인이다.', 'C가 범인이다.', 'B는 진실을 말했다.', 'A가 거짓말을 했다.'],
    explanation: 'C 말이 거짓이면 B가 참이라 A도 거짓이 되어 거짓말한 사람이 둘이에요. 그러니 C가 참이고, B가 거짓, A가 참이라 B가 범인이에요.',
  },
  {
    premises: ['기획, 영업, 인사, 개발, 총무 다섯 팀이 월요일부터 금요일까지 하루씩 회의실을 쓴다.', '기획팀은 수요일에 쓴다.', '영업팀은 기획팀보다 하루 늦게 쓴다.', '인사팀은 월요일에 쓰지 않는다.', '개발팀은 영업팀 바로 다음 날 쓴다.'],
    correct: '인사팀은 화요일에 쓴다.',
    wrong: ['인사팀은 금요일에 쓴다.', '개발팀은 목요일에 쓴다.', '영업팀은 화요일에 쓴다.', '기획팀은 월요일에 쓴다.'],
    explanation: '기획 수, 영업 목, 개발 금이에요. 남은 월, 화 중 인사팀은 월요일이 아니라 화요일이에요.',
  },
  {
    premises: ['커피를 좋아하는 사람은 차도 좋아한다.', '차를 좋아하는 사람은 우유를 좋아하지 않는다.'],
    correct: '우유를 좋아하는 사람은 커피를 좋아하지 않는다.',
    wrong: ['차를 좋아하는 사람은 커피를 좋아한다.', '우유를 좋아하지 않는 사람은 차를 좋아한다.', '커피를 좋아하지 않는 사람은 우유를 좋아한다.', '차를 좋아하지 않는 사람은 커피를 좋아한다.'],
    explanation: '커피→차→우유 아님이 이어져요. 대우를 잡으면 우유를 좋아하면 커피를 좋아하지 않아요.',
  },
  {
    premises: ['키가 큰 순서는 지민 > 서준이다.', '하린은 서준보다 크고 지민보다 작다.', '도윤은 넷 중 가장 작다.'],
    correct: '서준은 두 번째로 작다.',
    wrong: ['하린이 가장 크다.', '서준이 가장 작다.', '도윤은 서준보다 크다.', '지민은 두 번째로 크다.'],
    explanation: '지민 > 하린 > 서준 > 도윤 순서예요.',
  },
];

function genLogic(r: () => number, id: string): AptitudeQuestion {
  const t = LOGIC_TEMPLATES[int(r, 0, LOGIC_TEMPLATES.length - 1)];
  const { choices, answerIndex } = shuffleChoices(r, t.correct, t.wrong);
  return { id, kind: 'logic', prompt: `다음 전제가 모두 참일 때 반드시 참인 것은?\n${t.premises.map((p) => `- ${p}`).join('\n')}`, choices, answerIndex, explanation: t.explanation };
}

const GENERATORS: Record<AptitudeKind, (r: () => number, id: string) => AptitudeQuestion> = {
  sequence: genSequence,
  arithmetic: genArithmetic,
  data: genData,
  logic: genLogic,
  verbal: genVerbal,
  spatial: genSpatial,
  figure: genFigure,
  diagram: genDiagram,
};

/** 같은 세트 안에서 똑같은 문제가 두 번 나오지 않게 몇 번 다시 뽑는다 */
function uniqueQuestion(r: () => number, kind: AptitudeKind, id: string, seen: Set<string>): AptitudeQuestion {
  let q = GENERATORS[kind](r, id);
  for (let tries = 0; seen.has(q.prompt + JSON.stringify(q.visual ?? '')) && tries < 8; tries++) q = GENERATORS[kind](r, id);
  seen.add(q.prompt + JSON.stringify(q.visual ?? ''));
  return q;
}

export function generateAptitudeSet(seed: number, perKind = 3, kinds: AptitudeKind[] = ['sequence', 'arithmetic', 'data', 'logic']): AptitudeQuestion[] {
  const r = rng(seed);
  const seen = new Set<string>();
  const out: AptitudeQuestion[] = [];
  for (const k of kinds) for (let i = 0; i < perKind; i++) out.push(uniqueQuestion(r, k, `${k}-${seed}-${i}`, seen));
  return out;
}

/** 여러 유형을 번갈아 count문제 낸다 (기업형 모의검사의 한 영역) */
export function generateMixedSet(seed: number, kinds: AptitudeKind[], count: number, prefix = 'q'): AptitudeQuestion[] {
  const r = rng(seed);
  const seen = new Set<string>();
  return Array.from({ length: count }, (_, i) => uniqueQuestion(r, kinds[i % kinds.length], `${prefix}-${seed}-${i}`, seen));
}

export interface AptitudeResult {
  correct: number;
  total: number;
  byKind: { kind: AptitudeKind; label: string; correct: number; total: number; avgSec: number }[];
}

export function scoreAptitude(questions: AptitudeQuestion[], picks: Record<string, { choice: number; ms: number }>): AptitudeResult {
  const byKind = new Map<AptitudeKind, { correct: number; total: number; ms: number }>();
  let correct = 0;
  for (const q of questions) {
    const p = picks[q.id];
    const k = byKind.get(q.kind) ?? { correct: 0, total: 0, ms: 0 };
    k.total += 1;
    if (p) k.ms += p.ms;
    if (p && p.choice === q.answerIndex) {
      k.correct += 1;
      correct += 1;
    }
    byKind.set(q.kind, k);
  }
  return {
    correct,
    total: questions.length,
    byKind: [...byKind.entries()].map(([kind, v]) => ({ kind, label: APTITUDE_LABEL[kind], correct: v.correct, total: v.total, avgSec: Math.round(v.ms / Math.max(1, v.total) / 100) / 10 })),
  };
}
