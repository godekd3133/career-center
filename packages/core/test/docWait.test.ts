import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  answerStageCheck,
  closeByDate,
  docEndedWithoutPass,
  docReminders,
  docResultAskOn,
  docReviewDue,
  docWait,
  nextTailorHref,
  postingResultDate,
  resultHints,
  reviewTimingLine,
  stageCheck,
  stageReminders,
  submittedLetters,
  waitingDocs,
  type CompanyInsight,
  type Goal,
} from '../src/index.ts';

const day = (s: string, h = 12) => new Date(`${s}T${String(h).padStart(2, '0')}:00:00`);
const base: Goal = { id: 'g', company: '토스', role: '마케터', postingText: '', extraNotes: '', interviewDate: '', createdAt: '' };
const applied = (extra: Partial<Goal> = {}): Goal => ({ ...base, posting: { source: 'x', url: 'u', deadline: '2026-10-10' }, application: { status: 'applied', at: '2026-10-08T10:00:00' }, ...extra });

test('postingResultDate: 공고의 전형 일정에서 서류 발표일을 읽는다', () => {
  const now = day('2026-10-01');
  assert.deepEqual(postingResultDate('전형 일정\n서류 접수: 10.1 ~ 10.10\n서류 합격자 발표: 10.20(화)\n1차 면접: 10.27', '2026-10-10', now), { date: '2026-10-20', when: '10월 20일', onlyPass: false });
  assert.equal(postingResultDate('서류전형 결과 발표 2026년 11월 3일 예정', '2026-10-10', now)?.date, '2026-11-03');
  assert.equal(postingResultDate('서류접수 → 서류 발표(10월 22일) → 면접', '2026-10-10', now)?.date, '2026-10-22');
  // 다음 단계의 날짜를 서류 발표일로 읽지 않는다
  assert.equal(postingResultDate('서류 발표 → 1차 면접 10/27', '2026-10-10', now), null);
});

test('postingResultDate: 기간, "11월 초", "마감 후 2주"와 합격자만 연락', () => {
  const now = day('2026-10-01');
  const range = postingResultDate('서류 합격자 발표: 10.20 ~ 10.22', '2026-10-10', now);
  assert.equal(range?.date, '2026-10-22', '기간이면 늦은 날까지 기다린다');
  assert.equal(range?.when, '10월 20일에서 10월 22일 사이');
  assert.deepEqual(postingResultDate('서류 결과 안내: 11월 초 개별 안내', '2026-10-10', now), { date: '2026-11-10', when: '11월 초', onlyPass: false });
  assert.equal(postingResultDate('서류 발표는 마감 후 2주 이내 합격자에 한해 개별 통보', '2026-10-10', now)?.date, '2026-10-24');
  assert.equal(postingResultDate('서류 발표는 마감 후 2주 이내 합격자에 한해 개별 통보', '2026-10-10', now)?.onlyPass, true);
  assert.deepEqual(postingResultDate('서류 합격자에 한해 개별 연락드립니다.', '2026-10-10', now), { date: null, when: '', onlyPass: true });
  // 연말 마감이면 1월 발표는 다음 해
  assert.equal(postingResultDate('서류 발표 1월 5일', '2026-12-20', day('2026-12-01'))?.date, '2027-01-05');
  // 마감 전 날짜나 엉뚱한 날짜는 버린다
  assert.equal(postingResultDate('서류 발표 10월 1일', '2026-10-10', now), null);
  assert.equal(postingResultDate('채용 공고입니다. 근무지 서울.', '2026-10-10', now), null);
  assert.equal(postingResultDate('', '2026-10-10', now), null);
});

test('reviewTimingLine: 출처가 있을 때만, 연도는 자연스럽게', () => {
  const now = day('2026-10-20');
  assert.equal(reviewTimingLine({ text: '마감 2주쯤 뒤 문자로 발표했대요', source: '잡플래닛 후기', year: 2025 }, now), '작년엔 마감 2주쯤 뒤 문자로 발표했대요 (2025년 잡플래닛 후기)');
  assert.equal(reviewTimingLine({ text: '마감 열흘 뒤 메일로 발표했대요.', source: '독취사 후기', year: null }, now), '지난 전형에선 마감 열흘 뒤 메일로 발표했대요 (독취사 후기)');
  assert.equal(reviewTimingLine({ text: '2024년엔 3주 뒤에 발표했대요', source: '블라인드', year: 2024 }, now), '2024년엔 3주 뒤에 발표했대요 (2024년 블라인드)');
  assert.equal(reviewTimingLine({ text: '2주 뒤 발표', source: ' ', year: 2025 }, now), null, '출처가 없으면 말하지 않는다');
  assert.equal(reviewTimingLine(undefined, now), null);
  assert.equal(reviewTimingLine(null, now), null);
});

test('resultHints: 공고 먼저, 후기 다음. 둘 다 없으면 빈 배열', () => {
  const research = { resultTiming: { text: '마감 2주쯤 뒤 문자로 발표했대요', source: '잡플래닛 후기', year: 2025 } } as unknown as CompanyInsight;
  const g = applied({ postingText: '서류 합격자 발표: 10.20', research });
  const hints = resultHints(g, day('2026-10-12'));
  assert.deepEqual(hints.map((h) => h.from), ['posting', 'review']);
  assert.equal(hints[0].line, '공고에 서류 발표가 10월 20일로 적혀 있어요.');
  assert.deepEqual(resultHints(applied(), day('2026-10-12')), []);
});

test('docWait: 지원했다고 표시하면 따로 입력하지 않아도 결과 기다리는 중', () => {
  assert.equal(docWait(base), null, '지원 표시가 없으면 아니다');
  const w = docWait(applied(), day('2026-10-15'));
  assert.ok(w);
  assert.equal(w.daysWaited, 5);
  assert.equal(w.closeBy, '2026-10-31', '기본은 마감 3주 뒤');
  assert.equal(w.customClose, false);
  assert.equal(w.closeLine, '10월 31일까지 연락이 없으면 정리해요');
  assert.deepEqual(w.hints, []);
  assert.equal(docWait(applied(), day('2026-10-31'))?.closeLine, '오늘이 정리하기로 한 날이에요');
  // 사용자가 정리하는 날을 바꿀 수 있다
  const mine = applied({ application: { status: 'applied', at: '2026-10-08T10:00:00', closeBy: '2026-11-15' } });
  assert.equal(docWait(mine, day('2026-10-15'))?.closeBy, '2026-11-15');
  assert.equal(docWait(mine, day('2026-10-15'))?.customClose, true);
  // 면접 소식이 있거나 결과를 알면 기다리는 중이 아니다
  assert.equal(docWait(applied({ interviewTbd: true })), null);
  assert.equal(docWait(applied({ application: { status: 'applied', at: '2026-10-08', result: 'fail' } })), null);
  // 마감일 없이 지원했으면 낸 날부터 센다
  assert.equal(closeByDate({ ...base, application: { status: 'applied', at: '2026-10-08T10:00:00' } }), '2026-10-29');
});

test('발표일이 늦게 적혀 있으면 정리하는 날도 그 뒤로, 처음 묻는 날은 발표일', () => {
  const g = applied({ postingText: '서류 합격자 발표: 11월 6일' });
  assert.equal(closeByDate(g, day('2026-10-12')), '2026-11-09');
  assert.equal(docResultAskOn(g, day('2026-10-12')), '2026-11-06');
  assert.equal(docResultAskOn(applied(), day('2026-10-12')), '2026-10-17', '공고에 없으면 마감 일주일 뒤');
  assert.equal(stageCheck(g, day('2026-11-05')), null);
  assert.equal(stageCheck(g, day('2026-11-06'))?.kind, 'docResult');
});

test('정리하는 날에는 결과 묻는 말이 달라지고, 연락이 없어요로 끝낼 수 있다', () => {
  const g = applied();
  assert.match(stageCheck(g, day('2026-10-20'))!.title, /서류 결과 나왔나요/);
  assert.match(stageCheck(g, day('2026-10-31'))!.body, /정리하기로 한 날/);
  const patch = answerStageCheck(g, { kind: 'docResult', result: 'silent' }, day('2026-10-31'));
  assert.notEqual(patch, 'delete');
  const done = { ...g, ...(patch as Partial<Goal>) };
  assert.equal(done.application?.result, 'fail');
  assert.equal(done.application?.noNews, true);
  assert.ok(done.archivedAt);
  assert.equal(done.docReview?.remindOn, '2026-11-01', '돌아보기는 다음 날 권한다');
  assert.equal(docEndedWithoutPass(done), true);
  assert.equal(docReviewDue(done, day('2026-10-31')), false, '떨어진 날에는 권하지 않는다');
  assert.equal(docReviewDue(done, day('2026-11-01')), true);
  assert.equal(docReviewDue({ ...done, docReview: { ...done.docReview, skipped: true } }, day('2026-11-01')), false);
  assert.equal(docReviewDue(done, day('2026-11-20')), false, '2주가 지나면 그만 권한다');
  // 붙으면 돌아보기를 권하지 않는다
  const pass = answerStageCheck(g, { kind: 'docResult', result: 'pass', next: { round: '1차 면접', date: '' } });
  assert.equal(docEndedWithoutPass({ ...g, ...(pass as Partial<Goal>) }), false);
});

test('docReminders: 처음 묻는 날과 정리하는 날 저녁, 돌아보기는 아침. 하루에 하나만', () => {
  const now = day('2026-10-12');
  const a = applied();
  const b = { ...applied(), id: 'g2', company: '카카오' };
  const r = docReminders([a, b], now);
  const days = r.map((x) => new Date(x.at));
  assert.equal(new Set(days.map((d) => d.toDateString())).size, r.length, '같은 날 두 개를 보내지 않는다');
  assert.deepEqual(
    r.map((x) => x.id),
    ['stage-docResult-g-0', 'stage-docResult-g-1'],
  );
  assert.equal(days[0].getHours(), 19);
  // 미뤘으면 미룬 날 전에는 묻지 않는다
  const snoozed = { ...a, stageSnooze: { kind: 'docResult' as const, until: '2026-10-20' } };
  assert.deepEqual(docReminders([snoozed], now).map((x) => x.id), ['stage-docResult-g-1']);
  // 떨어졌다고 하면 다음 날 아침 9시에 돌아보기를 권한다
  const failed = { ...a, application: { ...a.application!, result: 'fail' as const }, archivedAt: '2026-10-20T10:00:00', docReview: { remindOn: '2026-10-21' } };
  const review = docReminders([failed], day('2026-10-20'));
  assert.equal(review.length, 1);
  assert.equal(review[0].url, '/#/goal/g/doc-review');
  assert.equal(new Date(review[0].at).getHours(), 9);
  // 전형 확인 알림에 함께 들어가고, 예전 서류 결과 알림과 겹치지 않는다
  const all = stageReminders([a], now).filter((x) => x.id.startsWith('stage-docResult'));
  assert.equal(all.length, 2);
});

test('waitingDocs와 submittedLetters, nextTailorHref', () => {
  const a = applied();
  const b = { ...applied({ application: { status: 'applied' as const, at: '2026-10-08', closeBy: '2026-10-25' } }), id: 'g2' };
  assert.deepEqual(waitingDocs([a, b, base], day('2026-10-15')).map((w) => w.goalId), ['g2', 'g']);
  const letters = submittedLetters({
    formRewrite: { items: [{ id: 'f1', question: '지원 동기', text: '고객 반응을 보고 문구를 바꿔 본 경험이 있습니다. 그래서 지원했습니다.', limit: 500, unit: 'withSpaces' }] } as unknown as Goal['formRewrite'],
    tailored: [{ id: 't', question: '지원 동기', text: '고객 반응을 보고 문구를 바꿔 본 경험이 있습니다. 그래서 지원했습니다.' } as never, { id: 't2', question: '성격', text: '짧음' } as never],
  });
  assert.equal(letters.length, 1, '같은 글과 너무 짧은 글은 뺀다');
  assert.equal(nextTailorHref([a, { ...base, id: 'n' }], 'g'), '#/goal/n/tailor');
  assert.equal(nextTailorHref([a], 'g'), '#/goals');
});
