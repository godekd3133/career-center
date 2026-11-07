/**
 * 정해 둔 공고 id들의 본문을 읽어 점검 표본으로 저장한다 (읽기 전용 공고 경로만).
 * 쓰는 법: node scripts/audit/pick-postings.mjs <출력.json> <id:그룹,id:그룹...>
 */
import { writeFile } from 'node:fs/promises';

const BASE = process.env.CC_BASE || 'http://127.0.0.1:4411';
const get = async (path) => {
  for (let i = 0; i < 5; i++) {
    try {
      const res = await fetch(BASE + path, { signal: AbortSignal.timeout(120_000) });
      return res.ok ? res.json() : null;
    } catch {
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  return null;
};
const out = [];
for (const pair of process.argv[3].split(',')) {
  const [id, group] = pair.split(':');
  const d = await get(`/api/jobs/detail/${encodeURIComponent(id)}`);
  const text = d?.job?.postingText ?? '';
  console.log(id, group, d?.job?.company, '|', d?.job?.role, '|', text.length);
  if (text.length >= 300) out.push({ id, group, company: d.job.company, role: d.job.role, url: d.job.url, postingText: text });
}
await writeFile(process.argv[2], JSON.stringify(out, null, 1));
console.log('저장', out.length);
