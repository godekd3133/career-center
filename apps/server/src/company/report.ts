import { z } from 'zod';
import { unescapeDeep } from '../postprocess.ts';
import type { CompanyInfo } from './index.ts';
import { untrusted, UNTRUSTED_RULE } from '../untrusted.ts';

/**
 * 회사 보고서: 공고 화면의 회사 정보(국민연금 가입 정보, 전자공시 재무)를 AI가 지원자 눈높이로 풀어 쓴다.
 * - 증감률, 퇴사 비율 같은 계산은 여기서 미리 해서 넘긴다 (AI가 셈을 틀리지 않게).
 * - 받은 숫자 밖의 사실(사건, 평판, 연봉 등)은 쓰지 않게 한다. 판단은 AI가 하고 여기서는 모양만 다듬는다.
 */

export const CompanyReport = z.object({
  headline: z.string().describe('이 회사를 한 문장으로. 숫자에서 보이는 가장 큰 흐름'),
  money: z.string().describe('매출과 이익이 몇 년 사이 어떻게 움직였는지 2~3문장. 재무 자료가 없으면 빈 문자열'),
  people: z.string().describe('직원 수와 최근 1년 입사, 퇴사 흐름이 뜻하는 것 2~3문장. 국민연금 자료가 없으면 빈 문자열'),
  good: z.array(z.string()).describe('지원자에게 좋게 볼 만한 점 1~3개, 한 문장씩. 숫자에서 보이는 것만'),
  watch: z.array(z.string()).describe('더 알아보면 좋을 점 1~3개, 한 문장씩. 숫자에서 보이는 것만, 겁주지 않게'),
  ask: z
    .array(
      z.object({
        question: z.string().describe('면접이나 커피챗에서 회사에 물어볼 질문 하나'),
        why: z.string().describe('어떤 숫자 때문에 이 질문인지 한 문장'),
      }),
    )
    .describe('2~3개'),
});
export type CompanyReport = z.infer<typeof CompanyReport>;

export const SYSTEM_COMPANY_REPORT = `당신은 취업 준비생 곁에서 함께 준비하는 햄스터 코치입니다. 지원하려는 회사의 공개 자료를 지원자 눈높이로 풀어 줍니다.
원칙:
- 받은 숫자와 회사 개요만 사실로 씁니다. 뉴스, 평판, 연봉, 복지, 사건처럼 받지 않은 내용을 만들어내지 않습니다.
- 숫자는 받은 그대로 쓰고 새로 계산하지 않습니다. 증감률과 비율은 미리 계산해 드린 값을 씁니다.
- 국민연금 가입자 수는 실제 직원 수와 다를 수 있고(해외 인력, 일부 계약직 등), 입사와 퇴사는 국민연금 가입과 상실 인원이라는 점을 알고 해석합니다.
- 좋다, 나쁘다를 단정하지 말고 "이렇게 볼 수 있어요"처럼 지원자가 판단할 수 있게 씁니다.
- 모든 출력은 한국어 해요체. 짧고 쉬운 문장으로 쓰고, 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거" 같은 딱딱한 말을 쓰지 않습니다. 이모지를 쓰지 않습니다.
${UNTRUSTED_RULE}`;

/** 원 → "3조 3,266억원", "165억원" */
export function wonText(n: number): string {
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (a >= 1e12) {
    const eok = Math.round((a % 1e12) / 1e8);
    return `${sign}${Math.floor(a / 1e12).toLocaleString('ko-KR')}조${eok ? ` ${eok.toLocaleString('ko-KR')}억` : ''}원`;
  }
  if (a >= 1e8) return `${sign}${Math.round(a / 1e8).toLocaleString('ko-KR')}억원`;
  return `${sign}${Math.round(a / 1e4).toLocaleString('ko-KR')}만원`;
}
const pct = (now: number, before: number) => (before > 0 ? `${now >= before ? '+' : ''}${(((now - before) / before) * 100).toFixed(1)}%` : null);

/** AI에 넘길 회사 자료: 받은 값과 미리 계산한 변화 */
export function companyFacts(info: CompanyInfo): string {
  const lines: string[] = [`회사: ${info.name}`];
  if (info.industry) lines.push(`업종: ${info.industry}`);
  if (info.founded) lines.push(`설립: ${info.founded.slice(0, 4)}년`);
  if (info.listed) lines.push(`상장: ${info.listed}`);
  if (info.business) lines.push(`하는 일: ${info.business}`);

  const months = info.months.filter((m) => m.employees !== null) as { ym: string; employees: number; hires: number; leaves: number }[];
  if (info.employees !== null) {
    lines.push('', `[국민연금 가입 정보${info.asOf ? `, ${info.asOf} 자료` : ''}]`, `직원(가입자) 수: ${info.employees.toLocaleString('ko-KR')}명`);
    if (months.length >= 2) {
      const first = months[months.length - 1];
      const last = months[0];
      const diff = last.employees - first.employees;
      lines.push(`${first.ym} ${first.employees.toLocaleString('ko-KR')}명 → ${last.ym} ${last.employees.toLocaleString('ko-KR')}명 (${diff >= 0 ? '+' : ''}${diff.toLocaleString('ko-KR')}명, ${pct(last.employees, first.employees) ?? '-'})`);
      lines.push(`달별 직원 수(오래된 달부터): ${[...months].reverse().map((m) => m.employees).join(', ')}`);
    }
    if (info.hires12 !== null && info.leaves12 !== null) {
      const avg = months.length ? months.reduce((s, m) => s + m.employees, 0) / months.length : info.employees;
      lines.push(`최근 ${months.length || 12}개월 입사 ${info.hires12.toLocaleString('ko-KR')}명, 퇴사 ${info.leaves12.toLocaleString('ko-KR')}명`);
      if (avg > 0) lines.push(`평균 직원 수 대비 1년 퇴사 비율 약 ${((info.leaves12 / avg) * 100).toFixed(0)}%, 입사 비율 약 ${((info.hires12 / avg) * 100).toFixed(0)}%`);
      // 한 달 퇴사가 평소의 두 배를 넘고 5명 이상일 때만 눈에 띄는 달로 알려 준다
      const usual = months.length ? months.reduce((s, m) => s + m.leaves, 0) / months.length : 0;
      const peak = [...months].sort((a, b) => b.leaves - a.leaves)[0];
      if (peak && peak.leaves >= 5 && peak.leaves >= usual * 2) lines.push(`퇴사가 눈에 띄게 많았던 달: ${peak.ym} ${peak.leaves}명 (한 달 평균 ${usual.toFixed(0)}명)`);
    }
  }

  const fin = [...info.finance].sort((a, b) => a.year - b.year);
  if (fin.length) {
    lines.push('', '[전자공시 재무 (사업보고서)]');
    for (const y of fin) {
      const parts = [
        y.revenue !== null && `매출 ${wonText(y.revenue)}`,
        y.operatingProfit !== null && `영업이익 ${wonText(y.operatingProfit)}`,
        y.netIncome !== null && `순이익 ${wonText(y.netIncome)}`,
        y.revenue && y.operatingProfit !== null && `영업이익률 ${((y.operatingProfit / y.revenue) * 100).toFixed(1)}%`,
      ].filter(Boolean);
      lines.push(`${y.year}년: ${parts.join(', ')}`);
    }
    for (let i = 1; i < fin.length; i++) {
      const a = fin[i - 1];
      const b = fin[i];
      const ch = [
        a.revenue && b.revenue !== null && `매출 ${pct(b.revenue, a.revenue)}`,
        a.operatingProfit !== null && b.operatingProfit !== null && (a.operatingProfit > 0 ? `영업이익 ${pct(b.operatingProfit, a.operatingProfit)}` : a.operatingProfit <= 0 && b.operatingProfit > 0 ? '영업이익 흑자로 돌아섬' : b.operatingProfit <= 0 ? '영업손실 이어짐' : null),
      ].filter(Boolean);
      if (ch.length) lines.push(`${a.year}년 → ${b.year}년: ${ch.join(', ')}`);
    }
  } else if (info.revenueText) {
    lines.push('', `[채용 사이트 회사 소개] 매출액 ${info.revenueText}`);
  }
  return lines.join('\n');
}

export function companyReportPrompt(info: CompanyInfo, role: string): string {
  return `지원자가 ${info.name}${role ? `의 "${role}" 공고` : ' 공고'}를 보고 있어요. 아래 공개 자료로 이 회사를 지원자 눈높이에서 풀어 주세요.

${untrusted('company_facts', companyFacts(info), 12000)}

쓰는 법:
- headline: 숫자에서 보이는 가장 큰 흐름 한 문장 (예: "매출은 3년째 늘고 사람도 조금씩 늘고 있어요").
- money: 재무 자료가 있을 때만. 매출과 이익이 어떻게 움직였는지, 이익이 남는 구조인지 쉽게. 없으면 빈 문자열.
- people: 국민연금 자료가 있을 때만. 직원 수가 늘었는지 줄었는지, 입사와 퇴사가 많은 편인지. 퇴사 비율은 업종마다 다르다는 것을 생각해서 단정하지 말고. 없으면 빈 문자열.
- good, watch: 위 숫자에서 보이는 것만. 지원자 입장에서 의미를 한 문장으로.
- "기준", "근거", "증거"라는 낱말은 쓰지 마세요.
- ask: 이 숫자를 보고 면접이나 커피챗에서 자연스럽게 물어볼 만한 질문. 회사를 몰아세우는 말투가 아니라 궁금해서 묻는 말투로.`;
}

/**
 * 공개 자료를 찾지 못한 회사: 숫자 대신 공고 글만 받는다.
 * 회사를 평가할 자료가 없다는 것을 먼저 말하고, 공고에 적힌 것과 지원자가 직접 확인할 것을 중심으로 쓰게 한다.
 */
export function unknownCompanyPrompt(name: string, location: string, role: string, posting: string): string {
  const text = posting.replace(/\s+/g, ' ').trim().slice(0, 4000);
  return `지원자가 ${name}${role ? `의 "${role}" 공고` : ' 공고'}를 보고 있어요.${location ? ` 근무 지역은 ${location}이에요.` : ''}
국민연금 가입 정보, 금융감독원 전자공시, 채용 사이트 회사 소개 어디에서도 이 회사의 공개 자료를 찾지 못했어요. 작은 가게나 새로 생긴 회사일 수 있어요.

${text ? `[공고 글]\n${untrusted('posting', text, 4000)}` : '공고 글도 받지 못했어요.'}

쓰는 법:
- headline: 공개된 회사 자료가 없어서 지원 전에 직접 확인할 것이 많다는 것을 부드럽게 한 문장으로.
- money, people: 자료가 없으니 빈 문자열.
- good: 공고 글에 실제로 적힌 것 중 지원자에게 좋게 볼 만한 점만 (없으면 빈 배열). 공고에 없는 것은 만들지 마세요.
- watch: 공고 글에서 빠져 있거나 흐릿해서 확인해 볼 점 (예: 회사 규모, 계약 형태, 근무 시간이 안 적혀 있음).
- ask: 면접이나 연락할 때 회사 규모, 하는 일, 함께 일할 사람을 자연스럽게 물어볼 질문. why에는 어떤 정보가 없어서 묻는지 한 문장.
- 회사 이름만 보고 업종이나 평판을 짐작해서 쓰지 마세요. "기준", "근거", "증거"라는 낱말은 쓰지 마세요.`;
}

/** 빈 항목을 빼고 길이를 맞춘다 */
export function cleanCompanyReport(r: CompanyReport, info: Pick<CompanyInfo, 'finance' | 'revenueText' | 'employees'>): CompanyReport {
  const x = unescapeDeep(r);
  const list = (a: string[]) => a.map((s) => s.trim()).filter(Boolean).slice(0, 3);
  return {
    headline: x.headline.trim(),
    money: info.finance.length || info.revenueText ? x.money.trim() : '',
    people: info.employees !== null ? x.people.trim() : '',
    good: list(x.good),
    watch: list(x.watch),
    ask: x.ask.filter((a) => a.question.trim()).slice(0, 3).map((a) => ({ question: a.question.trim(), why: a.why.trim() })),
  };
}
