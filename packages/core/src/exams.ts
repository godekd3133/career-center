/**
 * 기업형 인적성 모의검사.
 * 영역 구성과 시간은 공개된 일반 정보를 참고해 연습하기 좋게 줄인 것이고, 문제는 모두 이 앱이 만든 원본이다.
 * 틀린 유형은 약점 지도(aptitude:유형)로 쌓여 연습 과제로 이어진다.
 */
import { APTITUDE_LABEL, generateMixedSet, rng, scoreAptitude, type AptitudeKind, type AptitudeQuestion, type AptitudeResult } from './aptitude.ts';
import type { Quest, WeaknessItem, WeaknessMap } from './journey.ts';

export type ExamId = 'gsat' | 'skct' | 'lg' | 'ltab' | 'visual';

export interface ExamSection {
  title: string;
  kinds: AptitudeKind[];
  count: number;
  minutes: number;
}

export interface ExamFormat {
  id: ExamId;
  /** 짧은 이름 ("GSAT 형식") */
  name: string;
  /** 이 형식을 쓰는 곳 (없으면 null) */
  group: string | null;
  summary: string;
  sections: ExamSection[];
}

export const EXAM_FORMATS: ExamFormat[] = [
  {
    id: 'gsat',
    name: 'GSAT 형식',
    group: '삼성',
    summary: '수리와 추리 두 영역을 따로 시간을 재며 풀어요. 추리 영역에 도형과 도식 문제가 섞여 나와요.',
    sections: [
      { title: '수리', kinds: ['arithmetic', 'data'], count: 10, minutes: 15 },
      { title: '추리', kinds: ['logic', 'sequence', 'diagram', 'figure'], count: 15, minutes: 15 },
    ],
  },
  {
    id: 'skct',
    name: 'SKCT 형식',
    group: 'SK',
    summary: '짧은 영역 다섯 개를 빠르게 넘기며 풀어요. 영역마다 시간이 짧아 속도가 중요해요.',
    sections: [
      { title: '언어 이해', kinds: ['verbal'], count: 4, minutes: 5 },
      { title: '자료 해석', kinds: ['data'], count: 4, minutes: 5 },
      { title: '창의 수리', kinds: ['arithmetic'], count: 4, minutes: 5 },
      { title: '언어 추리', kinds: ['logic'], count: 4, minutes: 4 },
      { title: '수열 추리', kinds: ['sequence'], count: 4, minutes: 3 },
    ],
  },
  {
    id: 'lg',
    name: 'LG 인적성 형식',
    group: 'LG',
    summary: '언어 이해, 언어 추리, 자료 해석, 창의 수리 네 영역을 차례로 풀어요.',
    sections: [
      { title: '언어 이해', kinds: ['verbal'], count: 5, minutes: 6 },
      { title: '언어 추리', kinds: ['logic'], count: 5, minutes: 6 },
      { title: '자료 해석', kinds: ['data'], count: 5, minutes: 7 },
      { title: '창의 수리', kinds: ['arithmetic', 'sequence'], count: 5, minutes: 7 },
    ],
  },
  {
    id: 'ltab',
    name: 'L-TAB 형식',
    group: '롯데',
    summary: '글 읽기와 자료 해석에 상황을 따져 푸는 문제 해결 영역이 이어져요.',
    sections: [
      { title: '언어 이해', kinds: ['verbal'], count: 5, minutes: 6 },
      { title: '자료 해석', kinds: ['data'], count: 5, minutes: 7 },
      { title: '문제 해결', kinds: ['logic', 'arithmetic'], count: 6, minutes: 8 },
    ],
  },
  {
    id: 'visual',
    name: '도형과 공간 집중',
    group: null,
    summary: '공간 지각, 도형 추리, 도식 추리만 모아 풀어요. 그림 문제가 나오는 검사를 앞두고 있다면 좋아요.',
    sections: [
      { title: '공간 지각', kinds: ['spatial'], count: 5, minutes: 5 },
      { title: '도형 추리', kinds: ['figure'], count: 5, minutes: 5 },
      { title: '도식 추리', kinds: ['diagram'], count: 5, minutes: 6 },
    ],
  },
];

export const EXAM_NOTE = '공개된 일반 정보를 참고해 연습하기 좋게 줄인 구성이에요. 문제는 모두 이 앱이 만든 거예요. 실제 검사는 해마다 바뀔 수 있으니 채용 공고를 꼭 확인해 주세요.';

export function examFormat(id: string): ExamFormat | undefined {
  return EXAM_FORMATS.find((f) => f.id === id);
}

const MATCHERS: { id: ExamId; company: RegExp; text: RegExp }[] = [
  { id: 'gsat', company: /삼성|samsung/i, text: /GSAT|삼성\s*직무\s*적성/i },
  { id: 'skct', company: /^\s*SK|에스케이/i, text: /SKCT/i },
  { id: 'lg', company: /^\s*LG|엘지/i, text: /LG\s*Way\s*Fit|LG\s*인적성/i },
  { id: 'ltab', company: /롯데|lotte/i, text: /L-?TAB/i },
];

/** 회사 이름이나 공고, 메모에 맞는 형식. 검사 이름이 적혀 있으면 그걸 먼저 따른다 */
export function examForCompany(company: string, text = ''): ExamFormat | null {
  const byText = MATCHERS.find((m) => m.text.test(text));
  const byName = MATCHERS.find((m) => m.company.test(company));
  const id = byText?.id ?? byName?.id;
  return id ? examFormat(id) ?? null : null;
}

// ───────── 모의검사 만들기와 채점 ─────────

export interface ExamSet {
  formatId: ExamId | 'drill';
  seed: number;
  sections: (ExamSection & { questions: AptitudeQuestion[] })[];
}

export function generateExam(format: ExamFormat, seed: number): ExamSet {
  return {
    formatId: format.id,
    seed,
    sections: format.sections.map((s, i) => ({ ...s, questions: generateMixedSet(seed * 31 + i, s.kinds, s.count, `${format.id}${i}`) })),
  };
}

/** 틀린 유형만 다시 풀기: 고른 유형을 고르게 섞어 낸다. 한 문제에 1분꼴로 시간을 준다 */
export function generateDrill(kinds: AptitudeKind[], seed: number, count = Math.max(5, kinds.length * 3)): ExamSet {
  const valid = kinds.filter((k) => k in APTITUDE_LABEL);
  const use = valid.length ? valid : (['sequence'] as AptitudeKind[]);
  const title = use.length === 1 ? `${APTITUDE_LABEL[use[0]]} 다시 풀기` : '틀린 유형 다시 풀기';
  // 시드에 섞어 같은 날 다시 풀어도 다른 문제가 나오게 한다
  const s = Math.floor(rng(seed)() * 1_000_000);
  return { formatId: 'drill', seed, sections: [{ title, kinds: use, count, minutes: count, questions: generateMixedSet(s, use, count, 'drill') }] };
}

export type ExamPicks = Record<string, { choice: number; ms: number }>;

export interface ExamResult extends AptitudeResult {
  sections: { title: string; correct: number; total: number; answered: number }[];
  /** 하나라도 틀렸거나 안 푼 유형, 많이 틀린 순서 */
  missedKinds: AptitudeKind[];
}

export function scoreExam(exam: ExamSet, picks: ExamPicks): ExamResult {
  const all = exam.sections.flatMap((s) => s.questions);
  const base = scoreAptitude(all, picks);
  const sections = exam.sections.map((s) => ({
    title: s.title,
    total: s.questions.length,
    answered: s.questions.filter((q) => picks[q.id]).length,
    correct: s.questions.filter((q) => picks[q.id]?.choice === q.answerIndex).length,
  }));
  const missedKinds = base.byKind
    .filter((k) => k.correct < k.total)
    .sort((a, b) => a.correct / a.total - b.correct / b.total)
    .map((k) => k.kind);
  return { ...base, sections, missedKinds };
}

// ───────── 약점 지도 잇기 ─────────

const WINDOW = 8;
/** 한 유형에서 이 비율보다 적게 맞히면 약점으로 본다 */
const PASS_RATE = 0.6;

export const aptitudeWeaknessKey = (kind: AptitudeKind) => `aptitude:${kind}`;

export function kindOfWeakness(key: string): AptitudeKind | null {
  const k = key.startsWith('aptitude:') ? key.slice('aptitude:'.length) : '';
  return k in APTITUDE_LABEL ? (k as AptitudeKind) : null;
}

/** 적성 결과를 약점 지도에 쌓는다. 두 문제 이상 푼 유형만 본다 (한 문제로는 판단하기 이르다) */
export function updateWeaknessFromAptitude(map: WeaknessMap, result: AptitudeResult, at = new Date().toISOString()): WeaknessMap {
  const next: WeaknessMap = { ...map };
  for (const k of result.byKind) {
    if (k.total < 2) continue;
    const hit = k.correct / k.total < PASS_RATE;
    const key = aptitudeWeaknessKey(k.kind);
    const label = `${APTITUDE_LABEL[k.kind]} 문제를 자주 틀림`;
    const prev: WeaknessItem = next[key] ?? { key, kind: 'aptitude', label, severity: 0, hits: 0, seen: 0, lastSeen: at, history: [] };
    const history = [...prev.history, { at, hit }].slice(-WINDOW);
    next[key] = {
      ...prev,
      label,
      hits: prev.hits + (hit ? 1 : 0),
      seen: prev.seen + 1,
      lastSeen: hit ? at : prev.lastSeen,
      history,
      severity: Math.round((history.filter((h) => h.hit).length / history.length) * 100),
    };
  }
  return next;
}

export function aptitudeDrillHref(kinds: AptitudeKind[]): string {
  return `#/practice/aptitude/drill/${kinds.join(',')}`;
}

const DRILL_TIP: Record<AptitudeKind, string> = {
  sequence: '차이, 배수, 앞의 두 수 더하기 순서로 먼저 의심해 보면 빨리 풀려요.',
  arithmetic: '식을 세우기 전에 구하는 값의 단위부터 적으면 실수가 줄어요.',
  data: '증감률은 늘 "어디에서 얼마나"인지 분모를 먼저 확인해요.',
  logic: '조건문은 대우를 먼저 적어 두면 함정 보기를 거를 수 있어요.',
  verbal: '보기를 먼저 읽고 글에서 그 낱말을 찾으면 시간이 줄어요.',
  spatial: '한 칸만 골라 그 칸이 어디로 가는지 따라가면 덜 헷갈려요.',
  figure: '모양, 개수, 방향, 칠하기 중 줄마다 무엇이 바뀌는지 하나씩 지워 가요.',
  diagram: '기호마다 바뀌는 것이 자리인지 글자인지부터 나눠 보면 빨라요.',
};

/** 약점 지도의 적성 항목에서 바로 만들 수 있는 연습 과제 */
export function aptitudeQuestFor(w: WeaknessItem): Pick<Quest, 'title' | 'why' | 'category' | 'effort' | 'target' | 'doneWhen'> | null {
  const kind = kindOfWeakness(w.key);
  if (!kind) return null;
  return {
    category: 'practice',
    effort: '10분',
    target: w.label,
    title: `${APTITUDE_LABEL[kind]} 다시 풀기에서 5문제 중 4문제 맞히기`,
    why: DRILL_TIP[kind],
    doneWhen: '연습 탭에서 이 유형 다시 풀기 한 번 하기',
  };
}
