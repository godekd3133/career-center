/**
 * 회사 조사 점검: 회사마다 실제 서버 경로 /api/research → /api/questions 를 부르고 결과를 모은다.
 * 서버는 이 프로세스 안에 따로 띄운다(임시 데이터 폴더, 새 이용권). 실제 AI와 웹 검색을 부르므로 비용이 든다.
 * 출처 링크는 GET으로 열어 보고 상태 코드를 함께 적는다.
 *
 * 쓰는 법 (apps/server에서): npx tsx ../../scripts/audit/run-research.ts <결과.json> [번호,번호...]
 */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';

process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-audit-'));
process.env.CC_RATE_LIMIT = 'off';
const { app } = await import('../../apps/server/src/index.ts');
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

export const COMPANIES = [
  { n: 1, group: '대기업', company: '삼성전자', role: 'DX부문 소프트웨어 개발' },
  { n: 2, group: '대기업', company: '현대자동차', role: '생산관리' },
  { n: 3, group: '대기업', company: 'SK하이닉스', role: '반도체 공정 엔지니어' },
  { n: 4, group: '대기업', company: 'LG전자', role: '상품기획' },
  { n: 5, group: '대기업', company: 'CJ제일제당', role: '식품 마케팅' },
  { n: 6, group: '공공기관', company: '한국전력공사', role: '사무(행정)' },
  { n: 7, group: '공공기관', company: '국민건강보험공단', role: '행정직' },
  { n: 8, group: '공공기관', company: '한국토지주택공사', role: '사무 일반행정' },
  { n: 9, group: '공공기관', company: '한국수자원공사', role: '토목직' },
  { n: 10, group: '공공기관', company: '인천국제공항공사', role: '사무(경영)' },
];

const only = process.argv[3] ? new Set(process.argv[3].split(',').map(Number)) : null;

async function post(path: string, pass: string, body: unknown) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-cc-pass': pass }, body: JSON.stringify({ provider: 'anthropic-api', ...(body as object) }) });
  const data = await res.json();
  if (!res.ok) throw new Error(`${path} ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
  return data;
}

async function linkStatus(url: string | null): Promise<number | string> {
  if (!url) return 'no-url';
  try {
    const res = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (CareerCenter audit)' }, signal: AbortSignal.timeout(15000) });
    return res.status;
  } catch (err) {
    return `err:${(err as Error).message.slice(0, 40)}`;
  }
}

async function one(c: (typeof COMPANIES)[number]) {
  const pass = (await (await fetch(`${base}/api/plan/pass`, { method: 'POST' })).json()).pass;
  const target = { company: c.company, role: c.role, jobPostingText: '', extraNotes: '', interviewType: 'mixed', questionCount: 6 };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const insight = await post('/api/research', pass, { target, profileDigest: '' });
      const { questions } = await post('/api/questions', pass, { target, insight, profileDigest: '' });
      const sources = await Promise.all(insight.sources.map(async (s: { title: string; url: string | null }) => ({ ...s, status: await linkStatus(s.url) })));
      return { ...c, insight: { ...insight, sources }, questions };
    } catch (err) {
      console.error(c.n, c.company, (err as Error).message);
    }
  }
  return { ...c, error: true };
}

const todo = COMPANIES.filter((c) => !only || only.has(c.n));
const results: unknown[] = [];
for (let i = 0; i < todo.length; i += 5) {
  const batch = await Promise.all(todo.slice(i, i + 5).map(one));
  results.push(...batch);
  for (const r of batch as { n: number; company: string; insight?: { talentTraits: unknown[]; sources: unknown[] } }[]) console.log(r.n, r.company, '인재상', r.insight?.talentTraits.length, '출처', r.insight?.sources.length);
}
await writeFile(process.argv[2], JSON.stringify(results, null, 1));
server.close();
process.exit(0);
