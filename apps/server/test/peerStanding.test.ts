import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  askedPeerQuestion,
  friendlyTop,
  interviewPeerLine,
  paceLine,
  peerQuestionKey,
  rankPace,
  rankStanding,
  standingHeadline,
  standingHeadlineNote,
  unseenPeerQuestions,
  unseenQuestionLine,
  type PeerRoundStat,
  type PrepCounts,
  type StrengthValues,
} from '@cc/core';

const home = await mkdtemp(join(tmpdir(), 'cc-peer-standing-'));
process.env.CC_DATA_HOME = home;
process.env.PEER_DEVICES_PER_IP_DAY = '1000';
process.env.PEER_WRITES_PER_DAY = '1000';
const { peekStrength, questionKey, resetPeerForTest, submitPrep, submitStrength } = await import('../src/peerQuestions.ts');

async function fresh() {
  resetPeerForTest();
  await rm(join(home, 'peer', 'rows.json'), { force: true });
}
const person = (i: number) => ({ device: `device-${i}-xxxxxxxxxxxx`, ip: `10.2.${Math.floor(i / 200)}.${i % 200}` });
const counts = (interviews: number, retries = 0, quests = 0, doc = false): PrepCounts => ({ interviews, retries, quests, doc });
const BANNED = /·|기준|근거|증거|우세|합격 가능성|경쟁력/;

test('상위 %는 5, 10, 20, 30, 50으로 올려 쓰고 50% 밖이면 숫자를 내지 않는다', () => {
  assert.equal(friendlyTop(5), 5);
  assert.equal(friendlyTop(15), 20);
  assert.equal(friendlyTop(17), 20);
  assert.equal(friendlyTop(30), 30);
  assert.equal(friendlyTop(35), 50);
  assert.equal(friendlyTop(55), null);
  assert.equal(friendlyTop(null), null);
});

test('종합 자리: 여러 항목에서 앞선 사람이 앞에 오고, 항목이 셋 미만이면 내지 않는다', () => {
  const others: StrengthValues[] = Array.from({ length: 40 }, (_, i) => ({ answered: 1 + (i % 10) / 10, result: 1 + (i % 7) / 10, fillers: 4 + (i % 5), timeOk: 0.5 }));
  const good = rankStanding({ answered: 2.8, result: 2.6, fillers: 1, timeOk: 0.9 }, others);
  const weak = rankStanding({ answered: 1, result: 1, fillers: 9, timeOk: 0.3 }, others);
  assert.ok(good && weak);
  assert.ok(good.top <= 10, `앞선 사람 ${good.top}`);
  assert.ok(weak.top >= 80, `처진 사람 ${weak.top}`);
  assert.equal(rankStanding({ answered: 2.8, fillers: 1 }, others), null);
});

test('머리 한 줄: 종합이 50% 밖이면 가장 앞선 항목, 그것도 없으면 오른 항목, 다 없으면 null', () => {
  const ranks = { fillers: { top: 25, people: 40, avg: 4 }, answered: { top: 70, people: 40, avg: 2 } };
  const values = { fillers: 2, answered: 1.5 };
  const overall = standingHeadline({ scope: 'family', ranks, overall: { top: 15, people: 40 } }, values, '마케팅');
  assert.deepEqual(overall, { kind: 'overall', top: 20, who: '마케팅 지원자' });
  const item = standingHeadline({ scope: 'all', ranks, overall: { top: 60, people: 40 } }, values, null);
  assert.deepEqual(item, { kind: 'item', key: 'fillers', top: 30, who: '나누기를 켠 지원자' });
  const risen = standingHeadline({ scope: 'all', ranks: { answered: ranks.answered }, overall: null }, values, null, [
    { key: 'answered', change: { from: 80, to: 65, days: 14, up: 15 } },
  ]);
  assert.deepEqual(risen, { kind: 'risen', key: 'answered', up: 15, days: 14 });
  assert.equal(standingHeadline({ scope: 'all', ranks: { answered: ranks.answered } }, values, null), null);
  for (const h of [overall, item, risen]) assert.doesNotMatch(standingHeadlineNote(h!), BANNED);
});

test('면접 한 번 한 줄: 상위 30% 안인 습관 항목만, 경험 카드 항목은 고르지 않는다', () => {
  const line = interviewPeerLine({ order: 2.7, cards: 30, fillers: 3 }, { scope: 'family', ranks: { order: { top: 10, people: 50, avg: 2 }, cards: { top: 5, people: 50, avg: 8 }, fillers: { top: 40, people: 50, avg: 4 } } }, '마케팅');
  assert.ok(line);
  assert.equal(line.key, 'order');
  assert.equal(line.text, '이번 면접의 결론부터 말하기는 마케팅 지원자 중 상위 10%였어요');
  assert.doesNotMatch(line.text + line.note, BANNED);
  assert.equal(interviewPeerLine({ fillers: 3 }, { scope: 'all', ranks: { fillers: { top: 40, people: 50, avg: 4 } } }, null), null);
  assert.equal(interviewPeerLine({ fillers: 3 }, null, null), null);
});

test('못 받아 본 질문: 말끝과 띄어쓰기가 달라도 받은 질문으로 알아보고, 많이 받은 순으로 남긴다', () => {
  assert.equal(questionKey('지원 동기를 말씀해 주세요.'), peerQuestionKey('지원동기를 말씀해주세요'));
  const rounds: PeerRoundStat[] = [
    { round: '1차 면접', people: 10, questions: [{ text: '지원 동기를 말씀해 주세요', count: 8 }, { text: '실패한 경험은 무엇인가요?', count: 7 }, { text: '마지막으로 할 말이 있나요?', count: 3 }] },
  ];
  const asked = ['지원동기를 말씀해주세요.'];
  assert.ok(askedPeerQuestion('지원 동기를 말씀해 주세요', asked));
  const unseen = unseenPeerQuestions(rounds, asked);
  assert.deepEqual(unseen.map((q) => q.text), ['실패한 경험은 무엇인가요?', '마지막으로 할 말이 있나요?']);
  assert.equal(unseenQuestionLine(unseen[0]), '이 회사 1차 면접을 본 10명 중 7명이 받은 질문인데, 나는 아직 모의면접에서 못 받아 봤어요');
});

test('준비 속도: 앞서면 상위 %, 뒤면 평균 모의면접 수와 한 번 더, 같으면 아무 말도 하지 않는다', () => {
  const others = Array.from({ length: 30 }, (_, i) => counts(i % 4, i % 6));
  const ahead = rankPace(counts(6, 10, 2, true), others);
  assert.ok(ahead.top !== null && ahead.top <= 10);
  const a = paceLine({ people: 30, ...ahead }, counts(6, 10, 2, true));
  assert.match(a!.text, /상위 (5|10)%$/);
  const behind = rankPace(counts(0), others);
  assert.equal(behind.top, null);
  const b = paceLine({ people: 30, ...behind }, counts(0));
  assert.equal(b!.nudge, 'interviews');
  assert.match(b!.text, /평균 1번 봤어요. 나는 0번이에요/);
  // 모의면접은 평균만큼 봤지만 다시 답하기가 모자라면 그것을 권한다
  const c = paceLine({ people: 30, top: null, avgInterviews: 2, avgRetries: 9 }, counts(3, 2));
  assert.equal(c!.nudge, 'retries');
  assert.match(c!.text, /약한 질문에 평균 9번 다시 답했어요. 나는 2번이에요/);
  assert.equal(paceLine({ people: 30, top: null, avgInterviews: 1, avgRetries: 2 }, counts(2, 3)), null);
  assert.equal(a!.nudge, null);
  for (const l of [a, b, c]) assert.doesNotMatch(l!.text, BANNED);
});

test('서버: 강점을 내면 종합 자리가 오고, 미리 보기는 저장하지 않고 순위만 준다', async () => {
  await fresh();
  for (let i = 0; i < 30; i++) await submitStrength(person(i), { family: 'marketing', values: { answered: 1 + (i % 10) / 10, result: 1.2, fillers: 4 + (i % 5), timeOk: 0.5 } });
  const r = await submitStrength(person(100), { family: 'marketing', values: { answered: 2.8, result: 2.5, fillers: 1, timeOk: 0.9 } });
  assert.equal(r.scope, 'family');
  assert.ok(r.overall && r.overall.top <= 10 && r.overall.people >= 20);
  const peek = await peekStrength(person(200), { family: 'marketing', values: { answered: 2.9, order: 2.5 } });
  assert.ok(peek.ranks.answered);
  assert.equal(peek.overall, undefined);
  // 미리 본 기기는 저장되지 않아 다음 사람이 견줄 사람 수가 늘지 않는다
  const again = await submitStrength(person(101), { family: 'marketing', values: { answered: 2, result: 2, fillers: 3, timeOk: 0.6 } });
  assert.equal(again.ranks.answered?.people, 31);
});

test('서버: 비슷한 날(하루 차이 안) 면접 보는 사람끼리 준비 속도를 견주고, 면접 날이 없으면 내지 않는다', async () => {
  await fresh();
  const day = (d: number) => new Date(Date.UTC(2026, 11, 10 + d)).toISOString().slice(0, 10);
  for (let i = 0; i < 25; i++) await submitPrep(person(i), { company: `회사${i % 5}`, role: '마케팅', counts: counts(i % 3), interviewDate: day((i % 3) - 1) });
  // 멀리 떨어진 날은 세지 않는다
  for (let i = 25; i < 35; i++) await submitPrep(person(i), { company: '회사0', role: '마케팅', counts: counts(9), interviewDate: day(10) });
  const r = await submitPrep(person(300), { company: '회사9', role: '영업', counts: counts(5, 8, 2, true), interviewDate: day(0) });
  assert.ok(r.pace);
  assert.equal(r.pace.people, 25);
  assert.equal(r.pace.avgInterviews, 1);
  assert.ok(r.pace.top !== null && r.pace.top <= 10);
  const none = await submitPrep(person(301), { company: '회사9', role: '영업', counts: counts(1) });
  assert.equal(none.pace, null);
  // 한 번 보낸 면접 날은 다음에 빠뜨려도 남는다
  const kept = await submitPrep(person(300), { company: '회사9', role: '영업', counts: counts(5, 8, 2, true) });
  assert.ok(kept.pace);
});
