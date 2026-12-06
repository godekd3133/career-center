import { z } from 'zod';
import type { PortfolioConcept } from '@cc/core';
import { untrusted } from './untrusted.ts';

/**
 * 맞춤 포트폴리오 1단계: 회사 분석.
 * 내용을 다시 쓰고 덱을 그리기 전에, AI가 웹에서 회사의 주력 상품과 서비스, 산업, 디자인 코드를 찾아 정리하고
 * 그걸로 포트폴리오 컨셉(무엇의 모양을 빌릴지)과 내용에서 앞세울 점을 정한다.
 * 2단계 내용(portfolio.ts)과 3단계 덱(portfolioDeck.ts)이 이 분석을 같이 본다.
 */

export const CompanyConcept = z.object({
  industry: z.string().describe('이 회사가 속한 산업과 그 안에서의 자리 1~2문장'),
  trend: z.string().describe('이 산업의 요즘 흐름이나 이 회사가 풀고 있는 문제 1~2문장'),
  products: z
    .array(
      z.object({
        name: z.string().describe('주력 상품이나 서비스 이름 (예: "식권대장")'),
        what: z.string().describe('무엇을 누구에게 파는지 한 문장'),
        looks: z.string().describe('고객이 실제로 보고 만지는 모양 (앱 화면, 카드, 영수증, 티켓, 포장, 매장 등). 디자인에 빌릴 수 있게 구체적으로'),
        site: z.string().optional().describe('이 상품의 공식 소개 페이지 주소 (https://...). 모르면 빈 글'),
        app: z.string().optional().describe('이 상품 앱의 구글 플레이나 앱스토어 주소 (https://...). 앱이 없거나 모르면 빈 글'),
      }),
    )
    .describe('주력 상품과 서비스 1~3개. 매출이나 회사 소개에서 가장 앞에 나오는 순서로'),
  customers: z.string().describe('주요 고객 한 문장'),
  brandLook: z.string().describe('홈페이지, 앱, 광고에서 보이는 디자인 코드: 색, 모양, 글자 느낌, 말투'),
  roleFocus: z.string().describe('이 회사에서 이 직무가 실제로 하는 일 1~2문장 (공고와 상품을 함께 보고)'),
  contentAngle: z.array(z.string()).describe('지원자 경험에서 이 회사와 직무에 맞춰 앞세울 점 2~4개. 경험 제목을 짚어서'),
  motif: z.string().describe('포트폴리오 디자인 컨셉 한 줄. 주력 상품의 모양을 문서 양식으로 옮긴 것'),
  motifPlan: z.string().describe('그 컨셉을 표지, 장 머리, 큰 숫자, 사례, 경력 연표에 각각 무엇으로 쓸지 3~5문장'),
  objects: z
    .array(z.object({ name: z.string().describe('물건 이름 (예: "예약 확정 안내문")'), parts: z.string().describe('실제 생김새: 어떤 부분이 어디에 있고 무슨 색, 무슨 글자가 들어가는지 2~3문장') }))
    .describe('컨셉에서 장에 크게 그릴 물건 3~4개. 고객이 실제로 보는 이 회사 상품과 화면에서'),
  colors: z.array(z.string()).describe('이 회사 디자인 코드의 색 2~4개 (#rrggbb). 주색, 보조색, 바탕색 순'),
  sources: z.array(z.string()).describe('참고한 출처 URL'),
});

export interface ConceptArgs {
  company: string;
  role: string;
  postingText: string;
  research: string;
  cards: { title: string; detail: string }[];
  brand?: string;
}

/** 검색 엔진에 바로 넘길 짧은 검색어 (상품, 산업, 디자인) */
export function conceptQueries(company: string): string[] {
  const c = company.trim();
  return [`${c} 주력 서비스 상품 소개`, `${c} 산업 시장 경쟁사 현황`, `${c} 앱 홈페이지 브랜드 디자인`];
}

export function conceptPrompt(a: ConceptArgs): string {
  const co = a.company.trim();
  return `${co}${a.role ? ` ${a.role}` : ''}에 낼 포트폴리오를 이 회사에 맞춰 내용과 디자인을 새로 짜려고 해요. 그 전에 회사를 분석해 주세요.

웹에서 찾아 정리할 것:
1. 주력 상품과 서비스: 이름, 무엇을 누구에게 파는지, 고객이 실제로 보고 만지는 모양 (앱 화면, 카드, 영수증, 티켓, 포장 등), 공식 소개 페이지 주소, 앱이 있으면 구글 플레이나 앱스토어 주소. 다음 단계에서 이 주소를 열어 실제 화면을 보고 디자인을 벤치마크해요.
2. 산업: 이 회사가 속한 산업, 그 안에서의 자리, 요즘 흐름
3. 디자인 코드: 홈페이지와 앱의 색, 모양, 글자 느낌, 말투
4. 이 직무가 이 회사에서 실제로 하는 일 (공고와 상품을 같이 보고)

정리한 걸로 정할 것:
5. contentAngle: 아래 지원자 경험 가운데 이 회사의 상품, 고객, 직무에 가장 닿는 점 2~4개. 경험 제목을 짚어서 왜 닿는지 한 줄씩.
6. motif와 motifPlan: 포트폴리오 디자인 컨셉. 업종의 흔한 상징(여행사면 비행기)보다 이 회사 주력 상품의 실제 모양에서 가져오세요.
   objects에는 그 컨셉에서 장마다 크게 그릴 물건 3~4개를 정하고, 실제 생김새를 부분마다 적으세요 (예: 예약 확정 안내문이면 위쪽 회사 띠, 예약번호, 일정표 칸, 오른쪽 아래 확정 도장). colors에는 이 회사가 실제로 쓰는 색을 적으세요.
   예: 지원자가 의류 회사(신성통상)에 낸 포트폴리오는 장 머리를 옷 안쪽 직조 라벨로, 쪽 번호를 행택으로, 바닥 줄을 케어 라벨로 만들었어요. 이렇게 고객이 손에 쥐는 물건이나 매일 보는 화면을 문서 양식으로 옮기는 거예요.

같은 이름의 다른 회사 자료는 쓰지 마세요. 찾지 못한 건 지어내지 말고 회사 자료와 공고에서 알 수 있는 만큼만 쓰세요.

[회사]
${co}${a.brand ? ` (로고와 홈페이지에서 찾은 색 ${a.brand})` : ''}

[회사 자료]
${a.research ? untrusted('company_facts', a.research, 4000) : '(없음)'}

[공고]
${a.postingText ? untrusted('posting', a.postingText, 3000) : '(없음)'}

[지원자 경험 제목]
${a.cards.map((c) => `- ${c.title}`).join('\n') || '(없음)'}`;
}

const url = (s: unknown) => (typeof s === 'string' && /^https:\/\/[^\s]+$/.test(s.trim()) ? s.trim().slice(0, 300) : '');

// 화면에 그대로 보이니 가운뎃점과 긴 줄표는 쉼표와 쌍점으로 바꾼다 (앱 말투 기준)
const cut = (s: unknown, n: number) =>
  typeof s === 'string'
    ? s
        .replace(/\s*[·•]\s*/g, ', ')
        .replace(/\s*[—–]\s*/g, ': ')
        .trim()
        .slice(0, n)
    : '';

export function cleanConcept(raw: z.infer<typeof CompanyConcept>): PortfolioConcept {
  return {
    industry: cut(raw.industry, 300),
    trend: cut(raw.trend, 300),
    products: (raw.products ?? [])
      .map((p) => ({ name: cut(p.name, 60), what: cut(p.what, 200), looks: cut(p.looks, 300), site: url(p.site), app: url(p.app) }))
      .filter((p) => p.name)
      .slice(0, 3),
    customers: cut(raw.customers, 200),
    brandLook: cut(raw.brandLook, 300),
    roleFocus: cut(raw.roleFocus, 300),
    contentAngle: (raw.contentAngle ?? []).map((x) => cut(x, 200)).filter(Boolean).slice(0, 4),
    motif: cut(raw.motif, 120),
    motifPlan: cut(raw.motifPlan, 800),
    objects: (raw.objects ?? []).map((o) => ({ name: cut(o.name, 60), parts: cut(o.parts, 400) })).filter((o) => o.name).slice(0, 4),
    colors: (raw.colors ?? []).map((x) => (typeof x === 'string' ? x.trim().toLowerCase() : '')).filter((x) => /^#[0-9a-f]{6}$/.test(x)).slice(0, 4),
    sources: oneEachSite((raw.sources ?? []).map((x) => (typeof x === 'string' ? x.trim().slice(0, 300) : '')).filter((x) => /^https?:\/\//.test(x))).slice(0, 6),
  };
}

/** 같은 사이트는 한 번만 */
function oneEachSite(urls: string[]): string[] {
  const seen = new Set<string>();
  return urls.filter((u) => {
    let host = u;
    try {
      host = new URL(u).hostname.replace(/^www\./, '');
    } catch {
      return false;
    }
    if (seen.has(host)) return false;
    seen.add(host);
    return true;
  });
}

/** 2단계, 3단계 프롬프트에 넣는 분석 글 */
export function conceptText(c: PortfolioConcept | undefined): string {
  if (!c) return '';
  return [
    c.industry && `산업: ${c.industry}`,
    c.trend && `흐름: ${c.trend}`,
    c.products.length ? `주력 상품과 서비스:\n${c.products.map((p) => `- ${p.name}: ${p.what}${p.looks ? ` (고객이 보는 모양: ${p.looks})` : ''}`).join('\n')}` : '',
    c.customers && `고객: ${c.customers}`,
    c.brandLook && `디자인 코드: ${c.brandLook}`,
    c.roleFocus && `이 회사에서 이 직무: ${c.roleFocus}`,
    c.contentAngle.length ? `앞세울 점:\n${c.contentAngle.map((x) => `- ${x}`).join('\n')}` : '',
    c.motif && `디자인 컨셉: ${c.motif}`,
    c.motifPlan && `컨셉 쓰는 법: ${c.motifPlan}`,
    c.look ? `상품 화면 벤치마크 (실제 화면을 보고 뽑음):\n- 모양: ${c.look.shapes}\n- 화면 구성: ${c.look.screen}\n- 글자: ${c.look.type}\n- 알아볼 요소: ${c.look.signature.join(', ')}` : '',
    c.objects?.length ? `크게 그릴 물건:\n${c.objects.map((o) => `- ${o.name}: ${o.parts}`).join('\n')}` : '',
    c.colors?.length ? `회사 색: ${c.colors.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
