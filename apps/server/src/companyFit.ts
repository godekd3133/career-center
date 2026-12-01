import { quoteInPosting, withJosa, type CompanyFitArgs, type CompanyFitPlan, type FitNeed, type FitTodo } from '@cc/core';
import { unescapeDeep, unsupportedClaims } from './postprocess.ts';
import { untrusted, UNTRUSTED_RULE } from './untrusted.ts';

/**
 * 이 회사에 맞추기: 회사가 바라는 것과 내 스펙을 견주고, 모자란 곳을 채울 할 일을 추천한다.
 * 견주고 고르는 일은 AI가 하고, 여기서는 목록에 없는 카드, 기술, 자격증, 포트폴리오에 없는 프로젝트,
 * 자료에 없는 숫자, 공고와 회사 자료에 이름이 없는 자격증 추천만 거른다.
 */

export const SYSTEM_FIT = `당신은 신입과 주니어 지원서를 수천 장 읽어 본 채용 담당자이자, 지원자 편에 선 코치입니다.
지원자는 이 회사가 무엇을 바라는지, 자기에게 무엇이 모자란지, 그래서 무엇부터 해야 할지 알고 싶어 합니다.
원칙:
- 제공된 회사 자료와 공고에 적힌 것만 회사가 바라는 것으로 씁니다. 회사 문화, 제품 방향, 요건을 자료 이상으로 단정하지 않습니다.
- 지원자의 경험 카드, 기술, 자격증, 포트폴리오에 적힌 것만 지원자가 가진 것으로 씁니다. 경험, 숫자, 기간, 성과를 만들지 않습니다.
- 할 일은 지원자가 실제로 할 수 있는 크기로 짧게 짚습니다. 자격증은 공고나 회사 자료에 이름이 적힌 것만 추천합니다.
- 모든 출력은 한국어. 사람이 말하듯 쉬운 해요체로 쓰고, 가운뎃점(·)으로 단어를 묶거나 "~ 기준", "근거", "증거", "역량을 어필" 같은 딱딱한 말을 쓰지 않습니다. "열정을 보여 주세요", "구체적으로 쓰세요" 같은 막연한 말을 하지 않습니다. 이모지를 쓰지 않습니다.
${UNTRUSTED_RULE}`;

export function companyFitPrompt(a: CompanyFitArgs): string {
  const cards = a.cards.map((c) => `- ${c.title}: ${c.detail}`).join('\n');
  return `지원자가 ${a.company || '이 회사'}${a.role ? ` ${a.role}` : ''}에 지원하려고 해요. 회사가 바라는 것과 지원자가 가진 것을 견줘 맞는 점과 모자란 점을 짚고, 모자란 곳을 채울 할 일을 추천해 주세요.

[회사 알아보기 결과]
${a.research || '(없음)'}

${a.postingText ? `[공고]\n${untrusted('posting', a.postingText, 8000)}\n\n` : ''}[지원자 정보]
${a.profile || '(없음)'}

[지원자의 기술]
${a.skills.length ? a.skills.join(', ') : '(없음)'}

[지원자의 자격증]
${a.certs.length ? a.certs.join(', ') : '(없음)'}

[지원자의 경험 카드]
${cards || '(없음)'}

[지원자의 포트폴리오 원문]
${a.portfolio || '(없음)'}

할 일:
1. needs: 회사가 이 직무에게 바라는 것 4~7개, 중요한 것부터.
   - 공고의 자격요건과 우대사항, 인재상, 이 직무에 바라는 것에서 골라요. 비슷한 것은 하나로 묶어요.
   - quote에는 그 말이 적힌 부분을 그대로 복사해요.
   - 지원자 자료와 견줘 status를 정해요. 분명히 맞는 경험이나 기술이 있으면 match, 비슷하지만 모자라면 partial, 없으면 gap.
   - match와 partial은 mineRef에 맞는 것 하나를 자료에 적힌 이름 그대로 넣고, mine에 무엇이 어떻게 맞는지 한 문장.
   - partial과 gap은 missing에 무엇이 모자란지 한 문장.
2. todos: partial과 gap을 채울 할 일 3~6개, 빨리 할 수 있고 효과가 큰 것부터.
   - 종류: 자격증 따기(cert), 공부(study), 포트폴리오 보강(portfolio), 면접 연습(practice), 경험 정리나 쌓기(experience).
   - 이미 있는 경험인데 카드에 결과나 쓴 기술이 비어 있으면 "카드에 결과 적기"처럼 경험 정리를 먼저 추천해요.
   - 자격증은 공고나 회사 자료에 이름이 적힌 것만 추천하고 certName에 그 이름을 넣어요.
   - need에는 채우는 needs의 need를 그대로 넣어요.

가장 중요한 규칙: 자료에 없는 회사 이야기와 지원자 자료에 없는 경험, 기술, 자격증, 숫자, 성과를 만들지 마세요.`;
}

const tidy = (s: string) => unescapeDeep(s ?? '').replace(/\s*·\s*/g, ', ').trim();
const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’()[\]{}<>/\\-]/g, '').toLowerCase();

/**
 * - 회사가 바라는 것: 자료에 없는 숫자가 들면 뺀다. 인용은 자료에 실제로 있을 때만 남긴다
 * - 맞는 점: 카드는 목록의 제목, 기술과 자격증은 내 목록에 있는 것, 포트폴리오는 원문에 있는 이름만. 없으면 모자란 점으로 내린다
 * - 할 일: 자료에 없는 숫자가 들면 뺀다. 자격증은 공고나 회사 자료에 이름이 있을 때만. 같은 제목은 한 번만
 */
export function cleanCompanyFit(r: CompanyFitPlan, a: CompanyFitArgs): CompanyFitPlan {
  const d = unescapeDeep(r);
  const companySource = [a.research, a.postingText, a.company, a.role].join('\n');
  const mineSource = [...a.cards.map((c) => `${c.title} ${c.detail}`), a.skills.join(', '), a.certs.join(', '), a.profile, a.portfolio, companySource].join('\n');
  const company = squash(companySource);
  const port = squash(a.portfolio);
  const lists = {
    card: new Map(a.cards.map((c) => [squash(c.title), c.title])),
    skill: new Map(a.skills.map((s) => [squash(s), s])),
    cert: new Map(a.certs.map((s) => [squash(s), s])),
  };
  const realRef = (ref: FitNeed['mineRef']): FitNeed['mineRef'] => {
    const name = tidy(ref.name);
    if (!name || ref.kind === 'none') return { kind: 'none', name: '' };
    if (ref.kind === 'portfolio') return port && squash(name).length >= 2 && port.includes(squash(name)) ? { kind: 'portfolio', name } : { kind: 'none', name: '' };
    const hit = lists[ref.kind].get(squash(name));
    return hit ? { kind: ref.kind, name: hit } : { kind: 'none', name: '' };
  };
  const mineLine = (s: string) => {
    const t = tidy(s);
    return unsupportedClaims(t, mineSource).length ? '' : t;
  };
  const companyLine = (s: string) => {
    const t = tidy(s);
    return unsupportedClaims(t, companySource).length ? '' : t;
  };

  const seenNeed = new Set<string>();
  const needs: FitNeed[] = [];
  for (const n of d.needs ?? []) {
    const need = companyLine(n.need);
    if (!need || seenNeed.has(squash(need))) continue;
    seenNeed.add(squash(need));
    const quoteRaw = tidy(n.quote);
    const quote = quoteRaw && (quoteInPosting(quoteRaw, companySource) || (squash(quoteRaw).length >= 2 && company.includes(squash(quoteRaw)))) ? quoteRaw : '';
    let status = n.status;
    let mineRef = status === 'gap' ? { kind: 'none' as const, name: '' } : realRef(n.mineRef);
    let mine = status === 'gap' ? '' : mineLine(n.mine);
    // 맞다고 했는데 내 자료에서 찾을 수 없으면 모자란 점으로 내린다
    if (status !== 'gap' && mineRef.kind === 'none') {
      status = 'gap';
      mine = '';
      mineRef = { kind: 'none', name: '' };
    }
    // 맞는 것은 찾았지만 설명에 지어낸 숫자가 있었으면 이름만 보여 준다
    if (status !== 'gap' && !mine) mine = `${withJosa(mineRef.name, '이', '가')} 이어져요`;
    const missingRaw = status === 'match' ? '' : companyLine(n.missing) && mineLine(n.missing);
    const missing = status === 'match' ? '' : missingRaw || '내 자료에서 아직 찾지 못했어요';
    needs.push({ need, from: n.from, quote, status, mine, mineRef, missing });
    if (needs.length >= 8) break;
  }

  const needNames = new Set(needs.map((n) => n.need));
  const seenTodo = new Set<string>();
  const todos: FitTodo[] = [];
  for (const t of d.todos ?? []) {
    const title = tidy(t.title);
    if (!title || seenTodo.has(squash(title))) continue;
    // 제목과 이유에 자료에 없는 숫자(점수, 기간 성과 등)가 들면 뺀다. 걸리는 시간은 따로 둔다
    if (unsupportedClaims(title, mineSource).length) continue;
    const certName = tidy(t.certName);
    if (t.category === 'cert' && !(certName && squash(certName).length >= 2 && company.includes(squash(certName)))) continue;
    seenTodo.add(squash(title));
    todos.push({
      title,
      why: mineLine(t.why),
      category: t.category,
      need: needNames.has(tidy(t.need)) ? tidy(t.need) : '',
      doneWhen: mineLine(t.doneWhen),
      effort: tidy(t.effort).slice(0, 20),
      round: t.round,
      certName: t.category === 'cert' ? certName : '',
    });
    if (todos.length >= 6) break;
  }
  return { needs, todos };
}
