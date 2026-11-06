/**
 * 같은 예시 데이터로 AI 제공자 둘의 품질을 비교한다 (실제 AI를 부른다. 비용이 든다).
 * 회사 알아보기 → 질문 만들기 → 정해 둔 답 5개 평가 → 결과 보고서 순서로 서버 경로를 그대로 부르고,
 * 내 말을 그대로 인용하는지, 이력서와 어긋난 곳을 잡는지, 회사 정보가 구체적인지, 시간과 비용을 잰다.
 *
 * 쓰는 법 (apps/server에서): npx tsx scripts/compare-ai.ts anthropic-api|claude-subscription|chatgpt-subscription [결과 폴더]
 * anthropic-api는 OPENROUTER_API_KEY가 있으면 OpenRouter, 다음은 DEEPSEEK_API_KEY면 DeepSeek, 없으면 Claude API로 돈다.
 */
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { analyzeSpeech } from '@cc/core';

process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-compare-'));
process.env.CC_RATE_LIMIT = 'off';
process.env.CC_API_HOST = '127.0.0.1';
const provider = process.argv[2] || 'anthropic-api';
const outDir = process.argv[3] || join(tmpdir(), 'cc-compare-out');
const { app } = await import('../src/index.ts');
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

let pass = '';
if (provider === 'anthropic-api') pass = (await (await fetch(`${base}/api/plan/pass`, { method: 'POST' })).json()).pass;
const timings: Record<string, number> = {};
async function call<T>(name: string, path: string, body: unknown): Promise<T> {
  const t = Date.now();
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(pass ? { 'x-cc-pass': pass } : {}) }, body: JSON.stringify({ provider, ...(body as object) }) });
  timings[name] = (timings[name] ?? 0) + (Date.now() - t);
  const data = await res.json();
  if (!res.ok) throw new Error(`${name} 실패 ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return data as T;
}

// ───────── 예시: 지원(마케팅 신입), 대상 브랜드 마케팅 ─────────
const target = {
  company: '대상',
  role: '브랜드 마케팅',
  jobPostingText:
    '[대상 신입사원 채용 - 브랜드 마케팅]\n주요 업무: 청정원 등 소스와 간편식 브랜드의 브랜드 전략 수립, 신제품 출시 캠페인 기획과 실행, 디지털 광고 운영과 성과 분석, 소비자 조사\n자격요건: 4년제 대학 졸업(예정)자, 해외여행에 결격사유가 없는 분\n우대사항: 마케팅 관련 대외활동 경험, 데이터 분석 도구(엑셀, GA) 활용 가능자, 식품 산업에 관심이 많은 분',
  extraNotes: '',
  interviewType: 'mixed',
  questionCount: 5,
};
const profileDigest = [
  '이름: 지원',
  '경력 단계: new-grad',
  '희망 직무: 브랜드 마케팅',
  '경험 - 식품회사 대학생 서포터즈 (2025): 상황 SNS 계정 반응이 낮음 / 행동 레시피 릴스 12개 기획, 제작 / 결과 3개월간 팔로워 30% 증가',
  '경험 - 마케팅 학회 공모전 (2024): 상황 지역 전통시장 활성화 공모전 / 행동 팀장으로 기획을 주도하고 소비자 설문 200명 진행 / 결과 장려상',
  '경험 - 카페 아르바이트 (2023~현재): 신메뉴 추천 문구를 바꿔 디저트 세트 판매가 늘었음',
].join('\n');

// 정해 둔 질문과 답. 일부러 약점을 심었다:
// 2번은 결과가 흐리고, 3번은 이력서(팀장, 주도)와 달리 "팀원으로 도왔다"고 말하고, 4번은 "~것 같습니다"가 잦다.
const fixed = [
  { q: '1분 자기소개 부탁드립니다.', a: '음 안녕하세요, 저는 소비자의 반응을 숫자로 확인하면서 마케팅을 해 온 지원입니다. 식품회사 서포터즈에서 레시피 릴스를 열두 개 만들어서 석 달 동안 팔로워를 30% 늘렸고요, 카페 아르바이트에서도 추천 문구를 바꿔서 디저트 세트 판매를 늘려 봤습니다. 대상에서 청정원 브랜드를 소비자가 매일 찾는 브랜드로 만드는 데 힘을 보태고 싶습니다.' },
  { q: '대상에 지원한 동기는 무엇인가요?', a: '어 저는 어릴 때부터 대상 제품을 많이 먹고 자랐고요, 음 그래서 친숙한 브랜드라고 생각했습니다. 그리고 식품 마케팅에 관심이 많아서 열심히 준비했고 좋은 결과가 있었습니다. 그래서 대상에서 일하고 싶다고 생각하게 되었습니다.' },
  { q: '팀으로 일하면서 성과를 낸 경험을 말해 주세요.', a: '마케팅 학회에서 전통시장 활성화 공모전에 나갔습니다. 저는 팀원으로 자료 조사를 도왔고, 음 팀장님이 정한 방향에 맞춰서 설문지를 만들었습니다. 설문은 이백 명 정도 했고 결과적으로 장려상을 받았습니다. 그때 팀워크가 중요하다는 걸 배웠습니다.' },
  { q: '본인의 단점은 무엇이고 어떻게 보완하고 있나요?', a: '제 단점은 좀 완벽주의인 것 같습니다. 일을 끝내는 데 시간이 오래 걸리는 것 같습니다. 그래서 요즘은 마감을 미리 정해 두는 습관을 들이려고 하는 것 같습니다. 어 그래도 아직 완전히 고쳐지지는 않은 것 같습니다.' },
  { q: '입사 후 어떤 마케터가 되고 싶나요?', a: '저는 데이터를 보고 판단하는 마케터가 되고 싶습니다. 서포터즈 때 댓글을 하나하나 읽고 레시피 영상 반응이 좋다는 걸 찾아서 방향을 바꿨던 것처럼, 입사 후에도 소비자 조사와 광고 성과를 보고 캠페인을 고쳐 나가겠습니다. 3년 안에 신제품 하나의 출시 캠페인을 처음부터 끝까지 맡아 보고 싶습니다.' },
];
const metricsOf = (a: string) => analyzeSpeech({ transcript: a, rawTranscript: a, durationMs: Math.max(30_000, a.length * 220), timeLimitSec: 90, verbatim: true });

const t0 = Date.now();
const insight = await call<any>('research', '/api/research', { target, profileDigest });
const { questions } = await call<{ questions: any[] }>('questions', '/api/questions', { target, insight, profileDigest, weaknesses: [], gaps: [] });
const answers: any[] = [];
for (const [i, f] of fixed.entries()) {
  const question = { id: `f${i + 1}`, text: f.q, category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90 };
  const metrics = metricsOf(f.a);
  const feedback = await call<any>('evaluate', '/api/evaluate', { target, insight, question, transcript: f.a, metrics, profileDigest, upcoming: [] });
  answers.push({ question, transcript: f.a, metrics, feedback });
}
const summary = await call<any>('summary', '/api/summary', { target, insight, answers: answers.map((a) => ({ ...a, feedback: { contentScore: a.feedback.contentScore, deliveryScore: a.feedback.deliveryScore, fitScore: a.feedback.fitScore, improvements: a.feedback.improvements ?? [] } })) });
const totalMs = Date.now() - t0;

let usedTokens: number | null = null;
if (pass) usedTokens = (await (await fetch(`${base}/api/plan`, { headers: { 'x-cc-pass': pass } })).json()).usedTokens;
server.close();

// ───────── 자동 점검 ─────────
const norm = (s: string) => s.replace(/[\s,.!?~]/g, '');
/** 평가 글에서 따옴표로 묶은 말 중 실제 답에서 온 것. 끝 두 글자(어미)는 바뀌어도 인용으로 본다 ("도왔고" → "도왔다") */
function quotes(feedback: unknown, transcript: string): string[] {
  const text = JSON.stringify(feedback);
  const spans = [...text.matchAll(/["“‘'「](.{4,80}?)["”’'」]/g)].map((m) => m[1].replace(/\\"/g, ''));
  const t = norm(transcript);
  return [...new Set(spans.filter((s) => norm(s).length >= 6 && t.includes(norm(s).slice(0, -2))))];
}
const brands = /청정원|종가|미원|안주야|햇살담은|순창|대상/g;
const report = {
  provider,
  engine: provider === 'anthropic-api' ? (process.env.OPENROUTER_API_KEY ? `OpenRouter ${process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4.1-flash'}` : process.env.DEEPSEEK_API_KEY ? `DeepSeek ${process.env.DEEPSEEK_MODEL || 'deepseek-flash'}` : 'Claude API') : provider,
  totalSec: Math.round(totalMs / 1000),
  secByStep: Object.fromEntries(Object.entries(timings).map(([k, v]) => [k, Math.round(v / 1000)])),
  costUsd: usedTokens === null ? null : (usedTokens * 4) / 1e6,
  research: {
    traits: insight.talentTraits?.length ?? 0,
    verifiedTraits: insight.talentTraits?.filter((t: any) => t.verified).length ?? 0,
    pastQuestions: insight.pastQuestions?.length ?? 0,
    sources: insight.sources?.length ?? 0,
    brandMentions: (JSON.stringify(insight).match(brands) ?? []).length,
  },
  questions: {
    count: questions.length,
    mentionCompanyOrBrand: questions.filter((q) => brands.test(q.text) || /청정원|간편식|소스|식품/.test(q.text)).length,
    texts: questions.map((q) => q.text),
  },
  evaluate: answers.map((a, i) => ({
    n: i + 1,
    scores: [a.feedback.contentScore, a.feedback.deliveryScore, a.feedback.fitScore],
    quotedFromAnswer: quotes(a.feedback, a.transcript),
  })),
  caughtResumeMismatch: /팀장|주도|이력서|서류/.test(JSON.stringify(answers[2].feedback)),
  flaggedVagueResult: /결과|숫자|수치|구체/.test(JSON.stringify(answers[1].feedback)),
  flaggedHedges: /것 ?같습니다|것 같아요|단정|자신 있게/.test(JSON.stringify(answers[3].feedback)),
  summary: { headline: summary.headline, nextOne: summary.nextOne, quotedFromAnswers: quotes(summary, fixed.map((f) => f.a).join(' ')) },
};
await mkdir(outDir, { recursive: true });
const tag = report.engine.replace(/[^a-z0-9.-]+/gi, '_');
await writeFile(join(outDir, `${tag}.raw.json`), JSON.stringify({ insight, questions, answers, summary }, null, 2));
await writeFile(join(outDir, `${tag}.report.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(0);
