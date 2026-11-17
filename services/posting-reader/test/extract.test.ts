import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlToText, isUsable, postingFromHtml, siteOf, SITES, splitSections, toPostingText } from '../src/extract.ts';
import { allowedBy, parseRobots } from '../src/fetcher.ts';

test('robots: 우리 이름 묶음이 없으면 * 묶음을 따르고, 긴 규칙이 이긴다', () => {
  const txt = `User-agent: GPTBot
Disallow: /

User-agent: *
Disallow: /zf_user/member/
Allow: /zf_user/member/public
Disallow: /feed.php`;
  const r = parseRobots(txt);
  assert.ok(allowedBy(r, '/zf_user/jobs/relay/view-detail?rec_idx=1'));
  assert.ok(!allowedBy(r, '/zf_user/member/resume'));
  assert.ok(allowedBy(r, '/zf_user/member/public/x'));
  assert.ok(!allowedBy(r, '/feed.php'));
});

test('robots: 우리 이름을 막은 사이트는 읽지 않는다', () => {
  const r = parseRobots(`User-agent: CareerCenterBot\nDisallow: /\n\nUser-agent: *\nDisallow:`);
  assert.ok(!allowedBy(r, '/Recruit/GI_Read/1'));
});

test('htmlToText: 블록은 줄로, 스크립트는 지운다', () => {
  const t = htmlToText('<div><h3>자격요건</h3><ul><li>Java 3년</li><li>Spring&nbsp;Boot</li></ul><script>x()</script></div>');
  assert.equal(t, '자격요건\n\n- Java 3년\n\n- Spring Boot');
});

test('splitSections: 이모지나 기호가 붙은 머리글도 구역으로 나눈다', () => {
  const s = splitSections(['주요업무', '🏃 합류하시면 이런 일을 해요', 'ㆍ백엔드 API 설계', '자격요건', 'ㆍSpring 경력 4년 이상', '■ 우대사항', 'ㆍ대규모 트래픽 경험', '복지 및 혜택', 'ㆍ스톡옵션'].join('\n'));
  assert.match(s.duties!, /백엔드 API/);
  assert.match(s.requirements!, /Spring 경력/);
  assert.match(s.preferred!, /트래픽/);
  assert.match(s.benefits!, /스톡옵션/);
  const t = splitSections(['자격요건', '- Java', '유의사항', '- 허위 기재 시 취소', '필요 스택', '- Kotlin'].join('\n'));
  assert.equal(t.requirements, '- Java\n- Kotlin', '유의사항은 빼고, 필요 스택은 자격요건으로');
});

test('사이트별 본문 주소', () => {
  const sar = siteOf(new URL('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55089251'))!;
  assert.deepEqual(sar.bodyUrls(new URL('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55089251')), ['https://www.saramin.co.kr/zf_user/jobs/relay/view-detail?rec_idx=55089251']);
  const jk = siteOf(new URL('https://www.jobkorea.co.kr/Recruit/GI_Read/50186609'))!;
  assert.deepEqual(jk.bodyUrls(new URL('https://www.jobkorea.co.kr/Recruit/GI_Read/50186609')), ['https://www.jobkorea.co.kr/Recruit/GI_Read_Comt_Ifrm?Gno=50186609']);
  assert.equal(siteOf(new URL('https://www.jobplanet.co.kr/job/search?posting_ids[]=1')), null, '자동 읽기를 막은 잡플래닛은 지원하지 않는다');
});

test('원티드: 페이지 데이터에서 칸별로 꺼낸다', () => {
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { initialData: { position: '백엔드 개발자', main_tasks: '• API 설계', requirements: '• Kotlin 1년 이상', preferred_points: '• 대규모 시스템' } } } })}</script>`;
  const p = SITES.find((s) => s.id === 'wanted')!.fromPage!(html)!;
  assert.equal(p.title, '백엔드 개발자');
  assert.equal(p.sections!.requirements, '• Kotlin 1년 이상');
});

test('그림으로만 올린 공고는 쓸 수 없다고 본다', () => {
  const site = SITES.find((s) => s.id === 'saramin')!;
  const p = postingFromHtml('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=1', site, '<div><img src="/upload/a.jpg"><img src="/upload/b.jpg"><p>채용공고 상세</p></div>');
  assert.equal(isUsable(p), false);
  assert.equal(p.images, 2);
});

test('toPostingText: 구역이 둘 이상이면 머리표를 붙여 정리한다', () => {
  const t = toPostingText({ url: '', source: '', title: '', images: 0, text: '', sections: { requirements: '- Java', duties: '- API' } });
  assert.equal(t, '[주요 업무]\n- API\n\n[자격요건]\n- Java');
});

test('홈페이지 찾기: 사람인 "홈페이지" 표기, 잡코리아 홈 버튼, 채용 사이트와 SNS는 제외', async () => {
  const { findHomepage } = await import('../src/homepage.ts');
  assert.equal(findHomepage('<dt>홈페이지</dt><dd><a href="http://www.aladin.co.kr" target="_blank">www.aladin.co.kr</a></dd>'), 'https://www.aladin.co.kr');
  assert.equal(findHomepage('<a href="http://www.gimgane.co.kr" class="button button-home" target="_blank">'), 'https://www.gimgane.co.kr');
  assert.equal(findHomepage('<a href="https://www.instagram.com/x">홈페이지</a>'), null);
  assert.equal(findHomepage('<p>홈페이지 www.saramin.co.kr</p>'), null);
  assert.equal(findHomepage('<dt>홈페이지</dt><dd><a href="http://10.0.0.1:8080">내부</a></dd>'), null);
  // 홈페이지 칸이 비어 있으면 다음 줄의 엉뚱한 주소를 집지 않는다
  assert.equal(findHomepage('<tr><th>홈페이지</th><td></td></tr><tr><th>배너</th><td><a href="https://www.coupang.com">광고</a></td></tr>'), null);
  assert.equal(findHomepage('<dt>홈페이지</dt><dd><a href="https://www.career.co.kr">커리어</a></dd>'), null);
});

test('회사 로고: 잡코리아, 원티드와 사람인 로고, 채용 사이트 자체 로고는 제외', async () => {
  const { findLogo } = await import('../src/homepage.ts');
  assert.equal(findLogo('<img src="//imgs.jobkorea.co.kr/img1/_whitebg/200X80/Co_Logo/Logo/2022/4/27/JK_CO_cgpQ.png?v=1">'), 'https://imgs.jobkorea.co.kr/img1/_whitebg/200X80/Co_Logo/Logo/2022/4/27/JK_CO_cgpQ.png');
  assert.equal(findLogo('{"legalName":"원티드랩","logo":"https://static.wanted.co.kr/images/wdes/0_4.54699760.png"}'), 'https://static.wanted.co.kr/images/wdes/0_4.54699760.png');
  assert.equal(findLogo('<img src="//pds.saramin.co.kr/company/logo/202001/01/abc_1.png">'), 'https://pds.saramin.co.kr/company/logo/202001/01/abc_1.png');
  assert.equal(findLogo('<meta property="og:image" content="https://clogo.saramin.co.kr/company/logo/201902/27/pnkixo_9kwm-0_logo.jpg" >'), 'https://clogo.saramin.co.kr/company/logo/201902/27/pnkixo_9kwm-0_logo.jpg');
  assert.equal(findLogo('<meta property="og:image" content="https://www.saraminimage.co.kr/logo/saraminsnslogo.png" >'), null);
  assert.equal(findLogo('<img alt="JOBKOREA" src="https://file2.jobkorea.co.kr/Net/Mng/Image/LogoImage?FN=x.png">'), null);
});

test('잡코리아 기업 검색: 이름이 똑같은 회사만 고른다', async () => {
  const { companyPageFromSearch } = await import('../src/homepage.ts');
  const html =
    '<a href="https://www.jobkorea.co.kr/Recruit/Co_Read/C/576745"><span><span>넵튠</span>엔지니어링</span></a>' +
    '<a href="https://www.jobkorea.co.kr/Recruit/Co_Read/C/12250651"><span>㈜<span>넵튠</span></span></a>' +
    '<a href="https://www.jobkorea.co.kr/Company/44746671"><span>㈜<span>무브인터렉티브</span></span></a>';
  assert.equal(companyPageFromSearch(html, '(주)넵튠'), 'https://www.jobkorea.co.kr/Recruit/Co_Read/C/12250651');
  assert.equal(companyPageFromSearch(html, '무브인터렉티브'), 'https://www.jobkorea.co.kr/Company/44746671');
  assert.equal(companyPageFromSearch(html, '넥슨'), null);
});

test('사람인 기업 검색: 이름이 똑같은 회사만 고른다', async () => {
  const { saraminPageFromSearch } = await import('../src/homepage.ts');
  const html =
    '<a href="/zf_user/company-info/view?csn=AAA=" class="x">(주)코스모더마바이오</a>' +
    '<a href="/zf_user/company-info/view-inner-finance?csn=BBB=">전체</a>' +
    '<a href="/zf_user/company-info/view?csn=Q1dk%3D%3D" class="x"><b>흥국생명보험</b>(주)</a>';
  assert.equal(saraminPageFromSearch(html, '흥국생명보험'), 'https://www.saramin.co.kr/zf_user/company-info/view?csn=Q1dk%3D%3D');
  assert.equal(saraminPageFromSearch(html, '코스모바이오'), null);
});

test('공고 그림: 내용 그림만 고르고 로고와 아이콘은 뺀다', async () => {
  const { contentImages } = await import('../src/extract.ts');
  const html = '<img src="https://file1.jobkorea.co.kr/Mng/2026/10/ktis100_1015_1(1).jpg"><img src="https://file1.jobkorea.co.kr/Mng/2026/10/ktis100_1015_1(1).jpg"><img src="/images/logo.png"><img src="https://x.com/ico_star.png"><img width="16" src="https://x.com/dot.gif"><img src="data:image/png;base64,AAA">';
  assert.deepEqual(contentImages(html, 'https://www.jobkorea.co.kr/Recruit/GI_Read_Comt_Ifrm?Gno=1'), ['https://file1.jobkorea.co.kr/Mng/2026/10/ktis100_1015_1(1).jpg']);
});

test('공고 그림: 워터마크와 세로가 작은 그림은 빠진다', async () => {
  const { contentImages } = await import('../src/extract.ts');
  const html = '<img src="https://www.saraminimage.co.kr/recruit/os_hk_25/07_netmarble_top_250909.png"><img src="https://www.saraminimage.co.kr/recruit/bbs_recruit7/watermark_match_basic.png"><img height="40" src="https://x.com/line.png"><img width="700" height="1800" src="https://x.com/recruit_01.jpg">';
  assert.deepEqual(contentImages(html, 'https://www.saramin.co.kr/'), ['https://www.saraminimage.co.kr/recruit/os_hk_25/07_netmarble_top_250909.png', 'https://x.com/recruit_01.jpg']);
});

test('회사 규모: 기업구분이 있으면 그대로, 없으면 사원 수로 짐작', async () => {
  const { findCompanySize } = await import('../src/homepage.ts');
  assert.deepEqual(findCompanySize('<dt>사원수</dt><dd>80명</dd><dt>기업구분</dt><dd>중소기업</dd>'), { size: '중소기업', employees: 80 });
  assert.deepEqual(findCompanySize('<span>사원수 1,520명</span>'), { size: '대기업', employees: 1520 });
  assert.deepEqual(findCompanySize('<p>회사 소개</p>'), { size: null, employees: null });
});

test('회사 소개의 기업 정보: 잡코리아 칸 뒤 값, 사람인 설립 문장과 값 뒤 매출액', async () => {
  const { findCompanyFacts } = await import('../src/homepage.ts');
  const jk = '<dl><dt>산업</dt><dd>컴퓨터시스템 통합 자문 및 구축 서비스업</dd><dt>설립일</dt><dd>1999.06.17</dd><dt>자본금</dt><dd>-</dd><dt>매출액</dt><dd>165억 9천만원</dd><dt>대표자</dt><dd>최승관</dd><dt>주소</dt><dd>서울 영등포구 문래동3가 54-66</dd></dl>';
  assert.deepEqual(findCompanyFacts(jk), { industry: '컴퓨터시스템 통합 자문 및 구축 서비스업', ceo: '최승관', founded: '19990617', address: '서울 영등포구 문래동3가 54-66', business: null, revenue: '165억 9천만원' });
  const sr =
    '<p>업력 13년차</p><p>2014년 7월 17일 설립</p><strong>3,774만원</strong><span>매출액</span>' +
    '<dt>업종</dt><dd>솔루션&#183;SI&#183;ERP</dd><dt>대표자명</dt><dd>최성우</dd>' +
    '<dt>사업내용</dt><dd><p class="ellipsis" title="경영 컨설팅, 교육 사업">경영 컨설팅…</p></dd><dt>주소</dt><dd>서울 종로구 종로12길 23</dd>';
  assert.deepEqual(findCompanyFacts(sr), { industry: '솔루션, SI, ERP', ceo: '최성우', founded: '20140717', address: '서울 종로구 종로12길 23', business: '경영 컨설팅, 교육 사업', revenue: '3,774만원' });
  assert.deepEqual(findCompanyFacts('<p>회사 소개</p><dt>매출액</dt><dd>툴팁</dd>'), { industry: null, ceo: null, founded: null, address: null, business: null, revenue: null });
});
