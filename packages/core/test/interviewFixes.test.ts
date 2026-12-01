import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeProsody,
  analyzeSpeech,
  countHedges,
  dailyQuestion,
  detectFillers,
  detectFillersFromMorphs,
  detectPauses,
  englishSyllables,
  followUpKind,
  inTargetPace,
  KO_PACE,
  maxFollowUps,
  canAskFollowUp,
  meaningfulScoreChange,
  observeAnswer,
  PACE_RANGE,
  paceStatusOf,
  QuestionGroups,
  readNumberKo,
  sinoKorean,
  spokenSyllables,
  starSignals,
  startLatencyOf,
  TARGET_SPM,
  updateWeaknessFromPace,
  updateWeaknessMap,
  type AnswerRecord,
  type InterviewSession,
  type Morph,
  type ProsodyTrack,
} from '../src/index.ts';

// ───────── 1. 소리 내어 읽은 음절 ─────────

test('숫자는 한자어 수로 읽는다', () => {
  assert.equal(sinoKorean(2023), '이천이십삼');
  assert.equal(sinoKorean(10), '십');
  assert.equal(sinoKorean(111), '백십일');
  assert.equal(sinoKorean(10000), '만');
  assert.equal(sinoKorean(15000), '만오천');
  assert.equal(sinoKorean(100000000), '일억');
  assert.equal(sinoKorean(120034), '십이만삼십사');
  assert.equal(sinoKorean(0), '영');
  assert.equal(readNumberKo('30%'), '삼십 퍼센트');
  assert.equal(readNumberKo('3.5'), '삼 점 오');
  assert.equal(readNumberKo('1,200'), '천이백');
});

test('영어: 줄임말은 글자 이름으로, 낱말은 모음 덩어리로', () => {
  assert.equal(englishSyllables('API'), 5, '에이피아이');
  assert.equal(englishSyllables('AWS'), 7, '에이더블유에스');
  assert.equal(englishSyllables('APIs'), 6, '에이피아이즈');
  assert.equal(englishSyllables('A'), 2);
  assert.equal(englishSyllables('database'), 3);
  assert.equal(englishSyllables('make'), 1);
  assert.equal(englishSyllables('table'), 2);
  assert.equal(englishSyllables('Docker'), 2, '첫 글자만 대문자인 낱말은 줄임말이 아니다');
});

test('spokenSyllables: 숫자와 영어를 읽은 소리로 센다', () => {
  assert.equal(spokenSyllables('2023년에'), 7, '이천이십삼 + 년에');
  assert.equal(spokenSyllables('응답 시간을 30% 줄였습니다'), 5 + 5 + 5);
  assert.equal(spokenSyllables('AWS로 옮겼습니다'), 7 + 1 + 5);
  assert.equal(spokenSyllables('3.5점'), 4);
  assert.equal(spokenSyllables(''), 0);
});

test('말속도는 숫자를 읽은 소리로 잰다', () => {
  // 한글만 세면 느리게 나오지만, 숫자를 읽으면 알맞은 속도다
  const m = analyzeSpeech({ transcript: '2023년 3분기에 매출을 120% 늘렸고 고객 1,500명을 모았습니다', durationMs: 7000, timeLimitSec: 60 });
  const hangulOnly = '년분기에매출을늘렸고고객명을모았습니다'.length;
  assert.ok(m.syllablesPerMin > Math.round(hangulOnly / (7 / 60)));
});

// ───────── 2. 흐린 말끝 ─────────

test('흐린 말끝: "그런 것 같"은 한 번만 센다', () => {
  assert.equal(countHedges('그런 것 같습니다'), 1);
  assert.equal(countHedges('잘한 것 같고 그런 것 같아요'), 2);
  assert.equal(countHedges('아마 될 것 같습니다'), 2);
});

// ───────── 3. 말버릇 ─────────

const fillerMap = (t: string) => Object.fromEntries(detectFillers(t).map((h) => [h.word, h.count]));

test('말버릇: 새로 넣은 말과 절 첫머리 말', () => {
  const m = fillerMap('사실, 뭔가 그 부분이 뭔가 되게 어려웠고 되게 힘들었는데 있잖아요 그래 가지고 뭐랄까 끝냈습니다');
  assert.equal(m['사실'], 1);
  assert.equal(m['뭔가'], 2);
  assert.equal(m['되게'], 2);
  assert.equal(m['있잖아요'], 1);
  assert.equal(m['그래 가지고'], 1);
  assert.equal(m['뭐랄까'], 1);
  assert.equal(fillerMap('그 사실을 알게 됐습니다')['사실'], undefined, '절 가운데 "사실"은 뜻 있는 말');
  assert.equal(fillerMap('뭔가 이상했습니다')['뭔가'], undefined, '한 번 나온 "뭔가"는 세지 않는다');
});

test('말버릇: "그런 게", "그런 거", 이어 주는 "그러니까"는 세지 않는다', () => {
  assert.deepEqual(detectFillers('그런 게 중요했고 그런 거를 정리했습니다'), []);
  assert.deepEqual(detectFillers('일정이 밀렸습니다 그러니까 제가 먼저 연락했습니다'), []);
  assert.equal(fillerMap('그러니까, 제가 맡은 건')['그러니까'], 1, '말 첫머리에서 쉼표가 붙으면 말버릇');
  assert.equal(fillerMap('음 그러니까 제가 맡은 건')['그러니까'], 1, '다른 말버릇 바로 뒤면 말버릇');
});

test('형태소로 센 말버릇: 감탄사와 절 첫머리 부사', () => {
  const morphs: Morph[] = [
    { form: '음', tag: 'IC', sent: 0 },
    { form: '사실', tag: 'MAG', sent: 0 },
    { form: '저', tag: 'NP', sent: 0 },
    { form: '는', tag: 'JX', sent: 0 },
    { form: '사실', tag: 'NNG', sent: 0 },
    { form: '을', tag: 'JKO', sent: 0 },
    { form: '어', tag: 'IC', sent: 1 },
    { form: '막', tag: 'MAG', sent: 1 },
  ];
  const hits = Object.fromEntries(detectFillersFromMorphs(morphs, '음 사실 저는 사실을. 어 막 뭐랄까').map((h) => [h.word, h.count]));
  assert.equal(hits['음'], 1);
  assert.equal(hits['어'], 1);
  assert.equal(hits['사실'], 1, '명사 "사실"은 세지 않는다');
  assert.equal(hits['막'], undefined, '한 번 나온 "막"은 세지 않는다');
  assert.equal(hits['뭐랄까'], 1);
  const m = analyzeSpeech({ transcript: '음 사실 저는 사실을 정리했습니다 어 막 그렇게 했습니다', durationMs: 10_000, timeLimitSec: 60, verbatim: true, fillerMorphs: morphs });
  assert.equal(m.fillerTotal, 3);
});

// ───────── 4. 첫마디까지 걸린 시간 ─────────

test('첫마디: VAD 첫 소리를 받아쓰기 첫 조각보다 먼저 쓴다', () => {
  const segments = [{ text: '저는', startMs: 4200, endMs: 5000 }];
  assert.equal(startLatencyOf({ segments, speechStartMs: 1800 }), 1800);
  assert.equal(startLatencyOf({ segments, speechStartMs: -1 }), 4200, '소리가 안 잡혔으면 받아쓰기로');
  assert.equal(startLatencyOf({ segments }), 4200);
  assert.equal(startLatencyOf({ pauses: [{ startMs: 0, durationMs: 2500 }] }), 2500);
  assert.equal(startLatencyOf({ segments, speechStartMs: 1800, driving: true }), 0);
  const m = analyzeSpeech({ transcript: '저는 결제 시스템을 만드는 개발자입니다', durationMs: 20_000, timeLimitSec: 60, segments: [{ text: '저는', startMs: 6000, endMs: 7000 }], speechStartMs: 1500 });
  assert.equal(m.startLatencySec, 1.5);
  assert.ok(!m.notes.some((n) => n.includes('첫마디')));
});

// ───────── 5. 말속도 기준 ─────────

test('말속도 기준은 하나: 모의면접과 말속도 훈련이 같은 판정을 쓴다', () => {
  assert.equal(paceStatusOf(KO_PACE.slowBelow - 1), 'slow');
  assert.equal(paceStatusOf(KO_PACE.slowBelow), 'ok');
  assert.equal(paceStatusOf(KO_PACE.fastAbove + 1), 'fast');
  assert.deepEqual(PACE_RANGE, { min: TARGET_SPM.low, max: TARGET_SPM.high });
  assert.ok(KO_PACE.slowBelow < TARGET_SPM.low && TARGET_SPM.high < KO_PACE.fastAbove);
  assert.ok(inTargetPace(KO_PACE.typical));
  // 250은 모의면접에서 알맞음이고, 훈련도 약점으로 넣지 않는다
  assert.equal(updateWeaknessFromPace({}, 250)['speech:pace'].hits, 0);
  assert.equal(updateWeaknessFromPace({}, 220)['speech:pace'].hits, 1);
});

// ───────── 6. 끝 흐림 ─────────

/** 말 덩어리 [본문 칸 수, 꼬리 칸들]을 쉼과 번갈아 만든다 */
function framed(phrases: { body: number; tail: { level: number; pitch: number | null; voiced: boolean }[] }[]): ProsodyTrack {
  const t: ProsodyTrack = { intervalMs: 100, levels: [], pitches: [], voiced: [] };
  for (const p of phrases) {
    for (let k = 0; k < p.body; k++) {
      t.levels.push(0.1);
      t.pitches.push(150 + (k % 3));
      t.voiced.push(true);
    }
    for (const f of p.tail) {
      t.levels.push(f.level);
      t.pitches.push(f.pitch);
      t.voiced.push(f.voiced);
    }
    for (let k = 0; k < 8; k++) {
      t.levels.push(0.002);
      t.pitches.push(null);
      t.voiced.push(false);
    }
  }
  return t;
}

test('끝 흐림: VAD 꼬리(소리 없이 말하는 중으로 남은 칸)는 말 끝으로 보지 않는다', () => {
  const hangover = Array.from({ length: 3 }, () => ({ level: 0.002, pitch: null, voiced: true }));
  const m = analyzeProsody(framed([0, 1, 2, 3].map(() => ({ body: 20, tail: hangover }))));
  assert.ok(m);
  assert.equal(m.trailedPhrases, 0);
  assert.equal(m.trailOff, false);
});

test('끝 흐림: 작아진 칸이 둘 이상 이어져야 흐린 것으로 본다', () => {
  const soft = (n: number) => Array.from({ length: n }, () => ({ level: 0.02, pitch: 150, voiced: true }));
  const one = analyzeProsody(framed([0, 1, 2, 3].map(() => ({ body: 20, tail: soft(1) }))));
  assert.equal(one?.trailedPhrases, 0, '한 칸만 작으면 흐림이 아니다');
  const many = analyzeProsody(framed([0, 1, 2, 3].map(() => ({ body: 20, tail: [...soft(5), { level: 0.002, pitch: null, voiced: true }] }))));
  assert.equal(many?.trailedPhrases, 4, '작게 말한 끝 뒤에 VAD 꼬리가 붙어도 흐림으로 본다');
  assert.equal(many?.trailOff, true);
});

// ───────── 7, 8. 약점 지도 ─────────

const q = (category: string, text = '지원 동기를 말해 주세요') => ({ id: 'q1', text, category, intent: '', traitsProbed: [], timeLimitSec: 60, fromPastQuestion: false, basis: null, askedBy: null }) as never;

function rec(category: string, opts: { result?: boolean; fillers?: boolean; text?: string } = {}): AnswerRecord {
  const transcript = opts.fillers ? '음 어 음 어 음 어 음 어 저는 결제 시스템을 만드는 개발자입니다' : '저는 결제 시스템을 만드는 개발자입니다';
  const metrics = analyzeSpeech({ transcript, durationMs: 60_000, timeLimitSec: 90, verbatim: true });
  const feedback = { structure: { hasResult: !!opts.result, hasAction: false }, consistencyIssues: [], traitFit: [] } as never;
  return { questionId: 'q1', question: q(category, opts.text), transcript, rawTranscript: transcript, segments: [], pauses: [], durationMs: 60_000, metrics, feedback };
}

test('결과, 행동 약점은 경험 질문에서만 본다. 상황 판단 질문은 판단 기준과 위험, 대안을 본다', () => {
  for (const c of ['motivation', 'intro', 'culture', 'technical', 'situation']) {
    const keys = observeAnswer(rec(c)).map((o) => o.key);
    assert.ok(!keys.includes('content:result') && !keys.includes('content:action'), c);
  }
  const keys = observeAnswer(rec('experience')).map((o) => o.key);
  assert.ok(keys.includes('content:result') && keys.includes('content:action'));
  // 상황 질문: 채점표가 있으면 판단 기준(reasoning)과 위험과 대안(result)을 쌓는다
  const sit = rec('situation');
  const rubric = { answered: 3, myPart: 2, result: 1, reasoning: 3, order: 2 };
  const obs = observeAnswer({ ...sit, feedback: { ...(sit.feedback as object), contentRubric: rubric, rubricKind: 'situation' } as never });
  assert.equal(obs.find((o) => o.key === 'content:criteria')?.hit, false);
  assert.equal(obs.find((o) => o.key === 'content:risk')?.hit, true);
  assert.ok(!obs.some((o) => o.key === 'content:result'));
  // 상황 질문의 꼬리질문이라도 서버가 경험 채점표(star)로 매겼으면 결과, 행동을 본다
  const star = observeAnswer({ ...sit, feedback: { ...(sit.feedback as object), rubricKind: 'star' } as never }).map((o) => o.key);
  assert.ok(star.includes('content:result') && !star.includes('content:criteria'));
});

test('같은 질문을 30분 안에 다시 답하면 기록은 하되 심한 정도는 그대로', () => {
  let map = updateWeaknessMap({}, [rec('experience', { fillers: true })], '2026-11-30T01:00:00Z');
  assert.equal(map['speech:filler'].severity, 100);
  map = updateWeaknessMap(map, [rec('experience')], '2026-11-30T01:10:00Z');
  assert.equal(map['speech:filler'].severity, 100, '곧바로 다시 답한 건 약점을 줄이지 않는다');
  assert.equal(map['speech:filler'].seen, 2);
  assert.equal(map['speech:filler'].history.at(-1)?.retry, true);
  // 다른 질문이거나 시간이 지나면 새 관측으로 본다
  const other = updateWeaknessMap(map, [rec('experience', { text: '팀에서 갈등을 풀어 본 경험을 말해 주세요' })], '2026-11-30T01:12:00Z');
  assert.equal(other['speech:filler'].severity, 50);
  const later = updateWeaknessMap(map, [rec('experience')], '2026-11-30T03:00:00Z');
  assert.equal(later['speech:filler'].severity, 50);
});

test('예전 기록(q 없는 history)도 그대로 읽는다', () => {
  const old = { 'speech:filler': { key: 'speech:filler', kind: 'speech' as const, label: 'x', severity: 100, hits: 1, seen: 1, lastSeen: '2026-11-30T01:00:00Z', history: [{ at: '2026-11-30T01:00:00Z', hit: true }] } };
  const map = updateWeaknessMap(old, [rec('experience')], '2026-11-30T01:05:00Z');
  assert.equal(map['speech:filler'].severity, 50);
});

test('meaningfulScoreChange: 8점 미만 차이는 숨긴다', () => {
  assert.equal(meaningfulScoreChange(70, 75), null);
  assert.equal(meaningfulScoreChange(70, 62), -8);
  assert.equal(meaningfulScoreChange(60, 80), 20);
  assert.equal(meaningfulScoreChange(null, 80), null);
  assert.equal(meaningfulScoreChange(undefined, 80), null);
});

// ───────── 9. 간격 반복: 말만 바꾼 질문 ─────────

test('QuestionGroups: 말만 바꾼 질문은 같은 묶음, 다른 질문은 따로', () => {
  const g = new QuestionGroups();
  const a = g.keyOf('팀에서 갈등을 해결한 경험을 말해 주세요.');
  assert.equal(g.keyOf('팀에서 갈등을 해결한 경험을 말씀해 주세요'), a);
  assert.equal(g.keyOf('팀에서  갈등을 해결한 경험을 말해주세요?'), a);
  assert.notEqual(g.keyOf('지원 동기를 말해 주세요'), a);
});

test('오늘의 3분 면접: 말만 바꿔 다시 낸 질문도 한 카드로 다시 묻는다', () => {
  const ans = (text: string, score: number) => ({ questionId: 'q', question: { id: 'q', text, category: 'experience' }, transcript: 'x', rawTranscript: '', segments: [], pauses: [], durationMs: 1, typed: true, metrics: {}, feedback: { contentScore: score } }) as never;
  const session = (createdAt: string, text: string, score: number) => ({ id: createdAt, createdAt, answers: [ans(text, score)] }) as unknown as InterviewSession;
  const sessions = [session('2026-11-01T01:00:00Z', '팀에서 갈등을 해결한 경험을 말해 주세요', 50), session('2026-11-02T01:00:00Z', '팀에서 갈등을 해결한 경험을 말씀해 주세요', 50)];
  const d = dailyQuestion(sessions, {}, new Date('2026-11-30T01:00:00Z'));
  assert.match(d.question.text, /갈등/);
  assert.equal(d.reason, '전에 아쉬웠던 질문을 다시 풀어 봐요');
});

// ───────── 10. 꼬리질문 ─────────

test('경험 질문은 최대 둘, 압박 면접관은 한 단계 더', () => {
  assert.equal(maxFollowUps({ style: 'deep' }), 2);
  assert.equal(maxFollowUps({ style: 'pressure' }), 3);
  assert.equal(maxFollowUps({ style: 'warm' }), 2);
  assert.equal(maxFollowUps({ style: 'deep', rehearsal: true }), 0);
  assert.equal(maxFollowUps({ style: 'pressure', driving: true }), 1);
  assert.ok(canAskFollowUp('q1-f', { style: 'deep' }));
  assert.ok(!canAskFollowUp('q1-f-f', { style: 'deep' }));
});

test('짧은 답에는 예를 들어 달라고 묻는다', () => {
  assert.equal(followUpKind('q1', {}, '네 열심히 했습니다'), 'example');
  assert.equal(followUpKind('q1', {}, '저는 결제 시스템을 만들며 응답 시간을 절반으로 줄였습니다'), 'probe');
  assert.equal(followUpKind('q1', {}, ''), null);
  assert.equal(followUpKind('q1-f-f', {}, '네 열심히 했습니다'), null, '꼬리질문 수를 다 썼으면 없음');
});

// ───────── 11. STAR 힌트 ─────────

test('starSignals: 상황, 맡은 일, 한 일, 결과 낱말과 숫자', () => {
  const full = starSignals('작년 인턴 때 배포가 자주 지연되는 문제가 있었습니다. 저는 배포 담당을 맡았고, 제가 직접 배포 단계를 자동화했습니다. 그 결과 배포 시간이 40% 줄었습니다');
  assert.deepEqual(full.missing, []);
  assert.ok(full.numbers.includes('40%'));
  const thin = starSignals('열심히 노력하는 사람입니다');
  assert.deepEqual(thin.missing, ['situation', 'task', 'action', 'result']);
  assert.deepEqual(thin.numbers, []);
});

// ───────── 12. 침묵 구간 ─────────

test('detectPauses: 짧은 침묵은 빼고, 맨 앞 침묵은 startMs 0으로 남긴다', () => {
  const levels = [0, 0, 0, 5, 5, 0, 5, 0, 0, 0, 5];
  assert.deepEqual(detectPauses(levels, 500, 1), [
    { startMs: 0, durationMs: 1500 },
    { startMs: 3500, durationMs: 1500 },
  ]);
  assert.deepEqual(detectPauses(levels, 500, 1, 2000), []);
  assert.deepEqual(detectPauses([], 100, 1), []);
});

test('analyzeSpeech: 맨 앞 침묵은 첫마디 시간으로 보고 긴 멈춤에서 뺀다', () => {
  const pauses = detectPauses([...Array(60).fill(0), ...Array(50).fill(5), ...Array(30).fill(0), ...Array(50).fill(5)], 100, 1);
  const m = analyzeSpeech({ transcript: '저는 결제 시스템을 만드는 개발자입니다 응답 시간을 줄였습니다', durationMs: 19_000, timeLimitSec: 60, pauses });
  assert.equal(m.startLatencySec, 6);
  assert.equal(m.longPauses, 1);
  assert.equal(m.longestPauseSec, 3);
  assert.ok(m.notes.some((n) => n.includes('첫마디')));
});
