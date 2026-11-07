/**
 * 짧게 보기: 공고의 머리글처럼 보이는 줄(짧은 줄)과 구역, 그리고 요건과 과제 라벨.
 * 쓰는 법: npx tsx scripts/audit/compact.ts <표본.json> <결과.json> <번호,...>
 */
import { readFile } from 'node:fs/promises';
import { postingSectionOf } from '@cc/core';

const samples = JSON.parse(await readFile(process.argv[2], 'utf8'));
const results = JSON.parse(await readFile(process.argv[3], 'utf8'));
for (const n of process.argv[4].split(',').map(Number)) {
  const s = samples.find((x: { n: number }) => x.n === n);
  const r = results.find((x: { n: number }) => x.n === n);
  console.log(`\n######## ${n} ${s.group} ${s.company} | ${s.role}`);
  const heads = s.postingText.split('\n').map((l: string) => l.trim()).filter((l: string) => l && l.length <= 24 && !/^[-•·*]/.test(l));
  console.log('  머리글 후보:', heads.map((h: string) => h.slice(0, 24)).join(' / ').slice(0, 900));
  for (const g of r.requirements ?? []) {
    const gap = r.gaps.find((x: { target: string }) => x.target === g.text);
    console.log(`  ${gap?.tier === 'required' ? '필수' : '권장'} [${g.section ?? '-'}${g.verified ? '' : ',원문없음'}] ${g.kind} | ${(g.sourceQuote ?? 'null').slice(0, 110)}`);
  }
  for (const q of r.quests ?? []) console.log(`   과제 ${q.tier === 'required' ? '필수' : '권장'} ${q.category} | ${q.title.slice(0, 50)} | ${(q.sourceQuote ?? 'null').slice(0, 50)}`);
}
