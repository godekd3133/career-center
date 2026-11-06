/**
 * 회사 알아보기 웹 검색 실험: 엔진(exa, parallel, perplexity) x 검색 방식(전체 프롬프트 / 짧은 검색어 2개)을
 * 회사 둘에 돌려, 찾은 출처가 그 회사 것인지 센다. 실제 OpenRouter를 부른다 (몇 센트).
 * 쓰는 법 (apps/server에서): npx tsx scripts/search-trial.ts [결과 파일]
 */
import 'dotenv/config';
import { writeFile } from 'node:fs/promises';

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) throw new Error('OPENROUTER_API_KEY가 없어요');
const MODEL = process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4.1-flash';
const provider = { order: ['together', 'fireworks', 'nebius'], ignore: ['deepseek', 'baidu', 'alibaba', 'siliconflow', 'streamlake'], allow_fallbacks: true, data_collection: 'deny' };

const companies = [
  { company: '대상', role: '브랜드 마케팅', own: /daesang|청정원|대상그룹|대상주식회사|대상\(주\)|종가/i, posting: '[대상 신입사원 채용 - 브랜드 마케팅] 주요 업무: 청정원 등 소스와 간편식 브랜드의 브랜드 전략 수립, 신제품 출시 캠페인 기획과 실행, 디지털 광고 운영과 성과 분석, 소비자 조사' },
  { company: '한국전력공사', role: '사무', own: /kepco|한국전력|한전/i, posting: '[한국전력공사 신입사원(사무) 채용] 직무: 전력 판매와 고객 서비스, 경영 지원. NCS 직업기초능력평가, 직무능력면접, 종합면접' },
];
const engines = ['exa', 'parallel', 'perplexity'];
const REVIEW_SITES = ['jobkorea.co.kr', 'saramin.co.kr', 'catch.co.kr', 'jobplanet.co.kr', 'linkareer.com', 'incruit.com'];

async function search(engine: string, query: string, extra: Record<string, unknown> = {}) {
  const t = Date.now();
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      provider,
      max_tokens: 3000,
      reasoning: { effort: 'low', exclude: true },
      messages: [
        { role: 'system', content: '면접 준비를 위해 회사를 조사합니다. 검색 결과 중 이 회사에 대한 사실만 항목별로 정리하고, 각 항목 끝에 출처 URL을 붙이세요. 다른 회사 자료는 쓰지 마세요.' },
        { role: 'user', content: query },
      ],
      plugins: [{ id: 'web', engine, max_results: 8, ...extra }],
    }),
  });
  const data = (await res.json()) as any;
  if (!res.ok) return { error: `${res.status} ${data.error?.message ?? ''}`.slice(0, 200), sec: (Date.now() - t) / 1000 };
  const msg = data.choices?.[0]?.message ?? {};
  // 엔진에 따라 출처를 annotations로 주거나 본문 링크로만 쓴다. 둘 다 모은다
  const fromText = [...String(msg.content ?? '').matchAll(/https?:\/\/[^\s)\]>"']+/g)].map((m) => ({ url: m[0].replace(/[.,]+$/, '') }));
  const cites = [...(msg.annotations ?? []).map((a: any) => a.url_citation).filter((c: any) => c?.url), ...fromText];
  return { text: String(msg.content ?? ''), cites, cost: data.usage?.cost ?? 0, sec: (Date.now() - t) / 1000 };
}

/** 공고를 보고 검색어를 만든다 (검색 없이, 생각 없이) */
async function genQueries(c: { company: string; role: string; posting: string }): Promise<string[]> {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      provider,
      max_tokens: 300,
      reasoning: { effort: 'none' },
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: '면접 준비를 위해 회사를 조사할 웹 검색어를 만듭니다. {"queries":["..."]} JSON 하나로만 답하세요. 검색어 3개: 1) 공식 채용 사이트의 인재상 2) 이 직무의 면접 후기 3) 최근 사업 소식. 회사 이름이 흔한 낱말과 헷갈릴 수 있으면 공고에 나온 대표 브랜드나 업종을 함께 넣으세요.' },
        { role: 'user', content: `회사: ${c.company}\n직무: ${c.role}\n공고: ${c.posting}` },
      ],
    }),
  });
  const data = (await res.json()) as any;
  try {
    return (JSON.parse(data.choices[0].message.content).queries as string[]).slice(0, 3);
  } catch {
    return [`${c.company} 인재상`];
  }
}
const merge = (rs: any[]) => ({ text: rs.map((r) => r.text ?? '').join('\n'), cites: rs.flatMap((r) => r.cites ?? []), cost: rs.reduce((s, r) => s + (r.cost ?? 0), 0), sec: Math.max(...rs.map((r) => r.sec ?? 0)), error: rs.find((r) => r.error)?.error });

const rows: any[] = [];
for (const c of companies) {
  const fullPrompt = `회사: ${c.company}\n직무: ${c.role}\n공고: ${c.posting}\n이 회사의 인재상, 핵심가치, 이 직무의 실제 업무, 최근 사업 소식, 면접 후기와 기출 질문을 찾아 정리해 주세요.`;
  for (const engine of engines) {
    const variants: [string, () => Promise<any>[]][] = [
      ['prompt', () => [search(engine, fullPrompt)]],
      [
        'generated',
        () => [genQueries(c).then((qs) => Promise.all(qs.map((q) => search(engine, q)))).then(merge)],
      ],
      [
        'queries',
        () => [
          search(engine, `${c.company} 공식 채용 홈페이지 인재상 핵심가치`),
          search(engine, `${c.company} ${c.role} 면접 후기 질문`, engine === 'perplexity' || engine === 'exa' ? { include_domains: REVIEW_SITES } : {}),
        ],
      ],
    ];
    for (const [style, run] of variants) {
      const results = await Promise.all(run());
      const err = results.find((r) => r.error)?.error;
      const cites = results.flatMap((r) => r.cites ?? []);
      const unique = [...new Map(cites.map((x: any) => [x.url, x])).values()] as any[];
      const own = unique.filter((x) => c.own.test(`${x.url} ${x.title ?? ''} ${x.content ?? ''}`));
      const official = unique.filter((x) => /daesang|kepco/i.test(x.url));
      const textMentions = results.reduce((n, r) => n + ((r.text ?? '').match(new RegExp(c.own.source, 'gi')) ?? []).length, 0);
      const row = {
        company: c.company,
        engine,
        style,
        error: err,
        sources: unique.length,
        ownSources: own.length,
        officialSources: official.length,
        textMentions,
        cost: Number(results.reduce((s, r) => s + (r.cost ?? 0), 0).toFixed(4)),
        sec: Math.round(Math.max(...results.map((r) => r.sec))),
        urls: unique.map((x) => x.url).slice(0, 10),
      };
      rows.push(row);
      console.log(JSON.stringify({ ...row, urls: row.urls.slice(0, 4) }));
    }
  }
}
if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(rows, null, 2));
