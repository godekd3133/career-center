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
  const p = postingFromHtml('u', site, '<div><img src="a.jpg"><img src="b.jpg"><p>채용공고 상세</p></div>');
  assert.equal(isUsable(p), false);
  assert.equal(p.images, 2);
});

test('toPostingText: 구역이 둘 이상이면 머리표를 붙여 정리한다', () => {
  const t = toPostingText({ url: '', source: '', title: '', images: 0, text: '', sections: { requirements: '- Java', duties: '- API' } });
  assert.equal(t, '[주요 업무]\n- API\n\n[자격요건]\n- Java');
});
