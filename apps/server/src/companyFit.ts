import type { CompanyFit, CompanyFitArgs } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';

/**
 * 이 회사에 맞추기: 회사 세 줄, 내 이야기 하나와 이유, 첫 문단에 꺼낼 이야기 한 줄.
 * 고르는 일은 AI가 하고, 여기서는 목록에 없는 카드, 포트폴리오에 없는 프로젝트, 자료에 없는 숫자만 거른다.
 */

export const SYSTEM_FIT = `당신은 신입과 주니어 지원서를 수천 장 읽어 본 채용 담당자이자, 지원자 편에 선 코치입니다.
지원자는 글은 직접 쓰고 싶어 하고, 회사마다 무엇을 꺼낼지 고르는 데 시간이 오래 걸려 맞춤 지원을 못 합니다. 당신은 고르는 것까지만 돕습니다.
원칙:
- 제공된 회사 자료와 공고에 적힌 것만 말합니다. 회사 문화, 제품 방향, 브랜드 성격을 자료 이상으로 단정하지 않습니다.
- 지원자의 경험 카드와 포트폴리오에 적힌 일만 씁니다. 경험, 숫자, 기간, 성과를 만들지 않습니다.
- 지원서 문장을 대신 쓰지 않습니다. 무엇을 꺼낼지만 짚습니다.
- 모든 출력은 한국어. 사람이 말하듯 쉬운 해요체로 쓰고, 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거", "역량을 어필" 같은 딱딱한 말을 쓰지 않습니다. "열정을 보여 주세요", "구체적으로 쓰세요" 같은 막연한 말을 하지 않습니다. 이모지를 쓰지 않습니다.`;

export function companyFitPrompt(a: CompanyFitArgs): string {
  const cards = a.cards.map((c) => `- ${c.title}: ${c.detail}`).join('\n');
  return `지원자가 ${a.company || '이 회사'}${a.role ? ` ${a.role}` : ''}에 지원하려고 해요. 20분 안에 이 회사에 맞춘 첫 문단을 직접 쓸 수 있게, 읽을 것과 고를 것을 짧게 정리해 주세요.

[회사 알아보기 결과]
${a.research || '(없음)'}

${a.postingText ? `[공고]\n${a.postingText.slice(0, 8000)}\n\n` : ''}[지원자의 경험 카드]
${cards || '(없음)'}

[지원자의 포트폴리오 원문]
${a.portfolio || '(없음)'}

할 일:
1. lines: 정확히 3줄, makes, wants, note 순서.
   - makes: 이 회사가 실제로 무엇을 만들고 누구에게 파는지 한 문장. 제품이나 서비스 이름을 넣어요.
   - wants: 공고의 하는 일과 자격요건, 인재상을 보고 이 직무에게 무엇을 원하는지 한 문장. 공고의 말을 그대로 늘어놓지 말고 한 가지로 좁혀요.
   - note: 지원자가 첫 문단을 쓸 때 알아 두면 좋은 것 하나(최근 소식, 제품의 사용자, 일하는 방식). 자료에 없으면 공고에서 눈에 띄는 한 가지.
2. pick: 경험 카드와 포트폴리오의 프로젝트 중 이 회사에 가장 맞는 것 하나.
   - card면 카드 제목을, portfolio면 포트폴리오 원문에 적힌 프로젝트 이름을 그대로 복사하세요.
   - why는 wants나 makes와 어떻게 이어지는지 한 문장. 카드나 포트폴리오에 적힌 일만.
   - 맞는 것이 정말 없으면 source는 none, title은 빈 문자열, why에는 어떤 경험이 있으면 좋을지.
3. opening: 첫 문단에 꺼낼 이야기 한 줄. 예: "앱 리뉴얼에서 이탈 화면을 다시 그린 장면으로 시작해, 이 회사 제품의 첫 화면 이야기로 이어 보세요." 문단을 대신 쓰지 말고, 지원자가 쓰지 않은 숫자나 결과를 넣지 마세요.
4. others: pick 다음으로 맞는 후보 0~2개, 같은 방식으로.

가장 중요한 규칙: 자료에 없는 회사 이야기와 지원자 자료에 없는 경험, 숫자, 성과를 만들지 마세요.`;
}

const tidy = (s: string) => unescapeDeep(s ?? '').replace(/\s*·\s*/g, ', ').trim();
const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’()[\]{}<>/\\-]/g, '').toLowerCase();

/**
 * - card는 목록에 있는 제목만, portfolio는 원문에 있는 이름만 (없으면 none으로)
 * - 줄과 이유에 자료에 없는 숫자나 수상이 있으면 그 줄을 빼거나 이유를 비운다
 * - 같은 후보는 한 번만
 */
export function cleanCompanyFit(r: CompanyFit, a: CompanyFitArgs): CompanyFit {
  const d = unescapeDeep(r);
  const titles = new Map(a.cards.map((c) => [squash(c.title), c.title]));
  const port = squash(a.portfolio);
  const companySource = [a.research, a.postingText, a.company, a.role].join('\n');
  const mineSource = [...a.cards.map((c) => `${c.title} ${c.detail}`), a.portfolio, companySource].join('\n');
  const realTitle = (source: string, title: string): string => {
    const t = tidy(title);
    if (!t) return '';
    if (source === 'card') return titles.get(squash(t)) ?? '';
    if (source === 'portfolio') return port && squash(t).length >= 2 && port.includes(squash(t)) ? t : '';
    return '';
  };
  const clean = (s: string) => {
    const t = tidy(s);
    return unsupportedClaims(t, mineSource).length ? '' : t;
  };

  const order = ['makes', 'wants', 'note'] as const;
  const lines = order
    .map((k) => d.lines.find((l) => l.kind === k))
    .filter((l): l is CompanyFit['lines'][number] => !!l)
    .map((l) => ({ kind: l.kind, text: tidy(l.text) }))
    .filter((l) => l.text && !unsupportedClaims(l.text, companySource).length)
    .slice(0, 3);

  const pickTitle = realTitle(d.pick.source, d.pick.title);
  const pick: CompanyFit['pick'] = pickTitle ? { source: d.pick.source, title: pickTitle, why: clean(d.pick.why) } : { source: 'none', title: '', why: d.pick.source === 'none' ? clean(d.pick.why) : '' };

  const seen = new Set([squash(pickTitle)]);
  const others = (d.others ?? [])
    .map((o) => ({ source: o.source, title: realTitle(o.source, o.title), why: clean(o.why) }))
    .filter((o) => {
      if (!o.title || seen.has(squash(o.title))) return false;
      seen.add(squash(o.title));
      return true;
    })
    .slice(0, 2);

  // 고른 것이 목록에 없었으면 다음 후보를 올린다
  if (pick.source === 'none' && d.pick.source !== 'none' && others.length) {
    const [first, ...rest] = others;
    return { lines, pick: first, opening: '', others: rest };
  }
  return { lines, pick, opening: clean(d.opening), others };
}
