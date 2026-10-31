import { registerSite } from './index.ts';
import { alio } from './sites/alio.ts';
import { FOREIGN_SITES } from './sites/foreign.ts';
import { cj } from './sites/cj.ts';
import { coupang } from './sites/coupang.ts';
import { hanwha } from './sites/hanwha.ts';
import { kakao } from './sites/kakao.ts';
import { hyundai } from './sites/hyundai.ts';
import { kt } from './sites/kt.ts';
import { MORE_SITES, STARTUP_SITES } from './sites/more.ts';
import { lg } from './sites/lg.ts';
import { lotte } from './sites/lotte.ts';
import { naver } from './sites/naver.ts';
import { samsung } from './sites/samsung.ts';
import { sk } from './sites/sk.ts';

/**
 * 읽을 수 있는 대기업 채용 사이트.
 * - 포스코(recruit.posco.com)는 robots.txt가 모든 봇을 막아 넣지 않았다
 * - 기아(대기열), 우아한형제들, 넥슨(robots.txt), 엔씨소프트(403)는 막혀 넣지 않았다
 * - 현대자동차는 화면이 대기열 뒤에 있어 목록 API만 읽는다
 * - 쿠팡은 coupang.jobs가 봇을 막아, 쿠팡이 공고를 올리는 Greenhouse 공개 API로 읽는다
 */
for (const site of [samsung, lg, sk, hyundai, lotte, cj, hanwha, naver, kakao, coupang, kt, ...MORE_SITES]) registerSite(site);

// 공공기관: 잡알리오 한곳에 모인다. 지방공기업(클린아이)은 robots.txt가 모두 막았다
registerSite(alio, '공공기관');

// 외국계: 공개 채용 API(Greenhouse, Ashby, Lever, Workday)와 Amazon, Microsoft 채용 사이트의 한국 근무 공고
for (const site of FOREIGN_SITES) registerSite(site, '외국계');

// 스타트업: 그리팅, Greenhouse로 채용하는 곳
for (const site of STARTUP_SITES) registerSite(site, '스타트업');
