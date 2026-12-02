/**
 * 시연용 가짜 지원자를 "다른 지원자와 나누기" 저장소(CC_DATA_HOME/peer/rows.json)에 넣는다.
 *
 *   CC_DATA_HOME=/tmp/cc-demo npx tsx scripts/seed-peers.ts                 # 1만 명
 *   CC_DATA_HOME=/tmp/cc-demo npx tsx scripts/seed-peers.ts --count 2000 --goals 1.5
 *   CC_DATA_HOME=/tmp/cc-demo npx tsx scripts/seed-peers.ts --focus "오뚜기/브랜드 매니저" --focus-count 80
 *   CC_DATA_HOME=/tmp/cc-demo npx tsx scripts/seed-peers.ts --remove          # 가짜 줄만 지우기
 *
 * - 회사 40곳마다 실제로 뽑는 직무 4~6개를 정해 두고(SEED_COMPANIES), 회사+직무 묶음마다 사람을 고르게 나눈다.
 *   기본 1만 명이면 묶음마다 60명 넘게 모여 순위, 요건별 채움, 종합 자리가 모두 나온다.
 *   시연 페르소나(김지원, 개발 페르소나)의 공고(CJ제일제당 마케팅, 당근 백엔드 엔지니어 같은)도 묶음에 들어 있다.
 * - 한 사람은 공고를 평균 --goals개(기본 1.3) 준비한다. 둘째 공고는 같은 직군의 다른 회사 묶음을 돌아가며 고른다.
 * - 공고마다 준비한 양, 서류 점수, 요건 줄 4~6개, 결과를 만든다. 본 전형 중 일부만 받은 질문 4~6개를 나눴다고 둔다
 *   (뒤 전형일수록 나눈 비율을 높여 임원 면접도 5명 넘게). 강점 숫자는 절반 정도만 보냈다고 둔다.
 * - 실력(a)과 준비 의지(e)를 사람마다 뽑아, 준비를 많이 하고 서류와 강점 숫자가 좋을수록 더 붙게 하되 잡음을 섞는다.
 * - 목록에 없는 공고는 --focus "회사/직무"로 사람을 더 넣는다 (여러 번 줄 수 있다).
 * - 공고 줄의 절반 가까이에 면접 날(열흘 전부터 한 달 뒤)을 넣는다.
 * - 모든 줄에 demo: true를 붙인다. 다시 돌리면 예전 가짜 줄을 지우고 새로 넣는다. --remove는 가짜 줄만 지운다.
 * - 서버와 같은 해시(CC_PEER_SECRET 또는 CC_DATA_HOME/peer/salt)를 써서 실제 줄과 함께 둘 수 있다.
 *   가짜 줄은 서버의 줄 수 상한(PEER_MAX_ROWS)에 세지 않는다.
 * - 작은 서버(메모리 1GB)에 올릴 수 있게 1만 명에 파일 8MB 안쪽으로 맞춘다.
 * - 파일은 한 번에 쓴다. 서버가 켜져 있으면 서버 메모리의 예전 줄이 다음 저장 때 덮어쓰므로, 서버를 끄고 돌린 뒤 다시 켠다.
 * - CC_DATA_HOME을 직접 정해야만 돈다 (실수로 실제 데이터 폴더에 넣지 않게).
 */
import { performance } from 'node:perf_hooks';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clampPrep, clampStrengths, familiesOf, requirementKey, ROLE_FAMILIES, type InterviewRound, type PeerOutcomeResult, type PeerRound, type RoleFamily, type StrengthValues } from '@cc/core';
import { companyKey, encodeReq, flushPeerRows, monthOf, peerIp, peerWho, questionKey, removeDemoRows, replaceDemoRows, roleKey, scrubQuestion, type PeerRow, type PrepRow, type QuestionRow } from '../apps/server/src/peerQuestions.ts';

// ───────── 회사, 전형, 뽑는 직무 ─────────

type Pipeline = InterviewRound[];
const BIG: Pipeline = ['서류', '인적성', '1차 면접', '임원 면접'];
const BIG2: Pipeline = ['서류', '인적성', '1차 면접', '2차 면접', '임원 면접'];
const TECH: Pipeline = ['서류', '1차 면접', '2차 면접', '임원 면접'];
const TECH2: Pipeline = ['서류', '1차 면접', '2차 면접'];
const PUBLIC: Pipeline = ['서류', '인적성', '1차 면접', '2차 면접'];

export interface SeedRole {
  /** 공고에 흔히 적히는 직무 이름 (서버가 roleKey로 괄호와 띄어쓰기를 뗀다) */
  title: string;
  /** 직군 id (강점 줄과 요건 묶음에 쓴다) */
  family: string;
  /** 요건 묶음을 고를 ROLE_FAMILIES의 세부 직무 이름 */
  bank: string;
}
export interface SeedCompany {
  name: string;
  rounds: Pipeline;
  roles: SeedRole[];
}
const r = (title: string, family: string, bank?: string): SeedRole => {
  const f = ROLE_FAMILIES.find((x) => x.id === family);
  if (!f) throw new Error(`모르는 직군: ${family}`);
  return { title, family, bank: bank ?? (f.roles.includes(title) ? title : f.roles[0]) };
};

/** 이름은 사람들이 흔히 적는 대로 둔다 (서버가 companyKey로 맞춘다). 페르소나 공고는 페르소나가 적은 직무 이름 그대로 */
export const SEED_COMPANIES: SeedCompany[] = [
  { name: '삼성전자', rounds: BIG, roles: [r('반도체 공정 엔지니어', 'rnd', '반도체'), r('회로 설계', 'rnd', '전기전자 설계'), r('소프트웨어 개발', 'dev', '백엔드 개발'), r('품질 관리', 'production'), r('구매', 'logistics')] },
  { name: 'SK하이닉스', rounds: BIG, roles: [r('반도체 소자 연구', 'rnd', '반도체'), r('공정 엔지니어', 'production'), r('설비 엔지니어', 'production', '설비 관리'), r('인사', 'hr'), r('재무', 'finance')] },
  { name: 'LG전자', rounds: BIG, roles: [r('기계 설계', 'rnd'), r('해외영업', 'sales'), r('품질 관리', 'production'), r('임베디드 개발', 'dev'), r('상품기획', 'plan', '사업 기획')] },
  { name: '현대자동차', rounds: BIG2, roles: [r('연구개발', 'rnd', '기계 설계'), r('생산 관리', 'production'), r('구매', 'logistics'), r('전략 기획', 'plan'), r('인사', 'hr')] },
  { name: '기아', rounds: BIG, roles: [r('국내영업', 'sales', '영업관리'), r('해외영업', 'sales'), r('생산 관리', 'production'), r('재무', 'finance'), r('브랜드 마케팅', 'marketing')] },
  { name: '포스코', rounds: BIG2, roles: [r('안전 관리', 'production'), r('환경 관리', 'production'), r('재무', 'finance'), r('구매', 'logistics'), r('소재 연구', 'rnd')] },
  { name: '한화', rounds: BIG, roles: [r('사업 기획', 'plan'), r('해외영업', 'sales'), r('인사', 'hr'), r('회계', 'finance'), r('화학 연구', 'rnd')] },
  { name: '롯데쇼핑', rounds: BIG, roles: [r('영업관리', 'sales'), r('MD', 'logistics', '유통 관리'), r('마케팅', 'marketing', '브랜드 마케팅'), r('매장 관리', 'sales'), r('인사', 'hr')] },
  { name: '신세계', rounds: BIG2, roles: [r('MD', 'logistics', '유통 관리'), r('마케팅', 'marketing', '브랜드 마케팅'), r('고객 경험', 'service', '고객 경험(CX)'), r('재무', 'finance'), r('총무', 'admin')] },
  { name: 'CJ제일제당', rounds: BIG2, roles: [r('마케팅 (브랜드 매니저)', 'marketing', '브랜드 마케팅'), r('B2B 영업', 'sales'), r('연구개발', 'rnd', '바이오 연구'), r('생산 관리', 'production'), r('재무', 'finance')] },
  { name: 'CJ ENM', rounds: BIG2, roles: [r('콘텐츠 기획', 'media'), r('영상 PD', 'media'), r('콘텐츠 마케팅', 'marketing'), r('사업 기획', 'plan'), r('방송 제작', 'media')] },
  { name: '아모레퍼시픽', rounds: BIG, roles: [r('브랜드 마케팅', 'marketing'), r('연구개발', 'rnd', '화학 연구'), r('영업관리', 'sales'), r('브랜드 디자인', 'design'), r('품질 관리', 'production')] },
  { name: 'LG생활건강', rounds: BIG, roles: [r('마케팅 (화장품 브랜드)', 'marketing', '브랜드 마케팅'), r('영업관리', 'sales'), r('화학 연구', 'rnd'), r('경영지원', 'admin'), r('구매', 'logistics')] },
  { name: '오뚜기', rounds: BIG, roles: [r('마케팅', 'marketing', '브랜드 마케팅'), r('영업관리', 'sales'), r('식품 연구', 'rnd', '바이오 연구'), r('생산 관리', 'production'), r('품질 관리', 'production')] },
  { name: 'SK텔레콤', rounds: BIG2, roles: [r('서비스 기획', 'plan'), r('백엔드 개발자', 'dev', '백엔드 개발'), r('AI 엔지니어', 'dev', 'AI/ML'), r('B2B 영업', 'sales'), r('고객 경험', 'service', '고객 경험(CX)')] },
  { name: 'KT', rounds: BIG2, roles: [r('네트워크 엔지니어', 'dev', 'IT 운영'), r('법인영업', 'sales'), r('고객 상담', 'service'), r('인사', 'hr'), r('사업 기획', 'plan')] },
  { name: 'LG유플러스', rounds: BIG, roles: [r('서비스 기획', 'plan'), r('데이터 분석가', 'dev', '데이터 분석'), r('CS 운영', 'service'), r('CRM 마케팅', 'marketing'), r('회계', 'finance')] },
  { name: '대한항공', rounds: BIG2, roles: [r('객실 승무원', 'service', '항공 서비스'), r('화물 영업', 'sales', '해외영업'), r('인사', 'hr'), r('사무 행정', 'admin'), r('운항 관리', 'logistics', '물류 관리')] },
  { name: '네이버', rounds: TECH, roles: [r('백엔드 개발', 'dev'), r('프론트엔드 개발자', 'dev', '프론트엔드 개발'), r('서비스 기획', 'plan'), r('UX 디자이너', 'design', 'UX/UI 디자인'), r('데이터 분석가', 'dev', '데이터 분석')] },
  { name: '카카오', rounds: TECH, roles: [r('서버 개발', 'dev', '백엔드 개발'), r('서비스 기획', 'plan'), r('프로덕트 디자이너', 'design', '프로덕트 디자인'), r('콘텐츠 기획', 'media'), r('인사', 'hr')] },
  { name: '쿠팡', rounds: TECH2, roles: [r('백엔드 개발자', 'dev', '백엔드 개발'), r('물류 관리', 'logistics'), r('SCM', 'logistics'), r('PM', 'plan'), r('재무', 'finance')] },
  { name: '토스', rounds: TECH2, roles: [r('Server Developer', 'dev', '백엔드 개발'), r('프론트엔드 개발자', 'dev', '프론트엔드 개발'), r('프로덕트 디자이너', 'design', '프로덕트 디자인'), r('데이터 분석가', 'dev', '데이터 분석'), r('PO', 'plan')] },
  { name: '우아한형제들', rounds: TECH, roles: [r('백엔드 개발자', 'dev', '백엔드 개발'), r('프로덕트 디자이너', 'design', '프로덕트 디자인'), r('서비스 기획', 'plan'), r('퍼포먼스 마케팅', 'marketing'), r('CS 운영', 'service')] },
  { name: '당근', rounds: TECH2, roles: [r('백엔드 엔지니어', 'dev', '백엔드 개발'), r('프로덕트 디자이너', 'design', '프로덕트 디자인'), r('PM', 'plan'), r('콘텐츠 마케팅', 'marketing'), r('고객 경험', 'service', '고객 경험(CX)')] },
  { name: '라인플러스', rounds: TECH, roles: [r('백엔드 개발자', 'dev', '백엔드 개발'), r('앱 개발', 'dev'), r('서비스 기획', 'plan'), r('UX 디자이너', 'design', 'UX/UI 디자인'), r('해외영업', 'sales')] },
  { name: '무신사', rounds: TECH, roles: [r('브랜드 마케터', 'marketing', '브랜드 마케팅'), r('MD', 'logistics', '유통 관리'), r('백엔드 개발자', 'dev', '백엔드 개발'), r('에디터', 'media'), r('그래픽 디자인', 'design')] },
  { name: '컬리', rounds: TECH2, roles: [r('MD', 'logistics', '유통 관리'), r('물류 관리', 'logistics'), r('그로스 마케팅', 'marketing'), r('경영지원', 'admin'), r('고객 경험', 'service', '고객 경험(CX)')] },
  { name: '하이브', rounds: TECH, roles: [r('콘텐츠 기획', 'media'), r('영상 PD', 'media'), r('글로벌 마케팅', 'marketing', '브랜드 마케팅'), r('법무', 'admin'), r('브랜드 디자인', 'design')] },
  { name: '넥슨', rounds: TECH, roles: [r('게임 기획', 'game'), r('게임 클라이언트 개발', 'game'), r('게임 서버 개발', 'game'), r('게임 사업 PM', 'game'), r('인사', 'hr')] },
  { name: '엔씨소프트', rounds: BIG2, roles: [r('게임 기획', 'game'), r('게임 원화', 'game'), r('게임 3D 아트', 'game'), r('게임 QA', 'game'), r('재무', 'finance')] },
  { name: '크래프톤', rounds: TECH, roles: [r('게임 클라이언트 개발', 'game'), r('게임 서버 개발', 'game'), r('레벨 디자인', 'game'), r('게임 데이터 분석', 'game'), r('영상 디자인', 'design')] },
  { name: '신한은행', rounds: BIG2, roles: [r('일반직', 'banking', '은행 창구'), r('자산관리(PB)', 'banking'), r('리스크 관리', 'banking'), r('경영지원', 'admin'), r('기업금융', 'banking', '투자 분석')] },
  { name: 'KB국민은행', rounds: BIG2, roles: [r('일반직', 'banking', '은행 창구'), r('리스크 관리', 'banking'), r('사무 행정', 'admin'), r('자산관리(PB)', 'banking'), r('투자 분석', 'banking')] },
  { name: '삼성생명', rounds: BIG, roles: [r('보험 영업', 'banking'), r('자산운용', 'banking', '투자 분석'), r('계리', 'finance', '재무'), r('고객 상담', 'service'), r('인사', 'hr')] },
  { name: '한국전력공사', rounds: PUBLIC, roles: [r('사무', 'public', '공기업 사무'), r('전기', 'public', '공기업 기술'), r('연구직', 'public'), r('보건 관리자', 'medical', '보건 관리'), r('안전 관리', 'production')] },
  { name: '국민건강보험공단', rounds: PUBLIC, roles: [r('행정직', 'public', '사무 행정'), r('요양직', 'medical', '보건 관리'), r('건강직', 'medical', '간호'), r('보험급여 심사', 'medical', '의료 행정'), r('기술직', 'public', '공기업 기술')] },
  { name: '인천국제공항공사', rounds: PUBLIC, roles: [r('사무', 'public', '공기업 사무'), r('기술', 'public', '공기업 기술'), r('고객 서비스', 'service', '고객 상담'), r('물류 관리', 'logistics'), r('연구직', 'public')] },
  { name: '서울아산병원', rounds: TECH2, roles: [r('간호사', 'medical', '간호'), r('의료 행정', 'medical'), r('임상 연구', 'medical'), r('약사', 'medical'), r('물리치료사', 'medical', '물리치료')] },
  { name: '메가스터디교육', rounds: TECH2, roles: [r('강사', 'education'), r('교육 콘텐츠 개발', 'education'), r('교육 기획', 'education'), r('학습 상담', 'education'), r('영상 PD', 'media')] },
  { name: '웅진씽크빅', rounds: TECH2, roles: [r('교육 콘텐츠 개발', 'education'), r('교육 기획', 'education'), r('학습 상담', 'education'), r('에디터', 'media'), r('강사', 'education')] },
];

// ───────── 받은 질문 (전형마다 흔한 질문) ─────────

export const SEED_QUESTIONS: Record<PeerRound, string[]> = {
  인적성: [
    '최근 가장 몰입했던 일은 무엇인가요?',
    '조직의 규칙과 내 생각이 부딪히면 어떻게 하나요?',
    '스트레스를 받을 때 어떻게 푸나요?',
    '남들이 꺼리는 일을 먼저 맡아 본 적이 있나요?',
    '팀 과제에서 무임승차하는 사람이 있으면 어떻게 하나요?',
    '내가 생각하는 나의 가장 큰 단점은 무엇인가요?',
    '계획이 갑자기 바뀌었을 때 어떻게 대처했나요?',
    '가장 오래 꾸준히 해 온 일은 무엇인가요?',
    '정직하지 않은 동료를 본다면 어떻게 하나요?',
    '혼자 일하는 것과 함께 일하는 것 중 무엇이 편한가요?',
    '최근에 새로 배운 것은 무엇인가요?',
    '실패했던 경험과 거기서 배운 점을 적어 주세요.',
  ],
  '1차 면접': [
    '1분 자기소개 해 주세요.',
    '우리 회사에 지원한 이유는 무엇인가요?',
    '이 직무를 고른 이유는 무엇인가요?',
    '가장 힘들었던 협업 경험을 말씀해 주세요.',
    '팀에서 갈등이 생겼을 때 어떻게 풀었나요?',
    '실패한 경험과 그 뒤에 무엇을 바꿨는지 말해 주세요.',
    '본인의 강점을 보여 주는 경험을 하나 말해 주세요.',
    '이력서에 적은 프로젝트에서 본인이 맡은 역할은 무엇이었나요?',
    '그 프로젝트의 결과를 어떻게 측정했나요?',
    '입사하면 가장 먼저 해 보고 싶은 일은 무엇인가요?',
    '우리 회사 서비스나 제품을 써 본 적이 있나요?',
    '마감이 겹치면 일의 순서를 어떻게 정하나요?',
    '다른 사람의 피드백을 받아 바꾼 경험이 있나요?',
    '마지막으로 하고 싶은 말이 있나요?',
    '주변 사람들은 본인을 어떤 사람이라고 말하나요?',
  ],
  '2차 면접': [
    '앞서 말한 경험에서 가장 어려웠던 결정은 무엇이었나요?',
    '우리 서비스에서 고치고 싶은 점 하나를 말해 주세요.',
    '그 방법 말고 다른 선택지는 없었나요?',
    '데이터로 문제를 찾고 해결한 경험을 말해 주세요.',
    '의견이 다른 상사를 설득해 본 적이 있나요?',
    '이 직무에서 가장 중요한 역량은 무엇이라고 생각하나요?',
    '최근 우리 업계에서 눈여겨본 변화는 무엇인가요?',
    '실수를 발견했을 때 어떻게 알리고 처리했나요?',
    '목표를 이루지 못했을 때 어떻게 했나요?',
    '처음 해 보는 일을 빠르게 익힌 경험을 말해 주세요.',
    '본인의 경험이 이 직무에 어떻게 이어지나요?',
    '팀의 성과와 내 성과가 부딪힌 적이 있나요?',
  ],
  '임원 면접': [
    '왜 꼭 우리 회사여야 하나요?',
    '10년 뒤 어떤 모습이고 싶나요?',
    '살면서 가장 중요하게 여기는 가치는 무엇인가요?',
    '다른 회사에도 붙으면 어디로 가겠어요?',
    '우리 회사의 인재상 중 본인과 가장 맞는 것은 무엇인가요?',
    '존경하는 사람과 그 이유를 말해 주세요.',
    '원하지 않는 부서에 배치되면 어떻게 하겠어요?',
    '최근 읽은 책이나 기사 중 기억에 남는 것은 무엇인가요?',
    '본인을 뽑아야 하는 이유를 한 문장으로 말해 주세요.',
    '야근이나 주말 근무에 대해 어떻게 생각하나요?',
    '마지막으로 하고 싶은 말이 있나요?',
    '부모님은 본인을 어떤 사람이라고 하시나요?',
  ],
};

const roleQuestions = (role: string) => [`${role} 직무에서 가장 중요한 역량은 무엇이라고 생각하나요?`, `${role} 관련 경험 중 가장 성과가 컸던 것을 말해 주세요.`, `${role} 일을 하면서 가장 힘들 것 같은 점은 무엇인가요?`];

// ───────── 공고 요건 (직무마다) ─────────

const FAMILY_REQS: Record<string, string[]> = {
  dev: ['대용량 트래픽 서비스 운영 경험', 'RESTful API 설계 경험', '코드 리뷰 문화에 익숙한 분', '클라우드 환경 배포 경험', '테스트 코드 작성 경험', '자료구조와 알고리즘 이해'],
  game: ['게임 플레이 경험이 풍부한 분', '라이브 서비스 게임 참여 경험', '포트폴리오 제출 필수', '게임 장르 트렌드 이해', '출시 경험 우대'],
  plan: ['서비스 기획 문서 작성 능력', '사용자 리서치 경험', '데이터 분석을 통한 개선 경험', '일정 관리 능력', '개발자와 협업 경험'],
  design: ['포트폴리오 제출 필수', 'Figma 활용 능력', '디자인 시스템 구축 경험', '사용자 중심 디자인 이해', '브랜드 아이덴티티 작업 경험'],
  marketing: ['캠페인 기획과 운영 경험', '광고 성과 분석 능력', 'SNS 채널 운영 경험', '브랜드 기획 경험', '시장 조사와 분석 능력', '트렌드에 민감한 분'],
  sales: ['고객 관리 경험', '영업 목표 달성 경험', '협상 능력', '운전면허 소지자', '해외 출장 가능자'],
  service: ['고객 응대 경험', 'CS 매뉴얼 작성 경험', '외국어 가능자', '교대 근무 가능자'],
  admin: ['문서 작성 능력', 'ERP 활용 능력', '꼼꼼한 업무 처리', '총무 실무 경험'],
  hr: ['채용 실무 경험', '교육 프로그램 운영 경험', '노동법 이해', '조직문화 프로그램 기획 경험'],
  finance: ['결산 실무 경험', '세무 신고 경험', '재무제표 분석 능력', '회계 관련 자격증 보유'],
  production: ['품질 관리 실무 경험', '공정 개선 경험', '안전 관리 지식', '현장 근무 가능자'],
  rnd: ['관련 전공 석사 이상', '실험 설계 경험', '논문 또는 특허 실적', '시뮬레이션 툴 활용 능력'],
  logistics: ['재고 관리 경험', 'SCM 이해', '무역 실무 경험', '수출입 서류 작성 능력'],
  medical: ['관련 면허 소지자', '임상 경험', 'EMR 사용 경험', '환자 응대 경험'],
  media: ['영상 편집 능력', '콘텐츠 기획 경험', '글쓰기 능력', '포트폴리오 제출 필수'],
  education: ['수업 설계 경험', '교육 콘텐츠 개발 경험', '학습자 상담 경험', '관련 자격증 보유'],
  public: ['NCS 직업기초능력', '한국사능력검정 보유', '공공기관 인턴 경험', '컴퓨터활용능력 보유'],
  banking: ['금융 관련 자격증 보유', '고객 자산 관리 이해', '리스크 관리 이해', '금융 상품 이해'],
};
const COMMON_REQS = ['원활한 커뮤니케이션 능력', '유관 부서와 협업 경험', '문제 해결 능력', '영어 커뮤니케이션 가능자', '관련 전공 또는 동등한 경험'];


/**
 * 직무의 공고 요건 묶음 8개: 도구 요건 3개(앞 둘은 필수), 직군 요건 4개(앞 하나는 필수), 흔한 요건 1개.
 * 요건마다 채운 사람이 많은 정도(pop)를 정해 둔다
 */
export function roleRequirements(family: RoleFamily, role: string): { text: string; tier: 'required' | 'recommended'; pop: number }[] {
  const tools = (family.roleTools?.[role] ?? family.tools).slice(0, 3);
  const own = (FAMILY_REQS[family.id] ?? []).slice(0, 4);
  const rnd = rng(hashSeed(`${family.id}/${role}`));
  const common = COMMON_REQS[Math.floor(rnd() * COMMON_REQS.length)];
  return [
    ...tools.map((t, i) => ({ text: `${t} 활용 능력`, tier: i < 2 ? ('required' as const) : ('recommended' as const), pop: 0.35 + rnd() * 0.5 })),
    // 직군 요건은 채운 사람이 적은 것도 있다 (차별점이 되는 요건)
    ...own.map((text, i) => ({ text, tier: i < 1 ? ('required' as const) : ('recommended' as const), pop: 0.1 + rnd() * 0.5 })),
    { text: common, tier: 'recommended' as const, pop: 0.5 + rnd() * 0.4 },
  ];
}

// ───────── 난수 ─────────

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** mulberry32: 같은 seed면 늘 같은 사람들이 나온다 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ───────── 한 사람 만들기 ─────────

export interface SeedOptions {
  count: number;
  /** 한 사람이 준비하는 공고 수의 평균 (1 이상, 소수 가능) */
  goals: number;
  seed: number;
  /** "회사/직무" 묶음마다 더 넣을 사람 */
  focus: { company: string; role: string }[];
  focusCount: number;
  now?: number;
}

interface Group {
  company: { name: string; rounds: Pipeline };
  role: SeedRole;
}
interface Person {
  id: string;
  family: string;
  goals: Group[];
}

/** 회사+직무 묶음 전부 (회사 순서대로) */
export const SEED_GROUPS: Group[] = SEED_COMPANIES.flatMap((company) => company.roles.map((role) => ({ company, role })));

/** 직무 글(공고의 자유 글)에서 직군을 찾는다 */
function familyOfRole(role: string): RoleFamily {
  const flat = role.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim();
  return (
    familiesOf([role, flat])[0] ??
    // 직무 이름이 글에 들어 있으면 ("백엔드 개발자" → 백엔드 개발), 그다음 직군 이름 ("마케팅" → 마케팅과 홍보)
    ROLE_FAMILIES.find((f) => f.roles.some((r) => flat.includes(r))) ??
    ROLE_FAMILIES.find((f) => f.label.split(/과|와|\s/).some((w) => w.length >= 2 && flat.includes(w))) ??
    ROLE_FAMILIES.find((f) => f.roles.some((r) => r.includes(flat))) ??
    ROLE_FAMILIES[0]
  );
}

/** 사람마다 준비하는 공고 수: 평균이 goals가 되게 */
const goalCount = (goals: number, rand: () => number) => Math.floor(goals) + (rand() < goals - Math.floor(goals) ? 1 : 0);

function people(o: SeedOptions, rand: () => number): Person[] {
  const out: Person[] = [];
  const G = SEED_GROUPS.length;
  // 둘째 공고는 같은 직군 묶음을 돌아가며 고른다 (묶음마다 고르게 채우려고)
  const byFamily = new Map<string, Group[]>();
  for (const g of SEED_GROUPS) byFamily.set(g.role.family, [...(byFamily.get(g.role.family) ?? []), g]);
  const turn = new Map<string, number>();
  const more = (first: Group, n: number): Group[] => {
    const pool = (byFamily.get(first.role.family) ?? []).filter((g) => g.company !== first.company);
    const picked: Group[] = [];
    for (let k = 0; k < n && pool.length; k++) {
      const t = turn.get(first.role.family) ?? 0;
      turn.set(first.role.family, t + 1);
      const g = pool[t % pool.length];
      if (!picked.includes(g)) picked.push(g);
    }
    return picked;
  };
  for (let i = 0; i < o.count; i++) {
    const first = SEED_GROUPS[i % G];
    out.push({ id: `p${i}`, family: first.role.family, goals: [first, ...more(first, goalCount(o.goals, rand) - 1)] });
  }
  o.focus.forEach((f, fi) => {
    const fam = familyOfRole(f.role);
    const known = SEED_COMPANIES.find((c) => companyKey(c.name) === companyKey(f.company));
    const first: Group = { company: known ?? { name: f.company, rounds: TECH }, role: { title: f.role, family: fam.id, bank: fam.roles.includes(f.role) ? f.role : fam.roles[0] } };
    for (let k = 0; k < o.focusCount; k++) out.push({ id: `f${fi}-${k}`, family: fam.id, goals: [first, ...more(first, goalCount(o.goals, rand) - 1)] });
  });
  // 페르소나 공고 묶음은 사람을 더 넣는다
  const extra = Math.round((o.count / SEED_GROUPS.length) * PERSONA_EXTRA);
  for (const g of SEED_GROUPS.filter((x) => PERSONA_REQS[groupKey(x)]))
    for (let k = 0; k < extra; k++) out.push({ id: `x${groupKey(g)}-${k}`, family: g.role.family, goals: [g] });
  return out;
}

// ───────── 페르소나 공고 ─────────

type PersonaReq = { text: string; tier: 'required' | 'recommended'; pop: number };
const pr = (text: string, tier: PersonaReq['tier'], pop: number): PersonaReq => ({ text, tier, pop });

/**
 * 시연 페르소나 공고의 요건 (apps/web/src/persona/seed.ts, persona/dev/seed.ts의 나와 비교하기 결과와 같은 문장).
 * 이 묶음의 가짜 사람들은 같은 요건 문장을 보낸다. pop은 다른 사람 중 채운 비율의 목표값으로,
 * 페르소나가 채운 요건 하나는 적게(차별점), 페르소나가 약하거나 비운 요건은 많이(먼저 채울 것) 채우게 정했다.
 * 오뚜기 마케팅과 카카오 서버 개발은 페르소나에 나와 비교하기 결과가 없어 같은 페르소나의 다른 공고 요건을 쓴다.
 */
const CJ_REQS = [pr('소비자 데이터로 문제를 찾고 해결한 경험', 'required', 0.3), pr('여러 부서와 협업해 끝까지 이끈 경험', 'required', 0.7), pr('SNS 콘텐츠 운영 경험', 'recommended', 0.5), pr('식품, 유통 산업에 대한 관심', 'recommended', 0.6)];
export const PERSONA_REQS: Record<string, PersonaReq[]> = {
  'cj제일제당/마케팅': CJ_REQS,
  'lg생활건강/마케팅': [pr('고객 관점에서 문제를 정의하고 해결한 경험', 'required', 0.3), pr('뷰티 산업 SNS 운영 경험', 'recommended', 0.45), pr('데이터 분석 도구', 'recommended', 0.72)],
  '무신사/브랜드마케터': [pr('콘텐츠 성과를 숫자로 설명하기', 'required', 0.3), pr('SNS 계정 운영 경험', 'recommended', 0.65)],
  '오뚜기/마케팅': [CJ_REQS[0], CJ_REQS[2], CJ_REQS[3]],
  '당근/백엔드엔지니어': [
    pr('성능 문제를 직접 찾아 고친 경험', 'required', 0.25),
    pr('코드 리뷰로 함께 일한 경험', 'required', 0.7),
    pr('Java, Kotlin, Go로 서버 개발', 'required', 0.8),
    pr('인덱스와 쿼리 튜닝', 'recommended', 0.4),
    pr('Redis, Kafka 같은 미들웨어', 'recommended', 0.55),
  ],
  '네이버/백엔드개발': [pr('CS 기초', 'required', 0.6), pr('대용량 데이터', 'recommended', 0.45), pr('오픈소스 기여', 'recommended', 0.45)],
  '토스/serverdeveloper': [pr('개선 결과를 숫자로 설명하기', 'required', 0.3), pr('배치, 정산 시스템', 'recommended', 0.35)],
  '카카오/서버개발': [pr('성능 문제를 직접 찾아 고친 경험', 'required', 0.3), pr('CS 기초', 'required', 0.6), pr('대용량 데이터', 'recommended', 0.45)],
};
/** 페르소나 묶음마다 더 넣는 사람: 묶음 평균 인원의 1.2배 (1만 명이면 60명). 붙은 사람 중 서류 점수를 낸 사람이 5명 넘게 */
const PERSONA_EXTRA = 1.2;
const groupKey = (g: Group) => `${companyKey(g.company.name)}/${roleKey(g.role.title)}`;

/** 정규분포 하나 (Box-Muller) */
const gauss = (rand: () => number) => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

/** 본 전형 중 받은 질문을 나눴다고 두는 비율. 뒤 전형은 보는 사람이 적어서 더 높게 둔다 */
const SHARE_QUESTIONS: Record<PeerRound, number> = { 인적성: 0.1, '1차 면접': 0.15, '2차 면접': 0.25, '임원 면접': 0.4 };
/** 강점 숫자를 보냈다고 두는 비율 */
const SHARE_STRENGTH = 0.5;

const banks = new Map<string, ReturnType<typeof roleRequirements>>();
function bankOf(role: SeedRole) {
  const key = `${role.family}/${role.bank}`;
  let b = banks.get(key);
  if (!b) {
    b = roleRequirements(ROLE_FAMILIES.find((f) => f.id === role.family) ?? ROLE_FAMILIES[0], role.bank);
    banks.set(key, b);
  }
  return b;
}

/** 시드 줄 만들기 (파일에 쓰지 않는다). 해시는 서버와 같은 소금을 쓰므로 CC_DATA_HOME이 정해져 있어야 한다 */
export async function buildSeedRows(o: SeedOptions): Promise<PeerRow[]> {
  const rand = rng(o.seed);
  const N = () => gauss(rand);
  const now = o.now ?? Date.now();
  const rows: PeerRow[] = [];
  const personaTurn = new Map<string, number>();
  for (const p of people(o, rand)) {
    const who = await peerWho(`demo-${o.seed}-${p.id}`);
    const ip = await peerIp(`demo-ip-${o.seed}-${p.id}`);
    const month = () => monthOf(now - Math.floor(rand() * 150) * 86400_000);
    // 실력과 준비 의지. 의지는 실력과 조금 이어져 있다
    const a = N();
    const e = 0.4 * a + 0.9 * N();

    for (const g of p.goals) {
      // 요건 4~6개: 필수 도구 요건 둘은 늘 넣고, 나머지에서 몇 개를 고른다 (같은 직무 공고라도 조금씩 다르다)
      // 페르소나 묶음이면 페르소나 공고의 요건 문장 모두와 흔한 요건 한둘 (모두 6개까지)
      const bank = bankOf(g.role);
      const persona = PERSONA_REQS[groupKey(g)];
      const rest = bank.slice(2).sort(() => rand() - 0.5);
      const picked = persona ? [...persona, ...bank.slice(0, Math.max(0, Math.min(2, 6 - persona.length)))] : [...bank.slice(0, 2), ...rest.slice(0, 2 + Math.floor(rand() * 3))];
      const states = picked.map((r) => {
        if (persona?.includes(r as PersonaReq)) {
          // 페르소나 요건은 채운 비율이 목표값과 꼭 맞게 차례로 나눈다 (시연 이야기가 운에 흔들리지 않게)
          const key = `${groupKey(g)}/${r.text}`;
          const n = personaTurn.get(key) ?? 0;
          personaTurn.set(key, n + 1);
          const filled = Math.floor((n + 1) * r.pop) > Math.floor(n * r.pop);
          return { r, s: filled ? ('filled' as const) : rand() < 0.35 ? ('weak' as const) : ('empty' as const) };
        }
        const pf = sigmoid(Math.log(r.pop / (1 - r.pop)) + 0.9 * a + 0.3 * e + 0.5 * N());
        const u = rand();
        return { r, s: u < pf ? ('filled' as const) : u < pf + (1 - pf) * 0.35 ? ('weak' as const) : ('empty' as const) };
      });
      const reqs = states.map(({ r, s }) => encodeReq(requirementKey(r.text), r.tier, s));
      const counts = clampPrep({
        interviews: Math.round(Math.max(0, 3 + 3 * e + 1.2 * a + 1.5 * N())),
        retries: Math.round(Math.max(0, 6 + 7 * e + 2 * a + 4 * N())),
        quests: Math.round(Math.max(0, 2 + 1.6 * e + 0.6 * a + N())),
        doc: rand() < sigmoid(0.8 + 1.1 * e),
      });
      // 서류 점수: 서버와 같은 배점 (필수 60, 우대 20, 숫자 10, 서류 완성 10)
      const part = (tier: 'required' | 'recommended') => {
        const xs = states.filter((x) => x.r.tier === tier);
        return xs.length ? xs.reduce((n, x) => n + (x.s === 'filled' ? 1 : x.s === 'weak' ? 0.5 : 0), 0) / xs.length : null;
      };
      const req = part('required');
      const rec = part('recommended');
      const numbers = clamp(sigmoid(0.8 * a + 0.4 * e + 0.6 * N()), 0, 1);
      const fitMax = (req === null ? 0 : 60) + (rec === null ? 0 : 20) + 20;
      const docFit = persona || rand() < 0.88 ? Math.round((((req ?? 0) * 60 + (rec ?? 0) * 20 + numbers * 10 + (counts.doc ? 10 : 0)) / fitMax) * 100) : null;

      // 전형을 차례로 본다. 잘 준비한 사람이 더 붙지만 잡음이 크다
      const prepPush = 0.12 * (counts.interviews - 3) + 0.04 * (counts.retries - 6) + (counts.doc ? 0.3 : -0.2);
      let outcome: { round: InterviewRound; result: PeerOutcomeResult } | null = null;
      const seen: { round: PeerRound; result: PeerOutcomeResult }[] = [];
      for (const round of g.company.rounds) {
        let result: PeerOutcomeResult;
        if (rand() < 0.14) result = 'waiting';
        else {
          const fitPush = round === '서류' ? ((docFit ?? 50) - 55) / 15 : 0;
          result = rand() < sigmoid(0.3 + 0.8 * a + prepPush + fitPush + 0.9 * N()) ? 'pass' : 'fail';
        }
        outcome = { round, result };
        if (round !== '서류') seen.push({ round: round as PeerRound, result });
        if (result !== 'pass') break;
      }
      const company = companyKey(g.company.name);
      const prep: PrepRow = { t: 'p', who, ip, company, role: roleKey(g.role.title), month: month(), counts, docFit, reqs, demo: true };
      // 결과를 아직 안 적은 사람은 outcome을 비워 둔다 (파일을 줄이려고 null도 적지 않는다)
      if (outcome && rand() < 0.8) prep.outcome = outcome;
      // 절반 가까이는 면접 날을 적어 두었다 (열흘 전부터 한 달 뒤까지). 비슷한 날 면접 보는 사람과 준비 속도를 견줄 때 쓴다
      // 면접이 아직 먼 사람은 준비를 덜 했다 (D-30이면 절반쯤, 면접 전날이면 다 한 셈)
      if (rand() < 0.45) {
        const left = Math.round(-10 + rand() * 40);
        prep.iv = new Date(now + left * 86400_000).toISOString().slice(0, 10);
        if (left > 0) {
          const f = clamp(1 - (left / 30) * 0.55, 0.4, 1);
          prep.counts = clampPrep({ ...counts, interviews: Math.round(counts.interviews * f), retries: Math.round(counts.retries * f), quests: Math.round(counts.quests * f) });
        }
      }
      rows.push(prep);

      // 본 전형 중 일부만 받은 질문 4~6개를 나눴다. 회사마다 자주 나오는 질문이 따로 있다
      for (const s of seen) {
        if (rand() >= SHARE_QUESTIONS[s.round]) continue;
        const bank = SEED_QUESTIONS[s.round];
        const tilt = rng(hashSeed(`${company}/${s.round}`));
        const weight = bank.map(() => 0.2 + tilt() * 0.8);
        // 무게를 준 무작위 뽑기 (무게가 클수록 앞에 온다)
        const order = bank.map((text, qi) => ({ text, at: rand() ** (1 / weight[qi]) })).sort((x, y) => y.at - x.at);
        const texts = order.slice(0, 4 + Math.floor(rand() * 3)).map((x) => x.text);
        if (s.round !== '인적성' && rand() < 0.3) texts[texts.length - 1] = roleQuestions(g.role.title.replace(/\([^)]*\)/g, '').trim())[Math.floor(rand() * 3)];
        const qs: QuestionRow['qs'] = [];
        const keys = new Set<string>();
        for (const raw of texts) {
          const text = scrubQuestion(raw);
          if (!text) continue;
          const key = questionKey(text);
          if (keys.has(key)) continue;
          keys.add(key);
          qs.push({ text, key });
        }
        if (qs.length) rows.push({ t: 'q', who, ip, company, round: s.round, month: month(), outcome: rand() < 0.85 ? s.result : null, qs, demo: true });
      }
    }

    // 강점 숫자 한 줄 (절반만). 말로 연습하지 않은 사람, 카드가 적은 사람은 그 항목이 없다
    if (rand() >= SHARE_STRENGTH) continue;
    const rubric = () => clamp(1.6 + 0.5 * a + 0.2 * e + 0.35 * N(), 0, 3);
    const v: StrengthValues = {};
    if (rand() < 0.85) for (const k of ['answered', 'myPart', 'result', 'reasoning', 'order'] as const) v[k] = rubric();
    if (rand() < 0.7) {
      v.timeOk = clamp(sigmoid(0.4 + 0.6 * a + 0.3 * e + 0.6 * N()), 0, 1);
      v.startFast = Math.max(0.5, 2.5 - 0.6 * a + 0.8 * N());
      if (rand() < 0.9) v.fillers = Math.max(0, 4 - 1.2 * a + 1.5 * N());
    }
    if (rand() < 0.8) {
      v.cards = Math.round(Math.max(3, 6 + 2 * e + 3 * N()));
      v.cardNumbers = clamp(sigmoid(-0.2 + 0.8 * a + 0.4 * e + 0.7 * N()), 0, 1);
    }
    const values = clampStrengths(v);
    if (Object.keys(values).length) rows.push({ t: 's', who, ip, family: p.family, month: month(), values, demo: true });
  }
  return rows;
}

/** 가짜 줄을 만들어 한 번에 바꿔 넣는다 */
export async function seedPeers(o: SeedOptions): Promise<{ removed: number; added: number; total: number; byType: Record<string, number> }> {
  const rows = await buildSeedRows(o);
  const byType: Record<string, number> = {};
  for (const r of rows) byType[r.t] = (byType[r.t] ?? 0) + 1;
  const r = await replaceDemoRows(rows);
  await flushPeerRows();
  return { ...r, byType };
}

// ───────── 명령 ─────────

export function parseSeedArgs(argv: string[]): SeedOptions & { remove: boolean } {
  const o: SeedOptions & { remove: boolean } = { count: 10_000, goals: 1.3, seed: 1, focus: [], focusCount: 60, remove: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} 뒤에 값이 필요해요`);
      return v;
    };
    const int = (v: string, min: number) => {
      const n = Number(v);
      if (!Number.isInteger(n) || n < min) throw new Error(`${a} 값은 ${min} 이상의 정수여야 해요`);
      return n;
    };
    if (a === '--count') o.count = int(val(), 0);
    else if (a === '--goals') {
      const n = Number(val());
      if (!Number.isFinite(n) || n < 1 || n > 5) throw new Error('--goals 값은 1~5 사이 숫자여야 해요');
      o.goals = n;
    }
    else if (a === '--seed') o.seed = int(val(), 0);
    else if (a === '--focus-count') o.focusCount = int(val(), 1);
    else if (a === '--focus') {
      const [company, ...role] = val().split('/');
      if (!company?.trim() || !role.join('/').trim()) throw new Error('--focus는 "회사/직무" 모양으로 적어 주세요');
      o.focus.push({ company: company.trim(), role: role.join('/').trim() });
    } else if (a === '--remove') o.remove = true;
    else throw new Error(`모르는 옵션이에요: ${a}`);
  }
  return o;
}

async function main() {
  if (!process.env.CC_DATA_HOME?.trim()) {
    console.error('CC_DATA_HOME을 직접 정해 주세요. 실제 데이터 폴더에 넣지 않도록, 정하지 않으면 돌지 않아요.\n  예: CC_DATA_HOME=/tmp/cc-demo npx tsx scripts/seed-peers.ts');
    process.exit(2);
  }
  const o = parseSeedArgs(process.argv.slice(2));
  const file = join(process.env.CC_DATA_HOME, 'peer', 'rows.json');
  const t0 = performance.now();
  if (o.remove) {
    const r = await removeDemoRows();
    await flushPeerRows();
    console.log(`가짜 줄 ${r.removed}개를 지웠어요. 남은 줄 ${r.total}개 (${file})`);
    return;
  }
  const r = await seedPeers(o);
  const size = await stat(file).then((s) => s.size).catch(() => 0);
  console.log(
    `가짜 지원자 ${o.count + o.focus.length * o.focusCount}명을 넣었어요 (${Math.round(performance.now() - t0)}ms)\n` +
      `  받은 질문 ${r.byType.q ?? 0}줄, 준비한 양 ${r.byType.p ?? 0}줄, 강점 ${r.byType.s ?? 0}줄 (예전 가짜 줄 ${r.removed}개는 지움)\n` +
      `  전체 ${r.total}줄, ${(size / 1024 / 1024).toFixed(1)}MB, ${file}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error((err as Error).message);
    process.exit(1);
  });
}
