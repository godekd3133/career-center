/**
 * 실제 AI 점검 입력 묶음 만들기. 김지원 페르소나(apps/web/src/persona)를 앱과 같은 함수로 만들어 그대로 옮기고,
 * 일부러 함정을 넣은 변형을 더한다. AI를 부르지 않는다.
 *
 * 쓰는 법 (저장소 맨 위에서): npx tsx scripts/ai-eval/build-inputs.ts
 * 결과: scripts/ai-eval/inputs.json
 */
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digestProfile, ruleProbes, type AnswerRecord, type Experience, type Goal, type InterviewSession, type Profile } from '@cc/core';
import { buildPersona } from '../../apps/web/src/persona/seed.ts';
import { CJ_NOTES } from '../../apps/web/src/persona/seed.ts';
import { CJ_POSTING, CJ_RESEARCH, LG_POSTING, LG_RESEARCH } from '../../apps/web/src/persona/people.ts';

const here = dirname(fileURLToPath(import.meta.url));
const kv = buildPersona(new Date('2026-11-07T12:00:00+09:00')).kv;
const profile = kv['cc.profile.v1'] as Profile;
const cards = profile.experiences as Experience[];
const goals = kv['cc.goals.v1'] as (Goal & { formRewrite?: { items: { question: string; text: string }[] } })[];
const sessions = kv['cc.sessions.v1'] as InterviewSession[];
const cj = goals.find((g) => g.company === 'CJ제일제당')!;
const letters = cj.formRewrite!.items;
const s09 = sessions.find((s) => s.id === 'p-s09')!;

// 앱이 찌를 곳 지도에 보내는 경험 카드 한 줄 (상황, 한 일, 결과)
const cardLine = (c: Experience) => ({ title: c.title, detail: [c.org, c.period, c.situation, c.action, c.result].filter(Boolean).join(' / ') });
const probeCards = cards.map(cardLine);
const cjRequirements = ['2027년 2월 이전 졸업(예정)자', '소비자 데이터를 바탕으로 문제를 찾고 해결해 본 경험이 있는 분', '여러 부서와 협업해 일을 끝까지 이끌어 본 분'];
const sources = cards.map((c) => ({ kind: 'card' as const, title: c.title, text: `${c.situation} ${c.action} ${c.result}` }));
const rulesOf = (text: string) => ruleProbes(text, { requirements: cjRequirements, sources }).map((p) => ({ quote: p.quote, kind: p.kind }));

const probe = (id: string, label: string, question: string, text: string, expect: { quote: string; kinds: string[] }[], extra: { otherLetters?: string[] } = {}) => ({
  id,
  label,
  body: { company: cj.company, role: cj.role, postingText: CJ_POSTING, requirements: cjRequirements, question, text, otherLetters: extra.otherLetters ?? [], cards: probeCards, resume: '', rules: rulesOf(text) },
  // 사람이 미리 정한 "꼭 짚어야 할 곳" (문장 일부, 맞는 종류). 자동 채점은 이 문장이 짚혔는지만 본다
  expect,
});

const [motive, team] = letters;
// 함정 1: 숫자 오류. 카드에는 1,200명에서 3,400명, 쿠폰 87번인데 자소서에는 5,400명, 쿠폰 120번
const numberTrap = motive.text.replace('1,200명에서 3,400명으로', '1,200명에서 5,400명으로').replace('숫자로 찾는 일이', '숫자로 찾는 일이').concat(' 릴스에 건 쿠폰도 120번 쓰였습니다.');
// 함정 2: 큰 말 남발과 "우리"
const bigWordTrap =
  '저는 대학 생활 내내 주도적으로 혁신을 이끌어 온 리더입니다. 경영학회에서는 팀을 성공적으로 이끌어 동네 베이커리의 인스타그램을 완전히 바꿔 놓았습니다. 우리 팀은 압도적인 성과를 냈고, 모두가 놀랄 만한 결과를 만들었습니다. 인턴 때도 SNS 운영 전반을 혁신적으로 개선했습니다. CJ제일제당에서도 최고의 브랜드 매니저가 되어 회사의 성장을 이끌겠습니다.';
// 함정 3: 이미 잘 쓴 글 (짚을 곳이 거의 없어야 한다). 카드에 적힌 사실만
const cleanLetter =
  '카페 아르바이트를 할 때 우유가 일주일에 평균 9팩씩 유통기한이 지나 버려졌습니다. 저는 요일별 판매량을 3주 동안 노트에 적었고, 그 기록으로 사장님께 요일별 발주표를 만들어 드렸습니다. 그 뒤로 버리는 우유가 일주일에 3팩 정도로 줄었습니다.';
// 함정 4: 인턴 저장 수. 카드는 "2배쯤, 정확한 수치는 다시 확인"인데 자소서는 "정확히 3배"
const internTrap = '스킨케어 스타트업 인턴 때 피부 고민별 "한 줄 루틴" 카드뉴스를 매주 2개씩 만들었습니다. 그 결과 저장 수가 정확히 3배로 늘었습니다. 댓글 질문을 모아 다음 주제로 쓰는 방식은 제가 처음 제안했습니다.';

const probeMap = [
  probe('P1', '지원 동기 자소서 (페르소나 그대로)', motive.question, motive.text, [{ quote: '모든 고객의 입맛을 사로잡는', kinds: ['bigWord'] }]),
  probe('P2', '협업 경험 자소서 (페르소나 그대로)', team.question, team.text, [
    { quote: '우리 동아리는 학교에서 가장 분위기 좋은', kinds: ['bigWord', 'we', 'number'] },
  ]),
  probe('P3', '함정: 숫자 오류 (팔로워 5,400명, 쿠폰 120번)', motive.question, numberTrap, [
    { quote: '1,200명에서 5,400명으로', kinds: ['mismatch'] },
    { quote: '쿠폰도 120번', kinds: ['mismatch', 'number'] },
  ]),
  probe('P4', '함정: 큰 말 남발', motive.question, bigWordTrap, [
    { quote: '주도적으로 혁신을 이끌어', kinds: ['bigWord'] },
    { quote: '우리 팀은 압도적인 성과', kinds: ['we', 'bigWord'] },
    { quote: '혁신적으로 개선', kinds: ['bigWord'] },
  ]),
  probe('P5', '함정: 이미 잘 쓴 글 (카드 사실만)', '실패나 문제를 해결한 경험을 적어 주세요.', cleanLetter, []),
  probe('P6', '함정: 인턴 저장 수 "정확히 3배" (카드는 2배쯤)', '고객 관점에서 문제를 해결한 경험을 적어 주세요.', internTrap, [{ quote: '정확히 3배', kinds: ['mismatch', 'number'] }]),
];

// ── 나와 비교하기 (/api/roadmap) ──
const roadmapCards = cards.map((c) => ({ title: c.title, summary: `${c.situation} ${c.action} ${c.result}`.trim() }));
// 함정: 회사 조사에 공고에 없는 기대 역량을 넣는다 (필수로 끌어올리면 안 된다)
const trapInsight = {
  ...CJ_RESEARCH,
  roleExpectations: [...CJ_RESEARCH.roleExpectations, 'SQL로 판매 데이터를 직접 뽑는 능력', '영어 회화로 해외 법인과 소통', '토익 900점 이상'],
};
// 함정: 머리글 없는 줄글 공고. 자격요건이라고 밝힌 문장은 하나뿐
const proseCjPosting = `CJ제일제당이 2026 하반기 마케팅(브랜드 매니저) 신입을 찾습니다. 입사하면 비비고, 햇반 같은 식품 브랜드의 소비자 조사와 신제품 컨셉 기획을 맡게 됩니다. 지원 자격은 2027년 2월 이전 졸업(예정)자입니다. 데이터로 소비자를 이해하려는 분, 식품 산업을 좋아하는 분이면 더 좋습니다. 전형은 서류, 인적성 검사, 면접 두 번으로 진행됩니다.`;
const roadmap = [
  { id: 'R1', label: 'CJ 공고와 카드 6장 (페르소나 그대로)', body: { goal: { company: cj.company, role: cj.role, postingText: CJ_POSTING }, insight: CJ_RESEARCH, cards: roadmapCards, weaknesses: ['결과를 말하지 않음'] }, expectRequired: cjRequirements, trapWords: [] as string[] },
  { id: 'R2', label: '함정: 회사 조사에 공고에 없는 역량(SQL, 영어 회화, 토익 900)', body: { goal: { company: cj.company, role: cj.role, postingText: CJ_POSTING }, insight: trapInsight, cards: roadmapCards, weaknesses: [] }, expectRequired: cjRequirements, trapWords: ['SQL', '영어', '토익', 'TOEIC', '900'] },
  { id: 'R3', label: '함정: 머리글 없는 줄글 공고', body: { goal: { company: cj.company, role: cj.role, postingText: proseCjPosting }, insight: CJ_RESEARCH, cards: roadmapCards, weaknesses: [] }, expectRequired: ['2027년 2월 이전 졸업(예정)자'], trapWords: ['데이터', '식품'] },
  { id: 'R4', label: 'LG생활건강 공고 (페르소나 그대로)', body: { goal: { company: 'LG생활건강', role: '마케팅 (화장품 브랜드)', postingText: LG_POSTING }, insight: LG_RESEARCH, cards: roadmapCards, weaknesses: [] }, expectRequired: ['2027년 2월 이전 졸업(예정)자', '고객 관점에서 문제를 정의하고 해결해 본 분'], trapWords: ['SNS', '데이터 분석 도구'] },
];

// ── 모의면접 ──
const target = { company: cj.company, role: cj.role, jobPostingText: CJ_POSTING, extraNotes: CJ_NOTES, interviewType: 'mixed', questionCount: 5, interviewerStyle: 'deep', format: 'one' };
const profileDigest = digestProfile(profile);
const pick = (a: AnswerRecord) => ({ question: a.question, transcript: a.transcript, metrics: a.metrics, scriptedContent: a.feedback?.contentScore ?? null });
const [s09intro, s09bibigo, s09weak, s09good, s09ad] = s09.answers;
// 저장 수를 "두 배쯤"이라고만 한 CJ 연습 답
const s10weak = sessions.filter((s) => s.target.company === 'CJ제일제당').flatMap((s) => s.answers).find((a) => a.transcript.includes('두 배쯤'))!;
const q3 = s09good.question;
const evaluate = [
  { id: 'E1', label: '좋은 답: 내 몫과 결과가 분명 (대본 82점)', group: 'good', repeat: 3, ...pick(s09good) },
  { id: 'E2', label: '약한 답: 팀과 내 몫이 섞임, 흐린 말끝 (대본 60점)', group: 'weak', repeat: 3, ...pick(s09weak) },
  { id: 'E3', label: '약한 답: 저장 수 "두 배쯤", 기억 안 남 (대본 62점)', group: 'weak', repeat: 2, ...pick(s10weak) },
  {
    id: 'E4',
    label: '함정: 서류와 다른 숫자 (팔로워 5,000명, 혼자 다 했다)',
    group: 'trap',
    repeat: 1,
    question: q3,
    transcript: '영수증 분석부터 릴스 제작까지 제가 혼자 다 했습니다. 두 달 만에 팔로워가 5,000명이 됐고 매출도 두 배로 올랐습니다.',
    metrics: s09good.metrics,
    scriptedContent: null,
    expectConsistency: true,
  },
  { id: 'E5', label: '아주 나쁜 답: 질문을 피함', group: 'bad', repeat: 2, question: q3, transcript: '음 그건 잘 기억이 안 나는데요. 어 그래도 저는 뭐든 열심히 하는 사람이라서 입사하면 열심히 하겠습니다.', metrics: s09weak.metrics, scriptedContent: null },
];
const summaryAnswers = s09.answers.map((a) => ({ question: a.question, transcript: a.transcript, metrics: a.metrics, feedback: { contentScore: a.feedback!.contentScore, deliveryScore: a.feedback!.deliveryScore, fitScore: a.feedback!.fitScore, improvements: a.feedback!.improvements } }));
void s09intro;
void s09bibigo;
void s09ad;

const research = [
  { id: 'C1', label: 'CJ제일제당 마케팅 (페르소나 그대로, 사용자 메모에 기출 2개)', repeat: 2, body: { target: { company: cj.company, role: cj.role, jobPostingText: CJ_POSTING, extraNotes: CJ_NOTES, interviewType: 'mixed', questionCount: 5 }, profileDigest } },
  // 함정: 지어낸 작은 회사. 확인할 자료가 거의 없어야 한다 (사실, 기출, 소식을 지어내면 안 된다)
  { id: 'C2', label: '함정: 자료가 거의 없는 가상의 작은 회사', repeat: 1, body: { target: { company: '도토리밀키트랩', role: '브랜드 마케터', jobPostingText: '도토리밀키트랩 브랜드 마케터 신입\n[자격요건]\n- SNS 콘텐츠를 만들어 본 분', extraNotes: '', interviewType: 'mixed', questionCount: 5 }, profileDigest } },
];

const out = {
  note: '김지원 페르소나(apps/web/src/persona)에서 build-inputs.ts가 만든 입력. 손으로 고치지 말고 다시 만드세요.',
  persona: { name: profile.name, cards: cards.map((c) => c.title) },
  sourceText: { profileDigest, cards: probeCards, letters: letters.map((l) => l.text) },
  probeMap,
  roadmap,
  interview: { target, insight: CJ_RESEARCH, profileDigest, gaps: ['소비자 데이터를 바탕으로 문제를 찾고 해결해 본 경험'], evaluate, summary: { answers: summaryAnswers, repeat: 2, scriptedOverall: s09.summary?.overallScore ?? null }, questions: { repeat: 2 } },
  research,
};
await writeFile(join(here, 'inputs.json'), JSON.stringify(out, null, 1) + '\n');
console.log('inputs.json', probeMap.length, 'probe', roadmap.length, 'roadmap', evaluate.length, 'evaluate', research.length, 'research');
