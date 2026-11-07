/**
 * 필수 라벨 점검: 표본 공고마다 실제 서버 경로(/api/roadmap)를 부르고, 앱과 같은 finalizeRoadmap으로 라벨을 붙인다.
 * 서버는 이 프로세스 안에 따로 띄운다(임시 데이터 폴더, 새 이용권). 실제 AI를 부르므로 비용이 든다.
 *
 * 쓰는 법 (apps/server에서): npx tsx ../../scripts/audit/run-roadmap.ts <표본.json> <결과.json> [번호,번호...]
 */
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { finalizeRoadmap, postingSectionOf, quoteInPosting, type RoadmapPlan } from '@cc/core';

process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-audit-'));
process.env.CC_RATE_LIMIT = 'off';
const { app } = await import('../../apps/server/src/index.ts');
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

type Sample = { n: number; id: string; group: string; company: string; role: string; postingText: string };
const samples: Sample[] = JSON.parse(await readFile(process.argv[2], 'utf8'));
const only = process.argv[4] ? new Set(process.argv[4].split(',').map(Number)) : null;
// 지원자는 아직 경험 카드가 없는 신입, 회사 조사는 비워 둔다(공고만으로 라벨이 붙는지 본다)
const insight = { companySummary: '', talentTraits: [], roleExpectations: [], pastQuestions: [], sources: [], caveats: '' };

async function one(s: Sample) {
  const pass = (await (await fetch(`${base}/api/plan/pass`, { method: 'POST' })).json()).pass;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`${base}/api/roadmap`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-cc-pass': pass },
      body: JSON.stringify({ provider: 'anthropic-api', goal: { company: s.company, role: s.role, postingText: s.postingText }, insight, cards: [], weaknesses: [] }),
    });
    const data = await res.json();
    if (!res.ok) {
      console.error(s.n, '실패', res.status, JSON.stringify(data).slice(0, 200));
      continue;
    }
    const plan = data as RoadmapPlan;
    let k = 0;
    const { roadmap, quests } = finalizeRoadmap(plan, { id: 'g', postingText: s.postingText }, [], () => `q${++k}`);
    return {
      n: s.n,
      company: s.company,
      role: s.role,
      group: s.group,
      requirements: plan.requirements.map((r) => ({ ...r, verified: quoteInPosting(r.sourceQuote, s.postingText), section: postingSectionOf(r.sourceQuote, s.postingText) })),
      gaps: roadmap.gaps.map((g) => ({ target: g.target, tier: g.tier, sourceQuote: g.sourceQuote, kind: g.kind })),
      quests: quests.map((q) => ({ title: q.title, category: q.category, tier: q.tier, target: q.target, sourceQuote: q.sourceQuote, doneWhen: q.doneWhen })),
    };
  }
  return { n: s.n, company: s.company, role: s.role, group: s.group, error: true };
}

const todo = samples.filter((s) => !only || only.has(s.n));
const results: unknown[] = [];
// 네 개씩 동시에
for (let i = 0; i < todo.length; i += 4) {
  const batch = await Promise.all(todo.slice(i, i + 4).map(one));
  results.push(...batch);
  for (const r of batch as { n: number; company: string; gaps?: { tier: string }[] }[]) console.log(r.n, r.company, '필수', r.gaps?.filter((g) => g.tier === 'required').length, '/', r.gaps?.length);
}
await writeFile(process.argv[3], JSON.stringify(results, null, 1));
server.close();
process.exit(0);
