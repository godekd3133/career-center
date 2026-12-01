import { withJosa } from './jobs.ts';
import type { InterviewQuestion } from './schemas.ts';
import type { Goal } from './journey.ts';
import type { Experience } from './types.ts';

/**
 * 면접관이 찌를 곳 지도: 이 회사에 쓴 자소서를 문장마다 읽고, 면접관이 파고들 만한 곳에 밑줄과 짧은 이유를 단다.
 * - 규칙으로 잡는 것(여기): 출처 없는 숫자와 흐린 양, 큰 말, 내 몫이 흐린 "우리", 공고 자격요건과 이어지는데 얇은 문장,
 *   경험 카드, 표준 이력서, 같은 회사에 쓴 다른 자소서와 숫자가 다른 곳. 자소서가 없으면 경험 카드와 표준 이력서끼리 견준다(sourceMismatches).
 * - AI로 잡는 것(서버 probeMap.ts): 다른 문장이나 자료와 어긋나는 곳, 면접관 꼬리질문.
 * - 고친 문장을 대신 쓰지 않는다. 질문과 이유, 채울 재료가 있는 곳만 짚는다.
 * - AI가 짚은 문장은 문장 글을 들고 있어서, 글을 고쳐 그 문장이 사라지면 찌를 곳도 함께 사라진다(줄어든 수로 보여 준다).
 */

export type ProbeKind = 'number' | 'mismatch' | 'bigWord' | 'we' | 'thin';
export const PROBE_KINDS = ['number', 'mismatch', 'bigWord', 'we', 'thin'] as const satisfies readonly ProbeKind[];
/** 밑줄 옆 작은 꼬리표 */
export const PROBE_KIND_TEXT: Record<ProbeKind, string> = { number: '숫자', mismatch: '어긋남', bigWord: '큰 말', we: '내 몫', thin: '자격요건' };

export interface ProbeSentence {
  text: string;
  start: number;
  end: number;
}

export interface Probe {
  kind: ProbeKind;
  /** 찌를 문장 (자소서 글 그대로) */
  quote: string;
  /** 밑줄 칠 말. 문장 안에 있어야 하고, 없으면 문장 전체에 친다 */
  mark: string;
  /** 왜 파고드는지 한 문장 */
  reason: string;
  /** 면접관이 물을 질문 한두 개 */
  questions: string[];
  from: 'rule' | 'ai';
}

/**
 * 맞대어 볼 내 자료 (경험 카드, 표준 이력서, 같은 회사에 쓴 다른 자소서).
 * 빈곳을 채울 재료(probeMaterial)는 경험 카드와 표준 이력서에서만 찾는다
 */
export interface ProbeSource {
  /** letter: 같은 회사에 쓴 다른 자소서. title은 그 문항 */
  kind: 'card' | 'resume' | 'letter';
  title: string;
  text: string;
}

/** 자료 이름. 어긋남 이유에 쓴다 ("경험 카드 '학생회 축제'", "표준 이력서", "다른 자소서") */
export function sourceLabel(src: Pick<ProbeSource, 'kind' | 'title'>): string {
  const title = src.title.trim();
  const short = title.length > 18 ? `${title.slice(0, 18)}…` : title;
  if (src.kind === 'card') return `경험 카드 '${short}'`;
  if (src.kind === 'letter') return short ? `다른 자소서 '${short}'` : '다른 자소서';
  return '표준 이력서';
}

/** 경험 카드를 맞대어 볼 글로. 카드에 적힌 것만 */
export const cardProbeText = (c: Pick<Experience, 'role' | 'situation' | 'action' | 'result'>) => [c.role && `역할 ${c.role}`, c.situation, c.action, c.result].filter(Boolean).join('. ');

/** 경험 카드와 표준 이력서를 맞대어 볼 자료로 */
export function probeSources(cards: Experience[], resumeText: string): ProbeSource[] {
  return [...cards.map((c) => ({ kind: 'card' as const, title: c.title, text: cardProbeText(c) })), ...(resumeText.trim() ? [{ kind: 'resume' as const, title: '표준 이력서', text: resumeText }] : [])];
}

export interface ProbeContext {
  /** 공고 자격요건과 기술 (한 줄씩) */
  requirements: string[];
  sources: ProbeSource[];
}

/** 찌를 곳 하나에 짚어 줄 내 자료 한 줄 */
export interface ProbeMaterial {
  kind: 'card' | 'resume';
  title: string;
  line: string;
}

// ───────── 문장 나누기 ─────────

/** 자소서를 문장으로 나눈다. 위치를 함께 돌려줘서 화면이 원문 그대로 밑줄을 칠 수 있다 */
export function letterSentences(text: string): ProbeSentence[] {
  const out: ProbeSentence[] = [];
  const re = /[^.!?。\n]+(?:[.!?。]+["'”’)]?)?/g;
  for (const m of text.matchAll(re)) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const t = raw.trim();
    if (t.length < 2) continue;
    const start = (m.index ?? 0) + lead;
    out.push({ text: t, start, end: start + t.length });
  }
  return out;
}

const squash = (s: string) => s.toLowerCase().replace(/[\s.,!?…~"'“”‘’()[\]·:;-]/g, '');

/** AI나 지난번에 짚은 문장이 지금 글의 어느 문장인지. 고쳐서 사라졌으면 null */
export function findSentence(sentences: ProbeSentence[], quote: string): ProbeSentence | null {
  const q = squash(quote);
  if (q.length < 4) return null;
  return sentences.find((s) => squash(s.text) === q) ?? sentences.find((s) => squash(s.text).includes(q) || (q.includes(squash(s.text)) && squash(s.text).length >= 8)) ?? null;
}

// ───────── 낱말 ─────────

const JOSA = /(으로서|으로|에서|에게|까지|부터|이나|이며|이고|하는|하고|하여|해서|했던|했고|했습니다|합니다|입니다|이란|라는|와의|과의|을|를|이|가|은|는|의|에|와|과|도|로|만)$/;
const STOP = new Set(
  '경험 경험이 이상 능력 역량 우대 업무 관련 있는 있으신 보유 가능 가능한 분 등 및 대한 위한 이해 이해도 기반 활용 능숙 경력 년 신입 학력 전공 자격 사항 필수 지원 대졸 졸업 예정 사람 분야 다양한 원활한 적극적 적극적인 기본 기본적인 갖춘 가진 해당 우리 저는 제가 저희 통해 위해 그리고 또한 하는 했던 했습니다 합니다 있습니다 이를 그때 당시 바탕 바탕으로 생각 노력'.split(' '),
);

/** 문장에서 맞대어 볼 낱말 (영문 기술 이름, 두 글자 넘는 우리말 낱말) */
export function probeKeywords(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/[A-Za-z][A-Za-z0-9+#.]*[A-Za-z0-9+#]|[A-Za-z]/g)) if (m[0].length >= 2) out.add(m[0].toLowerCase());
  for (const raw of text.split(/[^가-힣]+/)) {
    let w = raw;
    for (let i = 0; i < 2 && w.length > 2 && JOSA.test(w); i++) w = w.replace(JOSA, '');
    if (w.length >= 2 && w.length <= 8 && !STOP.has(w) && !STOP.has(raw)) out.add(w);
  }
  return [...out];
}

// ───────── 규칙 ─────────

const ACHIEVE = /(증가|감소|향상|개선|달성|늘|줄였|줄었|줄어|올렸|올랐|높였|높아|낮췄|낮아|단축|절감|성장|기록했|확보|유치|매출|전환율|만족도|상승|하락|최소화|극대화|효율)/;
const SOURCED = /(측정|집계|기준으로|GA|구글 애널리틱스|데이터로|로그|설문|대시보드|리포트|보고서|비교했|확인했|전년|전월|대비)/i;
const VAGUE = /(대폭|크게|많은|다수의?|수많은|상당히|상당한|눈에 띄게|획기적으로|몇 배|수십|수백|수천|여러 차례|높은 성과|좋은 성과|좋은 결과|큰 성과)/;
const BIG = /(주도(?:적|했|하여|해|하며|한)?|혁신(?:적)?|리더십|이끌었|이끌어|이끌며|총괄|도맡|획기적|완벽(?:하게|히)?|성공적으로|전문가|최고의)/;
const WE = /(우리\s*팀|저희\s*팀|우리가|저희가|우리는|저희는|팀원들과|동료들과|팀이|팀원\s*모두|다\s*같이|다같이)/;
const ME = /(제가|저는|내가|나는|저의|제\s*역할|맡은|담당)/;
const THIN = /(경험이 있|할 수 있|능숙|익숙|다룰 수|활용할 수|역량을 갖추|자신 있|자신이 있|관심이 많|관심을 가지|잘 압니다|이해하고 있|배운 적|공부했|수강했|접해)/;
const UNIT_NUM = /(\d+(?:[.,]\d+)?)\s*(%|퍼센트|명|개월|배|건|만\s*원|억\s*원|원|시간|번|회|팩|개)/g;

/** 숫자로 끝나면 읽는 소리로 받침을 본다 (영, 일, 삼, 육, 칠, 팔은 받침이 있다) */
function josa(word: string, batchim: string, none: string): string {
  const w = word.trim();
  if (/[013678]$/.test(w)) return w + batchim;
  if (/[2459%]$/.test(w)) return w + none;
  return withJosa(w, batchim, none);
}

/** 큰 말의 밑말: "주도했" → "주도", "이끌었" → "이끌다" */
const bigBase = (w: string) => (/^이끌/.test(w) ? '이끌다' : /^획기적/.test(w) ? '획기적' : w.replace(/(적으로|적|했|하여|해|하며|한|하게|히|의)$/, ''));

function bigQuestions(base: string): string[] {
  if (/주도|이끌|총괄|도맡|리더십/.test(base))
    return [`'${base}'${josa(base, '이라고', '라고').slice(base.length)} 쓰셨는데, 그때 직접 정한 일 하나를 말해 주세요.`, '반대하거나 따라오지 않은 사람이 있었다면 어떻게 했나요?'];
  if (/혁신|획기적/.test(base)) return ['무엇이 전과 달라졌는지 하나만 짚어 주세요.', '그 방법을 처음 떠올린 건 누구였나요?'];
  return [`'${base}'${josa(base, '이라고', '라고').slice(base.length)} 할 만한 이유를 무엇으로 보여 줄 수 있나요?`, '아쉬웠던 점은 없었나요?'];
}

function numberProbe(s: string): Probe | null {
  const digit = s.match(/\d+(?:[.,]\d+)?\s*(%|퍼센트|배|명|건|만\s*원|억\s*원|원|시간|개월|위)?/);
  if (digit && ACHIEVE.test(s) && !SOURCED.test(s))
    return {
      kind: 'number',
      quote: s,
      mark: digit[0].trim(),
      reason: '성과 숫자가 나오면 면접관은 어떻게 쟀는지부터 물어요.',
      questions: [`${josa(digit[0].trim(), '은', '는')} 무엇과 비교해서 어떻게 잰 숫자인가요?`, '그 숫자에서 내 몫은 어디까지였나요?'],
      from: 'rule',
    };
  const vague = s.match(VAGUE);
  if (!digit && vague && ACHIEVE.test(s))
    return {
      kind: 'number',
      quote: s,
      mark: vague[0],
      reason: `'${vague[0]}'${josa(vague[0], '이', '가').slice(vague[0].length)} 얼마만큼인지 숫자로 물어볼 수 있어요.`,
      questions: [`'${vague[0]}'라고 하셨는데, 전과 후가 각각 얼마였나요?`, '그 변화를 어떻게 확인하셨어요?'],
      from: 'rule',
    };
  return null;
}

function bigProbe(s: string): Probe | null {
  const m = s.match(BIG);
  if (!m) return null;
  const base = bigBase(m[0]);
  return { kind: 'bigWord', quote: s, mark: m[0], reason: `'${base}'처럼 큰 말은 면접관이 바로 확인하고 싶어 해요.`, questions: bigQuestions(base), from: 'rule' };
}

function weProbe(s: string): Probe | null {
  const m = s.match(WE);
  if (!m || ME.test(s)) return null;
  return {
    kind: 'we',
    quote: s,
    mark: m[0],
    reason: '팀이 한 일로 읽혀요. 그중 내가 맡은 몫을 물어볼 수 있어요.',
    questions: ['그 일에서 직접 맡은 부분은 어디까지였나요?', '내가 빠졌다면 결과가 어떻게 달라졌을까요?'],
    from: 'rule',
  };
}

/** 공고 요건 한 줄과 그 낱말들 */
function requirementWords(requirements: string[]): { line: string; words: string[] }[] {
  return requirements
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ line, words: probeKeywords(line) }));
}

function thinProbe(s: string, reqs: { line: string; words: string[] }[]): Probe | null {
  if (/\d/.test(s)) return null;
  if (!THIN.test(s) && s.length >= 35) return null;
  const flat = squash(s);
  for (const r of reqs) {
    const word = r.words.find((w) => flat.includes(squash(w)));
    if (!word) continue;
    const mark = s.match(new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'))?.[0] ?? '';
    const short = r.line.length > 30 ? `${r.line.slice(0, 30)}…` : r.line;
    return {
      kind: 'thin',
      quote: s,
      mark,
      reason: `공고의 '${short}'와 이어지는 문장인데, 언제 어디서 해 봤는지가 안 보여요.`,
      questions: [`'${mark || word}', 실제로 써 본 일 하나를 처음부터 끝까지 말해 주세요.`, '그때 막혔던 점과 어떻게 풀었는지도 궁금해요.'],
      from: 'rule',
    };
  }
  return null;
}

const unitKey = (u: string) => u.replace(/\s+/g, '').replace('퍼센트', '%');
const numKey = (n: string) => n.replace(/,/g, '');

// 숫자 앞에 붙지만 무엇을 셌는지는 아닌 말 ("정확히 3배", "평균 9팩", "게시물보다 2배")
const NOT_COUNTED = /^(정확히|약|총|무려|거의|대략|딱|평균|모두|겨우|단|최대|최소|한|매주|매일|매달|하루|일주일에|주에|예전|이전|지난)$|보다$/;

/**
 * 숫자가 무엇을 센 것인지(숫자 바로 앞 낱말). "방문객을 500명"이면 "방문객".
 * - "1,200명에서 3,400명"처럼 앞 낱말이 숫자면 그 앞으로 간다 (둘 다 "팔로워"를 센 숫자)
 * - "정확히", "평균", "~보다"처럼 센 것이 아닌 말은 건너뛴다
 * - "저장 수"처럼 한 글자 낱말이면 앞 낱말을 붙인다 ("저장수")
 * - 그래도 모르면 빈 값 (무엇을 셌는지 모르면 견주지 않는다)
 */
function countedWord(text: string, at: number): string {
  const words = text.slice(0, at).trim().split(/\s+/);
  const strip = (w: string) => w.replace(/[^\p{L}]/gu, '').replace(/(에서|으로|까지|은|는|이|가|을|를|의|에|로|와|과|도|만)$/, '');
  for (let i = words.length - 1, steps = 0; i >= 0 && steps < 4; i--, steps++) {
    const w = words[i];
    if (/\d/.test(w) || NOT_COUNTED.test(w)) continue;
    const c = strip(w);
    if (c.length >= 2) return c;
    if (c.length === 1 && i > 0 && !/\d/.test(words[i - 1])) {
      const prev = strip(words[i - 1]);
      return prev.length >= 1 ? prev + c : '';
    }
    return '';
  }
  return '';
}

const unitNums = (text: string) => [...text.matchAll(UNIT_NUM)].map((m) => ({ raw: m[0], n: numKey(m[1]), u: unitKey(m[2]), what: countedWord(text, m.index ?? 0) }));

/** 문장 숫자와 다르게 적힌 내 자료의 숫자 */
export interface NumberConflict {
  /** 문장에 쓴 숫자 ("5,400명") */
  mine: string;
  /** 자료에 적힌 숫자 ("3,400명") */
  theirs: string;
  source: ProbeSource;
}

/**
 * 같은 것을 센 숫자가 내 자료에 다르게 적혀 있는지. 어긋남(mismatch)은 이것이 있을 때만 짚는다.
 * - 단위와 센 것이 같은 숫자끼리만 견준다 ("부원 9명"과 "인터뷰 12명"은 다른 숫자)
 * - 자료 어딘가에 같은 숫자가 있으면 어긋난 게 아니다
 * - minShared: 같은 이야기인지 볼 때 자료와 겹쳐야 하는 낱말 수 (규칙은 2, AI가 이미 어긋남이라고 짚은 문장은 1)
 */
export function numberConflict(s: string, sources: ProbeSource[], minShared = 2): NumberConflict | null {
  const mine = unitNums(s);
  if (!mine.length) return null;
  const words = probeKeywords(s.replace(UNIT_NUM, ' '));
  for (const src of sources) {
    // 같은 이야기인지는 자료 전체에서 낱말이 겹치는지로, 숫자는 그중 낱말이 겹치는 문장에서 찾는다
    if (words.filter((w) => squash(src.text).includes(squash(w))).length < minShared) continue;
    const all = unitNums(src.text);
    for (const line of letterSentences(src.text)) {
      if (!words.some((w) => squash(line.text).includes(squash(w)))) continue;
      const theirs = unitNums(line.text);
      for (const a of mine) {
        if (!a.what || all.some((b) => b.u === a.u && b.n === a.n)) continue;
        const same = theirs.filter((b) => b.u === a.u && b.what && (b.what.includes(a.what) || a.what.includes(b.what)));
        if (!same.length || same.some((b) => b.n === a.n)) continue;
        // "1,200명에서 5,400명"과 "1,200명에서 3,400명"이면 둘째끼리 견준다
        const order = mine.filter((b) => b.u === a.u && b.what === a.what).indexOf(a);
        return { mine: a.raw, theirs: same[Math.min(Math.max(order, 0), same.length - 1)].raw, source: src };
      }
    }
  }
  return null;
}

/** 내 자료에 같은 이야기가 다른 숫자로 적혀 있는 곳 */
function mismatchProbe(s: string, sources: ProbeSource[]): Probe | null {
  const c = numberConflict(s, sources);
  return c ? conflictProbe(s, c) : null;
}

function conflictProbe(s: string, c: NumberConflict): Probe {
  const where = sourceLabel(c.source);
  return {
    kind: 'mismatch',
    quote: s,
    mark: c.mine,
    reason: `${where}에는 ${josa(c.theirs, '으로', '로')} 적혀 있어요. 면접관이 둘을 함께 보면 어느 쪽이 맞는지 물어요.`,
    questions: [`${josa(c.mine, '이라고', '라고')} 쓰셨는데, 다른 서류에는 ${josa(c.theirs, '으로', '로')} 되어 있네요. 어느 쪽이 맞나요?`],
    from: 'rule',
  };
}

/** 규칙으로 잡는 찌를 곳. 한 문장에 종류마다 하나씩 */
export function ruleProbes(text: string, ctx: ProbeContext): Probe[] {
  const reqs = requirementWords(ctx.requirements);
  const out: Probe[] = [];
  for (const { text: s } of letterSentences(text)) {
    const found = [mismatchProbe(s, ctx.sources), numberProbe(s), bigProbe(s), weProbe(s), thinProbe(s, reqs)].filter((p): p is Probe => !!p);
    // 같은 숫자를 두 번 찌르지 않는다: 어긋남이 잡히면 숫자 질문은 뺀다
    const hasMismatch = found.some((p) => p.kind === 'mismatch');
    out.push(...found.filter((p) => !(hasMismatch && p.kind === 'number')));
  }
  return out;
}

/** 경험 카드에서 짚은 어긋남. source는 그 문장이 적힌 카드 */
export type SourceProbe = Probe & { source: ProbeSource };

/**
 * 자소서 없이 내 자료끼리 어긋난 곳: 경험 카드의 숫자가 표준 이력서에 다르게 적힌 곳. 카드마다 하나.
 * 카드 문장은 짧아서(결과만 한 줄) 같은 이야기인지는 카드 제목과 글 전체의 낱말로 보고, 밑줄은 그 숫자가 든 문장에 친다
 */
export function sourceMismatches(sources: ProbeSource[]): SourceProbe[] {
  const resumes = sources.filter((s) => s.kind === 'resume');
  if (!resumes.length) return [];
  const out: SourceProbe[] = [];
  for (const card of sources) {
    if (card.kind !== 'card') continue;
    const c = numberConflict([card.title, card.text].filter(Boolean).join('. '), resumes);
    if (!c) continue;
    const quote = letterSentences(card.text).find((l) => l.text.includes(c.mine))?.text ?? c.mine;
    out.push({ ...conflictProbe(quote, c), source: card });
  }
  return out;
}

const keyOf = (p: Pick<Probe, 'quote' | 'kind'>) => `${squash(p.quote)}|${p.kind}`;

/**
 * 규칙과 AI가 짚은 곳을 지금 글에 맞춰 합친다.
 * - AI가 짚은 문장이 지금 글에 없으면(고쳤으면) 뺀다
 * - 같은 문장의 같은 종류는 하나로: 밑줄은 규칙 것을, 질문은 AI 것을 앞에 둔다
 * - 글 순서대로
 */
export function mergeProbes(text: string, rule: Probe[], ai: Probe[]): Probe[] {
  const sentences = letterSentences(text);
  const byKey = new Map<string, Probe>();
  for (const p of rule) byKey.set(keyOf(p), p);
  for (const a of ai) {
    const s = findSentence(sentences, a.quote);
    if (!s) continue;
    const at = { ...a, quote: s.text, mark: a.mark && s.text.includes(a.mark) ? a.mark : '' };
    const k = keyOf(at);
    const had = byKey.get(k);
    if (had) byKey.set(k, { ...had, questions: [...new Set([...at.questions, ...had.questions])].slice(0, 2) });
    else byKey.set(k, { ...at, questions: at.questions.slice(0, 2) });
  }
  const pos = (p: Probe) => sentences.findIndex((s) => s.text === p.quote);
  return [...byKey.values()].filter((p) => pos(p) >= 0).sort((a, b) => pos(a) - pos(b) || PROBE_KINDS.indexOf(a.kind) - PROBE_KINDS.indexOf(b.kind));
}

/**
 * 찌를 곳을 채울 재료가 내 경험 카드나 표준 이력서에 있는지. 낱말이 둘 넘게 겹치는 문장 하나를 고른다.
 * 숫자를 묻는 곳이면 숫자가 든 문장을 먼저. 자소서에 이미 쓴 문장은 재료로 치지 않는다.
 */
export function probeMaterial(probe: Pick<Probe, 'quote' | 'kind'>, sources: ProbeSource[], letter = ''): ProbeMaterial | null {
  const words = probeKeywords(probe.quote);
  if (!words.length) return null;
  const inLetter = squash(letter);
  let best: (ProbeMaterial & { score: number }) | null = null;
  for (const src of sources) {
    if (src.kind === 'letter') continue;
    for (const line of letterSentences(src.text)) {
      const flat = squash(line.text);
      if (flat.length < 6 || (inLetter && inLetter.includes(flat))) continue;
      const shared = words.filter((w) => flat.includes(squash(w))).length;
      if (shared < 2) continue;
      const wantsNumber = probe.kind === 'number' || probe.kind === 'thin';
      const score = shared + (wantsNumber && /\d/.test(line.text) ? 2 : 0) + (probe.kind === 'we' && /(제가|저는|맡|담당|역할)/.test(line.text) ? 2 : 0);
      if (!best || score > best.score) best = { kind: src.kind === 'card' ? 'card' : 'resume', title: src.title, line: line.text.slice(0, 120), score };
    }
  }
  return best && { kind: best.kind, title: best.title, line: best.line };
}

// ───────── 이 목표의 자소서 ─────────

export interface ProbeLetter {
  /** form-<문항 id> 또는 tailor-<고친 글 id> */
  key: string;
  question: string;
  text: string;
  /** 이 글을 고치러 갈 곳 */
  editHref: string;
}

/** 이 회사에 쓴 자소서. 양식에 맞춰 쓴 답이 먼저, 그다음 공고에 맞춰 고친 글. 같은 글은 한 번만 */
export function probeLetters(goal: Pick<Goal, 'id' | 'formRewrite' | 'tailored'>): ProbeLetter[] {
  const out: ProbeLetter[] = [];
  const seen = new Set<string>();
  const add = (key: string, question: string, text: string, editHref: string) => {
    const t = text.trim();
    const k = squash(t).slice(0, 80);
    if (t.length < 20 || seen.has(k)) return;
    seen.add(k);
    out.push({ key, question: question.trim(), text: t, editHref });
  };
  for (const it of goal.formRewrite?.items ?? []) add(`form-${it.id}`, it.question, it.text, `#/goal/${goal.id}/form`);
  for (const t of goal.tailored ?? []) add(`tailor-${t.id}`, t.question, t.text, `#/goal/${goal.id}/tailor`);
  return out;
}

/** 공고 자격요건과 기술: 나와 비교하기의 요건(인재상 빼고)과 공고에 적힌 기술 */
export function probeRequirements(goal: Pick<Goal, 'roadmap' | 'posting'>): string[] {
  const reqs = (goal.roadmap?.gaps ?? []).filter((g) => g.kind === 'requirement').map((g) => g.target);
  return [...new Set([...reqs, ...(goal.posting?.skills ?? [])])].slice(0, 20);
}

// ───────── 모의면접으로 넘길 어긋남 ─────────

/** 모의면접 질문을 만들 때 서버에 넘기는 서류끼리 어긋난 곳 한 줄 */
export interface MismatchNote {
  /** 어긋난 숫자가 든 내 문장 */
  quote: string;
  /** 어느 자료에 어떤 숫자로 적혀 있는지 */
  reason: string;
  /** 면접관이 물을 질문 (AI가 끝내 못 넣으면 이대로 넣는다) */
  question: string;
}

const clipTo = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/**
 * 이 목표의 서류끼리 어긋난 곳. 모의면접 질문 하나가 이 중 하나를 묻게 한다.
 * - 이 회사에 쓴 자소서마다: 규칙(경험 카드, 표준 이력서, 같은 회사에 쓴 다른 자소서와 숫자 견주기)과 찌를 곳 지도에 저장한 AI 어긋남
 * - 경험 카드와 표준 이력서끼리 (자소서가 없어도)
 * - 같은 문장은 한 번만, 많아야 max개. 서버로 보내는 양을 줄이려고 글을 자른다
 */
export function goalMismatches(goal: Pick<Goal, 'id' | 'formRewrite' | 'tailored' | 'probeMap'>, mine: { cards: Experience[]; resumeText: string }, max = 3): MismatchNote[] {
  const base = probeSources(mine.cards, mine.resumeText);
  const letters = probeLetters(goal);
  const found: Probe[] = [];
  for (const l of letters) {
    const others: ProbeSource[] = letters.filter((o) => o.key !== l.key).map((o) => ({ kind: 'letter', title: o.question, text: o.text }));
    const rule = ruleProbes(l.text, { requirements: [], sources: [...base, ...others] }).filter((p) => p.kind === 'mismatch');
    const ai = (goal.probeMap?.letters[l.key]?.ai ?? []).filter((p) => p.kind === 'mismatch');
    found.push(...mergeProbes(l.text, rule, ai).filter((p) => p.kind === 'mismatch'));
  }
  found.push(...sourceMismatches(base));
  const out: MismatchNote[] = [];
  const seen = new Set<string>();
  for (const p of found) {
    const k = squash(p.quote);
    if (seen.has(k) || !p.questions[0]) continue;
    seen.add(k);
    out.push({ quote: clipTo(p.quote, 200), reason: clipTo(p.reason, 200), question: clipTo(p.questions[0], 200) });
    if (out.length >= max) break;
  }
  return out;
}

// ───────── 저장과 줄어든 수 ─────────

export interface ProbeLetterState {
  /** AI가 짚은 곳 (문장 글을 들고 있다) */
  ai: Probe[];
  aiAt?: string;
  /** 처음 본 찌를 곳 수. AI 없이 셌으면 AI가 처음 짚을 때 다시 센다 */
  baseline?: { count: number; withAi: boolean; at: string };
}

export interface ProbeMapState {
  letters: Record<string, ProbeLetterState>;
}

/** 처음 수를 정한다. 이미 AI로 센 처음 수가 있으면 그대로 둔다 */
export function withBaseline(state: ProbeLetterState | undefined, count: number, withAi: boolean, at = new Date().toISOString()): ProbeLetterState {
  const s = state ?? { ai: [] };
  if (s.baseline && (s.baseline.withAi || !withAi)) return s;
  return { ...s, baseline: { count, withAi, at } };
}

/** 처음보다 몇 곳 줄었는지 (늘었거나 같으면 0) */
export const probesFixed = (state: ProbeLetterState | undefined, now: number) => Math.max(0, (state?.baseline?.count ?? now) - now);

// ───────── 연습으로 잇기 ─────────

/** 찌를 곳의 질문을 모의면접 질문으로 */
export function probeSessionQuestions(probes: Probe[], max = 6): InterviewQuestion[] {
  const out: InterviewQuestion[] = [];
  for (const p of probes) {
    for (const q of p.questions) {
      if (out.length >= max || out.some((x) => x.text === q)) continue;
      out.push({
        id: `probe${out.length + 1}`,
        text: q,
        category: 'experience',
        intent: `자소서에 쓴 "${p.quote.slice(0, 40)}"를 확인하는 질문`,
        traitsProbed: [],
        timeLimitSec: 90,
        fromPastQuestion: false,
        basis: '내 자소서 문장에서 나온 질문이에요',
        askedBy: null,
      });
    }
  }
  return out;
}

// ───────── AI 응답 모양 ─────────

