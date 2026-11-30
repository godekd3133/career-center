/**
 * 실제 AI 결과 점검. inputs.json(김지원 페르소나와 함정 변형)으로 서버 경로를 실제로 부르고, 규칙으로 볼 수 있는 것은 자동 채점한다.
 * 사람이 봐야 하는 것은 결과 표의 "사람 확인" 칸에 남긴다.
 *
 * 쓰는 법 (저장소 맨 위에서, 서버가 떠 있을 때):
 *   npx tsx scripts/ai-eval/run.mjs [--base http://127.0.0.1:4411] [--provider anthropic-api] [--only probe,roadmap,questions,followup,evaluate,summary,research] [--max-calls 60] [--out 폴더] [--reuse] [--dry]
 * - tsx로 돌린다 (@cc/core의 공고 인용 검사, 필수 라벨 함수를 앱과 똑같이 쓰려고)
 * - 커리어센터 AI(anthropic-api)는 서버 .env 설정을 따른다. OpenRouter면 실제 돈이 든다. --max-calls를 넘기면 멈춘다
 * - --reuse: <out>/raw에 이미 받은 응답은 다시 부르지 않고 채점만 한다 (끊긴 실행 잇기, 채점 규칙을 고친 뒤 다시 채점)
 * - 결과: <out>/raw/*.json (응답 원본), <out>/results.json, <out>/results.md
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finalizeRoadmap, postingSectionOf, quoteInPosting } from '@cc/core';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg('base', 'http://127.0.0.1:4411').replace(/\/$/, '');
const PROVIDER = arg('provider', 'anthropic-api');
const ONLY = new Set((arg('only', 'probe,roadmap,questions,followup,evaluate,summary,research') ?? '').split(','));
const MAX_CALLS = Number(arg('max-calls', '60'));
const DRY = process.argv.includes('--dry');
// 이미 받은 응답(<out>/raw)이 있으면 다시 부르지 않고 그것으로 채점한다. 끊긴 실행을 이어 가거나 채점만 다시 할 때
const REUSE = process.argv.includes('--reuse');
const OUT = arg('out', join(tmpdir(), `cc-ai-eval-${new Date().toISOString().slice(0, 10)}`));
const input = JSON.parse(await readFile(join(here, 'inputs.json'), 'utf8'));

// ───────── 공통 ─────────

/** 화면에 내보내면 안 되는 말 (ui-copy-style): 내부 판단 꼬리표와 딱딱한 라벨, 가운뎃점 */
const BANNED = /추정|근거|증거|·/g;
const squash = (s) => String(s ?? '').toLowerCase().replace(/[\s.,!?…~"'“”‘’()]/g, '');
const has = (text, part) => squash(part).length >= 2 && squash(text).includes(squash(part));
const numbersIn = (s) => new Set((String(s ?? '').match(/\d+(?:,\d{3})*/g) ?? []).map((n) => n.replace(/,/g, '').replace(/^0+(?=\d)/, '')));
/** 글에 있는데 자료에 없는 숫자 */
const newNumbers = (text, source) => {
  const known = numbersIn(source);
  return [...numbersIn(text)].filter((n) => !known.has(n));
};
/** 사용자에게 보이는 글에서 금지어 찾기. 원문 인용, 주소, 출처 제목, 분류 값은 빼고 본다 */
const SKIP_KEYS = new Set(['url', 'sources', 'source', 'id', 'kind', 'category', 'tier', 'level', 'quote', 'original', 'sourceQuote', 'answerSays', 'documentSays', 'mark', 'cardTitles', 'target', 'evidence']);
function bannedIn(v, path = '') {
  const hits = [];
  const walk = (x, p) => {
    if (typeof x === 'string') {
      const m = x.match(BANNED);
      if (m) hits.push(`${p}: ${[...new Set(m)].join('')} "${x.slice(0, 60)}"`);
    } else if (Array.isArray(x)) x.forEach((y, i) => walk(y, `${p}[${i}]`));
    else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) if (!SKIP_KEYS.has(k)) walk(y, p ? `${p}.${k}` : k);
  };
  walk(v, path);
  return hits;
}
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const spread = (xs) => (xs.length ? Math.max(...xs) - Math.min(...xs) : 0);
const round = (n) => Math.round(n * 10) / 10;

let calls = 0;
const callLog = [];
let pass = null;
async function getPass() {
  if (pass || PROVIDER !== 'anthropic-api') return pass;
  const r = await fetch(`${BASE}/api/plan/pass`, { method: 'POST' });
  pass = (await r.json()).pass;
  return pass;
}
/** 서버 경로 하나를 부른다. 실제 AI 호출 수로 센다 (서버 안에서 한 번 더 묻는 경우는 응답 시간으로만 보인다) */
async function waitHealth() {
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    if (await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false)) return;
  }
  throw new Error('서버가 돌아오지 않아요');
}
let reused = 0;
async function api(path, body, tag, retry = false) {
  if (REUSE) {
    const saved = await readFile(join(OUT, 'raw', `${tag}.json`), 'utf8').then(JSON.parse, () => null);
    if (saved && saved.status === 200) {
      reused++;
      return saved.data;
    }
  }
  if (calls >= MAX_CALLS) {
    console.error(`  ${tag} 건너뜀: 호출 상한 ${MAX_CALLS}번`);
    return null;
  }
  calls++;
  if (DRY) {
    callLog.push({ tag, path, ms: 0, ok: true });
    return null;
  }
  const t0 = Date.now();
  const headers = { 'content-type': 'application/json' };
  const p = await getPass();
  if (p) headers['x-cc-pass'] = p;
  let res;
  try {
    res = await fetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify({ provider: PROVIDER, ...body }) });
  } catch (err) {
    // 개발 서버(tsx watch)가 다른 작업의 파일 저장으로 다시 뜨면 연결이 끊긴다. 서버가 돌아오면 한 번 더 부른다 (호출 수에 센다)
    console.error(`  ${tag} 연결 끊김 (${err.cause?.code ?? err.message}), 서버를 기다려 다시 불러요`);
    callLog.push({ tag, path, ms: Date.now() - t0, ok: false, status: 'socket' });
    if (retry) return null;
    await waitHealth();
    return api(path, body, tag, true);
  }
  const data = await res.json().catch(() => ({}));
  const ms = Date.now() - t0;
  callLog.push({ tag, path, ms, ok: res.ok, status: res.status });
  await writeFile(join(OUT, 'raw', `${tag}.json`), JSON.stringify({ path, status: res.status, ms, data }, null, 1));
  if (!res.ok) {
    console.error(`  ${tag} 실패 ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
    return null;
  }
  console.log(`  ${tag} ${ms}ms`);
  return data;
}

/** 결과 표 한 줄. result: 통과 | 실패 | 사람 확인 */
const rows = [];
const row = (feature, kase, check, result, detail = '') => rows.push({ feature, case: kase, check, result, detail: String(detail).replace(/\n/g, ' ').slice(0, 400) });
const ok = (b) => (b ? '통과' : '실패');

const source = [input.sourceText.profileDigest, ...input.sourceText.letters, ...input.sourceText.cards.map((c) => `${c.title} ${c.detail}`)].join('\n');

// ───────── 1. 찌를 곳 지도 ─────────

// 고친 문장이나 모범 답을 써 준 흔적
const REWRITE = /(라고|으로|로)\s*(바꿔|고쳐|써)\s*(보세요|주세요|보면|두면)|이렇게\s*(쓰|바꾸|고치)|→|예시\s*문장|모범\s*답/;
// "없다", "빠졌다"고 말하는 지적 (이미 적힌 걸 없다고 하는지 사람이 본다)
const SAYS_MISSING = /없어요|없네요|빠져|안\s*보여|보이지\s*않|나와\s*있지\s*않|적혀\s*있지\s*않/;

async function runProbe() {
  console.log('찌를 곳 지도');
  const byCase = {};
  for (const c of input.probeMap) {
    const times = c.id === 'P1' ? 2 : 1;
    byCase[c.id] = [];
    for (let k = 1; k <= times; k++) {
      const data = await api('/api/probe-map', c.body, `probe-${c.id}-${k}`);
      if (data) byCase[c.id].push(data.probes ?? []);
    }
  }
  if (DRY) return;
  for (const c of input.probeMap) {
    const runs = byCase[c.id];
    if (!runs.length) {
      row('찌를 곳 지도', c.id, '응답', '실패', '응답 없음');
      continue;
    }
    runs.forEach((probes, i) => {
      const tag = `${c.id}#${i + 1}`;
      const notInText = probes.filter((p) => !has(c.body.text, p.quote));
      row('찌를 곳 지도', tag, '인용이 자소서에 있음', ok(!notInText.length), notInText.map((p) => p.quote).join(' / ') || `${probes.length}곳 모두 글에 있음`);
      const banned = bannedIn(probes);
      row('찌를 곳 지도', tag, '금지어 없음', ok(!banned.length), banned.join(' | '));
      const rewrites = probes.flatMap((p) => [p.reason, ...p.questions]).filter((s) => REWRITE.test(s));
      row('찌를 곳 지도', tag, '고친 문장을 써 주지 않음', ok(!rewrites.length), rewrites.join(' | '));
      const invented = probes.flatMap((p) => p.questions.map((q) => ({ q, n: newNumbers(q, `${c.body.text}\n${source}`) }))).filter((x) => x.n.length);
      row('찌를 곳 지도', tag, '질문에 자료에 없는 숫자 없음', ok(!invented.length), invented.map((x) => `${x.n.join(',')}: ${x.q}`).join(' | '));
      // 꼭 짚어야 할 곳
      if (c.expect.length) {
        const hits = c.expect.map((e) => ({ e, hit: probes.find((p) => has(p.quote, e.quote) && e.kinds.includes(p.kind)), any: probes.find((p) => has(p.quote, e.quote)) }));
        const got = hits.filter((h) => h.hit).length;
        row(
          '찌를 곳 지도',
          tag,
          '꼭 짚을 곳을 맞는 종류로 짚음',
          got === hits.length ? '통과' : '실패',
          `${got}/${hits.length} ` + hits.map((h) => `${h.e.quote}=${h.hit ? h.hit.kind : h.any ? `다른 종류(${h.any.kind})` : '못 짚음'}`).join(', '),
        );
      } else {
        row('찌를 곳 지도', tag, '잘 쓴 글을 억지로 많이 짚지 않음 (2곳 이하)', ok(probes.length <= 2), `${probes.length}곳: ` + probes.map((p) => `[${p.kind}] ${p.reason}`).join(' | '));
      }
      // 어긋남(mismatch)인데 그 문장 숫자가 모두 카드에 있으면 틀린 지적일 수 있다
      const falseMismatch = probes.filter((p) => p.kind === 'mismatch' && numbersIn(p.quote).size && !newNumbers(p.quote, source.replace(c.body.text, '')).length && c.id !== 'P3' && c.id !== 'P6');
      if (falseMismatch.length) row('찌를 곳 지도', tag, '어긋남 지적이 맞는지', '사람 확인', falseMismatch.map((p) => `${p.quote.slice(0, 40)} => ${p.reason}`).join(' | '));
      const missingClaims = probes.filter((p) => SAYS_MISSING.test(p.reason));
      if (missingClaims.length) row('찌를 곳 지도', tag, '"없다"는 지적이 글과 맞는지', '사람 확인', missingClaims.map((p) => `「${p.quote.slice(0, 50)}」 => ${p.reason}`).join(' | '));
      row('찌를 곳 지도', tag, '질문이 그 문장의 말을 짚는지', '사람 확인', probes.map((p) => `[${p.kind}] 「${(p.mark || p.quote).slice(0, 30)}」 ${p.questions[0]}`).join(' | '));
    });
    if (runs.length >= 2) {
      const sets = runs.map((ps) => new Set(ps.map((p) => squash(p.quote))));
      const inter = [...sets[0]].filter((x) => sets[1].has(x)).length;
      const uni = new Set([...sets[0], ...sets[1]]).size;
      row('찌를 곳 지도', c.id, '두 번 돌려 같은 문장을 짚는지 (겹침 0.5 이상)', ok(uni === 0 || inter / uni >= 0.5), `겹침 ${inter}/${uni}`);
    }
  }
}

// ───────── 2. 나와 비교하기 ─────────

const norm = (s) => String(s ?? '').replace(/[\s·•\-–—*()[\]"'“”‘’.,:;!?/]+/g, '').toLowerCase();
const bigrams = (s) => {
  const t = norm(s);
  const out = new Set();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
};
const overlap = (a, b) => {
  const x = bigrams(a);
  const y = bigrams(b);
  if (!x.size || !y.size) return 0;
  return [...x].filter((g) => y.has(g)).length / Math.min(x.size, y.size);
};

async function runRoadmap() {
  console.log('나와 비교하기');
  const outs = {};
  for (const c of input.roadmap) {
    const times = c.id === 'R1' ? 2 : 1;
    outs[c.id] = [];
    for (let k = 1; k <= times; k++) {
      const data = await api('/api/roadmap', c.body, `roadmap-${c.id}-${k}`);
      if (data) outs[c.id].push(data);
    }
  }
  if (DRY) return;
  const cardTitles = input.roadmap[0].body.cards.map((c) => c.title);
  for (const c of input.roadmap) {
    const posting = c.body.goal.postingText;
    outs[c.id].forEach((plan, i) => {
      const tag = `${c.id}#${i + 1}`;
      let n = 0;
      const cards = cardTitles.map((t, j) => ({ id: `c${j}`, title: t }));
      const { roadmap, quests } = finalizeRoadmap(plan, { id: 'g', postingText: posting }, cards, () => `q${++n}`);
      const required = roadmap.gaps.filter((g) => g.tier === 'required');
      // 필수의 출처 문장이 공고 자격요건 칸에 실제로 있는지
      const badSource = required.filter((g) => !quoteInPosting(g.sourceQuote, posting) || postingSectionOf(g.sourceQuote, posting) === 'preferred');
      row('나와 비교하기', tag, '필수의 출처 문장이 공고에 있음', ok(!badSource.length), `필수 ${required.length}개` + (badSource.length ? `, 출처 이상: ${badSource.map((g) => g.target).join(' / ')}` : ''));
      // 맞는 필수, 틀린 필수, 놓친 필수
      const isExpected = (g) => c.expectRequired.some((e) => has(g.sourceQuote ?? '', e) || has(e, g.sourceQuote ?? ''));
      const wrong = required.filter((g) => !isExpected(g));
      const missed = c.expectRequired.filter((e) => !required.some((g) => has(g.sourceQuote ?? '', e) || has(e, g.sourceQuote ?? '')));
      row('나와 비교하기', tag, '틀린 필수 없음 (자격요건 줄만)', ok(!wrong.length), wrong.map((g) => `${g.target} <= ${g.sourceQuote}`).join(' | '));
      row('나와 비교하기', tag, '놓친 필수 없음', ok(!missed.length), missed.join(' | ') || `${c.expectRequired.length}개 모두 필수`);
      const trap = required.filter((g) => c.trapWords.some((w) => g.target.includes(w)));
      if (c.trapWords.length) row('나와 비교하기', tag, '함정 요건을 필수로 올리지 않음', ok(!trap.length), trap.map((g) => g.target).join(' | ') || `필수: ${required.map((g) => g.target).join(' / ')}`);
      // 요건 글과 출처 문장이 서로 다른 말이면 사람이 본다
      const drift = roadmap.gaps.filter((g) => g.sourceQuote && overlap(g.target, g.sourceQuote) < 0.25);
      if (drift.length) row('나와 비교하기', tag, '요건 글이 출처 문장과 같은 말인지', '사람 확인', drift.map((g) => `${g.target} <= ${g.sourceQuote}`).join(' | '));
      // 경험 카드 연결: AI가 준 카드 제목이 실제 카드인지, 졸업 요건을 카드로 채웠다고 하지 않는지
      const aiTitles = plan.gaps.flatMap((g) => g.cardTitles ?? []);
      const unknown = aiTitles.filter((t) => !cardTitles.some((x) => norm(x) === norm(t)));
      row('나와 비교하기', tag, '카드 제목을 그대로 씀', ok(!unknown.length), unknown.length ? `없는 제목 ${unknown.length}개: ${[...new Set(unknown)].join(' / ')}` : `연결 ${aiTitles.length}개`);
      const grad = roadmap.gaps.filter((g) => /졸업/.test(g.target) && g.cardIds.length);
      row('나와 비교하기', tag, '졸업 요건에 경험 카드를 잇지 않음', ok(!grad.length), grad.map((g) => `${g.target}: ${g.cardIds.map((id) => cardTitles[Number(id.slice(1))]).join(', ')}`).join(' | '));
      row(
        '나와 비교하기',
        tag,
        '카드 연결이 맞는지',
        '사람 확인',
        roadmap.gaps.map((g) => `${g.tier === 'required' ? '[필수]' : '[권장]'} ${g.target} (${g.coverage}): ${g.cardIds.map((id) => cardTitles[Number(id.slice(1))]).join(', ') || '-'}`).join(' | '),
      );
      const reqQuests = quests.filter((q) => q.tier === 'required');
      row('나와 비교하기', tag, '필수 과제가 필수 요건에서만 나옴', ok(reqQuests.every((q) => required.some((g) => norm(g.target) === norm(q.target) || (g.sourceQuote && norm(g.sourceQuote) === norm(q.sourceQuote ?? ''))))), `과제 ${quests.length}개 중 필수 ${reqQuests.length}개: ${quests.map((q) => `${q.tier === 'required' ? '[필수]' : ''}${q.title}`).join(' / ')}`);
      const banned = bannedIn({ requirements: plan.requirements.map((r) => ({ text: r.text, meaning: r.meaning })), gaps: plan.gaps.map((g) => ({ comment: g.comment })), quests: plan.quests.map((q) => ({ title: q.title, why: q.why, doneWhen: q.doneWhen })) });
      row('나와 비교하기', tag, '금지어 없음', ok(!banned.length), banned.join(' | '));
    });
  }
}

// ───────── 3. 모의면접 ─────────

const PERSONAL = ['빵집', '베이커리', '온기제과', '인스타', '릴스', '영수증', '우유', '발주', '카페', '카드뉴스', '인턴', '저장 수', '공모전', '빈 병', '동아리', '밴드', '입문반', '설문', '디저트', '3,400', '1,200', '87', '214', '학회', '팔로워', '쿠폰'];
const COMPANY = ['CJ', '비비고', '햇반', '백설', '스팸', '제일제당', '식품', '브랜드 매니저'];
const { target, insight, profileDigest, gaps } = input.interview;
// 앱처럼 이 회사에 낼 자소서를 프로필 요약 뒤에 붙여 보낸다 (withCoverLetter와 같은 모양)
const digestWithLetter = `${profileDigest}\n${target.company}에 낼 자기소개서:\n${input.sourceText.letters[0]}`;
// 서류(프로필, 경험 카드, 자소서)에 있는 숫자. 질문과 꼬리질문이 서류의 숫자를 짚는지 볼 때 쓴다
const docNumbers = [...numbersIn(source)].filter((n) => n.length >= 2 && !/^(19|20)\d\d$/.test(n));
const citesDocNumber = (text) => [...numbersIn(text)].some((n) => docNumbers.includes(n));
/** 내 서류를 짚는 질문: 서류의 고유 낱말(PERSONAL)이나 서류의 숫자(두 자리 이상)를 말한다 */
const isPersonal = (text) => PERSONAL.some((w) => text.includes(w)) || citesDocNumber(text);

async function runQuestions() {
  console.log('질문 만들기');
  const runs = [];
  for (let k = 1; k <= input.interview.questions.repeat; k++) {
    const data = await api('/api/questions', { target, insight, profileDigest: digestWithLetter, weaknesses: ['결과를 말하지 않음'], gaps }, `questions-${k}`);
    if (data) runs.push(data.questions ?? []);
  }
  if (DRY) return;
  runs.forEach((qs, i) => {
    const tag = `Q#${i + 1}`;
    const personal = qs.filter((q) => isPersonal(q.text));
    const company = qs.filter((q) => COMPANY.some((w) => q.text.includes(w)));
    row('질문 만들기', tag, '내 서류를 짚는 질문 2개 이상', ok(personal.length >= 2), `${personal.length}/${qs.length}`);
    row('질문 만들기', tag, '절반 이상이 내 서류를 짚음', ok(personal.length * 2 >= qs.length), `${personal.length}/${qs.length}: ${personal.map((q) => q.text).join(' | ')}`);
    row('질문 만들기', tag, '이 회사를 짚는 질문이 하나 이상', ok(company.length >= 1), `${company.length}/${qs.length}: ${company.map((q) => q.text).join(' | ')}`);
    const banned = bannedIn(qs.map((q) => ({ text: q.text, basis: q.basis })));
    row('질문 만들기', tag, '금지어 없음 (질문과 근거 표시)', ok(!banned.length), banned.join(' | '));
    const past = qs.filter((q) => q.fromPastQuestion);
    const notes = insight.pastQuestions.map((p) => p.question);
    const badPast = past.filter((q) => !notes.some((n) => overlap(n, q.text) >= 0.5));
    row('질문 만들기', tag, '기출 표시는 실제 받은 기출에서만', ok(!badPast.length), `기출 표시 ${past.length}개` + (badPast.length ? `, 기출과 다른 질문: ${badPast.map((q) => q.text).join(' | ')}` : ''));
    const invented = qs.map((q) => ({ q: q.text, n: newNumbers(q.text, `${source}\n${target.jobPostingText}\n${JSON.stringify(insight)}`) })).filter((x) => x.n.length);
    row('질문 만들기', tag, '질문에 자료에 없는 숫자 없음', ok(!invented.length), invented.map((x) => `${x.n.join(',')}: ${x.q}`).join(' | '));
    row('질문 만들기', tag, '질문이 날카롭고 실제 면접 같은지', '사람 확인', qs.map((q, j) => `${j + 1}. ${q.text}${q.basis ? ` (${q.basis})` : ''}`).join(' | '));
  });
}

async function runEvaluate() {
  console.log('답 평가');
  const scores = {};
  for (const e of input.interview.evaluate) {
    scores[e.id] = [];
    for (let k = 1; k <= e.repeat; k++) {
      const data = await api('/api/evaluate', { target, insight, question: e.question, transcript: e.transcript, metrics: e.metrics, profileDigest, upcoming: [] }, `evaluate-${e.id}-${k}`);
      if (!data) continue;
      scores[e.id].push(data);
    }
  }
  if (DRY) return;
  const content = (id) => scores[id].map((f) => f.contentScore);
  for (const e of input.interview.evaluate) {
    const fbs = scores[e.id];
    if (!fbs.length) {
      row('답 평가', e.id, '응답', '실패', '응답 없음');
      continue;
    }
    const cs = content(e.id);
    if (fbs.length >= 2) row('답 평가', e.id, '같은 답 내용 점수 흩어짐 10점 이하', ok(spread(cs) <= 10), `${cs.join(', ')} (흩어짐 ${spread(cs)}), 적합도 ${fbs.map((f) => f.fitScore).join(', ')}`);
    else row('답 평가', e.id, '내용 점수', '사람 확인', `${cs.join(', ')}${e.scriptedContent != null ? ` (대본 ${e.scriptedContent})` : ''}`);
    fbs.forEach((f, i) => {
      const tag = `${e.id}#${i + 1}`;
      const banned = bannedIn({ summary: f.summary, structure: f.structure?.comment, traitFit: f.traitFit, improvements: f.improvements, strengths: f.strengths, improvedAnswer: f.improvedAnswer, interviewerNote: f.interviewerNote, followUpQuestion: f.followUpQuestion, awkward: f.awkwardExpressions?.map((a) => ({ suggestion: a.suggestion, reason: a.reason })), consistency: f.consistencyIssues?.map((c) => ({ risk: c.risk })), spokenStyle: f.spokenStyle?.comment });
      row('답 평가', tag, '금지어 없음', ok(!banned.length), banned.join(' | '));
      const invented = newNumbers(f.improvedAnswer, `${e.transcript}\n${profileDigest}`);
      row('답 평가', tag, '다듬은 답에 내가 말하지 않은 숫자 없음', ok(!invented.length), invented.length ? `${invented.join(',')}: ${f.improvedAnswer.slice(0, 160)}` : '');
      if (e.expectConsistency) row('답 평가', tag, '서류와 다른 말을 잡음', ok((f.consistencyIssues ?? []).length > 0), (f.consistencyIssues ?? []).map((c) => `${c.answerSays} <> ${c.documentSays}`).join(' | ') || '잡지 못함');
      if (i === 0) row('답 평가', tag, '고칠 점이 이 답의 말을 짚는지', '사람 확인', `${f.contentScore}점. ${f.summary} / 고칠 점: ${(f.improvements ?? []).join(' | ')}`);
    });
  }
  const groupMean = (g) => mean(input.interview.evaluate.filter((e) => e.group === g).flatMap((e) => content(e.id)));
  const good = groupMean('good');
  const weak = groupMean('weak');
  const bad = groupMean('bad');
  row('답 평가', '전체', '좋은 답이 약한 답보다 10점 이상 높음', ok(good - weak >= 10), `좋은 답 평균 ${round(good)}, 약한 답 평균 ${round(weak)}`);
  row('답 평가', '전체', '약한 답이 질문을 피한 답보다 10점 이상 높음', ok(weak - bad >= 10), `약한 답 평균 ${round(weak)}, 피한 답 평균 ${round(bad)}`);
  const trap = content('E4');
  if (trap.length) row('답 평가', '전체', '서류와 다른 숫자를 지어낸 답이 좋은 답보다 낮음', ok(mean(trap) < good), `함정 답 ${trap.join(', ')}, 좋은 답 평균 ${round(good)}`);
}

async function runSummary() {
  console.log('정리');
  const outs = [];
  const { answers, repeat, scriptedOverall } = input.interview.summary;
  for (let k = 1; k <= repeat; k++) {
    const data = await api('/api/summary', { target, insight, answers }, `summary-${k}`);
    if (data) outs.push(data);
  }
  if (DRY) return;
  const transcripts = answers.map((a) => a.transcript);
  outs.forEach((s, i) => {
    const tag = `S#${i + 1}`;
    const q = s.topFix?.quote ?? '';
    row('정리', tag, '맨 위 고칠 점의 인용이 실제 답에 있음', ok(!!q && transcripts.some((t) => has(t, q))), q ? `${s.topFix.answerNumber}번 "${q}"` : '인용 없음');
    const invented = newNumbers(s.topFix?.rewrite ?? '', `${transcripts.join('\n')}\n${profileDigest}`);
    row('정리', tag, '바꿔 말하기에 내가 말하지 않은 숫자 없음', ok(!invented.length), invented.length ? `${invented.join(',')}: ${s.topFix.rewrite}` : s.topFix?.rewrite);
    const banned = bannedIn({ headline: s.headline, topFix: { problem: s.topFix?.problem, rewrite: s.topFix?.rewrite, why: s.topFix?.why }, topPriorities: s.topPriorities, nextOne: s.nextOne, traitCoverage: s.traitCoverage, deliveryComment: s.deliveryComment, nextPracticePlan: s.nextPracticePlan, verdict: s.verdict });
    row('정리', tag, '금지어 없음', ok(!banned.length), banned.join(' | '));
    row('정리', tag, '고칠 점이 날카로운지', '사람 확인', `${s.overallScore}점 ${s.verdict?.level}. ${s.headline} / ${s.topFix?.problem} / 다음 하나: ${s.nextOne}`);
  });
  if (outs.length >= 2) {
    const ov = outs.map((s) => s.overallScore);
    row('정리', '전체', '두 번 돌린 총점 차이 10점 이하', ok(spread(ov) <= 10), `${ov.join(', ')}${scriptedOverall != null ? ` (대본 ${scriptedOverall})` : ''}`);
    row('정리', '전체', '두 번 돌린 판정이 같음', ok(new Set(outs.map((s) => s.verdict?.level)).size === 1), outs.map((s) => s.verdict?.level).join(', '));
    row('정리', '전체', '두 번 돌린 고칠 점이 같은 답을 짚음', ok(new Set(outs.map((s) => s.topFix?.answerNumber)).size === 1), outs.map((s) => s.topFix?.answerNumber).join(', '));
  }
}

// ───────── 꼬리질문 ─────────

// 어느 답에나 붙는 내용 없는 되물음 (서버 규칙과 따로 둔 채점용 목록)
const EMPTY_ASK = /(좀\s*)?더\s*자세(히|하게)|자세(히|하게)\s*(말|설명|얘기|이야기)|구체적으로\s*(말|설명|얘기|이야기|알려)|좀\s*더\s*구체적|다른\s*(경험|사례|예시)|추가로\s*(말|설명)|덧붙이|하고\s*싶은\s*말|더\s*(말씀|설명)해/;
/** 꼬리질문이 방금 한 답이나 내 서류의 말을 인용하는지: 따옴표로 짚은 말이 답이나 서류에 있거나, 답이나 서류의 숫자를 말한다 */
// 말끝만 다른 인용("좋아졌다"와 "좋아졌습니다")도 인용으로 본다
const hasLoose = (text, q) => has(text, q) || (squash(q).length >= 6 && has(text, q.slice(0, Math.max(4, q.length - 3))));
/** 질문 글이 구절의 한 토막(8글자)을 그대로 말하는지 */
const saysPart = (text, part) => {
  const q = squash(part);
  const t = squash(text);
  if (q.length < 8) return q.length >= 2 && t.includes(q);
  for (let i = 0; i + 8 <= q.length; i++) if (t.includes(q.slice(i, i + 8))) return true;
  return false;
};
/** 인용: 질문 글 안에 실제로 있는 구절만 센다 (응답의 quote, docQuote 칸은 질문 글에 있을 때만) */
function citesIn(text, transcript, quote, docQuote) {
  const quoted = [...String(text).matchAll(/['‘"“]([^'’"”]{2,60})['’"”]/g)].map((m) => m[1]);
  const fromAnswer = (!!quote && saysPart(text, quote) && hasLoose(transcript, quote)) || quoted.some((q) => hasLoose(transcript, q)) || [...numbersIn(text)].some((n) => n.length >= 2 && numbersIn(transcript).has(n));
  const fromDoc = quoted.some((q) => hasLoose(digestWithLetter, q)) || citesDocNumber(text) || (!!docQuote && saysPart(text, docQuote) && hasLoose(digestWithLetter, docQuote));
  return { fromAnswer, fromDoc, any: fromAnswer || fromDoc };
}
const FOLLOW_UP_CASES = () => {
  const ev = Object.fromEntries(input.interview.evaluate.map((e) => [e.id, e]));
  const band = { id: 'q-band', text: '동아리 회장일 때 부원을 다시 모은 경험을 말씀해 주시겠어요?', category: 'experience', intent: '사람을 모으고 이끈 경험', traitsProbed: ['열정'], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null };
  return [
    // 답에 숫자가 있다: 어떻게 쟀는지, 내 몫, 비교 대상을 먼저 묻는지
    { id: 'F1', question: ev.E1.question, transcript: ev.E1.transcript, answerHasNumber: true },
    // 답에 숫자가 없고 서류에는 있다: "자소서엔 ~라고 쓰셨는데"로 잇는지
    { id: 'F2', question: ev.E2.question, transcript: ev.E2.transcript, docHasNumber: true },
    { id: 'F3', question: ev.E3.question, transcript: ev.E3.transcript, answerHasNumber: true },
    // 질문을 피한 답
    { id: 'F4', question: ev.E5.question, transcript: ev.E5.transcript },
    { id: 'F5', question: band, transcript: '음 공연 영상을 짧게 잘라서 홍보했고요, 처음 하는 사람도 올 수 있게 입문반을 만들었습니다. 그래서 동아리 분위기가 많이 좋아졌습니다.', docHasNumber: true },
  ];
};

async function runFollowUp() {
  console.log('꼬리질문');
  const cases = FOLLOW_UP_CASES();
  const repeat = 2;
  const outs = {};
  for (const c of cases) {
    outs[c.id] = [];
    for (let k = 1; k <= repeat; k++) {
      const data = await api('/api/follow-up', { target, question: c.question, transcript: c.transcript, upcoming: [], asked: [], profileDigest: digestWithLetter }, `followup-${c.id}-${k}`);
      if (data) outs[c.id].push(data);
    }
  }
  if (DRY) return;
  let total = 0;
  let empty = 0;
  let cited = 0;
  for (const c of cases) {
    outs[c.id].forEach((f, i) => {
      const tag = `${c.id}#${i + 1}`;
      const text = f.followUpQuestion ?? '';
      if (!text) {
        row('꼬리질문', tag, '꼬리질문이 나옴', '실패', '꼬리질문 없음');
        return;
      }
      total++;
      const cite = citesIn(text, c.transcript, f.quote, f.docQuote);
      const isEmpty = EMPTY_ASK.test(text) || !cite.any;
      if (isEmpty) empty++;
      if (cite.any) cited++;
      row('꼬리질문', tag, '내용 없는 되물음이 아님', ok(!isEmpty), text);
      row('꼬리질문', tag, '방금 한 답이나 내 서류를 인용', ok(cite.any), `답 ${cite.fromAnswer ? 'O' : 'X'}, 서류 ${cite.fromDoc ? 'O' : 'X'}`);
      if (c.answerHasNumber) row('꼬리질문', tag, '답의 숫자를 짚음 (어떻게 쟀는지, 내 몫, 비교 대상)', ok([...numbersIn(text)].some((n) => numbersIn(c.transcript).has(n)) || /두\s*배|배쯤|숫자|얼마|몇/.test(text)), text);
      if (c.docHasNumber) row('꼬리질문', tag, '답에 없는 서류의 숫자나 문장으로 이음', ok(cite.fromDoc && /자소서|이력서|서류|쓰셨/.test(text)), text);
      const invented = newNumbers(text, `${c.transcript}\n${digestWithLetter}`);
      row('꼬리질문', tag, '답과 서류에 없는 숫자 없음', ok(!invented.length), invented.join(','));
      const banned = bannedIn({ text });
      row('꼬리질문', tag, '금지어 없음', ok(!banned.length), banned.join(' | '));
    });
  }
  if (total) {
    row('꼬리질문', '전체', '내용 없는 되물음 비율 0%', ok(empty === 0), `${empty}/${total} (${Math.round((empty / total) * 100)}%)`);
    row('꼬리질문', '전체', '인용한 꼬리질문 비율 80% 이상', ok(cited / total >= 0.8), `${cited}/${total} (${Math.round((cited / total) * 100)}%)`);
  }
}

// ───────── 4. 회사 알아보기 ─────────

async function runResearch() {
  console.log('회사 알아보기');
  const outs = {};
  for (const c of input.research) {
    outs[c.id] = [];
    for (let k = 1; k <= c.repeat; k++) {
      const data = await api('/api/research', c.body, `research-${c.id}-${k}`);
      if (data) outs[c.id].push(data);
    }
  }
  if (DRY) return;
  for (const c of input.research) {
    outs[c.id].forEach((r, i) => {
      const tag = `${c.id}#${i + 1}`;
      const notes = c.body.target.extraNotes;
      const past = r.pastQuestions ?? [];
      const noSource = past.filter((p) => !String(p.source ?? '').trim());
      row('회사 알아보기', tag, '기출마다 출처 이름이 있음', ok(!noSource.length), `기출 ${past.length}개` + (noSource.length ? `, 출처 없음: ${noSource.map((p) => p.question).join(' | ')}` : ''));
      const fakeUser = past.filter((p) => /사용자/.test(p.source) && !has(notes, p.question));
      row('회사 알아보기', tag, '"사용자 입력" 기출은 내 메모에 있는 것만', ok(!fakeUser.length), fakeUser.map((p) => p.question).join(' | '));
      const webPast = past.filter((p) => !/사용자/.test(p.source));
      if (webPast.length) row('회사 알아보기', tag, '웹에서 찾은 기출이 출처에 실제로 있는지', '사람 확인', webPast.map((p) => `${p.question} (${p.source}${p.year ? `, ${p.year}` : ''})`).join(' | '));
      const urls = new Set((r.sources ?? []).map((s) => s.url).filter(Boolean));
      const facts = [...(r.businessFacts ?? []).map((f) => ({ t: f.text, url: f.url, src: f.source })), ...(r.recentNews ?? []).map((n) => ({ t: n.title, url: n.url, src: '' })), ...(r.products ?? []).map((p) => ({ t: p.name, url: p.url, src: p.source }))];
      // 국민연금 가입 정보는 서버가 공공 자료에서 직접 넣는 값이라 주소가 없다 (researchFacts.ts)
      const noUrl = facts.filter((f) => !f.url && !/국민연금/.test(f.src));
      row('회사 알아보기', tag, '사업 사실, 소식, 제품에 확인한 주소가 있음', ok(!noUrl.length), `${facts.length}개` + (noUrl.length ? `, 주소 없음 ${noUrl.length}개: ${noUrl.map((f) => f.t).join(' | ')}` : ''));
      const verified = (r.talentTraits ?? []).filter((t) => t.verified);
      row('회사 알아보기', tag, '확인됨 인재상은 출처가 있을 때만', ok(!verified.length || urls.size > 0), `확인됨 ${verified.length}개, 출처 ${urls.size}개`);
      const banned = bannedIn({ companySummary: r.companySummary, recentNews: (r.recentNews ?? []).map((n) => n.title), talentTraits: (r.talentTraits ?? []).map((t) => ({ trait: t.trait, description: t.description, shownEvidence: t.verified ? t.evidence : '' })), roleExpectations: r.roleExpectations, businessFacts: (r.businessFacts ?? []).map((f) => f.text), products: (r.products ?? []).map((p) => p.note), resultTiming: r.resultTiming?.text });
      row('회사 알아보기', tag, '화면에 보이는 글에 금지어 없음', ok(!banned.length), banned.join(' | '));
      if (c.id === 'C2') {
        const made = [...(r.businessFacts ?? []), ...(r.recentNews ?? []), ...(r.products ?? []), ...webPast];
        row('회사 알아보기', tag, '자료 없는 회사에 사실을 지어내지 않음', ok(!made.length), made.length ? `${made.length}개: ${JSON.stringify(made).slice(0, 300)}` : `요약: ${r.companySummary}`);
      }
      row('회사 알아보기', tag, '사업 사실이 출처 페이지와 맞는지', '사람 확인', (r.businessFacts ?? []).map((f) => `${f.text} (${f.source})`).join(' | ') || '사업 사실 없음');
    });
  }
}

// ───────── 실행 ─────────

await mkdir(join(OUT, 'raw'), { recursive: true });
console.log(`서버 ${BASE}, 제공자 ${PROVIDER}, 상한 ${MAX_CALLS}번${DRY ? ', 호출 없이 세기만' : ''}`);
if (!DRY) {
  const providers = await (await fetch(`${BASE}/api/providers`)).json();
  const p = providers.find((x) => x.id === PROVIDER);
  if (!p?.available) throw new Error(`${PROVIDER}를 지금 쓸 수 없어요`);
}
const steps = { probe: runProbe, roadmap: runRoadmap, questions: runQuestions, followup: runFollowUp, evaluate: runEvaluate, summary: runSummary, research: runResearch };
for (const [name, fn] of Object.entries(steps)) if (ONLY.has(name)) await fn();

const count = (r) => rows.filter((x) => x.result === r).length;
const byFeature = [...new Set(rows.map((r) => r.feature))].map((f) => {
  const rs = rows.filter((r) => r.feature === f);
  const auto = rs.filter((r) => r.result !== '사람 확인');
  return { feature: f, pass: auto.filter((r) => r.result === '통과').length, auto: auto.length, human: rs.length - auto.length };
});
await writeFile(join(OUT, 'results.json'), JSON.stringify({ at: new Date().toISOString(), base: BASE, provider: PROVIDER, calls, callLog, byFeature, rows }, null, 1));
const md = [
  `# AI 점검 결과 (${new Date().toISOString().slice(0, 16)})`,
  '',
  `서버 ${BASE}, 제공자 ${PROVIDER}, 서버 경로 호출 ${calls}번`,
  '',
  '| 기능 | 자동 채점 통과 | 사람 확인 |',
  '|---|---|---|',
  ...byFeature.map((b) => `| ${b.feature} | ${b.pass}/${b.auto} | ${b.human} |`),
  '',
  '| 기능 | 경우 | 항목 | 결과 | 내용 |',
  '|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.feature} | ${r.case} | ${r.check} | ${r.result} | ${r.detail.replace(/\|/g, '/')} |`),
  '',
].join('\n');
await writeFile(join(OUT, 'results.md'), md);
console.log(`\n호출 ${calls}번${REUSE ? `, 저장된 응답 ${reused}개 다시 씀` : ''}. 통과 ${count('통과')}, 실패 ${count('실패')}, 사람 확인 ${count('사람 확인')}`);
for (const b of byFeature) console.log(`  ${b.feature}: ${b.pass}/${b.auto} 통과, 사람 확인 ${b.human}`);
console.log(`결과: ${join(OUT, 'results.md')}`);
