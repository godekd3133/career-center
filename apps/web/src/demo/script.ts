import type { CompanyInsight, Experience, InterviewQuestion, JobPosting, Profile, RoadmapPlan } from '@cc/core';

/**
 * 체험판 대본. 회사, 공고, 지원자, 답변 모두 체험용으로 지어낸 것이다. 실제 회사나 사람, 면접 후기와 관계없다.
 */

export const DEMO_COMPANY = '달무리랩스';
export const DEMO_ROLE = '서비스 기획자';

export const POSTING_TEXT = `[체험용 가상 공고] 달무리랩스는 지어낸 회사이고, 실제 채용과 관계없어요.

달무리랩스 서비스 기획자 (신입)
동네 가게 예약 앱 '달무리예약'을 함께 만들 기획자를 찾아요.

주요 업무
- 사장님과 손님이 겪는 문제를 찾아 개선안을 기획합니다
- 사용 데이터를 보고 가설을 세운 뒤 작은 실험으로 확인합니다
- 디자이너, 개발자와 화면 설계서를 함께 쓰고 출시까지 챙깁니다

자격요건
- 데이터로 문제를 찾아 개선한 경험이 있는 분
- 화면 설계서나 기획 문서를 직접 써 본 분
- 다른 직군과 협업해 결과를 낸 경험이 있는 분

우대사항
- SQL로 데이터를 직접 뽑아 본 분
- 소상공인 고객을 직접 만나 본 분`;

const inDays = (n: number) => {
  const d = new Date(Date.now() + n * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function demoJob(): JobPosting {
  return {
    id: 'demo-moonring-pm',
    company: DEMO_COMPANY,
    role: DEMO_ROLE,
    location: '서울 (가상)',
    employment: '정규직',
    career: '신입',
    fields: ['서비스 기획'],
    skills: ['서비스 기획', '데이터 분석', 'SQL'],
    source: '체험용 예시',
    url: '#/jobs',
    deadline: inDays(14),
    postedAt: inDays(-1),
    collectedAt: new Date().toISOString(),
    color: '#ece7ff',
    postingText: POSTING_TEXT,
    hasDetail: true,
    size: '스타트업',
  };
}

const CARD_TIME = () => new Date(Date.now() - 7 * 86_400_000).toISOString();
export const CARD_FORM = '동아리 신청 폼 개선';
export const CARD_APP = '교내 공모전 예약 앱 기획';
export const CARD_CAFE = '카페 아르바이트 재고표 개선';

export function demoProfile(): Profile {
  const card = (id: string, c: Omit<Experience, 'id' | 'origin' | 'createdAt'>): Experience => ({ id, origin: 'manual', createdAt: CARD_TIME(), ...c });
  return {
    name: '예시 지원자',
    careerStage: 'new-grad',
    situation: 'searching',
    desiredRoles: ['서비스 기획'],
    strengths: ['꼼꼼함', '끝까지 챙기기'],
    workStyle: ['함께 정리하며 일하기'],
    motivation: '작은 불편을 숫자로 찾아 고치는 일을 하고 싶어요.',
    skills: ['화면 설계', '엑셀', '설문 분석'],
    resumeText: '',
    portfolioText: '',
    updatedAt: new Date().toISOString(),
    experiences: [
      card('demo-card-form', {
        title: CARD_FORM,
        org: '학과 동아리 (예시)',
        period: '한 학기',
        situation: '동아리 신청 폼을 쓰다가 절반 가까이가 중간에 그만둔다는 걸 응답 기록에서 봤어요.',
        action: '제가 문항을 12개에서 5개로 줄이고, 어디서 그만두는지 주마다 다시 확인했어요.',
        result: '신청 완료가 한 학기 30명에서 52명으로 늘었어요.',
        skills: ['설문 분석'],
        traits: ['숫자로 판단하기'],
      }),
      card('demo-card-app', {
        title: CARD_APP,
        org: '교내 공모전 (예시)',
        period: '6주',
        situation: '네 명이 팀을 꾸려 학교 앞 가게 예약 앱을 공모전에 냈어요.',
        action: '제가 화면 설계서 20장을 쓰고 개발 맡은 친구와 매주 어긋난 곳을 맞췄어요.',
        result: '기한 안에 시연까지 마치고 장려상을 받았어요.',
        skills: ['화면 설계'],
        traits: ['협업'],
      }),
      card('demo-card-cafe', {
        title: CARD_CAFE,
        org: '동네 카페 (예시)',
        period: '8개월',
        situation: '재고를 감으로 주문해서 우유가 자주 남거나 모자랐어요.',
        action: '제가 요일별 판매량을 엑셀로 정리해 주문표를 새로 만들었어요.',
        result: '버리는 우유가 일주일에 6개에서 1개로 줄었어요.',
        skills: ['엑셀'],
        traits: ['실행력'],
      }),
    ],
  };
}

export function insight(company: string): CompanyInsight {
  return {
    companySummary: `${company}는 동네 가게 예약 앱 '달무리예약'을 만드는 체험용 가상 회사예요.`,
    recentNews: [{ title: '사장님용 예약 현황판을 새로 냈어요 (가상 소식)', when: null, url: null }],
    talentTraits: [
      { trait: '숫자로 판단하기', description: '느낌보다 숫자로 문제를 짚는 사람을 찾아요.', evidence: '공고의 "사용 데이터를 보고 가설을 세운 뒤 작은 실험으로 확인합니다"', verified: true },
      { trait: '끝까지 챙기기', description: '문서에서 멈추지 않고 출시까지 책임져요.', evidence: '공고의 "출시까지 챙깁니다"', verified: true },
      { trait: '현장 감각', description: '사장님과 손님의 실제 불편을 직접 들어요.', evidence: '공고의 "소상공인 고객을 직접 만나 본 분" 우대', verified: true },
    ],
    roleExpectations: ['가설을 세우고 작은 실험으로 확인하기', '화면 설계서 쓰기', '디자이너, 개발자와 이견 맞추기'],
    pastQuestions: [],
    products: [
      { name: '달무리예약', isNew: false, note: '동네 가게 예약 앱 (가상)', when: null, source: '체험용 공고', url: null },
      { name: '사장님 현황판', isNew: true, note: '오늘 예약을 한눈에 (가상)', when: null, source: '체험용 대본', url: null },
    ],
    sources: [{ title: '체험용 가상 공고', url: null }],
    caveats: '체험판 대본이에요. 실제 앱은 공고와 웹 자료를 읽고 정리해요.',
  };
}

const REQ = {
  data: '데이터로 문제를 찾아 개선한 경험',
  doc: '화면 설계서나 기획 문서 작성',
  team: '다른 직군과 협업해 낸 결과',
  sql: 'SQL로 데이터 직접 뽑기',
  field: '소상공인 고객 직접 만나 보기',
};

export function roadmap(cardTitles: string[]): RoadmapPlan {
  const has = (t: string) => (cardTitles.includes(t) ? [t] : []);
  return {
    requirements: [
      { text: REQ.data, kind: 'requirement', sourceQuote: '데이터로 문제를 찾아 개선한 경험이 있는 분', meaning: '느낌이 아니라 숫자로 문제를 찾고, 고친 뒤 달라진 숫자까지 말할 수 있기를 원해요.' },
      { text: REQ.doc, kind: 'requirement', sourceQuote: '화면 설계서나 기획 문서를 직접 써 본 분', meaning: '머릿속 아이디어를 개발자가 만들 수 있는 문서로 옮겨 본 경험을 원해요.' },
      { text: REQ.team, kind: 'requirement', sourceQuote: '다른 직군과 협업해 결과를 낸 경험이 있는 분', meaning: '의견이 다를 때 어떻게 맞췄는지, 그중 내 몫이 무엇인지 듣고 싶어 해요.' },
      { text: REQ.sql, kind: 'requirement', sourceQuote: 'SQL로 데이터를 직접 뽑아 본 분', meaning: '누구에게 부탁하지 않고 궁금한 숫자를 직접 꺼내 보기를 바라요.' },
      { text: REQ.field, kind: 'requirement', sourceQuote: '소상공인 고객을 직접 만나 본 분', meaning: '사장님의 하루를 직접 듣고 기획에 옮겨 본 경험이면 눈에 띄어요.' },
    ],
    gaps: [
      { target: REQ.data, coverage: 'covered', cardTitles: has(CARD_FORM), comment: '신청 완료 수로 말할 수 있어요.' },
      { target: REQ.doc, coverage: 'covered', cardTitles: has(CARD_APP), comment: '화면 설계서를 직접 썼어요.' },
      { target: REQ.team, coverage: 'weak', cardTitles: has(CARD_APP), comment: '함께 한 일은 있지만 이견을 맞춘 이야기가 약해요.' },
      { target: REQ.sql, coverage: 'none', cardTitles: [], comment: '아직 보여 줄 경험이 없어요.' },
      { target: REQ.field, coverage: 'none', cardTitles: [], comment: '아직 보여 줄 경험이 없어요.' },
    ],
    quests: [
      {
        title: '동네 가게 사장님 세 분께 예약 고민 듣고 한 장으로 정리하기',
        doneWhen: '들은 내용과 내가 고칠 점을 정리한 글',
        why: '우대 요건을 채우고, 면접에서 "왜 이 회사인가"에 꺼낼 이야기가 생겨요.',
        category: 'experience',
        target: REQ.field,
        sourceQuote: '소상공인 고객을 직접 만나 본 분',
        links: [],
        effort: '이틀',
        round: '면접',
      },
      {
        title: '개발자와 의견이 달랐던 일을 내 몫 중심으로 1분에 말해 보기',
        doneWhen: '이 회사 모의면접에서 세 문항 이상 답하기',
        why: '필수 요건인데 지금은 약하게 보여요. 말로 해 봐야 내 몫이 드러나요.',
        category: 'practice',
        target: REQ.team,
        sourceQuote: '다른 직군과 협업해 결과를 낸 경험이 있는 분',
        links: [],
        effort: '30분',
        round: '면접',
      },
      {
        title: 'SQL 기초를 익히고 쿼리 다섯 개 직접 써 보기',
        doneWhen: '배운 것을 정리한 글',
        why: '우대 요건이에요. 면접에서 궁금한 숫자를 어떻게 꺼낼지 말할 수 있어요.',
        category: 'study',
        target: REQ.sql,
        sourceQuote: 'SQL로 데이터를 직접 뽑아 본 분',
        links: [],
        effort: '1주',
        round: '서류',
      },
    ],
  };
}

interface Scripted extends Omit<InterviewQuestion, 'text'> {
  ask: (company: string) => string;
  weak: string;
  strong: string;
}

const q = (id: string, category: InterviewQuestion['category'], ask: (c: string) => string, intent: string, traits: string[], sec: number, basis: string | null, weak: string, strong: string): Scripted => ({
  id,
  category,
  ask,
  intent,
  traitsProbed: traits,
  timeLimitSec: sec,
  fromPastQuestion: false,
  basis,
  askedBy: null,
  weak,
  strong,
});

export const QUESTIONS: Scripted[] = [
  q('demo-q1', 'intro', () => '1분 안에 자기소개를 부탁드려요.', '이 직무에 맞는 이야기를 먼저 꺼내는지', ['끝까지 챙기기'], 60, null,
    '안녕하세요. 저는 기획에 관심이 많고 성실한 지원자입니다. 동아리도 하고 아르바이트도 하면서 다양한 경험을 쌓았던 것 같습니다.',
    '안녕하세요, 작은 불편을 숫자로 찾아 고치는 지원자입니다. 제가 동아리 신청 폼의 문항을 12개에서 5개로 줄여 신청 완료를 30명에서 52명으로 늘렸고, 공모전에서는 화면 설계서 20장을 직접 써서 시연까지 마쳤습니다.'),
  q('demo-q2', 'experience', () => '데이터를 보고 문제를 찾아 고친 경험을 말씀해 주세요.', '문제를 숫자로 찾았는지, 고친 뒤 결과까지 확인했는지', ['숫자로 판단하기'], 90, '이 질문은 공고의 자격요건에서 나왔어요.',
    '동아리에서 신청 폼을 좀 고쳤던 것 같아요. 사람들이 불편하다고 해서 문항을 줄였는데 반응이 괜찮았던 것 같습니다.',
    '제가 학과 동아리 신청 폼을 맡았을 때, 절반 가까이가 중간에 그만둔다는 걸 응답 기록에서 봤어요. 그래서 제가 문항을 12개에서 5개로 줄이고 주마다 다시 확인했습니다. 그 결과 신청 완료가 한 학기 30명에서 52명으로 늘었습니다.'),
  q('demo-q3', 'motivation', (c) => `왜 ${c}에서 서비스 기획을 하고 싶으세요?`, '회사가 푸는 문제를 자기 경험과 잇는지', ['현장 감각'], 90, null,
    '동네 가게를 돕는 일이 의미 있어 보였습니다. 성장 가능성이 큰 회사라고 생각해서 지원하게 된 것 같습니다.',
    '제가 카페에서 일할 때 사장님이 예약과 재고를 전부 머리로 챙기는 걸 봤습니다. 그때 요일별 주문표를 만들어 버리는 우유를 일주일 6개에서 1개로 줄였고, 이런 작은 개선을 더 많은 가게로 넓히고 싶어 지원했습니다.'),
  q('demo-q4', 'situation', () => '사장님은 기능을 더 원하는데 데이터는 아니라고 하면 어떻게 하시겠어요?', '고객 말과 숫자가 어긋날 때의 판단', ['숫자로 판단하기', '현장 감각'], 90, null,
    '양쪽 의견을 잘 들어 보고 적절하게 조율할 것 같습니다.',
    '먼저 제가 사장님 세 분을 직접 만나 왜 그 기능을 원하는지 듣겠습니다. 그다음 가장 작은 버전을 일주일 내고 사용률을 봐서, 10% 넘게 쓰면 넓히고 아니면 이유를 공유해 접겠습니다.'),
  q('demo-q5', 'experience', () => '개발자와 의견이 달랐던 경험이 있나요?', '협업에서 내 몫을 말하는지', ['끝까지 챙기기'], 90, '이 질문은 공고의 자격요건에서 나왔어요.',
    '공모전 때 의견이 다른 적이 있었는데 서로 이야기해서 잘 해결했던 것 같습니다.',
    '공모전 때 개발 맡은 친구가 예약 취소 화면을 빼자고 했어요. 제가 화면 설계서 20장 중 빠져도 되는 3장을 골라 대신 빼자고 제안했고, 취소 화면을 지킨 채 기한 안에 시연까지 마쳤습니다.'),
  q('demo-q6', 'technical', (c) => `${c} 앱 첫 화면에서 하나만 고친다면 무엇을 고치시겠어요?`, '제품을 자기 눈으로 봤는지', ['현장 감각'], 60, null,
    '전반적으로 더 깔끔하게 디자인을 개선하면 좋을 것 같습니다.',
    '제가 고친다면 첫 화면에 다시 예약 버튼을 두겠습니다. 단골이 같은 가게를 또 찾는 단계가 길다고 봐서, 예약까지 걸리는 시간이 30% 줄어드는지 작은 실험으로 확인하겠습니다.'),
];

const FOLLOW_WEAK = '응답 기록을 보다가 알게 됐고요, 문항을 줄이자고 제안했던 것 같습니다.';
const FOLLOW_STRONG = '제가 응답 기록을 직접 열어 어느 문항에서 그만두는지 셌고, 줄일 문항 7개를 골라 회장에게 제안했습니다. 결과는 신청 완료 30명에서 52명으로 늘었습니다.';
export const FOLLOW_UP_ASK = '그때 문항을 줄이자는 판단은 누가 내렸고, 본인은 정확히 무엇을 하셨어요?';
const GENERIC_WEAK = '그때 상황에 맞게 열심히 했고 나름대로 잘 마무리했던 것 같습니다.';
const GENERIC_STRONG = '제가 맡은 일은 문제를 숫자로 정리하는 것이었고, 직접 표를 만들어 팀에 공유했습니다. 그 결과 처리 시간이 이틀에서 하루로 줄었습니다.';

/** 예시 답 넣기: 처음에는 약한 답, 다시 답할 때는 나아진 답 */
export function sampleAnswer(question: string | undefined, retry: boolean): string {
  if (question === FOLLOW_UP_ASK) return retry ? FOLLOW_STRONG : FOLLOW_WEAK;
  const hit = QUESTIONS.find((x) => x.ask(DEMO_COMPANY) === question);
  return hit ? (retry ? hit.strong : hit.weak) : retry ? GENERIC_STRONG : GENERIC_WEAK;
}

export const QUEST_SAMPLE = '동네 미용실과 식당 사장님 세 분께 예약을 어떻게 받는지 물었어요. 전화 예약을 놓치는 일이 가장 큰 고민이었고, 제가 부재중 전화를 예약 요청으로 바꾸는 화면을 한 장으로 정리해 보여 드렸어요.';
export const DEBRIEF_SAMPLE = '1분 자기소개 부탁드려요\n데이터로 문제를 고친 경험이 있나요?\n사장님 요구와 데이터가 다르면 어떻게 하시겠어요?';
