import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPortfolioVersion, currentVersionId, pickPortfolioVersion, portfolioVersions, removePortfolioVersion, type PortfolioArgs, type PortfolioDraft } from '@cc/core';
import { cleanDeckCss, cleanDeckHtml, deckBlocks, pageClaims } from '../src/portfolioDeck.ts';
import { cleanConcept, conceptPrompt, conceptQueries, conceptText } from '../src/portfolioConcept.ts';
import { lookOfHtml, lookUrls, withLook } from '../src/productLook.ts';
import { asMaster, cleanDesign, cleanMasterPortfolio, revisePortfolioPrompt, rowLabel, cleanPortfolio, fitVisual, fromMaster, masterPortfolioPrompt, portfolioPrompt, portfolioSentences, withPortfolioSentences } from '../src/portfolio.ts';

const args: PortfolioArgs = {
  company: '모두투어',
  role: '제휴영업',
  postingText: '[주요업무] 제휴 채널 프로모션 기획, 파트너사 관리',
  research: '사업 숫자:\n- 3분기 매출 820억 원 [출처: 금융감독원 전자공시]',
  cards: [
    { id: 'a', title: '업셀링 제안 방식 바꾸기', detail: '페이히어 / 결과 제안 성공률 약 12% → 82.3% / 3개월 80건 이상 성사' },
    { id: 'b', title: '리드 주소 정리', detail: '쿠팡 / 리드 주소 약 23,492건 일괄 변환' },
  ],
};

const base = (o: Partial<PortfolioDraft> = {}): PortfolioDraft => ({
  claim: '제휴처의 숫자에서 다음 프로모션을 찾습니다',
  keyNumbers: [],
  headlines: { motive: '', tasks: '', plan: '' },
  motive: { facts: [], text: '', why: { company: '', role: '', me: '' } },
  tasks: [],
  profile: [],
  cases: [],
  plan: [],
  closing: '',
  design: { brand: '', accent: '', style: 'paper' },
  ...o,
});

const kase = (o: Partial<PortfolioDraft['cases'][number]>): PortfolioDraft['cases'][number] => ({
  cardId: 'a',
  title: '제안 방식을 바꾸자, 12%가 82.3%가 됐습니다',
  visual: 'beforeAfter',
  before: { kicker: '이전', value: '12%', label: '같은 기능 설명' },
  after: { kicker: '이후', value: '82.3%', label: '업종별 패키지' },
  steps: [],
  numbers: [],
  context: '',
  note: '3개월 | 80건 이상 성사',
  tools: '',
  rows: [],
  table: { head: [], rows: [] },
  examples: [],
  atCompany: '제휴처 고객이 반응하는 혜택을 먼저 확인하겠습니다.',
  ...o,
}) as PortfolioDraft['cases'][number];

test('포트폴리오: 없는 경험과 지어낸 숫자가 든 사례는 버리고 번호를 다시 맞춘다', () => {
  const d = cleanPortfolio(
    base({
      cases: [kase({ cardId: 'zzz' }), kase({ title: '매출을 40% 올렸습니다' }), kase({}), kase({ cardId: 'b', title: '리드 23,492건을 정리했습니다', visual: 'numbers', before: { kicker: '', value: '', label: '' }, after: { kicker: '', value: '', label: '' }, numbers: [{ value: '23,492건', label: '정제한 리드' }], note: '' })],
      keyNumbers: [
        { value: '82.3%', label: '파트너 맞춤 제안 성공률', caseNo: 3 },
        { value: '99%', label: '지어낸 숫자', caseNo: 3 },
        { value: '23,492건', label: '협력사 리드 데이터 정제', caseNo: 4 },
        { value: '82.3%', label: '빠진 사례', caseNo: 2 },
      ],
    }),
    args,
  );
  assert.equal(d.cases.length, 2);
  assert.deepEqual(d.keyNumbers.map((n) => [n.value, n.caseNo]), [['82.3%', 1], ['23,492건', 2]]);
});

test('포트폴리오: 회사 숫자는 회사 자료에 있고 출처가 맞을 때만 남긴다', () => {
  const d = cleanPortfolio(
    base({
      motive: {
        facts: [
          { value: '820억 원', label: '3분기 매출', source: '금융감독원 전자공시' },
          { value: '2배', label: '예약 유입', source: '금융감독원 전자공시' },
          { value: '820억 원', label: '3분기 매출', source: '어느 블로그' },
        ],
        text: '매출이 늘고 있습니다.',
        why: { company: '', role: '', me: '' },
      },
    }),
    args,
  );
  assert.deepEqual(d.motive.facts.map((f) => f.value), ['820억 원']);
});

test('포트폴리오: 입사 후 계획은 3, 6, 12개월 순서로 하나씩', () => {
  const d = cleanPortfolio(base({ plan: [{ when: '12개월', title: '', text: 'c' }, { when: '3개월', title: '', text: 'a' }, { when: '3개월', title: '', text: 'x' }, { when: '6개월', title: '', text: 'b' }] }), args);
  assert.deepEqual(d.plan.map((p) => p.text), ['a', 'b', 'c']);
});

test('포트폴리오: 말투 고칠 문장을 꺼냈다가 같은 자리에 다시 넣는다', () => {
  const d = base({ cases: [kase({ rows: [{ label: '행동', text: '업종별로 묶었습니다' }] })], motive: { facts: [], text: '동기', why: { company: '회사', role: '직무', me: '나' } }, plan: [{ when: '3개월', title: '익히기', text: '계획' }], headlines: { motive: 'm', tasks: 't', plan: 'p' }, closing: '끝' });
  const texts = portfolioSentences(d).map((t) => `${t}!`);
  const back = withPortfolioSentences(d, texts);
  assert.equal(back.cases[0].title, `${d.cases[0].title}!`);
  assert.equal(back.cases[0].atCompany, `${d.cases[0].atCompany}!`);
  assert.equal(back.motive.text, '동기!');
  assert.deepEqual(back.motive.why, { company: '회사!', role: '직무!', me: '나!' });
  assert.equal(back.cases[0].rows[0].text, '업종별로 묶었습니다!');
  assert.equal(back.plan[0].text, '계획!');
  assert.equal(back.claim, `${d.claim}!`);
  assert.deepEqual(back.headlines, { motive: 'm!', tasks: 't!', plan: 'p!' });
  assert.equal(back.closing, '끝!');
  assert.equal(back.cases[0].context, '!');
});

test('포트폴리오: 프로필은 경험 목록에 있는 회사만, 한 일은 자료에 있는 말만', () => {
  const d = cleanPortfolio(base({ profile: [{ org: '페이히어', intro: '페이히어에서 가맹점 900곳을 맡았습니다.', duties: ['업셀링 제안', '세금계산서 발행'], work: [] }, { org: '삼성전자', intro: '', duties: ['영업'], work: [] }] }), args);
  // 자료에 없는 숫자가 든 소개 문장은 비운다
  assert.deepEqual(d.profile, [{ org: '페이히어', intro: '', duties: ['업셀링 제안'], work: [] }]);
});

test('포트폴리오: 장 제목과 사례 설명의 숫자가 틀리면 그 칸만 비운다', () => {
  const d = cleanPortfolio(base({ headlines: { motive: '매출 40% 성장하는 회사', tasks: '해 봤습니다', plan: '' }, cases: [kase({ context: '하루 500건을 처리했습니다.' })] }), args);
  assert.equal(d.headlines.motive, '');
  assert.equal(d.headlines.tasks, '해 봤습니다');
  assert.equal(d.cases[0].context, '');
});

test('포트폴리오 프롬프트: 경험 id와 지어내지 말라는 규칙, 서류 말투 규칙을 넘긴다', () => {
  const p = portfolioPrompt(args);
  assert.match(p, /id=a \| 업셀링 제안 방식 바꾸기/);
  assert.match(p, /만들지 마세요/);
  assert.match(p, /서류 글 말투 규칙/);
  assert.match(p, /포트폴리오 글 규칙/);
  assert.doesNotMatch(p, /requirements/);
});

test('포트폴리오: 보충 줄의 숫자만 틀리면 사례는 남기고 그 줄만 비운다', () => {
  const d = cleanPortfolio(base({ cases: [kase({ note: '4명 팀 | 3개월' })] }), args);
  assert.equal(d.cases.length, 1);
  assert.equal(d.cases[0].note, '');
});

test('포트폴리오: 보충 줄에서 자료에 없는 말만 든 조각은 빼고, 회사 이름을 두 번 붙이지 않는다', () => {
  const d = cleanPortfolio(base({ cases: [kase({ note: '3개월 | 엑셀 | 80건 이상 성사', atCompany: '모두투어에서 제휴처 혜택을 먼저 보겠습니다.' })] }), args);
  assert.equal(d.cases[0].note, '3개월 | 80건 이상 성사');
  assert.equal(d.cases[0].atCompany, '제휴처 혜택을 먼저 보겠습니다.');
});

test('포트폴리오 회사 색: AI가 고른 색이 쓸 만하면 그 색, 회색이나 틀린 값이면 로고에서 찾은 색', () => {
  const P = { style: 'paper' };
  assert.deepEqual(cleanDesign({ brand: '#FEE500', accent: '#3C1E1E' }, '#fad801'), { brand: '#fee500', accent: '#3c1e1e', ...P });
  assert.deepEqual(cleanDesign({ brand: '#888888', accent: '' }, '#fda11e'), { brand: '#fda11e', accent: '', ...P });
  assert.deepEqual(cleanDesign({ brand: 'red', accent: 'red' }), { brand: '', accent: '', ...P });
  assert.deepEqual(cleanDesign(undefined, '#367ef7'), { brand: '#367ef7', accent: '', ...P });
  assert.deepEqual(cleanDesign({ brand: '#367ef7', accent: '#367EF7' }), { brand: '#367ef7', accent: '', ...P });
  // 장 모양은 세 가지 중 하나, 모르는 값이면 기본 모양
  assert.equal(cleanDesign({ brand: '#367ef7', accent: '', style: 'solid' }).style, 'solid');
  assert.equal(cleanDesign({ brand: '', accent: '', style: 'neon' as never }).style, 'paper');
});

test('포트폴리오 프롬프트: 로고에서 찾은 색을 AI에게 보여 준다', () => {
  assert.match(portfolioPrompt(args, '#fda11e'), /#fda11e/);
  assert.match(portfolioPrompt(args), /색을 찾지 못했어요/);
});

test('마스터 포트폴리오: 경험마다 사례를 남기고 7개로 자르지 않으며, 공고에 딸린 칸은 비운다', () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `c${i}`, title: `경험 ${i}`, detail: `결과 ${i + 10}건` }));
  const a = { ...args, company: '', postingText: '', research: '', cards: many };
  const d = cleanMasterPortfolio(
    {
      claim: '데이터로 제안을 바꿔 왔습니다',
      keyNumbers: [{ value: '10건', label: '처리', caseNo: 1 }],
      cases: many.map((c, i) => ({ cardId: c.id, title: `${i + 10}건을 처리했습니다`, visual: 'numbers' as const, before: { kicker: '', value: '', label: '' }, after: { kicker: '', value: '', label: '' }, steps: [], numbers: [{ value: `${i + 10}건`, label: '처리' }], context: '', note: '', tools: '', rows: [], table: { head: [], rows: [] }, examples: [] })),
      profile: [],
      why: { role: '경험 0에서 결과를 냈습니다.', me: '' },
    },
    a,
  );
  assert.equal(d.cases.length, 9);
  // 회사와 상관없는 지원동기 칸은 마스터에 남는다
  assert.equal(d.motive.why?.role, '경험 0에서 결과를 냈습니다.');
  assert.deepEqual([d.motive.text, d.tasks.length, d.plan.length, d.design.brand], ['', 0, 0, '']);
  assert.doesNotMatch(masterPortfolioPrompt(a), /지원하는 회사/);
});

test('포트폴리오: 사례 칸의 가운뎃점 묶기는 쉼표로 바꾼다', () => {
  const d = cleanPortfolio(base({ cases: [kase({ visual: 'items', steps: ['원장·지사장 자료', '홍보물'] })] }), args);
  assert.deepEqual(d.cases[0].steps, ['원장, 지사장 자료', '홍보물']);
});

test('포트폴리오 그림: 전후 칸이 글이면 숫자 카드로, 전후 비교 장에는 숫자 줄을 두지 않는다', () => {
  const text = fitVisual(kase({ before: { kicker: '이전', value: '기준 없음', label: '' }, after: { kicker: '이후', value: '기준 2개', label: '3일 미결제' }, numbers: [{ value: '약 100곳', label: '맡은 가맹점' }] }));
  assert.equal(text.visual, 'numbers');
  assert.deepEqual(text.numbers.map((n) => n.value), ['기준 2개', '약 100곳']);
  const ba = fitVisual(kase({ numbers: [{ value: '약 100건', label: '제안' }] }));
  assert.equal(ba.visual, 'beforeAfter');
  assert.deepEqual(ba.numbers, []);
  const steps = fitVisual(kase({ visual: 'steps', steps: ['a', 'b'], numbers: [{ value: '15곳', label: '에이전시' }] }));
  assert.deepEqual(steps.numbers, []);
});

test('포트폴리오: 그림 아래 줄은 자료에 없는 숫자가 든 줄만 뺀다', () => {
  const d = cleanPortfolio(base({ cases: [kase({ rows: [{ label: '행동', text: '업종별 패키지로 제안했습니다.' }, { label: '결과', text: '성공률을 95%까지 올렸습니다.' }] })] }), args);
  assert.deepEqual(d.cases[0].rows.map((r) => r.label), ['행동']);
});

test('맞춤 포트폴리오: 마스터를 바탕으로 AI가 다시 짠 사례를 두고, 비운 칸만 마스터로 채운다', () => {
  const m = { cardId: 'a', title: '업셀링', visual: 'numbers' as const, before: { kicker: '', value: '', label: '' }, after: { kicker: '', value: '', label: '' }, steps: [], numbers: [{ value: '82.3%', label: '제안 성공률' }], rows: [{ label: '행동', text: '업종별 패키지로 제안했습니다.' }], table: { head: [], rows: [] }, examples: [] };
  // AI가 공고에 맞춰 제목과 줄을 바꿨으면 그대로
  const kept = fromMaster([kase({ title: '파트너 맞춤 제안', rows: [{ label: '결과', text: '성공률을 올렸습니다.' }] })], [m]);
  assert.equal(kept[0].title, '파트너 맞춤 제안');
  assert.equal(kept[0].rows[0].label, '결과');
  // 줄을 비웠으면 마스터 줄로
  const filled = fromMaster([kase({ rows: [] })], [m]);
  assert.deepEqual(filled[0].rows, m.rows);
  // 마스터에 없는 경험은 그대로
  assert.equal(fromMaster([kase({ cardId: 'b', title: '주소 정리' })], [m])[0].title, '주소 정리');
  assert.match(portfolioPrompt({ ...args, master: [m] }), /마스터를 바탕으로/);
  assert.doesNotMatch(portfolioPrompt(args), /마스터 포트폴리오 사례/);
});

test('맞춤 포트폴리오: 왜 직무, 왜 나는 마스터를 바탕으로 AI가 고친 글, 걸러지면 마스터 글', () => {
  const masterWhy = { role: '가맹점을 맡아 재계약으로 이어 갔습니다.', me: '기준을 정리했습니다.' };
  const d = cleanPortfolio(base({ motive: { facts: [], text: '', why: { company: '', role: '제휴 채널에 가까운 일을 했습니다.', me: '' } } }), { ...args, masterWhy });
  assert.equal(d.motive.why?.role, '제휴 채널에 가까운 일을 했습니다.');
  assert.equal(d.motive.why?.me, masterWhy.me);
  assert.match(portfolioPrompt({ ...args, masterWhy }), /마스터 지원동기/);
});

test('사례 줄 꼬리표: 자료 모양대로 짧은 이름이나 빈칸, 문장은 비운다', () => {
  assert.equal(rowLabel('캠프'), '캠프');
  assert.equal(rowLabel('[결과]'), '결과');
  assert.equal(rowLabel(''), '');
  assert.equal(rowLabel('업종별로 나눈 제안'), '');
  const d = cleanPortfolio(base({ cases: [kase({ title: '처리량', visual: 'items', before: { kicker: '', value: '', label: '' }, after: { kicker: '', value: '', label: '' }, steps: ['조회', '반려'], rows: [{ label: '', text: '하루 최대 518건을 처리했습니다.' }, { label: '홍보', text: '인스타그램을 운영했습니다.' }] })] }), { ...args, cards: [{ id: 'a', title: '처리량', detail: '하루 최대 518건 처리, 인스타그램 운영' }] });
  assert.deepEqual(d.cases[0].rows.map((r) => r.label), ['', '홍보']);
});

test('회사 컨셉 덱: CSS는 .deck 안 규칙만, 바깥 요청은 버린다', () => {
  const css = cleanDeckCss(`.deck .page { background: #fff; }
.deck .ticket::after { content: "GIFT"; }
body { display: none; }
.deck .a, .app { color: red; }
.deck .b { background: url(https://evil.example/x.png); }
@import "x.css";
.deck .c { position: fixed; }`);
  assert.match(css, /\.deck \.page/);
  assert.match(css, /GIFT/);
  assert.doesNotMatch(css, /body|\.app|url|import|fixed/);
});

test('회사 컨셉 덱: 장 HTML에서 스크립트, 이벤트, 주소, 다른 그림을 지우고 사진 로고 자리만 남긴다', () => {
  const h = cleanDeckHtml(`<section class="page"><script>alert(1)</script><div onclick="x()" style="color:red">글</div><a href="https://x.example">링크</a><img src="https://x.example/a.png"><img data-slot="photo" src="x" style="width:100px" onerror="y()"><div style="background:url(https://x.example)">b</div><style>.x{}</style></section>`);
  assert.doesNotMatch(h, /script|onclick|onerror|https|<style/);
  assert.match(h, /<img data-slot="photo" alt="" style="width:100px">/);
  assert.match(h, /글/);
  assert.match(cleanDeckHtml('<div>맨 글</div>'), /^<section class="page">/);
});

test('회사 컨셉 덱: 자료에 없는 숫자가 든 장을 찾고, 장 번호는 넘긴다', () => {
  const src = '업셀링 성공률 82.3% 리드 주소 23,492건';
  assert.deepEqual(pageClaims('<section class="page"><b>03</b> 성공률 82.3%</section>', src, 8), []);
  assert.ok(pageClaims('<section class="page">성공률 95%</section>', src, 8).length > 0);
  const blocks = deckBlocks({
    company: '모두투어',
    role: '제휴영업',
    postingText: '',
    research: '',
    brand: '',
    draft: base({ claim: '가맹점 100곳을 맡아 본', cases: [kase({})] }),
    facts: { name: '나한이', role: '', contacts: [], education: [], certs: [], timeline: [{ id: 'a', period: '2024.06', org: '페이히어', role: '인턴', title: '' }], hasPhoto: true },
  });
  assert.match(blocks.get('cover') ?? '', /data-slot="photo"/);
  assert.match(blocks.get('case:1') ?? '', /회사: 페이히어/);
});

test('피드백으로 고치기: 피드백과 지금 판을 보여 주고, 마스터는 회사 칸을 비운다', () => {
  const cur = base({ cases: [kase({})] });
  const prompt = revisePortfolioPrompt(args, cur, '색을 더 차분하게, 업셀링을 맨 앞에', false);
  assert.match(prompt, /색을 더 차분하게/);
  assert.match(prompt, /\[공고\]/);
  const mp = revisePortfolioPrompt({ ...args, company: '', postingText: '', research: '' }, cur, '더 짧게', true);
  assert.match(mp, /마스터 포트폴리오/);
  assert.doesNotMatch(mp, /\[공고\]/);
  const m = asMaster(base({ headlines: { motive: '지금 지원합니다', tasks: '', plan: '' }, motive: { facts: [{ value: '1', label: 'a', source: 'b' }], text: '', why: { company: '회사 글', role: '직무 글', me: '' } }, cases: [kase({ atCompany: '하겠습니다.' })] }));
  assert.equal(m.headlines.motive, '');
  assert.deepEqual(m.motive.facts, []);
  assert.equal(m.motive.why?.company, '');
  assert.equal(m.motive.why?.role, '직무 글');
  assert.equal(m.cases[0].atCompany, '');
});

test('포트폴리오 판: 쌓고, 고르고, 지우고, 예전 모양도 첫 판으로 읽는다', () => {
  const d1 = base({ claim: '하나' });
  const d2 = base({ claim: '둘' });
  const old = { draft: d1, updatedAt: '2026-12-01T00:00:00.000Z' };
  assert.equal(portfolioVersions(old).length, 1);
  const two = addPortfolioVersion(old, d2, ' 더 짧게 ');
  assert.equal(two.versions?.length, 2);
  assert.equal(two.draft.claim, '둘');
  assert.equal(two.versions?.[1].feedback, '더 짧게');
  const back = pickPortfolioVersion(two, 'v1');
  assert.equal(back.draft.claim, '하나');
  assert.equal(currentVersionId(back), 'v1');
  const left = removePortfolioVersion(two, two.current!);
  assert.equal(left.draft.claim, '하나');
  assert.equal(removePortfolioVersion(left, 'v1'), left);
});

test('회사 분석: 상품은 3개까지, 출처는 URL만 남기고, 내용 프롬프트에 들어간다', () => {
  const c = cleanConcept({
    industry: ' 기업 복지 솔루션 ',
    trend: '식대 복지 도입이 늘어요',
    products: [
      { name: '식권대장', what: '모바일 식권', looks: '앱 속 식권 카드와 바코드' },
      { name: '복지대장', what: '복지 포인트', looks: '포인트 잔액 화면' },
      { name: '', what: '이름 없음', looks: '' },
      { name: 'A', what: '', looks: '' },
      { name: 'B', what: '', looks: '' },
    ],
    customers: '기업 인사팀·총무팀 — 대기업',
    brandLook: '초록과 주황',
    roleFocus: '기업 고객에게 도입 제안',
    contentAngle: ['가맹점 100곳 업셀링 제안'],
    motif: '모바일 식권 카드',
    motifPlan: '표지는 식권 카드',
    objects: [{ name: '식권 카드', parts: '위쪽 초록 띠와 바코드' }, { name: '', parts: '빈 이름' }],
    colors: ['#0A8F5B', 'red', '#123'],
    sources: ['https://vendys.co.kr', 'https://www.vendys.co.kr/a', 'javascript:alert(1)', '그냥 글'],
    // 가운뎃점과 줄표는 바뀐다
  });
  assert.equal(c.industry, '기업 복지 솔루션');
  assert.deepEqual(c.objects.map((o) => o.name), ['식권 카드']);
  assert.deepEqual(c.colors, ['#0a8f5b']);
  assert.equal(c.customers, '기업 인사팀, 총무팀: 대기업');
  assert.deepEqual(c.products.map((p) => p.name), ['식권대장', '복지대장', 'A']);
  assert.deepEqual(c.sources, ['https://vendys.co.kr']);
  const text = conceptText(c);
  assert.match(text, /식권대장: 모바일 식권 \(고객이 보는 모양: 앱 속 식권 카드와 바코드\)/);
  assert.match(text, /디자인 컨셉: 모바일 식권 카드/);
  assert.equal(conceptText(undefined), '');
  assert.match(portfolioPrompt(args, '', text), /\[회사 분석\][\s\S]*식권대장/);
  assert.doesNotMatch(portfolioPrompt(args), /\[회사 분석\]/);
  assert.ok(conceptQueries('현대벤디스').every((q) => q.startsWith('현대벤디스 ')));
  assert.match(conceptPrompt({ company: '현대벤디스', role: '', postingText: '', research: '', cards: [{ title: '가맹점 관리', detail: '' }] }), /- 가맹점 관리/);
});

test('덱 장: 자료에 없는 연월일 날짜는 걸러 낸다', () => {
  const src = '2024.06 - 2024.09 페이히어';
  assert.deepEqual(pageClaims('<section class="page"><p>2026-11-08</p></section>', src, 9), ['2026-11-08']);
  assert.deepEqual(pageClaims('<section class="page"><p>2024.06.01</p></section>', src, 9), []);
});

test('상품 벤치마크: 사이트 색과 화면 그림을 뽑고, 실제 화면을 봤을 때만 물건과 색을 바꾼다', () => {
  const html = `<title>식권대장</title><meta name="theme-color" content="#1db53a"><meta property="og:image" content="/res/og.png">
    <style>.a{color:#1DB53A}.b{color:#ffffff}.c{color:#ff6b00}</style><img src="/res/main_app_01.png"><img src="/res/logo.png"><img src="http://x.com/a.png">`;
  const look = lookOfHtml(html, 'https://sikdae.com/');
  assert.equal(look.title, '식권대장');
  assert.deepEqual(look.colors, ['#1db53a', '#ff6b00']);
  assert.deepEqual(look.pictures, ['https://sikdae.com/res/og.png', 'https://sikdae.com/res/main_app_01.png']);
  const base = cleanConcept({ industry: '', trend: '', products: [{ name: '식권대장', what: '', looks: '', site: 'https://sikdae.com', app: 'javascript:x' }], customers: '', brandLook: '', roleFocus: '', contentAngle: [], motif: '', motifPlan: '', objects: [{ name: '식권', parts: '' }], colors: ['#000080'], sources: ['https://play.google.com/store/apps/details?id=a'] });
  assert.deepEqual(lookUrls(base), ['https://sikdae.com', 'https://play.google.com/store/apps/details?id=a']);
  const seen = withLook(base, { colors: ['#1DB53A', 'green'], shapes: '둥근 카드', screen: '위 잔액', type: '굵은 숫자', signature: ['잔액 카드'], objects: [{ name: '결제 화면', parts: '초록 버튼' }], seen: true }, [look]);
  assert.deepEqual(seen.colors, ['#1db53a']);
  assert.deepEqual(seen.objects.map((o) => o.name), ['결제 화면']);
  assert.match(conceptText(seen), /상품 화면 벤치마크[\s\S]*잔액 카드/);
  const notSeen = withLook(base, { colors: [], shapes: '', screen: '', type: '', signature: [], objects: [], seen: false }, [look]);
  assert.equal(notSeen.look, undefined);
  assert.deepEqual(notSeen.colors, ['#000080']);
});
