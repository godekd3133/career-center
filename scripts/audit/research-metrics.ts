/**
 * 회사 조사 결과를 숫자로 요약한다: 인재상 수와 확인 수, 출처 링크가 열리는지, 질문 근거 표시가 확인된 인재상이나 기출로 이어지는지.
 * 쓰는 법: npx tsx scripts/audit/research-metrics.ts <결과.json>
 */
import { readFile } from 'node:fs/promises';

type Trait = { trait: string; verified: boolean };
type Q = { text: string; traitsProbed: string[]; fromPastQuestion: boolean; basis: string | null; category: string };
const rows = JSON.parse(await readFile(process.argv[2], 'utf8'));
const norm = (s: string) => s.replace(/[\s()'"·.,]/g, '').toLowerCase();
const tot = { traits: 0, verified: 0, src: 0, ok: 0, basis: 0, traced: 0, unknownProbe: 0, probes: 0 };
for (const r of rows) {
  if (r.error) {
    console.log(r.n, r.company, '실패');
    continue;
  }
  const traits: Trait[] = r.insight.talentTraits;
  const verifiedNames = traits.filter((t) => t.verified).map((t) => norm(t.trait));
  const allNames = traits.map((t) => norm(t.trait));
  const ok = r.insight.sources.filter((s: { status: unknown }) => s.status === 200).length;
  const qs: Q[] = r.questions;
  const withBasis = qs.filter((q) => q.basis);
  // 근거 표시가 확인된 인재상 이름이나 실제 기출로 이어지는지
  const traced = withBasis.filter((q) => (q.fromPastQuestion && r.insight.pastQuestions.length > 0) || q.traitsProbed.some((t) => verifiedNames.includes(norm(t))) || verifiedNames.some((v) => norm(q.basis!).includes(v)));
  const probes = qs.flatMap((q) => q.traitsProbed);
  const unknown = probes.filter((t) => !allNames.includes(norm(t)));
  console.log(`${r.n} ${r.company} | 인재상 ${traits.length} (확인 ${verifiedNames.length}) | 출처 ${ok}/${r.insight.sources.length} 열림 | 기출 ${r.insight.pastQuestions.length} | 근거 표시 ${withBasis.length}/${qs.length}, 이어짐 ${traced.length} | 인재상에 없는 traitsProbed ${unknown.length}/${probes.length} ${unknown.join(',')}`);
  for (const q of withBasis.filter((q) => !traced.includes(q))) console.log(`   이어지지 않는 근거: ${q.basis}`);
  Object.assign(tot, { traits: tot.traits + traits.length, verified: tot.verified + verifiedNames.length, src: tot.src + r.insight.sources.length, ok: tot.ok + ok, basis: tot.basis + withBasis.length, traced: tot.traced + traced.length, unknownProbe: tot.unknownProbe + unknown.length, probes: tot.probes + probes.length });
}
console.log('합계', JSON.stringify(tot));
