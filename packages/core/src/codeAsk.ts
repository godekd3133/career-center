import { z } from 'zod';
import type { CompanyInsight, InterviewQuestion } from './schemas.ts';

/**
 * 내 코드로 기술면접: 공개 GitHub 저장소에서 내가 고른 파일만 읽고, 면접관처럼 "왜 이렇게 짰어요?"를 묻는다.
 * - 저장소 목록과 파일은 앱이 GitHub에서 직접 받는다. 서버로는 고른 파일만 보낸다
 * - 팀 저장소는 내 커밋이 닿은 파일만 먼저 보여 주고, 팀원이 짠 코드를 나에게 묻지 않게 한다
 * - Unity 씬, 프리팹, 에셋 설정은 읽지 않는다. 그 값에 기대는 코드는 추측하지 않고 "인스펙터에서 정했어요?"라고 묻는다
 * - 어떤 질문을 할지는 AI가 정한다. 여기서는 주소 읽기, 파일 거르기와 고르기, 질문 다듬기, 모의면접 질문으로 바꾸기만 한다
 */

export interface RepoRef {
  owner: string;
  repo: string;
  /** 주소에 브랜치가 있으면 그 브랜치. 없으면 저장소 기본 브랜치를 쓴다 */
  branch?: string;
  /** 주소가 폴더를 가리키면 그 폴더 아래만 본다 */
  path?: string;
}

const NAME = /^[A-Za-z0-9_.-]{1,100}$/;

/** "github.com/owner/repo", "https://github.com/owner/repo/tree/main/Assets", "owner/repo" 를 읽는다. GitHub 주소가 아니면 null */
export function parseRepoUrl(input: string): RepoRef | null {
  let s = input.trim().replace(/^git@github\.com:/i, 'github.com/');
  s = s.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  if (/^github\.com\//i.test(s)) s = s.slice('github.com/'.length);
  else if (s.includes('.') && s.split('/')[0].includes('.')) return null;
  s = s.split(/[?#]/)[0].replace(/\/+$/, '');
  const parts = s.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, '');
  if (!NAME.test(owner) || !NAME.test(repo)) return null;
  const ref: RepoRef = { owner, repo };
  if ((parts[2] === 'tree' || parts[2] === 'blob') && parts[3]) {
    ref.branch = decodeURIComponent(parts[3]);
    const rest = parts.slice(4).map(decodeURIComponent).join('/');
    if (rest) ref.path = rest;
  }
  return ref;
}

/** 면접에서 물을 만한 코드 파일 */
const CODE_EXT = /\.(cs|cpp|cc|cxx|c|h|hpp|hh|inl|ts|tsx|js|jsx|mjs|py|java|kt|kts|go|rs|swift|m|mm|lua|gd|hlsl|glsl|shader|compute|usf|ush|rb|php|dart|scala|ex|exs)$/i;
/** 빌드 결과, 외부 패키지, 엔진이 만든 폴더. 내가 짠 코드가 아니다 */
const SKIP_DIR = /(^|\/)(\.git|\.github|\.vscode|\.idea|Library|Temp|Obj|obj|Build|Builds|build|Logs|UserSettings|node_modules|vendor|third_?party|ThirdParty|External|Plugins|Packages|TextMesh Pro|Binaries|Intermediate|DerivedDataCache|Saved|dist|out|bin|target|Pods|\.gradle)(\/|$)/;
/** Unity와 Unreal이 에디터에서 정한 값을 담는 파일. 읽지 않고, 있다는 것만 알린다 */
const SETTING_EXT = /\.(unity|prefab|asset|mat|anim|controller|overrideController|playable|uasset|umap)$/i;
/** 자동으로 만든 코드 */
const GENERATED = /(\.g\.cs|\.designer\.cs|\.Designer\.cs|AssemblyInfo\.cs|\.min\.js|\.d\.ts|_pb2\.py|\.pb\.(go|cc|h))$/;

/** 한 파일에서 보내는 최대 글자 수. 넘으면 앞부분만 보낸다 */
export const CODE_FILE_MAX = 14000;
/** 한 번에 고를 수 있는 파일 수 */
export const CODE_PICK_MAX = 6;
/** 서버로 보내는 코드 전체 글자 수 */
export const CODE_TOTAL_MAX = 40000;
/** 한 번에 만드는 질문 수 */
export const CODE_QUESTION_COUNT = 5;

export interface TreeEntry {
  path: string;
  type: 'blob' | 'tree' | string;
  size?: number;
}

export interface CodeFile {
  path: string;
  size: number;
  /** 내 커밋이 이 파일에 더한 줄 수. 내 커밋을 못 봤으면 없음 */
  mine?: number;
}

/** 저장소 목록에서 면접에서 물을 만한 코드 파일만 남긴다 (큰 파일부터) */
export function codeFiles(tree: TreeEntry[], under?: string): CodeFile[] {
  const base = under ? under.replace(/\/+$/, '') + '/' : '';
  return tree
    .filter((t) => t.type === 'blob' && (!base || t.path.startsWith(base)) && CODE_EXT.test(t.path) && !SKIP_DIR.test(t.path) && !GENERATED.test(t.path) && !/\.meta$/i.test(t.path))
    .filter((t) => (t.size ?? 0) > 0 && (t.size ?? 0) < 400_000)
    .map((t) => ({ path: t.path, size: t.size ?? 0 }))
    .sort((a, b) => b.size - a.size);
}

/** Unity 프로젝트인지 (Assets와 ProjectSettings가 있으면) */
export function isUnityRepo(tree: TreeEntry[]): boolean {
  const has = (dir: string) => tree.some((t) => t.path === dir || t.path.startsWith(dir + '/') || t.path.includes('/' + dir + '/'));
  return has('Assets') && has('ProjectSettings');
}

/** 씬, 프리팹 같은 에디터 설정 파일 수 */
export function settingFileCount(tree: TreeEntry[]): number {
  return tree.filter((t) => t.type === 'blob' && SETTING_EXT.test(t.path) && !SKIP_DIR.test(t.path)).length;
}

/** 내 커밋에서 바뀐 파일과 더한 줄 수를 파일 목록에 붙인다 */
export function markMine(files: CodeFile[], touched: Record<string, number>): CodeFile[] {
  return files.map((f) => (f.path in touched ? { ...f, mine: touched[f.path] } : f));
}

/**
 * 처음에 골라 둘 파일: 내 커밋이 많이 닿은 파일, 없으면 큰 파일부터 3개.
 * 큰 파일에 매니저, 싱글톤처럼 구조 질문이 나올 곳이 많다
 */
export function suggestFiles(files: CodeFile[], count = 3): string[] {
  const mine = files.filter((f) => (f.mine ?? 0) > 0);
  const pool = mine.length ? [...mine].sort((a, b) => (b.mine ?? 0) - (a.mine ?? 0) || b.size - a.size) : files;
  const picked: string[] = [];
  let total = 0;
  for (const f of pool) {
    if (picked.length >= count) break;
    const cost = Math.min(f.size, CODE_FILE_MAX);
    if (total + cost > CODE_TOTAL_MAX) continue;
    picked.push(f.path);
    total += cost;
  }
  return picked;
}

/** 파일이 너무 길면 앞부분만 남기고 잘랐다고 적는다 */
export function trimCode(text: string, max = CODE_FILE_MAX): { text: string; cut: boolean } {
  const clean = text.replace(/\r\n?/g, '\n');
  if (clean.length <= max) return { text: clean, cut: false };
  const head = clean.slice(0, max);
  const lastLine = head.lastIndexOf('\n');
  return { text: (lastLine > max * 0.8 ? head.slice(0, lastLine) : head) + '\n// ...(이 뒤는 길어서 보내지 않았어요)', cut: true };
}

/** 서버로 보내는 파일 하나 */
export interface PickedCode {
  path: string;
  text: string;
  /** 내 커밋이 닿은 파일인지. 내 커밋을 안 봤으면 모두 true */
  mine: boolean;
  /** 사용자가 적어 둔 한 줄 (예: "수치는 프리팹에서 정해요") */
  note: string;
}

/** 꼬리질문과 평가 때 면접관이 볼 코드 묶음. 줄 번호를 붙여 "몇 번째 줄"로 짚을 수 있게 한다 */
export function codeContext(files: PickedCode[], opts: { repo: string; unity: boolean; max?: number }): string {
  const max = opts.max ?? 24000;
  const per = Math.max(2000, Math.floor(max / Math.max(1, files.length)));
  const blocks = files.map((f) => {
    const { text } = trimCode(f.text, per);
    const numbered = text
      .split('\n')
      .map((l, i) => `${String(i + 1).padStart(4)}| ${l}`)
      .join('\n');
    return `### ${f.path}${f.mine ? '' : ' (팀원이 주로 짠 파일)'}${f.note.trim() ? `\n지원자 메모: ${f.note.trim().slice(0, 200)}` : ''}\n${numbered}`;
  });
  return `저장소: ${opts.repo}${opts.unity ? ' (Unity 프로젝트, 씬과 프리팹 설정은 받지 않았어요)' : ''}\n${blocks.join('\n\n')}`.slice(0, max + 2000);
}

/** 코드 질문의 종류: 구조, 다른 방법과 비교, 다시 짠다면, 성능과 메모리, 에디터 설정 확인 */
export const CodeQuestionKind = z.enum(['structure', 'tradeoff', 'redo', 'perf', 'setting']);
export type CodeQuestionKind = z.infer<typeof CodeQuestionKind>;

export const CODE_KIND_LABEL: Record<CodeQuestionKind, string> = {
  structure: '구조',
  tradeoff: '다른 방법과 비교',
  redo: '다시 짠다면',
  perf: '성능과 메모리',
  setting: '에디터 설정',
};

export const CodeQuestions = z.object({
  questions: z.array(
    z.object({
      kind: CodeQuestionKind,
      file: z.string().describe('질문이 짚는 파일 경로. 받은 파일 경로 그대로'),
      quote: z.string().describe('그 파일에서 글자 그대로 옮긴 코드 한 줄이나 이름 (80자 안쪽). 예: "public static BattleManager Instance"'),
      question: z.string().describe('면접관이 소리 내어 묻는 말. 하나만 묻는 구어 존댓말, 60자 안팎. 클래스와 함수 이름은 코드 그대로'),
      intent: z.string().describe('이 질문으로 확인하려는 것 한 문장'),
    }),
  ),
});
export type CodeQuestions = z.infer<typeof CodeQuestions>;
export type CodeQuestion = CodeQuestions['questions'][number];

const squash = (s: string) => s.replace(/\s+/g, '');

/** quote가 그 파일에 실제로 있는지 (띄어쓰기는 무시) */
export function quoteInCode(quote: string, code: string): boolean {
  const q = squash(quote);
  return q.length >= 3 && squash(code).includes(q);
}

const KIND_ORDER: Record<CodeQuestionKind, number> = { structure: 0, setting: 1, tradeoff: 2, redo: 3, perf: 4 };

/**
 * AI가 만든 코드 질문을 다듬는다.
 * - 받지 않은 파일이나 코드에 없는 줄을 짚은 질문은 버린다 (없는 코드를 있다고 묻지 않게)
 * - 팀원이 주로 짠 파일은 내 파일이 하나라도 있으면 묻지 않는다
 * - 구조 → 설정 확인 → 비교 → 다시 짠다면 → 성능 순서로, 같은 줄을 두 번 짚지 않게
 */
export function cleanCodeQuestions(list: CodeQuestion[], files: PickedCode[], count = CODE_QUESTION_COUNT): CodeQuestion[] {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const anyMine = files.some((f) => f.mine);
  const seen = new Set<string>();
  const out: CodeQuestion[] = [];
  for (const q of list) {
    const file = byPath.get(q.file.trim()) ?? files.find((f) => f.path.endsWith('/' + q.file.trim().replace(/^\/+/, '')));
    const question = q.question.replace(/\s+/g, ' ').trim();
    const quote = q.quote.trim().replace(/^["'`]+|["'`]+$/g, '');
    if (!file || !question || question.length > 160) continue;
    if (anyMine && !file.mine) continue;
    if (!quoteInCode(quote, file.text)) continue;
    const key = squash(quote);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...q, file: file.path, quote: quote.slice(0, 120), question, intent: q.intent.trim() });
  }
  return out
    .map((q, i) => ({ q, i }))
    .sort((a, b) => KIND_ORDER[a.q.kind] - KIND_ORDER[b.q.kind] || a.i - b.i)
    .map((x) => x.q)
    .slice(0, count);
}

const shortPath = (p: string) => p.split('/').slice(-2).join('/');

/** 코드 질문을 모의면접 질문으로. 질문 아래 "이 질문은 어디를 보고 했는지"를 파일과 줄로 보여 준다 */
export function codeSessionQuestions(list: CodeQuestion[]): InterviewQuestion[] {
  return list.map((q, i) => ({
    id: `code${i + 1}`,
    text: q.question,
    category: 'technical',
    // 보고서에 "의도"로 보이는 말이라 짧게 둔다. 어느 코드를 보고 물었는지는 basis와 target.codeContext에 있다
    intent: q.intent,
    traitsProbed: [CODE_KIND_LABEL[q.kind], '설계 이유 설명'],
    timeLimitSec: q.kind === 'setting' ? 45 : 90,
    fromPastQuestion: false,
    basis: `${shortPath(q.file)}의 ${q.quote}`,
    askedBy: null,
  }));
}

/** 내 코드로 기술면접의 회사 자리: 회사 인재상 대신 코드 면접에서 보는 것 */
export const CODE_INSIGHT: CompanyInsight = {
  companySummary: '내 코드를 보고 설계 이유를 묻는 기술면접 연습이에요.',
  talentTraits: [],
  roleExpectations: ['내 코드를 왜 그렇게 짰는지 설명하기', '지금 방법의 단점과 다른 방법 말하기', '다시 짠다면 무엇을 바꿀지 말하기'],
  pastQuestions: [],
  sources: [],
  caveats: '',
};

/** 내 코드로 연습할 만한 직무인지 (개발, 프로그래머, 엔지니어) */
export function isDevRole(role: string | null | undefined): boolean {
  if (!role) return false;
  return /개발|프로그래머|프로그래밍|엔지니어|engineer|developer|programmer|클라이언트|서버|백엔드|프론트|풀스택|임베디드|펌웨어|\bSW\b|소프트웨어|software|iOS|안드로이드|android|unity|유니티|unreal|언리얼|데브옵스|devops|\bQA\b|테크니컬 아티스트|데이터 엔지니어|머신러닝|\bML\b|\bAI\b/i.test(role);
}
