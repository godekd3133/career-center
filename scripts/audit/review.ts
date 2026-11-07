/**
 * 사람이 대조하기 쉽게 공고 원문(구역 표시)과 요건 라벨을 나란히 찍는다.
 * 쓰는 법: npx tsx scripts/audit/review.ts <표본.json> <결과.json> <번호>
 */
import { readFile } from 'node:fs/promises';
import { postingSectionOf } from '@cc/core';

const samples = JSON.parse(await readFile(process.argv[2], 'utf8'));
const results = JSON.parse(await readFile(process.argv[3], 'utf8'));
for (const n of process.argv[4].split(',').map(Number)) {
  const s = samples.find((x: { n: number }) => x.n === n);
  const r = results.find((x: { n: number }) => x.n === n);
  console.log(`\n######## ${n} ${s.group} ${s.company} | ${s.role}`);
  // 줄마다 그 줄이 속한 구역
  for (const line of s.postingText.split('\n')) if (line.trim()) console.log(`  [${(postingSectionOf(line, s.postingText) ?? '-').slice(0, 4)}] ${line.slice(0, 160)}`);
  console.log('  ---- 요건');
  for (const g of r.gaps ?? []) console.log(`  ${g.tier === 'required' ? '필수' : '권장'} ${g.kind} | ${g.target} | ${g.sourceQuote ?? 'null'}`);
  const unverified = (r.requirements ?? []).filter((q: { verified: boolean; sourceQuote: string | null }) => q.sourceQuote && !q.verified);
  for (const q of unverified) console.log(`  (원문에 없는 인용) ${q.sourceQuote}`);
  console.log('  ---- 과제');
  for (const q of r.quests ?? []) console.log(`  ${q.tier === 'required' ? '필수' : '권장'} ${q.category} | ${q.title} | done: ${q.doneWhen} | ${q.sourceQuote ?? 'null'}`);
}
