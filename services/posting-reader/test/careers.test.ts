import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ymd } from '../src/careers/types.ts';
import { parseLotte } from '../src/careers/sites/lotte.ts';
import { parseCj } from '../src/careers/sites/cj.ts';
import { parseHanwha } from '../src/careers/sites/hanwha.ts';
import { parseNaver } from '../src/careers/sites/naver.ts';
import { careerFromTitle, parseKakao } from '../src/careers/sites/kakao.ts';
import { parseCoupang } from '../src/careers/sites/coupang.ts';
import { parseKt } from '../src/careers/sites/kt.ts';
import { parseSamsung } from '../src/careers/sites/samsung.ts';
import { parseLg } from '../src/careers/sites/lg.ts';
import { parseSk } from '../src/careers/sites/sk.ts';
import { parseHyundai } from '../src/careers/sites/hyundai.ts';
import { sitesFor } from '../src/careers/index.ts';
import { innerOf, toText } from '../src/careers/detail.ts';
import { parseSamsungDetail } from '../src/careers/sites/samsung.ts';
import { parseLgDetail } from '../src/careers/sites/lg.ts';
import { parseSkDetail } from '../src/careers/sites/sk.ts';
import { parseHyundaiDetail } from '../src/careers/sites/hyundai.ts';
import { parseLotteDetail } from '../src/careers/sites/lotte.ts';
import { parseCjDetail } from '../src/careers/sites/cj.ts';
import { parseHanwhaDetail } from '../src/careers/sites/hanwha.ts';
import { parseNaverDetail } from '../src/careers/sites/naver.ts';
import { parseKakaoDetail } from '../src/careers/sites/kakao.ts';
import { parseCoupangDetail } from '../src/careers/sites/coupang.ts';
import { parseKtDetail } from '../src/careers/sites/kt.ts';
import '../src/careers/sites.ts';

test('ymd: 여러 날짜 꼴을 YYYY-MM-DD로', () => {
  assert.equal(ymd('2026.10.16'), '2026-10-16');
  assert.equal(ymd('2026년 10월 01일(목)'), '2026-10-01');
  assert.equal(ymd('20261018'), '2026-10-18');
  assert.equal(ymd('2026-09-29T00:44:46-04:00'), '2026-09-29');
  assert.equal(ymd(null), '');
});

test('회사 이름으로 그룹 채용 사이트를 고른다', () => {
  const ids = (q: string) => sitesFor(q).map((s) => s.id);
  assert.deepEqual(ids('삼성전자'), ['samsung']);
  assert.deepEqual(ids('LG에너지솔루션'), ['lg']);
  assert.deepEqual(ids('(주)카카오뱅크'), ['kakao']);
  assert.deepEqual(ids('SK하이닉스'), ['sk']);
  assert.deepEqual(ids('현대자동차'), ['hyundai']);
  assert.deepEqual(ids('kt ds'), ['kt']);
  assert.deepEqual(ids('배달의민족'), []);
});

test('롯데: 카드 HTML에서 공고를 꺼낸다', () => {
  const html = `<ul class="job-card-list"><li><div class="job-card-group"><p class="bage-group"><span class="ico-bage-anncmtype">경력</span></p>
    <div class="cmp-name">롯데바이오로직스</div><div class="card-tit"><a class="line-clamp" href="/apply/announcement/detail/21991941?compcd=?id=bookmark1000">2026년 10월 경력사원 채용</a></div>
    <p class="date">2026.10.13 ~ 2026.10.21</p><p class="dday">D-3</p></div></li></ul>`;
  const [j] = parseLotte(html);
  assert.equal(j.id, 'lotte-21991941');
  assert.equal(j.company, '롯데바이오로직스');
  assert.equal(j.career, '경력');
  assert.equal(j.deadline, '2026-10-21');
  assert.equal(j.url, 'https://recruit.lotte.co.kr/apply/announcement/detail/21991941');
});

test('CJ: 마감된 공고는 빼고, 상시는 마감일 없음', () => {
  const json = JSON.stringify({
    ds_newRecruitList: [
      { gubun: '1', zz_jo_num: '8634', zz_title: '올리브영<BR>경력채용', compnm: 'CJ올리브영', zz_target_1: 'B', zz_str_dt_str: '2026.04.13', zz_till_hire: 'Y', dday: 88888, zz_close_yn: 'N' },
      { gubun: '2', zz_jo_num: 'J1', zz_title: '닫힘', compnm: 'CJ제일제당', dday: 0, zz_close_yn: 'Y' },
    ],
  });
  const jobs = parseCj(json);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].title, '올리브영 경력채용');
  assert.equal(jobs[0].career, '경력');
  assert.equal(jobs[0].deadline, null);
});

test('한화: 계열사 이름의 / 뒤를 자른다', () => {
  const { jobs, hasNext } = parseHanwha(JSON.stringify({ data: { hasNext: false, list: [{ sdNm: '한화시스템/ICT', rtNm: 'Data Scientist', rtAcptStrtDttm: '2026.10.08 15:00', rtAcptEndDttm: '2026.10.18 23:59', rtSeq: 19944 }] } }), '경력');
  assert.equal(hasNext, false);
  assert.equal(jobs[0].company, '한화시스템');
  assert.equal(jobs[0].deadline, '2026-10-18');
  assert.equal(jobs[0].career, '경력');
});

test('네이버: 계열사 이름을 한글로, 근무지 코드를 이름으로', () => {
  const { jobs, total } = parseNaver(JSON.stringify({ totalSize: 25, list: [{ annoId: 30005533, sysCompanyCdNm: 'NAVER WEBTOON', annoSubject: '백엔드 (경력)', entTypeCdNm: '무관', subJobCdNm: 'Backend', workAreaCd: '0010', staYmdTime: '2026.10.08 12:00:00', endYmdTime: '2026.10.27 18:00:00' }] }));
  assert.equal(total, 25);
  assert.equal(jobs[0].company, '네이버웹툰');
  assert.equal(jobs[0].career, '신입/경력');
  assert.equal(jobs[0].location, '분당');
});

test('카카오: 신입/경력은 제목에서, 닫힌 공고는 뺀다', () => {
  assert.equal(careerFromTitle('LLM Research Engineer (신입/경력)'), '신입/경력');
  assert.equal(careerFromTitle('서버 개발자'), '');
  const { jobs } = parseKakao(JSON.stringify({ totalPage: 1, jobList: [{ realId: 'P-1', jobOfferTitle: '서버 개발자 (경력)', companyName: '카카오페이', regDate: '2026-09-30T13:05:05', endDate: null }, { realId: 'P-2', jobOfferTitle: 'x', closeFlag: true }] }));
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].career, '경력');
  assert.equal(jobs[0].deadline, null);
});

test('쿠팡: 한국 근무만, 제목 앞 [계열사]를 회사로', () => {
  const jobs = parseCoupang(JSON.stringify({ jobs: [
    { id: 1, title: '[쿠팡페이] 리스크 매니저', location: { name: 'Seoul, South Korea' }, first_published: '2026-09-29T00:44:46-04:00' },
    { id: 2, title: 'Engineer', location: { name: 'Seattle, WA' } },
    { id: 3, title: 'x', location: { name: 'z-Test & Templates Only, Korea' } },
  ] }));
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].company, '쿠팡페이');
  assert.equal(jobs[0].title, '리스크 매니저');
  assert.equal(jobs[0].location, '서울');
});

test('KT: 접수 중만, 모집 분야에서 직무와 지역을 나눈다', () => {
  const jobs = parseKt(JSON.stringify({ data: [
    { recruitNoticeSn: 268348, company: ' kt cs ', title: '재무회계 경력직 채용', recruitClassName: '신입경력', recruitSectorList: [{ recruitSectorName: '회계결산-대전' }], receiveStartDatetime: '2026-10-02 10:00:00', receiveEndDatetime: '2026-10-18 23:59:59', isInTime: true },
    { recruitNoticeSn: 1, title: '지난 공고', isInTime: false },
  ] }));
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].company, 'kt cs');
  assert.equal(jobs[0].career, '신입/경력');
  assert.equal(jobs[0].field, '회계결산');
  assert.equal(jobs[0].location, '대전');
});

test('삼성: 목록 HTML 조각에서 공고와 쪽 수를 꺼낸다', () => {
  const html = `<input class="divCnt" data-value="5" data-max="2"><ul><li><a href="#" data-value="23,304"><p class="company">삼성물산 패션부문</p><h3 class="title">경력사원 채용</h3>
    <p class="info"><span>경력</span><span class="period">2026.10.16 ~ 2026.10.27</span></p><span class="flag blue">D-9</span><span class="flag grey">마케팅</span></a></li></ul>`;
  const { jobs, pages } = parseSamsung(html);
  assert.equal(pages, 2);
  assert.equal(jobs[0].id, 'samsung-23304');
  assert.equal(jobs[0].company, '삼성물산 패션부문');
  assert.equal(jobs[0].career, '경력');
  assert.equal(jobs[0].field, '마케팅');
  assert.equal(jobs[0].startDate, '2026-10-16');
  assert.equal(jobs[0].deadline, '2026-10-27');
});

test('LG: 인재 Pool은 마감일 없음', () => {
  const jobs = parseLg(JSON.stringify({ data: { jobNoticeList: [
    { jobNoticeId: 1002314, jobNoticeName: '[HSAD] 회계 신입', companyName: 'HSAD', careerTypeName: '신입', jobGroupName: '경영지원', recEndDateTime: '2026.11.01 23:00', noticeStatus: 'POSTING' },
    { jobNoticeId: 9, jobNoticeName: '인재 Pool', companyName: 'LG전자', noticeStatus: 'SAVE', recEndDateTime: '2099.12.31 23:00' },
  ] } }));
  assert.equal(jobs[0].deadline, '2026-11-01');
  assert.equal(jobs[1].deadline, null);
});

test('SK: 무관은 신입/경력, 한글 날짜를 읽는다', () => {
  const [j] = parseSk(JSON.stringify({ list: [{ noticeID: 'R262030', title: '공정관리 경력직', corpName: 'SK에코플랜트', recruitType: '무관', jobRole: 'A, B, C, D', workingArea: '전국', start: '2026년 10월 01일(목)', end: '2026년 10월 18일(일)', remainDay: 0 }] }));
  assert.equal(j.career, '신입/경력');
  assert.equal(j.field, 'A, B, C');
  assert.equal(j.deadline, '2026-10-18');
});

test('현대자동차: 연도-유형-번호로 id와 주소를 만든다', () => {
  const [j] = parseHyundai(JSON.stringify({ data: { list: [{ recuYy: '2026', recuType: 'N5', recuCls: 226, recuNoticeNm: '[계약직] 드라이버', channelCodeNm: '계약직', secCodeNm: '기타', workPlaceCodeNm: '경기', applyStartDt: '20261007', applyEndDt: '20261018', jdRecuCateNm: '일반공고' }] } }));
  assert.equal(j.id, 'hyundai-2026-N5-226');
  assert.equal(j.field, '');
  assert.equal(j.deadline, '2026-10-18');
  assert.equal(j.url, 'https://talent.hyundai.com/apply/applyView.hc?recuYy=2026&recuType=N5&recuCls=226');
});

// ───────── 공고 한 건의 본문 ─────────

test('innerOf: 겹친 div까지 짝을 맞춰 안쪽만 꺼낸다', () => {
  const html = '<div class="a"><div class="board-content x"><div>안</div>끝</div><div>밖</div></div>';
  assert.equal(innerOf(html, 'board-content'), '<div>안</div>끝');
  assert.equal(innerOf(html, 'none'), '');
});

test('toText: 표는 칸마다 줄을 바꾸고, 원문 HTML 속 줄바꿈은 무시한다', () => {
  assert.equal(toText('<table><tr><td>직무</td><td>주요\n업무</td></tr></table>'), '직무\n주요 업무');
  assert.equal(toText('그냥 글\r\n둘째 줄'), '그냥 글\n둘째 줄');
});

test('삼성: 직무마다 주요 업무, 자격요건, 우대사항, 근무지', () => {
  const json = JSON.stringify({ data: { result: { qlfctKr: '' }, items: [
    { titleKr: '변압기 설계', taskKr: '- 계통 구성 설계', qlfctKr: '- 유관경력 2년 이상', favorKr: '- 변압기 업계 경력', workPlaceKr: '- 경기 용인시' },
    { titleKr: '배터리 개발', taskKr: '- 셀 설계', qlfctKr: '- 석사 이상', favorKr: '', workPlaceKr: '' },
  ] } });
  const d = parseSamsungDetail(json)!;
  assert.match(d.text, /^■ 변압기 설계\n\n\[주요 업무\]\n- 계통 구성 설계\n\n\[자격요건\]\n- 유관경력 2년 이상\n\n\[우대사항\]\n- 변압기 업계 경력\n\n\[근무지\]\n- 경기 용인시/);
  assert.match(d.text, /■ 배터리 개발\n\n\[주요 업무\]\n- 셀 설계/);
  assert.equal(parseSamsungDetail(JSON.stringify({ data: { items: [] } })), null);
});

test('LG: recList의 HTML 구역을 글로', () => {
  const json = JSON.stringify({ data: { jobNoticesDetail: { jobNoticesDetail: { qualForAppInfo: '▪ 학사 이상' }, recList: [
    { orgName: 'HSAD', jobGroupName: '회계', mainTask: '<p>• 결산</p><p>• 감사 대응</p>', requiredItem: '<p>• 회계 지식</p>', preferredItem: '<p>• 세무 자격증</p>', locationName: '본사' },
  ] } } });
  const d = parseLgDetail(json)!;
  assert.match(d.text, /^■ 회계, HSAD\n\n\[주요 업무\]\n• 결산\n• 감사 대응\n\n\[자격요건\]\n• 회계 지식\n\n\[우대사항\]\n• 세무 자격증/);
  assert.match(d.text, /\[지원 자격\]\n▪ 학사 이상$/);
});

test('SK: detail-content-wrapper의 글 (숫자 엔티티를 푼다)', () => {
  const html = `<div class="header">메뉴</div><div class="detail-content-wrapper"><div class="detail-content-item"><h2>About the job</h2>
    <div><strong>&#49688;&#54665; &#50629;&#47924;</strong><ul><li>모의 침투 수행</li></ul></div></div></div><footer>끝</footer>`;
  const d = parseSkDetail(html, 'https://www.skcareers.com/Recruit/Detail/R1')!;
  assert.match(d.text, /수행 업무\n- 모의 침투 수행/);
  assert.doesNotMatch(d.text, /메뉴|끝/);
  assert.equal(parseSkDetail('<html></html>', 'https://www.skcareers.com/'), null);
});

test('현대자동차: privJdDtl, privMustReq, prefReq', () => {
  const json = JSON.stringify({ data: { applyInfo: { privJdDtl: '고객 차량 입출고 지원', privMustReq: '· 운전면허 보유', prefReq: '· 고객 응대 경험', aboutTeamNtc: '' } } });
  assert.equal(parseHyundaiDetail(json)!.text, '[주요 업무]\n고객 차량 입출고 지원\n\n[자격요건]\n· 운전면허 보유\n\n[우대사항]\n· 고객 응대 경험');
  assert.equal(parseHyundaiDetail('{"data":{}}'), null);
});

test('롯데: board-content의 표를 칸마다 줄로', () => {
  const html = `<div class="board-content"><p class="hire-title">모집부문</p><table><tr><th>모집직무</th><th>주요업무</th></tr>
    <tr><td>RWS</td><td>- MES 시스템 운영<br>- Validation 수행</td></tr></table></div><div class="agree-content">동의</div>`;
  const d = parseLotteDetail(html, 'https://recruit.lotte.co.kr/apply/announcement/detail/1')!;
  assert.match(d.text, /모집직무\n주요업무\nRWS\n- MES 시스템 운영\n- Validation 수행/);
  assert.doesNotMatch(d.text, /동의/);
});

test('CJ: 글 공고는 글을, 포스터 공고는 그림만', () => {
  const textHtml = `<ul class="detail-list"><li><h3 class="tit">직무소개</h3><p class="contents"><p>[주요업무]</p><p>- 수급 점검 및 운영 관리 업무 전반</p></p></li></ul><!-- // 메인 내용 -->`;
  assert.match(parseCjDetail(textHtml, 'https://recruit.cj.net/x')!.text, /직무소개\n\[주요업무\]\n- 수급 점검/);
  const poster = `<ul class="detail-list"><li><div class="poster_type"><style>.a{}</style><div class="map-container"><img src="https://recruit.cj.net/recnfs/ZRIMG/2026올리브영_채용.jpg" />
    <a class="overlay" href="https://career.oliveyoung.com/ko/apply">공고리스트</a></div></div></li></ul>`;
  const d = parseCjDetail(poster, 'https://recruit.cj.net/x')!;
  assert.equal(d.text, '');
  assert.deepEqual(d.images, ['https://recruit.cj.net/recnfs/ZRIMG/2026%EC%98%AC%EB%A6%AC%EB%B8%8C%EC%98%81_%EC%B1%84%EC%9A%A9.jpg']);
});

test('한화: 모집 단위마다 상세 직무와 근무지', () => {
  const json = JSON.stringify({ data: { item: { rtExmQlf: '※ 병역 필', unitDt: [{ ruNm: '영업지원 담당자', ruDtlJob: '[업무내용]\n•\t견적서 작성\n\n[자격요건]\n• 영업지원 경험', ruWorkpl: '서울 을지로' }] } } });
  const d = parseHanwhaDetail(json)!;
  assert.match(d.text, /^■ 영업지원 담당자\n\n\[상세 내용\]\n\[업무내용\]\n• 견적서 작성\n\n\[자격요건\]\n• 영업지원 경험\n\n\[근무지\]\n서울 을지로\n\n\[지원 자격\]\n※ 병역 필$/);
});

test('네이버: detail_wrap의 구역', () => {
  const html = `<div class="content_wrap"><div class="detail_wrap"><div class="detail_box"><h4 class="detail_title">What You'll Do</h4><p class="detail_text"><div>•M&amp;A 관련 업무 전반</div></p></div>
    <div class="detail_box"><h4 class="detail_title">Required Skills</h4><p class="detail_text">•실무 경력 3년 이상</p></div></div><div class="apply">지원하기</div></div>`;
  const d = parseNaverDetail(html, 'https://recruit.navercorp.com/rcrt/view.do?annoId=1')!;
  assert.match(d.text, /What You'll Do\n•M&A 관련 업무 전반\nRequired Skills\n•실무 경력 3년 이상/);
  assert.doesNotMatch(d.text, /지원하기/);
});

test('카카오: introduction과 빈 칸', () => {
  const json = JSON.stringify({ introduction: '<p>◆ 업무내용</p><ul><li>모니터링 시스템 개발</li></ul><p>◆ 지원자격</p><ul><li>Python 개발 경험</li></ul>', workContentDesc: '<ul><li></li></ul><br/>', qualification: '<ul><li></li></ul>' });
  assert.match(parseKakaoDetail(json)!.text, /^◆ 업무내용\n- 모니터링 시스템 개발\n◆ 지원자격\n- Python 개발 경험/);
});

test('쿠팡: 엔티티로 감싼 content를 풀어 글로', () => {
  const json = JSON.stringify({ content: '&lt;p&gt;&lt;strong&gt;업무 내용&lt;/strong&gt;&lt;/p&gt;&lt;ul&gt;&lt;li&gt;광고 세일즈 조직 리딩 &amp;amp; 목표 관리&lt;/li&gt;&lt;/ul&gt;' });
  assert.match(parseCoupangDetail(json)!.text, /^업무 내용\n- 광고 세일즈 조직 리딩 & 목표 관리$/);
});

test('KT: 목록에서 그 공고의 그림을 꺼낸다', () => {
  const json = JSON.stringify({ data: [
    { recruitNoticeSn: 1, contents: '<p>다른 공고</p>' },
    { recruitNoticeSn: 268348, contents: '<p><br></p><p align="center"><img src="https://kt.recruiter.co.kr/upload/33092/image/202610/a.png" style="max-width:100%;"></p>' },
  ] });
  assert.deepEqual(parseKtDetail(json, '268348'), { text: '', images: ['https://kt.recruiter.co.kr/upload/33092/image/202610/a.png'] });
  assert.equal(parseKtDetail(json, '999'), null);
});

// ───────── 공공기관, 외국계 ─────────

import { parseAlio } from '../src/careers/sites/alio.ts';
import { koreanPlace, parseAmazon, parseAshby, parseGreenhouse, parseLever, parseWorkday, workdayKoreaFacet } from '../src/careers/sites/foreign.ts';

test('잡알리오: 표의 줄에서 기관, 근무지, 고용형태, 두 자리 연도 마감일을 꺼낸다', () => {
  const html = `<a onclick="goPage(8); return false;" class="end">끝</a><table><tr>
    <td><label><input type="checkbox" class="ckbox idxs" name="idxs" value="306095" /></label></td><td>359</td>
    <td class="left"><a href="/recruitview.do?idx=306095" target="_blank"/>행정지원직 채용 공고</a></td>
    <td>학교법인한국폴리텍</td><td> 경남 </td><td> 비정규직 </td><td>2026.10.17</td><td>26.10.25</br><span class="orange">D-6</span></td><td><span class="orange"> 진행중</span></td></tr>
    <tr><td><input type="checkbox" class="ckbox idxs" name="idxs" value="1" /></td><td>1</td><td><a href="#">지난 공고</a></td><td>A</td><td>B</td><td>C</td><td>2026.09.01</td><td>26.09.10</td><td>마감</td></tr></table>`;
  const { jobs, pages } = parseAlio(html);
  assert.equal(pages, 8);
  assert.equal(jobs.length, 1);
  assert.deepEqual([jobs[0].company, jobs[0].location, jobs[0].employment, jobs[0].deadline], ['학교법인한국폴리텍', '경남', '비정규직', '2026-10-25']);
});

test('공공기관, 외국계 사이트는 이름이 맞는 곳만 보여 준다', async () => {
  const { sitesFor } = await import('../src/careers/index.ts');
  assert.ok(sitesFor('한국전력공사').some((s) => s.id === 'alio'));
  assert.ok(sitesFor('엔비디아').some((s) => s.id === 'wd-nvidia'));
  assert.ok(sitesFor('AWS').some((s) => s.id === 'amazon'));
});

test('근무지: 영어 도시 이름을 한국어로', () => {
  assert.equal(koreanPlace('Seoul, South Korea'), '서울');
  assert.equal(koreanPlace('Icheon-si Gyunggi-do'), '이천');
  assert.equal(koreanPlace('4 Locations'), '서울 외');
  assert.equal(koreanPlace('Virtual South Korea'), '재택');
});

test('Greenhouse: 한국 근무만', () => {
  const jobs = parseGreenhouse(JSON.stringify({ jobs: [{ id: 1, title: 'Applied AI Architect', location: { name: 'Seoul, South Korea' }, first_published: '2026-08-20T00:00:00Z', absolute_url: 'https://x/1' }, { id: 2, title: 'SRE', location: { name: 'Tokyo' } }] }), 'Anthropic', 'gh-anthropic');
  assert.equal(jobs.length, 1);
  assert.deepEqual([jobs[0].id, jobs[0].location, jobs[0].startDate], ['gh-anthropic-1', '서울', '2026-08-20']);
});

test('Ashby: 다른 근무지 목록에 서울이 있어도 잡는다', () => {
  const jobs = parseAshby(JSON.stringify({ jobs: [{ id: 'a', title: 'AE', department: 'Sales', employmentType: 'FullTime', location: 'Tokyo', secondaryLocations: [{ location: 'Seoul' }], publishedAt: '2026-06-19T00:00:00Z', jobUrl: 'u', isListed: true }, { id: 'b', title: 'x', location: 'Paris', isListed: true }] }), 'OpenAI', 'ashby-openai');
  assert.equal(jobs.length, 1);
  assert.deepEqual([jobs[0].location, jobs[0].employment, jobs[0].field], ['서울', '정규직', 'Sales']);
});

test('Lever: 나라 코드가 달라도 근무지 목록에 서울이 있으면 잡는다', () => {
  const jobs = parseLever(JSON.stringify([{ id: 'x', text: 'BD Manager', country: 'SG', categories: { location: 'Singapore', allLocations: ['Singapore', 'Seoul'], department: 'Markets' }, createdAt: Date.UTC(2026, 0, 15), hostedUrl: 'u' }]), 'Spotify', 'lever-spotify');
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].startDate, '2026-01-15');
});

test('Workday: 나라 묶음에서 한국 값을 찾고, 없으면 한국 도시들', () => {
  assert.deepEqual(workdayKoreaFacet([{ facetParameter: 'Country', values: [{ descriptor: 'Japan', id: 'jp' }, { descriptor: 'Korea, Republic of', id: 'kr' }] }]), { Country: ['kr'] });
  assert.deepEqual(
    workdayKoreaFacet([{ facetParameter: 'locations', values: [{ descriptor: 'Seoul', id: 's' }, { descriptor: 'Icheon-si Gyunggi-do Korea', id: 'i' }, { descriptor: 'Tokyo', id: 't' }] }]),
    { locations: ['s', 'i'] },
  );
  assert.equal(workdayKoreaFacet([{ facetParameter: 'Country', values: [{ descriptor: 'Japan', id: 'jp' }] }]), null);
  const { jobs } = parseWorkday(JSON.stringify({ total: 1, jobPostings: [{ title: 'Engr', externalPath: '/job/Icheon/Engr_2638270', locationsText: 'Icheon-si Gyunggi-do', bulletFields: ['2638270'] }] }), 'KLA', 'wd-kla', 'https://kla.wd1.myworkdayjobs.com/Search');
  assert.deepEqual([jobs[0].id, jobs[0].location, jobs[0].url], ['wd-kla-2638270', '이천', 'https://kla.wd1.myworkdayjobs.com/Search/job/Icheon/Engr_2638270']);
});

test('Amazon: AWS 법인은 AWS로', () => {
  const { jobs, hits } = parseAmazon(JSON.stringify({ hits: 78, jobs: [{ id_icims: '1', company_name: 'Amazon Web Services Korea LLC', title: 'TAM', job_category: 'Solutions Architect', normalized_location: 'Seoul, KOR', posted_date: 'October 14, 2026', job_path: '/en/jobs/1' }] }));
  assert.equal(hits, 78);
  assert.deepEqual([jobs[0].company, jobs[0].location, jobs[0].startDate, jobs[0].url], ['AWS', '서울', '2026-10-14', 'https://www.amazon.jobs/en/jobs/1']);
});

// ───────── 그 밖의 대기업, 큰 IT 회사 ─────────

import { parseDoosan, parseGreeting, parseHd, parseSmilegate, parseToss } from '../src/careers/sites/more.ts';

test('HD현대: 마감된 공고는 빼고, 2099년 마감은 상시', () => {
  const jobs = parseHd(
    JSON.stringify({ data: [
      { recruitNoticeSn: 1, companyCategory: 'HD현대중공업', recruitNoticeName: '[HD현대중공업] 인재 POOL', recruitClassName: '기간제(경력)', recruitSectorList: [{ area: '울산', job: '영업', jobDetail: '국내영업' }], receiveStartDatetime: '2026-03-01 00:00:00', receiveEndDatetime: '2099-12-31 00:00:00', recruitNoticeUrl: 'https://hd.recruiter.co.kr/career/jobs/1' },
      { recruitNoticeSn: 2, recruitNoticeName: '지난 공고', receiveEndDatetime: '2026-01-01 00:00:00' },
    ] }),
    '2026-10-18',
  );
  assert.equal(jobs.length, 1);
  assert.deepEqual([jobs[0].title, jobs[0].career, jobs[0].field, jobs[0].deadline], ['인재 POOL', '계약직', '국내영업', null]);
});

test('두산: 목록 HTML에서 회사, 구분, 기간을 꺼낸다', () => {
  const html = `<li><a href="javascript:void(0);" onclick="goDetail('1000363357', 'C_REC_MGT_04', 'C_REC_TYPE_02', 'IU000000');" class="list-tit">
    <div class="company">두산모트롤 <span class="badge-type"> 경력 </span></div><strong>[Mottrol] 시험/평가 경력직 채용</strong>
    <div class="deadline"><span class="badge-day">금일마감</span> 2026-10-03 ~ 2026-10-18 </div></a></li>`;
  const [j] = parseDoosan(html, '2026-10-18');
  assert.deepEqual([j.id, j.company, j.career, j.startDate, j.deadline], ['doosan-1000363357', '두산모트롤', '경력', '2026-10-03', '2026-10-18']);
  assert.equal(parseDoosan(html, '2026-10-19').length, 0);
});

test('토스: 계열사와 직군은 메타데이터에서', () => {
  const [j] = parseToss(JSON.stringify({ success: [{ id: 7, title: '상담팀 리드', location: { name: 'Seoul' }, first_published: '2026-07-07T00:00:00Z', metadata: [{ name: '포지션의 소속 자회사를 선택해 주세요.', value: '토스씨엑스' }, { name: '커리어 페이지 노출 Job Category 값을 선택해주세요', value: ['Customer Support'] }] }] }));
  assert.deepEqual([j.company, j.field, j.location], ['토스씨엑스', 'Customer Support', '서울']);
});

test('스마일게이트: 목록과 전체 수', () => {
  const { jobs, total } = parseSmilegate(JSON.stringify({ announceCount: 123, announce: [{ announceSeq: 6263, companyNm: '스마일게이트', title: 'CS 담당', careerTypeNm: '경력', hireTypeNm: '정규직', jobDtlNm: '운영서비스', endDate: '20261130' }] }));
  assert.equal(total, 123);
  assert.deepEqual([jobs[0].field, jobs[0].employment, jobs[0].deadline], ['운영서비스', '정규직', '2026-11-30']);
});

test('그리팅: 페이지에 실린 공고 데이터를 읽는다', () => {
  const next = { props: { pageProps: { dehydratedState: { queries: [{ queryKey: ['openings'], state: { data: [
    { openingId: 240574, title: 'Product Manager', deploy: true, openDate: '2026-10-15T07:48:08Z', dueDate: null, workspaceDivision: { division: '무신사' }, openingJobPosition: { openingJobPositions: [{ workspaceJob: { job: 'Product Management' }, workspacePlace: { location: '성수 오피스' }, jobPositionCareer: { careerType: 'EXPERIENCED' }, jobPositionEmployment: { employmentType: 'FULL_TIME_WORKER' } }] } },
    { openingId: 1, title: '지난 공고', deploy: true, dueDate: '2026-01-01T00:00:00Z' },
    { openingId: 2, title: '숨김', deploy: false },
  ] } }] } } } };
  const jobs = parseGreeting(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(next)}</script>`, 'https://www.musinsacareers.com', '무신사', '2026-10-18');
  assert.equal(jobs.length, 1);
  assert.deepEqual([jobs[0].career, jobs[0].employment, jobs[0].url], ['경력', '정규직', 'https://www.musinsacareers.com/ko/o/240574']);
});

test('그리팅: 커피챗 신청 같은 글은 빼고, 제목의 그림 문자는 지운다. 소속은 하이브처럼 계열사가 여럿일 때만 쓴다', () => {
  const page = (data: unknown[]) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { dehydratedState: { queries: [{ queryKey: ['openings'], state: { data } }] } } } })}</script>`;
  const data = [
    { openingId: 1, title: '🤩 제타 덕후를 찾습니다', deploy: true, workspaceDivision: { division: '상시' } },
    { openingId: 2, title: '[커피챗] 크루와 이야기 나눠보세요 ☕️', deploy: true },
  ];
  const jobs = parseGreeting(page(data), 'https://www.scatterlab.co.kr', '스캐터랩', '2026-10-19');
  assert.equal(jobs.length, 1);
  assert.deepEqual([jobs[0].title, jobs[0].company], ['제타 덕후를 찾습니다', '스캐터랩']);
  const hybe = parseGreeting(page([{ openingId: 3, title: 'PM', deploy: true, workspaceDivision: { division: 'BIGHIT MUSIC' } }]), 'https://careers.hybecorp.com', '하이브', '2026-10-19', true);
  assert.equal(hybe[0].company, 'BIGHIT MUSIC');
});
