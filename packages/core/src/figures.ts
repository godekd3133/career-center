/**
 * 그림이 필요한 적성 유형: 공간 지각, 도형 추리, 도식 추리, 언어 이해.
 * 문제는 모두 이 앱이 규칙으로 만든 원본이다. 그림은 데이터로만 내고, 그리는 일은 화면이 맡는다.
 */
import type { AptitudeQuestion } from './aptitude.ts';

type R = () => number;

const pick = <T>(r: R, list: readonly T[]): T => list[Math.floor(r() * list.length)];

function shuffled<T>(r: R, list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ───────── 그림 데이터 ─────────

export type GlyphShape = 'circle' | 'square' | 'triangle' | 'diamond' | 'arrow';
export type GlyphFill = 'none' | 'half' | 'solid';

export interface Glyph {
  shape: GlyphShape;
  fill: GlyphFill;
  /** 시계 방향 회전 각도 (0, 90, 180, 270) */
  rotate: number;
  count: number;
}

/** 칸 그림: 좌표는 [열, 행] */
export interface CellShape {
  size: number;
  cells: [number, number][];
}

export type Visual =
  | { type: 'matrix'; cells: (Glyph | null)[] }
  | { type: 'shape'; shape: CellShape }
  | { type: 'diagram'; examples: { input: string; symbol: string; output: string }[]; input: string; symbols: string[] };

export type ChoiceVisual = { type: 'glyph'; glyph: Glyph } | { type: 'shape'; shape: CellShape };

const SHAPE_NAME: Record<GlyphShape, string> = { circle: '원', square: '네모', triangle: '세모', diamond: '마름모', arrow: '화살표' };
const FILL_NAME: Record<GlyphFill, string> = { none: '빈', half: '반만 칠한', solid: '꽉 찬' };

export function describeGlyph(g: Glyph): string {
  const turn = g.rotate ? `, ${g.rotate}도 돌림` : '';
  return `${FILL_NAME[g.fill]} ${SHAPE_NAME[g.shape]} ${g.count}개${turn}`;
}

const glyphKey = (g: Glyph) => `${g.shape}/${g.fill}/${((g.rotate % 360) + 360) % 360}/${g.count}`;

// ───────── 도형 추리: 3×3 규칙 찾기 ─────────

type FigureRule = 'count' | 'rotate' | 'fill';

/**
 * 행마다 모양이 같고, 열을 따라 한 가지 속성(개수, 회전, 칠하기)이 같은 규칙으로 바뀐다.
 * 오른쪽 아래 칸을 비우고, 정답에서 속성 하나만 다른 보기를 섞는다.
 */
export function genFigure(r: R, id: string): AptitudeQuestion {
  const rule = pick<FigureRule>(r, ['count', 'rotate', 'fill']);
  // 돌리는 규칙은 방향이 보이는 모양만 쓴다
  const pool: GlyphShape[] = rule === 'rotate' ? ['arrow', 'triangle', 'square'] : ['circle', 'square', 'triangle', 'diamond', 'arrow'];
  const shapes = shuffled(r, pool).slice(0, 3);
  const fills = shuffled<GlyphFill>(r, ['none', 'half', 'solid']);
  const step = rule === 'rotate' ? pick(r, [90, 270]) : 1;
  const startRot = rule === 'rotate' ? pick(r, [0, 90, 180, 270]) : 0;
  const reverse = r() < 0.5;
  const cell = (row: number, col: number): Glyph => {
    const c = reverse ? 2 - col : col;
    if (rule === 'count') return { shape: shapes[row], fill: fills[row], rotate: 0, count: c + 1 };
    if (rule === 'rotate') return { shape: shapes[row], fill: 'half', rotate: (startRot + step * col) % 360, count: 1 };
    return { shape: shapes[row], fill: fills[(c + row) % 3], rotate: 0, count: 1 };
  };
  const cells: (Glyph | null)[] = [];
  for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) cells.push(row === 2 && col === 2 ? null : cell(row, col));
  const answer = cell(2, 2);

  const variants: Glyph[] = [
    { ...answer, shape: shapes[1] },
    { ...answer, shape: shapes[0] },
    { ...answer, count: answer.count === 3 ? 2 : answer.count + 1 },
    { ...answer, count: answer.count === 1 ? 2 : answer.count - 1 },
    { ...answer, rotate: (answer.rotate + 90) % 360 },
    { ...answer, rotate: (answer.rotate + 180) % 360 },
    { ...answer, fill: answer.fill === 'solid' ? 'none' : 'solid' },
    { ...answer, fill: answer.fill === 'half' ? 'none' : 'half' },
  ];
  // 원과 마름모, 네모는 돌려도 같아 보일 수 있어 회전 보기는 방향이 보일 때만 쓴다
  const visible = (g: Glyph) => g.fill === 'half' && g.shape !== 'diamond';
  const seen = new Set([glyphKey(answer)]);
  const wrong: Glyph[] = [];
  for (const g of shuffled(r, variants)) {
    if (g.rotate !== answer.rotate && !(visible(g) && visible(answer))) continue;
    const k = glyphKey(g);
    if (seen.has(k)) continue;
    seen.add(k);
    wrong.push(g);
    if (wrong.length === 4) break;
  }
  const all = shuffled(r, [answer, ...wrong]);
  const answerIndex = all.findIndex((g) => glyphKey(g) === glyphKey(answer));
  const why: Record<FigureRule, string> = {
    count: '줄마다 모양과 칠하기는 그대로이고, 오른쪽으로 갈수록 개수가 하나씩 바뀌어요.',
    rotate: `줄마다 모양은 그대로이고, 오른쪽으로 한 칸 갈 때마다 ${step === 90 ? '시계 방향' : '시계 반대 방향'}으로 90도씩 돌아가요.`,
    fill: '줄마다 모양은 그대로이고, 빈 것, 반만 칠한 것, 꽉 찬 것이 한 번씩 나와요.',
  };
  return {
    id,
    kind: 'figure',
    prompt: '규칙에 맞게 물음표 자리에 들어갈 도형을 골라 주세요.',
    visual: { type: 'matrix', cells },
    choices: all.map(describeGlyph),
    choiceVisuals: all.map((glyph) => ({ type: 'glyph', glyph })),
    answerIndex,
    explanation: why[rule],
  };
}

// ───────── 공간 지각: 돌리고 뒤집기 ─────────

type Cells = [number, number][];

export function normalize(cells: Cells): Cells {
  const minX = Math.min(...cells.map((c) => c[0]));
  const minY = Math.min(...cells.map((c) => c[1]));
  return cells.map(([x, y]) => [x - minX, y - minY] as [number, number]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

export const cellsKey = (cells: Cells) => normalize(cells).map((c) => c.join(',')).join(' ');

/** 화면 좌표(아래로 갈수록 y가 큼)에서 시계 방향 90도 */
export const rotateCW = (cells: Cells): Cells => normalize(cells.map(([x, y]) => [-y, x] as [number, number]));
export const mirrorX = (cells: Cells): Cells => normalize(cells.map(([x, y]) => [-x, y] as [number, number]));
export const rotateTimes = (cells: Cells, k: number): Cells => {
  let c = normalize(cells);
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) c = rotateCW(c);
  return c;
};

function randomPiece(r: R, n: number): Cells {
  const cells: Cells = [[0, 0]];
  const has = (x: number, y: number) => cells.some((c) => c[0] === x && c[1] === y);
  while (cells.length < n) {
    const [x, y] = pick(r, cells);
    const [dx, dy] = pick(r, [[1, 0], [-1, 0], [0, 1], [0, -1]] as const);
    const nx = x + dx;
    const ny = y + dy;
    if (has(nx, ny)) continue;
    const span = (v: number[]) => Math.max(...v) - Math.min(...v);
    if (span([...cells.map((c) => c[0]), nx]) > 3 || span([...cells.map((c) => c[1]), ny]) > 3) continue;
    cells.push([nx, ny]);
  }
  return normalize(cells);
}

/** 네 방향으로 돌린 모양과 뒤집어 돌린 모양이 모두 달라야 헷갈리지 않는 문제가 된다 */
export function isAsymmetric(cells: Cells): boolean {
  const keys = new Set<string>();
  for (let k = 0; k < 4; k++) {
    keys.add(cellsKey(rotateTimes(cells, k)));
    keys.add(cellsKey(rotateTimes(mirrorX(cells), k)));
  }
  return keys.size === 8;
}

const SPATIAL_OPS = [
  { text: '시계 방향으로 90도 돌린 모양', apply: (c: Cells) => rotateTimes(c, 1), tip: '맨 위 줄이 오른쪽 세로줄로 가요.' },
  { text: '180도 돌린 모양', apply: (c: Cells) => rotateTimes(c, 2), tip: '위아래와 좌우가 함께 바뀌어요.' },
  { text: '시계 반대 방향으로 90도 돌린 모양', apply: (c: Cells) => rotateTimes(c, 3), tip: '맨 위 줄이 왼쪽 세로줄로 가요.' },
  { text: '좌우로 뒤집은 모양', apply: (c: Cells) => mirrorX(c), tip: '왼쪽 끝 칸이 오른쪽 끝으로 가고 위아래는 그대로예요.' },
  { text: '좌우로 뒤집은 뒤 시계 방향으로 90도 돌린 모양', apply: (c: Cells) => rotateTimes(mirrorX(c), 1), tip: '먼저 뒤집고, 그다음 돌려요. 순서를 바꾸면 답이 달라져요.' },
];

export function genSpatial(r: R, id: string): AptitudeQuestion {
  let piece = randomPiece(r, pick(r, [5, 6]));
  for (let tries = 0; !isAsymmetric(piece) && tries < 50; tries++) piece = randomPiece(r, pick(r, [5, 6]));
  const op = pick(r, SPATIAL_OPS);
  const answer = op.apply(piece);
  const candidates: Cells[] = [];
  for (let k = 0; k < 4; k++) candidates.push(rotateTimes(piece, k), rotateTimes(mirrorX(piece), k));
  const seen = new Set([cellsKey(answer)]);
  const wrong: Cells[] = [];
  // 정답을 뒤집은 모양을 꼭 넣는다 (가장 많이 하는 실수)
  for (const c of [mirrorX(answer), ...shuffled(r, candidates)]) {
    const k = cellsKey(c);
    if (seen.has(k)) continue;
    seen.add(k);
    wrong.push(c);
    if (wrong.length === 4) break;
  }
  const all = shuffled(r, [answer, ...wrong]);
  const size = 4;
  const answerIndex = all.findIndex((c) => cellsKey(c) === cellsKey(answer));
  return {
    id,
    kind: 'spatial',
    prompt: `위 그림을 ${op.text}을 골라 주세요.`,
    visual: { type: 'shape', shape: { size, cells: piece } },
    choices: all.map((_, n) => `${n + 1}번 모양`),
    choiceVisuals: all.map((cells) => ({ type: 'shape', shape: { size, cells } })),
    answerIndex,
    explanation: `${op.tip} 뒤집힌 모양과 헷갈리지 않게 한 칸만 골라 위치를 따라가 보세요.`,
  };
}

// ───────── 도식 추리: 기호의 규칙 찾기 ─────────

const LETTERS = 'CDEFGHJKLMNPQRST';
const shiftChar = (ch: string, d: number) => String.fromCharCode(ch.charCodeAt(0) + d);

export const DIAGRAM_RULES: { id: string; apply: (s: string) => string; text: string }[] = [
  { id: 'swap12', apply: (s) => s[1] + s[0] + s.slice(2), text: '첫째와 둘째 글자 자리를 바꿔요' },
  { id: 'swap14', apply: (s) => s[3] + s.slice(1, 3) + s[0], text: '첫째와 넷째 글자 자리를 바꿔요' },
  { id: 'reverse', apply: (s) => [...s].reverse().join(''), text: '순서를 거꾸로 바꿔요' },
  { id: 'rotl', apply: (s) => s.slice(1) + s[0], text: '첫 글자를 맨 뒤로 보내요' },
  { id: 'plus1', apply: (s) => [...s].map((c) => shiftChar(c, 1)).join(''), text: '모든 글자를 알파벳 다음 글자로 바꿔요' },
  { id: 'minus1', apply: (s) => [...s].map((c) => shiftChar(c, -1)).join(''), text: '모든 글자를 알파벳 앞 글자로 바꿔요' },
  { id: 'odd1', apply: (s) => [...s].map((c, i) => (i % 2 === 0 ? shiftChar(c, 1) : c)).join(''), text: '첫째와 셋째 글자만 알파벳 다음 글자로 바꿔요' },
];

const SYMBOLS = ['◆', '●', '▲', '■'];

function word(r: R): string {
  return shuffled(r, [...LETTERS]).slice(0, 4).join('');
}

export function applyChain(input: string, rules: { apply: (s: string) => string }[]): string {
  return rules.reduce((s, rule) => rule.apply(s), input);
}

export function genDiagram(r: R, id: string): AptitudeQuestion {
  const rules = shuffled(r, DIAGRAM_RULES).slice(0, 3);
  const symbols = shuffled(r, SYMBOLS).slice(0, 3);
  const examples = rules.map((rule, i) => {
    const input = word(r);
    return { input, symbol: symbols[i], output: rule.apply(input) };
  });
  const len = r() < 0.5 ? 2 : 3;
  const order = shuffled(r, [0, 1, 2]).slice(0, len);
  const input = word(r);
  const chain = order.map((i) => rules[i]);
  const answer = applyChain(input, chain);
  const wrongPool = [
    applyChain(input, [...chain].reverse()),
    applyChain(input, chain.slice(0, -1)),
    applyChain(input, chain.slice(1)),
    applyChain(input, [...chain, chain[0]]),
    [...answer].reverse().join(''),
    answer[1] + answer[0] + answer.slice(2),
  ];
  const seen = new Set([answer]);
  const wrong: string[] = [];
  for (const w of shuffled(r, wrongPool)) {
    if (seen.has(w)) continue;
    seen.add(w);
    wrong.push(w);
    if (wrong.length === 4) break;
  }
  while (wrong.length < 4) {
    const w = shuffled(r, [...answer]).join('');
    if (!seen.has(w)) {
      seen.add(w);
      wrong.push(w);
    }
  }
  const all = shuffled(r, [answer, ...wrong]);
  return {
    id,
    kind: 'diagram',
    prompt: '보기의 기호가 글자를 바꾸는 규칙을 찾아, 물음표에 들어갈 글자를 골라 주세요.',
    visual: { type: 'diagram', examples, input, symbols: order.map((i) => symbols[i]) },
    choices: all,
    answerIndex: all.indexOf(answer),
    explanation: order.map((i) => `${symbols[i]}는 ${rules[i].text}.`).join(' ') + ` 차례대로 하면 ${input}에서 ${answer}가 돼요.`,
  };
}

// ───────── 언어 이해: 짧은 글 읽기 ─────────

/** 이 앱에서 직접 쓴 짧은 글 */
const PASSAGES: { text: string; correct: string; wrong: string[]; explanation: string }[] = [
  {
    text: '도시의 공유 자전거는 출퇴근 시간에 특정 지역으로 몰린다. 아침에는 주거 지역의 자전거가 업무 지역으로 이동하고, 저녁에는 반대로 움직인다. 그래서 운영사는 밤사이 트럭으로 자전거를 다시 나눠 놓는데, 이 비용이 전체 운영비의 큰 몫을 차지한다. 최근 몇몇 도시는 반대 방향으로 타는 이용자에게 요금을 깎아 주어 이 비용을 줄이고 있다.',
    correct: '요금 할인은 자전거를 다시 나눠 놓는 비용을 줄이려는 방법이다.',
    wrong: ['공유 자전거는 저녁에 주거 지역에서 업무 지역으로 몰린다.', '자전거를 옮기는 비용은 운영비에서 작은 몫이다.', '모든 도시가 반대 방향 이용자에게 요금을 깎아 준다.', '운영사는 낮 시간에 트럭으로 자전거를 옮긴다.'],
    explanation: '마지막 문장에서 요금 할인으로 "이 비용", 곧 다시 나눠 놓는 비용을 줄인다고 했어요.',
  },
  {
    text: '식물은 잎의 기공을 열어 이산화탄소를 받아들이지만, 이때 물도 함께 빠져나간다. 건조한 지역의 일부 식물은 낮에는 기공을 닫고 밤에만 열어 이산화탄소를 저장해 둔다. 그리고 낮에 햇빛을 받아 저장한 이산화탄소로 광합성을 한다. 이 방식은 물을 아끼는 대신 자라는 속도가 느리다.',
    correct: '밤에 기공을 여는 식물은 물을 아끼지만 느리게 자란다.',
    wrong: ['기공을 열면 이산화탄소만 들어오고 물은 나가지 않는다.', '건조한 지역의 식물은 밤에 광합성을 한다.', '모든 식물은 낮에 기공을 닫는다.', '이 방식을 쓰는 식물은 다른 식물보다 빨리 자란다.'],
    explanation: '마지막 문장에서 물을 아끼는 대신 자라는 속도가 느리다고 했어요.',
  },
  {
    text: '회의 시간을 줄이려는 회사가 늘고 있다. 한 회사는 모든 회의 안건을 하루 전에 공유하고, 안건이 없는 회의는 열지 않기로 했다. 석 달 뒤 회의 수는 30% 줄었지만, 직원들은 결정이 늦어졌다고 느끼지 않았다. 회사는 미리 안건을 읽고 온 덕분에 회의에서 바로 결정할 수 있었다고 보았다.',
    correct: '회사는 안건을 미리 공유한 것이 빠른 결정에 도움이 됐다고 보았다.',
    wrong: ['회의 수가 줄자 결정이 늦어졌다.', '안건이 없어도 정기 회의는 계속 열었다.', '회의 수는 석 달 만에 절반으로 줄었다.', '직원들은 안건을 회의 당일에 받았다.'],
    explanation: '마지막 문장에서 미리 안건을 읽고 와서 바로 결정할 수 있었다고 했어요.',
  },
  {
    text: '전기차 배터리는 너무 차갑거나 뜨거우면 성능이 떨어진다. 겨울철에 주행 거리가 줄어드는 것도 이 때문이다. 그래서 많은 전기차는 충전하기 전에 배터리를 알맞은 온도로 데우는 기능을 갖추고 있다. 이 기능을 쓰면 충전 시간이 짧아지지만, 데우는 데 전기가 조금 든다.',
    correct: '배터리를 미리 데우면 충전 시간은 줄지만 전기가 조금 더 든다.',
    wrong: ['배터리는 차가울수록 성능이 좋아진다.', '겨울에는 전기차 주행 거리가 늘어난다.', '배터리를 데우는 데에는 전기가 들지 않는다.', '모든 전기차에는 배터리를 식히는 기능만 있다.'],
    explanation: '마지막 문장에 충전 시간이 짧아지는 대신 데우는 데 전기가 든다고 나와요.',
  },
  {
    text: '한 도서관은 대출 기한을 2주에서 3주로 늘렸다. 걱정과 달리 반납이 늦는 책은 오히려 줄었다. 도서관은 기한이 넉넉해지자 연장 신청을 잊는 이용자가 줄었기 때문으로 보았다. 다만 인기 도서는 예약 대기가 길어져, 인기 도서만 기한을 2주로 되돌렸다.',
    correct: '인기 도서는 다시 2주 기한을 적용했다.',
    wrong: ['기한을 늘리자 반납이 늦는 책이 많아졌다.', '모든 책의 기한을 다시 2주로 되돌렸다.', '연장 신청을 잊는 이용자가 늘었다.', '예약 대기는 기한을 늘린 뒤 짧아졌다.'],
    explanation: '마지막 문장에서 인기 도서만 기한을 2주로 되돌렸다고 했어요.',
  },
  {
    text: '꿀벌은 꽃을 찾으면 벌집으로 돌아와 몸을 흔드는 춤으로 위치를 알린다. 춤의 방향은 태양에서 꽃이 얼마나 비껴 있는지를, 흔드는 시간은 거리를 나타낸다. 흔드는 시간이 길수록 꽃이 멀리 있다는 뜻이다. 다른 벌들은 이 춤을 보고 직접 꽃을 찾아간다.',
    correct: '흔드는 시간이 길면 꽃이 멀리 있다는 뜻이다.',
    wrong: ['꿀벌의 춤은 꽃의 색깔을 알려 준다.', '흔드는 시간이 길수록 꽃이 가깝다.', '꿀벌은 꽃을 찾으면 그 자리에서 춤을 춘다.', '다른 벌들은 춤을 보지 않고 냄새로만 꽃을 찾는다.'],
    explanation: '셋째 문장에 흔드는 시간이 길수록 꽃이 멀리 있다고 나와요.',
  },
  {
    text: '온라인 쇼핑몰이 정한 무료 배송 최소 금액은 고객이 한 번에 사는 양을 늘린다. 이 금액에 조금 못 미치면 고객은 다른 물건을 더 담는 경우가 많다. 하지만 최소 금액이 너무 높으면 오히려 구매를 포기하는 고객이 늘어난다. 그래서 쇼핑몰은 평균 주문 금액보다 조금 높게 최소 금액을 정하곤 한다.',
    correct: '무료 배송 최소 금액이 너무 높으면 구매를 포기하는 고객이 늘 수 있다.',
    wrong: ['무료 배송 최소 금액은 평균 주문 금액보다 훨씬 낮게 정한다.', '최소 금액에 못 미치면 고객은 대부분 구매를 포기한다.', '무료 배송 최소 금액은 한 번에 사는 양과 관계가 없다.', '최소 금액이 높을수록 언제나 매출이 늘어난다.'],
    explanation: '셋째 문장에서 최소 금액이 너무 높으면 구매를 포기하는 고객이 늘어난다고 했어요.',
  },
];

export function genVerbal(r: R, id: string): AptitudeQuestion {
  const p = pick(r, PASSAGES);
  const all = shuffled(r, [p.correct, ...p.wrong]);
  return { id, kind: 'verbal', prompt: `다음 글의 내용과 맞는 것을 골라 주세요.\n\n${p.text}`, choices: all, answerIndex: all.indexOf(p.correct), explanation: p.explanation };
}
