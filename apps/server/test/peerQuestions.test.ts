import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { docFitScore, prepRankLine, rankPrep, topPercent, type Goal } from '@cc/core';

const home = await mkdtemp(join(tmpdir(), 'cc-peer-'));
process.env.CC_DATA_HOME = home;
const { contributeQuestions, forgetDevice, lookupQuestions, prunePeerRows, questionKey, resetPeerForTest, scrubQuestion, submitPrep } = await import('../src/peerQuestions.ts');

/** 메모리와 파일을 모두 비운다 */
async function fresh() {
  resetPeerForTest();
  await rm(join(home, 'peer', 'rows.json'), { force: true });
}
const status = (e: unknown) => (e as { status?: number }).status;
const person = (i: number) => ({ device: `device-${i}-xxxxxxxxxxxx`, ip: `10.0.0.${i}` });
const common = ['우리 회사에 지원한 이유는 무엇인가요?', '가장 힘들었던 협업 경험을 말씀해 주세요.'];

async function fill(n: number, company = '주식회사 토스', round = '1차 면접' as const) {
  for (let i = 1; i <= n; i++) await contributeQuestions(person(i), { company, round, questions: [...common, `혼자만 받은 질문 ${'가'.repeat(i)}입니다`] });
}

test('같은 전형을 본 사람이 5명보다 적으면 아무것도 보여 주지 않는다', async () => {
  await fresh();
  await fill(4);
  assert.deepEqual((await lookupQuestions('토스')).rounds, []);
  await contributeQuestions(person(5), { company: '(주)토스', round: '1차 면접', questions: common });
  const { rounds } = await lookupQuestions('토스');
  assert.equal(rounds.length, 1);
  assert.equal(rounds[0].people, 5);
  assert.equal(rounds[0].questions[0].count, 5);
  // 한 사람만 받은 질문은 보여 주지 않는다
  assert.ok(rounds[0].questions.every((q) => q.count >= 2));
  assert.equal(rounds[0].questions.length, 2);
});

test('같은 기기는 몇 번을 보내도 한 사람으로 센다', async () => {
  await fresh();
  await fill(4);
  for (let k = 0; k < 5; k++) await contributeQuestions(person(1), { company: '토스', round: '1차 면접', questions: common });
  assert.deepEqual((await lookupQuestions('토스')).rounds, []);
});

test('한 IP에서 기기를 여러 개 만들어도 사람 수가 늘지 않는다', async () => {
  await fresh();
  process.env.PEER_DEVICES_PER_IP_DAY = '100';
  for (let i = 1; i <= 8; i++) await contributeQuestions({ device: `forged-${i}-xxxxxxxxxx`, ip: '1.2.3.4' }, { company: '토스', round: '2차 면접', questions: common });
  assert.deepEqual((await lookupQuestions('토스')).rounds, []);
  delete process.env.PEER_DEVICES_PER_IP_DAY;
});

test('기기 하루 상한과 IP당 새 기기 상한', async () => {
  await fresh();
  process.env.PEER_WRITES_PER_DAY = '2';
  await contributeQuestions(person(1), { company: '토스', round: '1차 면접', questions: common });
  await contributeQuestions(person(1), { company: '토스', round: '2차 면접', questions: common });
  await assert.rejects(contributeQuestions(person(1), { company: '토스', round: '임원 면접', questions: common }), (e) => status(e) === 429);
  delete process.env.PEER_WRITES_PER_DAY;
  for (let i = 1; i <= 3; i++) await contributeQuestions({ device: `same-ip-${i}-xxxxxxxx`, ip: '9.9.9.9' }, { company: '카카오', round: '1차 면접', questions: common });
  await assert.rejects(contributeQuestions({ device: 'same-ip-4-xxxxxxxx', ip: '9.9.9.9' }, { company: '카카오', round: '1차 면접', questions: common }), (e) => status(e) === 429);
});

test('질문에서 개인을 알아볼 수 있는 내용을 거른다', () => {
  assert.equal(scrubQuestion('연락처 010-1234-5678로 연락드려도 될까요?'), null);
  assert.equal(scrubQuestion('메일 kim@example.com 맞나요?'), null);
  assert.equal(scrubQuestion('김민지 님이 이끈 프로젝트에서 무엇을 했나요?'), null);
  assert.equal(scrubQuestion('지수씨는 왜 개발자가 됐어요?'), null);
  assert.equal(scrubQuestion('사번 20231234 기준으로 알려 주세요'), null);
  assert.equal(scrubQuestion('대외비 프로젝트 이름을 들어 봤나요?'), null);
  // 흔한 호칭은 이름이 아니다
  assert.equal(scrubQuestion('지원자님은 고객님과 갈등이 있을 때 어떻게 하나요?'), '지원자님은 고객님과 갈등이 있을 때 어떻게 하나요?');
  // 학교 이름과 숫자로 된 이력은 지운다. 시간 제한은 남긴다
  assert.equal(scrubQuestion('서울대학교에서 학점 3.8을 받은 비결은?'), '학교에서 학점 몇을 받은 비결은?');
  assert.equal(scrubQuestion('토익 900점인데 영어로 1분 자기소개 해 주세요'), '토익 몇점인데 영어로 1분 자기소개 해 주세요');
  assert.equal(scrubQuestion('1. 자기소개 해 주세요'), '자기소개 해 주세요');
  assert.equal(scrubQuestion('네?'), null);
});

test('말끝과 띄어쓰기만 다른 질문은 한 질문으로 센다', () => {
  assert.equal(questionKey('지원 동기가 무엇인가요?'), questionKey('지원동기가 무엇 인가요'));
  assert.equal(questionKey('자기소개 해 주세요'), questionKey('자기소개해주세요.'));
});

test('개인정보가 든 질문은 저장하지 않는다', async () => {
  await fresh();
  const r = await contributeQuestions(person(1), { company: '토스', round: '1차 면접', questions: ['김민지 님과 무슨 사이인가요?', '010-1111-2222'] });
  assert.equal(r.kept, 0);
});

test('내 기여 지우기', async () => {
  await fresh();
  await fill(5);
  assert.equal((await lookupQuestions('토스')).rounds.length, 1);
  const { removed } = await forgetDevice(person(3).device);
  assert.equal(removed, 1);
  assert.deepEqual((await lookupQuestions('토스')).rounds, []);
  // 지운 뒤에도 파일에서 다시 읽으면 그대로 지워져 있다
  resetPeerForTest();
  assert.deepEqual((await lookupQuestions('토스')).rounds, []);
});

const counts = (interviews: number, retries = 0, quests = 0, doc = false) => ({ interviews, retries, quests, doc });

test('준비한 양: 같은 공고를 준비한 사람이 20명보다 적으면 순위를 주지 않는다', async () => {
  await fresh();
  process.env.PEER_DEVICES_PER_IP_DAY = '100';
  for (let i = 1; i <= 19; i++) {
    const r = await submitPrep(person(i), { company: '토스', role: '[신입] 백엔드 개발자', counts: counts(i), docFit: i * 5 });
    assert.equal(r.prep, null);
    assert.equal(r.docFit, null);
  }
  // 같은 기기가 다시 내도 늘지 않는다
  assert.equal((await submitPrep(person(19), { company: '토스', role: '백엔드 개발자', counts: counts(19), docFit: 95 })).prep, null);
  const r = await submitPrep(person(20), { company: '토스', role: '백엔드 개발자', counts: counts(30, 50, 10, true), docFit: 100 });
  assert.equal(r.prep?.people, 20);
  assert.equal(r.prep?.top, 5);
  assert.equal(r.docFit?.top, 5);
  // 50% 밖이면 숫자 대신 다음 행동 하나
  const low = await submitPrep(person(1), { company: '토스', role: '백엔드 개발자', counts: counts(0), docFit: 0 });
  assert.equal(low.prep?.top, null);
  assert.ok(low.prep?.nudge);
  assert.equal(low.docFit?.top, null);
  delete process.env.PEER_DEVICES_PER_IP_DAY;
});

test('준비 순위 계산과 문구', () => {
  assert.equal(topPercent(10, [1, 2, 3, 4, 5, 6, 7, 8, 9]), 10);
  const r = rankPrep(counts(0, 0), [counts(1, 20), counts(1, 30), counts(0, 0)]);
  assert.equal(r.top, null);
  assert.equal(r.nudge, 'retries');
  assert.equal(prepRankLine({ people: 19, top: 10, nudge: null }), null);
  assert.match(prepRankLine({ people: 20, top: 30, nudge: null })!, /상위 30%/);
  assert.doesNotMatch(prepRankLine({ people: 20, top: 30, nudge: null })!, /합격|경쟁력|실력/);
});

test('서류 채점표는 같은 입력에 늘 같은 점수를 낸다', () => {
  const goal = {
    id: 'g',
    roadmap: {
      createdAt: '',
      gaps: [
        { target: 'SQL', meaning: '', kind: 'requirement', tier: 'required', sourceQuote: null, coverage: 'covered', cardIds: ['c1'], comment: '' },
        { target: 'Kotlin', meaning: '', kind: 'requirement', tier: 'required', sourceQuote: null, coverage: 'none', cardIds: [], comment: '' },
        { target: 'AWS', meaning: '', kind: 'requirement', tier: 'recommended', sourceQuote: null, coverage: 'weak', cardIds: ['c2'], comment: '' },
      ],
    },
  } as unknown as Goal;
  const cards = [
    { id: 'c1', result: '응답 시간 40% 줄임' },
    { id: 'c2', result: '배포를 맡음' },
  ];
  const a = docFitScore(goal, cards)!;
  const b = docFitScore(goal, cards)!;
  assert.deepEqual(a, b);
  // 필수 1/2 * 60 + 우대 0.5 * 20 + 숫자 1/2 * 10 + 서류 0 = 45
  assert.equal(a.score, 45);
  assert.deepEqual(a.rows.map((r) => r.state), ['filled', 'empty', 'weak']);
  // 카드를 지우면 이어진 요건도 빈 것으로 본다
  assert.equal(docFitScore(goal, [])!.rows[0].state, 'empty');
});

test('보관 기간이 지난 줄은 불러올 때와 정리할 때 파일에서도 지운다', async () => {
  await fresh();
  const row = (month: string, who: string) => ({ t: 'q', who, ip: 'ip', company: '토스', round: '1차 면접', month, outcome: null, qs: [{ text: '질문', key: '질문' }] });
  const file = join(home, 'peer', 'rows.json');
  const now = new Date();
  const thisMonth = now.toISOString().slice(0, 7);
  await mkdir(join(home, 'peer'), { recursive: true });
  await writeFile(file, JSON.stringify({ rows: [row('2000-01', 'old'), row(thisMonth, 'new')] }));
  resetPeerForTest();
  await lookupQuestions('토스');
  const saved = JSON.parse(await readFile(file, 'utf8')) as { rows: { who: string }[] };
  assert.deepEqual(saved.rows.map((r) => r.who), ['new']);
  // 시간이 흘러 남은 줄도 보관 기간이 지나면 정리 때 지운다
  const later = now.getTime() + 30 * 31 * 86400_000;
  assert.equal(await prunePeerRows(later), 1);
  assert.deepEqual((JSON.parse(await readFile(file, 'utf8')) as { rows: unknown[] }).rows, []);
});
