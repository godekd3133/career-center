/**
 * 저장해 둔 AI 결과(같은 요건, 같은 과제)에 지금의 라벨 규칙만 다시 적용한다. 규칙 변경 효과를 AI 변동 없이 본다.
 * 쓰는 법: npx tsx scripts/audit/relabel.ts <표본.json> <결과.json> <출력.json>
 */
import { readFile, writeFile } from 'node:fs/promises';
import { finalizeRoadmap, postingSectionOf, quoteInPosting, type RoadmapPlan } from '@cc/core';

const samples = JSON.parse(await readFile(process.argv[2], 'utf8'));
const results = JSON.parse(await readFile(process.argv[3], 'utf8'));
const out = results.map((r: { n: number; requirements: RoadmapPlan['requirements']; quests: (RoadmapPlan['quests'][number] & { tier: string })[] }) => {
  const s = samples.find((x: { n: number }) => x.n === r.n);
  const plan: RoadmapPlan = {
    requirements: r.requirements.map(({ text, kind, sourceQuote, meaning }) => ({ text, kind, sourceQuote, meaning })),
    gaps: [],
    quests: r.quests.map((q) => ({ title: q.title, doneWhen: q.doneWhen, why: '', category: q.category, target: q.target, sourceQuote: q.sourceQuote, links: [], effort: '', round: '서류' as const })),
  };
  let k = 0;
  const { roadmap, quests } = finalizeRoadmap(plan, { id: 'g', postingText: s.postingText }, [], () => `q${++k}`);
  return {
    ...r,
    requirements: plan.requirements.map((x) => ({ ...x, verified: quoteInPosting(x.sourceQuote, s.postingText), section: postingSectionOf(x.sourceQuote, s.postingText) })),
    gaps: roadmap.gaps.map((g) => ({ target: g.target, tier: g.tier, sourceQuote: g.sourceQuote, kind: g.kind })),
    quests: quests.map((q) => ({ title: q.title, category: q.category, tier: q.tier, target: q.target, sourceQuote: q.sourceQuote, doneWhen: q.doneWhen })),
  };
});
await writeFile(process.argv[4], JSON.stringify(out, null, 1));
for (const r of out) console.log(r.n, r.company, '필수', r.gaps.filter((g: { tier: string }) => g.tier === 'required').length, '/', r.gaps.length);
