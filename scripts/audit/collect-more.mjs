/**
 * 회사 이름과 직무로 검색해 본문이 있는 공고를 더 모은다 (읽기 전용 공고 경로만).
 * 쓰는 법: node scripts/audit/collect-more.mjs <기존.json> <검색어,검색어...>
 */
import { readFile, writeFile } from 'node:fs/promises';

const BASE = process.env.CC_BASE || 'http://127.0.0.1:4411';
const file = process.argv[2];
const queries = (process.argv[3] || '').split(',').filter(Boolean);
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
const picked = JSON.parse(await readFile(file, 'utf8'));
const seen = new Set(picked.map((p) => p.company));
for (const q of queries) {
  const d = await get(`/api/jobs/search?q=${encodeURIComponent(q)}`);
  const list = [...(d?.company ?? []), ...(d?.careers ?? []), ...(d?.jobs ?? [])];
  let ok = false;
  for (const c of list.slice(0, 12)) {
    if (seen.has(c.company)) continue;
    const det = await get(`/api/jobs/detail/${encodeURIComponent(c.id)}`);
    const text = det?.job?.postingText ?? '';
    if (text.length < 400) continue;
    seen.add(c.company);
    picked.push({ id: c.id, group: det.job.size || '기타', company: det.job.company, role: det.job.role, fields: det.job.fields, url: det.job.url, postingText: text, query: q });
    console.log(q, '→', det.job.size, '|', det.job.company, '|', det.job.role, '|', text.length);
    ok = true;
    break;
  }
  if (!ok) console.log(q, '→ 본문 있는 공고 없음');
}
await writeFile(file, JSON.stringify(picked, null, 1));
console.log('합계', picked.length);
