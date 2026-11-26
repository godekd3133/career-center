// docs/wiki를 GitHub 위키 형식으로 옮겨 쓴다. git 명령은 돌리지 않고 파일만 쓴다.
//   node scripts/sync-wiki.mjs [출력 폴더]   (기본: ../career-center.wiki, 저장소 폴더 옆)
//
// 하는 일
// - docs/wiki/README.md → Home.md. 맨 위에 README.md의 한 줄 소개와 세 가지 가치, 처음 볼 페이지 순서를 붙인다.
// - 나머지 페이지는 같은 이름으로 쓴다 (_Sidebar.md, _Footer.md 포함).
// - 위키 페이지끼리 링크 `[글](구조.md#앵커)` → `[글](구조#앵커)`, README.md → Home.
// - 저장소 파일 링크 `../ARCHITECTURE.md` → https://github.com/<repo>/blob/main/docs/ARCHITECTURE.md (폴더는 tree).
// - 바꾼 뒤 모든 링크가 있는 페이지, 있는 제목(앵커), 있는 저장소 파일을 가리키는지 검사하고, 깨진 게 있으면 1로 끝난다.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_URL = 'https://github.com/godekd3133/career-center';
const BRANCH = 'main';
const root = fileURLToPath(new URL('..', import.meta.url));
const wikiSrc = join(root, 'docs/wiki');
const outDir = resolve(process.argv[2] ?? join(root, '..', 'career-center.wiki'));

const pageName = (file) => (file === 'README.md' ? 'Home' : file.replace(/\.md$/, ''));
const srcFiles = readdirSync(wikiSrc).filter((f) => f.endsWith('.md'));
const pages = new Set(srcFiles.map(pageName));

/**
 * README.md 맨 위의 한 줄 소개(### 제목과 그 아래 줄)와 "## 세 가지를 지켜요" 표를 가져와 목록으로 바꾼다.
 * 표는 첫 줄이 가치 이름, 셋째 줄이 설명이다.
 */
function readmeIntro() {
  const lines = readFileSync(join(root, 'README.md'), 'utf8').split('\n');
  const t = lines.findIndex((l) => l.startsWith('### '));
  const start = lines.findIndex((l) => l.startsWith('## 세 가지를 지켜요'));
  if (t < 0 || start < 0) throw new Error('README.md에서 한 줄 소개(### 제목)나 "## 세 가지를 지켜요" 표를 찾지 못했어요.');
  const sub = (lines[t + 2] ?? '').replace(/<br \/>$/, '').trim();
  const rows = lines.slice(start + 1).filter((l) => l.startsWith('|'));
  const cells = (row) => row.split('|').slice(1, -1).map((c) => c.trim());
  const [names, , texts] = [cells(rows[0]), null, cells(rows[2])];
  const values = names.map((n, i) => `- **${n}.** ${texts[i]}`);
  return [`**${lines[t].slice(4).trim()}.** ${sub}`, '', '세 가지를 지켜요.', ...values].join('\n');
}

const HOME_ORDER = `## 처음 볼 페이지 순서
처음 보는 사람이라면
1. [제품 원칙](제품-원칙.md): 이 앱이 지키는 규칙
2. [기능 지도](기능-지도.md): 어떤 화면에서 무엇을 할 수 있는지

직접 고치고 싶다면
1. [시작하기](시작하기.md): 설치, 실행, 환경 변수
2. [구조](구조.md): 모노레포 구성과 API 목록
3. [개발 가이드](개발-가이드.md): 테스트, 커밋, 새 기능 넣는 법`;

/** 위키 README 본문에서 제목, 겹치는 소개 문단, "처음 왔다면" 절을 덜어 내고 소개를 앞에 붙인다. */
function buildHome(md) {
  const lines = md.split('\n');
  const out = [];
  let skipSection = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^## /.test(l)) skipSection = /^## 처음 왔다면/.test(l);
    if (skipSection) continue;
    if (/^# /.test(l)) continue;
    if (l.startsWith('**')) {
      // 겹치는 한 줄 소개 문단은 빈 줄까지 건너뛴다
      while (i + 1 < lines.length && lines[i + 1].trim() !== '') i++;
      continue;
    }
    out.push(l);
  }
  const body = out.join('\n').replace(/^\s+/, '');
  return `# 커리어센터 위키\n\n${readmeIntro()}\n\n${HOME_ORDER}\n\n${body}`.replace(/\n{3,}/g, '\n\n');
}

/** 링크 하나를 위키 형식으로 바꾼다. 바꿀 게 없으면 그대로 둔다. */
function convertTarget(target) {
  if (/^[a-z]+:/i.test(target) || target.startsWith('#')) return target;
  const hashAt = target.indexOf('#');
  const path = hashAt >= 0 ? target.slice(0, hashAt) : target;
  const hash = hashAt >= 0 ? target.slice(hashAt) : '';
  const repoPath = posix.normalize(posix.join('docs/wiki', path));
  if (posix.dirname(repoPath) === 'docs/wiki' && path.endsWith('.md') && srcFiles.includes(posix.basename(path))) {
    return pageName(posix.basename(path)) + hash;
  }
  const clean = repoPath.replace(/\/$/, '');
  const abs = join(root, clean);
  const kind = path.endsWith('/') || (existsSync(abs) && statSync(abs).isDirectory()) ? 'tree' : 'blob';
  return `${REPO_URL}/${kind}/${BRANCH}/${clean}${hash}`;
}

/** 코드 블록 밖의 `](...)` 링크만 바꾼다. */
function convertLinks(md) {
  let inFence = false;
  return md
    .split('\n')
    .map((line) => {
      if (/^\s*```/.test(line)) inFence = !inFence;
      if (inFence) return line;
      return line.replace(/\]\(([^)\s]+)\)/g, (_, t) => `](${convertTarget(t)})`);
    })
    .join('\n');
}

// GitHub 제목 앵커: 소문자, 글자와 숫자와 공백과 하이픈만 남기고, 공백은 하이픈으로
const slug = (h) => h.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
const anchorsOf = (md) => new Set([...md.matchAll(/^#{1,6}\s+(.+?)\s*$/gm)].map((m) => slug(m[1])));

mkdirSync(outDir, { recursive: true });
const written = new Map();
for (const file of srcFiles) {
  let md = readFileSync(join(wikiSrc, file), 'utf8');
  if (file === 'README.md') md = buildHome(md);
  md = convertLinks(md);
  const outName = `${pageName(file)}.md`;
  writeFileSync(join(outDir, outName), md.endsWith('\n') ? md : `${md}\n`);
  written.set(pageName(file), md);
}

// 검사
const broken = [];
let checked = 0;
const repoPrefix = new RegExp(`^${REPO_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/(?:blob|tree)/${BRANCH}/`);
for (const [page, md] of written) {
  for (const m of md.matchAll(/\]\(([^)\s]+)\)/g)) {
    const t = m[1];
    if (/^https?:/.test(t) && !repoPrefix.test(t)) continue; // 바깥 주소는 검사하지 않는다
    checked++;
    const [path, anchor] = t.split('#');
    if (repoPrefix.test(t)) {
      if (!existsSync(join(root, decodeURI(path.replace(repoPrefix, ''))))) broken.push(`${page}: ${t} (저장소에 없는 파일)`);
      continue;
    }
    const target = path === '' ? page : path;
    if (!pages.has(target)) broken.push(`${page}: ${t} (없는 위키 페이지)`);
    else if (anchor && !anchorsOf(written.get(target)).has(decodeURIComponent(anchor))) broken.push(`${page}: ${t} (없는 제목)`);
  }
}

const stale = readdirSync(outDir).filter((f) => f.endsWith('.md') && !written.has(f.replace(/\.md$/, '')));
console.log(`${written.size}개 페이지를 ${outDir}에 썼어요. 링크 ${checked}개를 확인했어요.`);
if (stale.length) console.log(`원본에 없는 페이지가 출력 폴더에 남아 있어요. 필요 없으면 지워 주세요: ${stale.join(', ')}`);
if (broken.length) {
  console.error(`깨진 링크 ${broken.length}개:\n- ${broken.join('\n- ')}`);
  process.exit(1);
}
console.log('깨진 링크는 없어요.');
