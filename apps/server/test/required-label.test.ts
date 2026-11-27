import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finalizeRoadmap, postingSectionOf, type CompanyInsight, type InterviewQuestion, type RoadmapPlan } from '@cc/core';
import { cleanInsight, cleanQuestions, cleanRoadmap, PRACTICE_DONE_WHEN } from '../src/postprocess.ts';

// 2026-10-19 필수 라벨 점검(docs/audits)에서 실제로 틀렸던 공고 모양을 줄여 옮겼다

const webtoon = `조직 소개
영어 커뮤니케이션 비중이 높으며, 활발하고 수평적인 분위기 속에서
마케팅 가설을 빠르게 검증하고 실행하는 과정을 직접 경험할 수 있습니다.
담당 업무
- 영미권 국가 대상 퍼포먼스 마케팅 콘텐츠(숏폼 등) 기획 및 제작 보조
필요 역량
- Adobe Premiere를 활용하여 숏폼 콘텐츠를 제작해 본 경험이 있으신 분
- 최소 3개월 동안 full-time 근무 가능하신 분 (근무 기간은 3~6개월로 협의 가능)
우대 사항
- 인플루언서 발굴 및 협업 경험이 있으신 분
전형 절차 및 안내 사항
- 근무 장소 : 정자동 그린팩토리(*원격근무 병행)`;

test('구역 머리글: "필요 역량"은 자격요건, "조직 소개"와 "전형 절차 및 안내 사항"은 요건이 아니다', () => {
  assert.equal(postingSectionOf('Adobe Premiere를 활용하여 숏폼 콘텐츠를 제작해 본 경험이 있으신 분', webtoon), 'required');
  assert.equal(postingSectionOf('최소 3개월 동안 full-time 근무 가능하신 분', webtoon), 'required');
  assert.equal(postingSectionOf('마케팅 가설을 빠르게 검증하고 실행하는 과정을 직접 경험할 수 있습니다.', webtoon), 'other');
  assert.equal(postingSectionOf('인플루언서 발굴 및 협업 경험이 있으신 분', webtoon), 'preferred');
  assert.equal(postingSectionOf('근무 장소 : 정자동 그린팩토리', webtoon), 'other');
  for (const head of ['이런 분을 찾고 있어요', '06이런 분을 찾습니다', '◆ 지원자격', '요구 역량']) {
    assert.equal(postingSectionOf('Figma로 와이어프레임부터 UI까지 완성해 본 경험이 있는 분', `${head}\nㆍFigma로 와이어프레임부터 UI까지 완성해 본 경험이 있는 분`), 'required', head);
  }
  for (const head of ['선호 역량/경험', '이런 분이면 더 좋아요', '[공통우대사항]']) {
    assert.equal(postingSectionOf('퍼포먼스 마케팅 업무 경험', `[자격요건]\n- 8년 이상 경력\n${head}\n- 퍼포먼스 마케팅 업무 경험`), 'preferred', head);
  }
  // "ㆍ"로 시작하는 목록 줄은 "필수"가 들어 있어도 머리글이 아니다
  assert.equal(postingSectionOf('포트폴리오 제출이 가능하신 분', `[자격요건]\nㆍ상주 근무 필수\nㆍ포트폴리오 제출이 가능하신 분`), 'required');
  // "※ ~ 말씀 ※"은 회사가 하는 말이라 자격요건이 이어지지 않는다
  assert.equal(postingSectionOf('스스로 조사하고 고민하는 기획자를 찾고 있습니다.', `[자격요건]\n- 경력 3년 이상\n※ 지원자분들께 드리는 말씀 ※\n스스로 조사하고 고민하는 기획자를 찾고 있습니다.`), 'other');
});

const plan = (requirements: [string, string | null][], quests: Partial<RoadmapPlan['quests'][number]>[] = []): RoadmapPlan => ({
  requirements: requirements.map(([text, sourceQuote]) => ({ text, kind: 'requirement', sourceQuote, meaning: '' })),
  gaps: [],
  quests: quests.map((q) => ({ title: '', doneWhen: '', why: '', category: 'study', target: '', sourceQuote: null, links: [], effort: '', round: '서류', ...q })),
});

test('필수 라벨: 자격요건 구역의 우대 문장과 지원 방법 안내는 권장', () => {
  const posting = `[자격요건]
- 모집분야 중 1개를 선택하여 지원
- 기준점수 이상 공인영어성적 보유자
- 원서접수 마감일 기준 최근 2년 이내 성적에 한함
- IT, 데이터분석 분야는 ADP, ADsP, SQL개발자 등 관련 자격증 소지자 우대
- 학사 이상 (관련 전공자 우대)
[우대사항]
- 기타자격증 소지자 우대`;
  const { roadmap } = finalizeRoadmap(
    plan([
      ['지원 방법', '모집분야 중 1개를 선택하여 지원'],
      ['영어 성적', '기준점수 이상 공인영어성적 보유자'],
      ['성적 기한', '원서접수 마감일 기준 최근 2년 이내 성적에 한함'],
      ['데이터 자격증', 'IT, 데이터분석 분야는 ADP, ADsP, SQL개발자 등 관련 자격증 소지자 우대'],
      ['학사', '학사 이상 (관련 전공자 우대)'],
    ]),
    { id: 'g', postingText: posting },
    [],
    () => 'x',
  );
  assert.deepEqual(
    roadmap.gaps.map((g) => g.tier),
    ['recommended', 'required', 'required', 'recommended', 'required'],
  );
});

test('필수 라벨: 머리글 없는 줄글 공고는 "지원 자격은"처럼 요건이라고 밝힌 문장만 필수', () => {
  const posting = `이번 채용은 광고주를 대상으로 캠페인 운영을 맡는 자리다. 지원 자격은 학사 학위 또는 이에 준하는 실무 경험을 보유한 경우로, 디지털 마케팅 분야에서의 경험이 요구된다. 우대 조건으로는 경영 관련 분야의 석사 학위가 있다.`;
  const { roadmap } = finalizeRoadmap(
    plan([
      ['학사', '학사 학위 또는 이에 준하는 실무 경험을 보유한 경우로'],
      ['석사', '경영 관련 분야의 석사 학위'],
      ['캠페인', '광고주를 대상으로 캠페인 운영을 맡는 자리'],
    ]),
    { id: 'g', postingText: posting },
    [],
    () => 'x',
  );
  assert.deepEqual(
    roadmap.gaps.map((g) => g.tier),
    ['required', 'recommended', 'recommended'],
  );
});

test('필수 과제: 공고가 자격증을 요구하지 않으면 자격증 과제는 권장', () => {
  const posting = `[자격요건]\n- SQL을 통한 데이터 가공·추출 능력과 이를 마케팅 전략에 연결한 경험\n- 조리 기능사 자격 1개 이상 보유하신 분`;
  const sql = 'SQL을 통한 데이터 가공·추출 능력과 이를 마케팅 전략에 연결한 경험';
  const cook = '조리 기능사 자격 1개 이상 보유하신 분';
  const { quests } = finalizeRoadmap(
    plan(
      [
        ['SQL', sql],
        ['조리', cook],
      ],
      [
        { title: 'SQLD 자격증 따기', category: 'cert', target: 'SQL', sourceQuote: sql },
        { title: 'SQL 미니 분석 리포트', category: 'portfolio', target: 'SQL', sourceQuote: sql },
        { title: '조리기능사 따기', category: 'cert', target: '조리', sourceQuote: cook },
      ],
    ),
    { id: 'g', postingText: posting },
    [],
    () => 'x',
  );
  const tier = (title: string) => quests.find((q) => q.title === title)?.tier;
  assert.equal(tier('SQLD 자격증 따기'), 'recommended');
  assert.equal(tier('SQL 미니 분석 리포트'), 'required');
  assert.equal(tier('조리기능사 따기'), 'required');
});

test('cleanRoadmap: 원문에 없는 인용과 회사가 주는 경험 문장을 거르고, 면접 연습은 모의면접 규칙에 맞춘다', () => {
  const out = cleanRoadmap(
    plan(
      [
        ['Premiere', '- Adobe Premiere를 활용하여 숏폼 콘텐츠를 제작해 본 경험이 있으신 분'],
        ['가설 검증', '마케팅 가설을 빠르게 검증하고 실행하는 과정을 직접 경험할 수 있습니다.'],
        ['지어낸 요건', 'After Effects 자격증 필수'],
      ],
      [
        { title: '직접 올린 콘텐츠 3편의 조회수와 시청 지속 시간 비교해 개선안 쓰기', category: 'practice', doneWhen: '비교표와 개선안' },
        { title: '1분 자기소개와 예상 질문 10개 답변을 소리 내어 3번 연습하기', category: 'practice', doneWhen: '질문 10개와 내 답변을 적은 문서, 녹음 또는 녹화 파일' },
        { title: '숏폼 광고 두 편을 돌려보고 반응 비교해 다음 편 바꾸기', category: 'practice', doneWhen: '두 편의 노출과 반응 숫자' },
        { title: '컴활 2급 따기', category: 'cert', sourceQuote: '컴퓨터활용능력 필수' },
      ],
    ),
    webtoon,
  );
  assert.deepEqual(
    out.requirements.map((r) => [r.text, r.sourceQuote]),
    [
      ['Premiere', '- Adobe Premiere를 활용하여 숏폼 콘텐츠를 제작해 본 경험이 있으신 분'],
      ['지어낸 요건', null],
    ],
  );
  assert.equal(out.quests[0].category, 'portfolio');
  assert.equal(out.quests[1].category, 'practice');
  assert.equal(out.quests[1].doneWhen, PRACTICE_DONE_WHEN);
  assert.equal(out.quests[2].category, 'experience');
  assert.equal(out.quests[3].sourceQuote, null, '공고에 없는 인용');
});

const insight: CompanyInsight = {
  companySummary: '',
  talentTraits: [
    { trait: 'Professional(전문성)', description: '', evidence: '', verified: true },
    { trait: '협업', description: '', evidence: '', verified: false },
  ],
  roleExpectations: [],
  pastQuestions: [
    { question: '지원 동기는?', source: '링커리어 커뮤니티' },
    { question: '세탁기 트렌드를 분석해 보세요', source: '리포트월드' },
    { question: '공장 운영 사례', source: '[면접 자료] 생산관리 면접 우수 예문' },
    { question: '결혼 여부', source: '면접 복기 블로그' },
  ],
  sources: [{ title: '[면접 자료] 생산관리 면접 우수 예문', url: 'https://www.reportworld.co.kr/thema/t1' }],
  caveats: '',
};

test('cleanInsight: 판매용 예상 질문 자료와 물어서는 안 되는 질문은 기출에서 뺀다', () => {
  assert.deepEqual(
    cleanInsight(insight).pastQuestions.map((q) => q.question),
    ['지원 동기는?'],
  );
});

test('cleanQuestions: 근거 표시는 확인된 인재상이나 기출로 이어질 때만, 자기소개와 지원 동기는 기출일 때만', () => {
  const q = (o: Partial<InterviewQuestion>): InterviewQuestion => ({ id: 'q', text: '질문', category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null, ...o });
  const out = cleanQuestions(
    [
      q({ category: 'intro', traitsProbed: ['Professional'], basis: '이 질문은 전문성 인재상에서 나왔어요.' }),
      q({ traitsProbed: ['Professional'], basis: '이 질문은 Professional(전문성) 인재상에서 나왔어요.' }),
      q({ traitsProbed: ['협업'], basis: '이 질문은 협업 인재상에서 나왔어요.' }),
      q({ category: 'motivation', text: '지원 동기는 무엇인가요?', fromPastQuestion: true, basis: '면접 후기에 나온 질문이에요.' }),
    ],
    insight,
  );
  assert.deepEqual(
    out.map((x) => x.basis === null),
    [true, false, true, false],
  );
  // 기출이 없으면 기출 질문이라고 하지 않는다
  const noPast = cleanQuestions([q({ category: 'past', fromPastQuestion: true, basis: '기출에서 나왔어요.' })], { ...insight, pastQuestions: [] });
  assert.equal(noPast[0].category, 'experience');
  assert.equal(noPast[0].fromPastQuestion, false);
  assert.equal(noPast[0].basis, null);
});

test('cleanInsight: 출처가 없거나 추정인 기출은 빼고, 웹 검색 없이 조사했으면 사용자가 적은 질문만 남긴다', () => {
  const raw: CompanyInsight = {
    ...insight,
    pastQuestions: [
      { question: '지원 동기는?', source: '잡플래닛 면접 후기', year: 2025 },
      { question: '갈등을 해결한 경험은?', source: '', year: null },
      { question: '입사 후 포부는?', source: '비슷한 회사 면접에서 추정', year: null },
      { question: '최근 본 광고는?', source: '사용자 입력', year: 2024 },
      { question: '협업 경험은?', source: '블라인드 면접 후기', year: 1890 },
    ],
  };
  const out = cleanInsight(raw);
  assert.deepEqual(
    out.pastQuestions.map((q) => [q.question, q.year]),
    [
      ['지원 동기는?', 2025],
      ['최근 본 광고는?', null],
      ['협업 경험은?', null],
    ],
  );
  assert.deepEqual(
    cleanInsight(raw, { web: false }).pastQuestions.map((q) => q.question),
    ['최근 본 광고는?'],
  );
});

test('cleanQuestions: 기출에서 온 질문은 그 기출의 출처를 붙이고, 출처를 모르면 기출 표시를 지운다', () => {
  const q = (o: Partial<InterviewQuestion>): InterviewQuestion => ({ id: 'q', text: '질문', category: 'past', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: true, basis: '면접 후기에서 나온 질문이에요', askedBy: null, ...o });
  const withYear: CompanyInsight = { ...insight, pastQuestions: [{ question: '우리 회사에 지원한 동기는 무엇인가요?', source: '잡플래닛 면접 후기', year: 2025 }] };
  const [matched, unmatched] = cleanQuestions([q({ text: '우리 회사에 지원한 동기는 무엇인가요' }), q({ text: '가장 힘들었던 프로젝트를 말해 주세요' })], withYear);
  assert.equal(matched.basis, '2025년 잡플래닛 면접 후기에서 나온 질문이에요');
  assert.equal(unmatched.basis, null);
});

test('cleanQuestions: AI가 말투를 바꾼 기출도 내가 적은 기출로 잇고, 어느 기출인지 모르면 기출 표시를 지운다 (AI 점검 2026-11-07)', () => {
  const q = (o: Partial<InterviewQuestion>): InterviewQuestion => ({ id: 'q', text: '질문', category: 'past', intent: '', traitsProbed: ['창의'], timeLimitSec: 90, fromPastQuestion: true, basis: '이 질문은 창의 인재상에서 나왔어요.', askedBy: null, ...o });
  const notes: CompanyInsight = {
    ...insight,
    talentTraits: [{ trait: '창의', description: '', evidence: '', verified: true }],
    pastQuestions: [
      { question: '최근 인상 깊었던 식품 광고와 이유를 말해 주세요.', source: '사용자 입력', year: null },
      { question: '비비고를 해외에 더 알리려면 무엇을 하겠어요?', source: '사용자 입력', year: null },
    ],
  };
  const [ad, unrelated, plain] = cleanQuestions(
    [
      // 실제 AI 결과: 겹침 0.39라 예전 하한(0.6)에서는 기출로 잇지 못하고 인재상 표시가 붙었다
      q({ text: '최근에 인상 깊게 보신 식품 광고가 있다면, 왜 그런지도 말씀해 주세요.' }),
      q({ text: '팀에서 데이터를 모아 문제를 찾아 해결한 경험이 있으세요?' }),
      q({ text: '최근에 인상 깊게 보신 식품 광고가 있다면, 왜 그런지도 말씀해 주세요.', category: 'experience', fromPastQuestion: false }),
    ],
    notes,
  );
  assert.equal(ad.basis, '내가 적어 둔 질문이에요');
  assert.equal(ad.fromPastQuestion, true);
  assert.equal(unrelated.fromPastQuestion, false);
  assert.equal(unrelated.category, 'experience');
  // AI가 기출이라고 하지 않은 질문은 느슨하게 잇지 않는다
  assert.equal(plain.fromPastQuestion, false);
  assert.equal(plain.basis, '이 질문은 창의 인재상에서 나왔어요.');
});
