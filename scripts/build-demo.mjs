#!/usr/bin/env node
/**
 * 포트폴리오 체험판을 만들어 옮긴다.
 *   npm run demo:portfolio                  (기본: ../../linked-me/public/demos/career-center)
 *   node scripts/build-demo.mjs <옮길 곳>
 * 만든 뒤 크기와 들어가면 안 되는 문자열을 검사하고, 걸리면 옮기지 않는다.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const web = join(root, 'apps/web');
const out = join(web, 'dist-demo');
const target = resolve(root, process.argv[2] ?? '../../linked-me/public/demos/career-center');
if (basename(target) !== 'career-center' || basename(dirname(target)) !== 'demos') throw new Error(`옮길 곳은 .../demos/career-center 여야 해요: ${target}`);

execFileSync(join(root, 'node_modules/.bin/vite'), ['build', '--config', 'vite.demo.config.ts', '--logLevel', 'warn'], { cwd: web, stdio: 'inherit' });

const files = [];
const walk = (d) => readdirSync(d).forEach((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : files.push(join(d, n))));
walk(out);

const total = files.reduce((s, f) => s + statSync(f).size, 0);
const LIMIT = 15 * 1024 * 1024;
if (total > LIMIT) throw new Error(`체험판이 15MB를 넘어요: ${(total / 1048576).toFixed(1)}MB`);
if (files.some((f) => f.endsWith('.map'))) throw new Error('소스맵이 들어 있어요');

// 서버 주소, 토큰, 내부 경로. 라이브러리에 든 문서 주소는 런타임 요청이 아니라서 여기서 보지 않는다
const BANNED = [/azurewebsites\.net/i, /azurecr\.io/i, /api\.anthropic\.com/i, /sk-ant-[a-z0-9]/i, /ghp_[A-Za-z0-9]{20}/, /\/Users\/[a-z]/, /\.azure-token/];
const hits = [];
for (const f of files) {
  if (!/\.(js|css|html|json|svg)$/.test(f)) continue;
  const text = readFileSync(f, 'utf8');
  for (const re of BANNED) if (re.test(text)) hits.push(`${f.slice(out.length + 1)}: ${re}`);
}
if (hits.length) throw new Error(`들어가면 안 되는 문자열:\n${hits.join('\n')}`);

if (existsSync(target)) rmSync(target, { recursive: true });
cpSync(out, target, { recursive: true });
rmSync(out, { recursive: true });
console.log(`체험판 ${(total / 1048576).toFixed(1)}MB, 파일 ${files.length}개 → ${target}`);
