import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeProsody, type ProsodyTrack } from '../src/prosody.ts';
import { analyzeSpeech } from '../src/speech.ts';
import { analyzeVoice, voiceCsv, voiceNotes, voiceRows, VOICE_COLUMNS, VOICE_CONTOUR_POINTS } from '../src/voiceData.ts';

interface Shape {
  /** 덩어리 i의 k번째 칸(전체 n칸) 높이(Hz). null이면 높이가 잡히지 않은 칸 */
  pitch?: (i: number, k: number, n: number) => number | null;
  /** 덩어리 i의 k번째 칸 음량 */
  level?: (i: number, k: number, n: number) => number;
  /** 덩어리 사이 조용한 칸의 음량 */
  quiet?: number;
}

/** 말 덩어리(ms)와 0.8초 쉼을 번갈아 만든다 (prosody.test.ts와 같은 모양) */
function track(phrases: number[], shape: Shape = {}): ProsodyTrack {
  const t: ProsodyTrack = { intervalMs: 100, levels: [], pitches: [], voiced: [] };
  phrases.forEach((ms, i) => {
    const n = ms / 100;
    for (let k = 0; k < n; k++) {
      t.levels.push(shape.level ? shape.level(i, k, n) : 0.1);
      t.pitches.push(shape.pitch ? shape.pitch(i, k, n) : 150);
      t.voiced.push(true);
    }
    for (let k = 0; k < 8; k++) {
      t.levels.push(shape.quiet ?? 0.002);
      t.pitches.push(null);
      t.voiced.push(false);
    }
  });
  return t;
}

test('3초도 말하지 않았으면 목소리 데이터를 만들지 않는다', () => {
  assert.equal(analyzeVoice(track([2000])), undefined);
  assert.equal(analyzeVoice({ intervalMs: 100, levels: [], pitches: [], voiced: [] }), undefined);
  // 아이폰 운전 모드처럼 말하는 칸이 하나도 없는 흐름
  assert.equal(analyzeVoice({ intervalMs: 100, levels: Array(100).fill(0.1), pitches: Array(100).fill(null), voiced: Array(100).fill(false) }), undefined);
});

test('높이와 음량이 그대로인 답: 가운데 값만 있고 폭과 변화는 0이다', () => {
  const v = analyzeVoice(track([2000, 2000, 2000]));
  assert.ok(v);
  assert.equal(v.v, 1);
  assert.equal(v.frames, 84);
  assert.equal(v.voicedSec, 6);
  assert.equal(v.voicedRatio, 0.71);
  assert.equal(v.pitchCoverage, 1);
  assert.deepEqual(v.pitch, { medianHz: 150, lowHz: 150, highHz: 150, rangeSt: 0, spreadSt: 0, driftSt: 0, moveStPerSec: 0, endsMeasured: 3, risingEnds: 0, fallingEnds: 0 });
  // 음량 0.1은 -20dB, 조용한 칸 0.002는 약 -54dB
  assert.deepEqual(v.loudness, { medianDb: -20, rangeDb: 0, driftDb: 0, snrDb: 34 });
  // 덩어리 사이 쉼만 세고, 마지막 말 뒤의 조용한 시간은 세지 않는다
  assert.deepEqual(v.rhythm, { phrases: 3, meanPhraseSec: 2, longestPhraseSec: 2, pauses: 2, meanPauseSec: 0.8 });
  assert.deepEqual(voiceNotes(v), []);
});

test('높이가 퍼진 정도는 말투 분석(analyzeProsody)과 같은 값이다', () => {
  const t = track([2000, 3000, 2500], { pitch: (i, k) => 120 * 2 ** (((k + i * 3) % 10) / 10) });
  const v = analyzeVoice(t);
  assert.ok(v?.pitch);
  assert.equal(v.pitch.spreadSt, analyzeProsody(t)?.pitchSpreadSt);
  assert.ok(v.pitch.rangeSt > 5, `폭 ${v.pitch.rangeSt}`);
  assert.ok(v.pitch.lowHz < v.pitch.medianHz && v.pitch.medianHz < v.pitch.highHz);
  // 0.1초마다 한 옥타브의 10분의 1(1.2반음)씩 오르니 1초에 12반음쯤 움직인다
  assert.equal(v.pitch.moveStPerSec, 12);
});

test('한 옥타브 넘게 튄 높이는 잘못 잡은 것으로 보고 뺀다', () => {
  const v = analyzeVoice(track([2000, 2000, 2000], { pitch: (_i, k) => (k === 3 ? 600 : 150) }));
  assert.ok(v?.pitch);
  assert.equal(v.pitch.spreadSt, 0);
  assert.equal(v.pitch.highHz, 150);
});

test('뒤로 갈수록 목소리가 높아지고 작아지면 그 차이를 재고 말로 알려 준다', () => {
  // 앞 두 덩어리는 120Hz에 음량 0.1, 뒤 두 덩어리는 150Hz에 음량 0.04
  const v = analyzeVoice(track([2000, 2000, 2000, 2000], { pitch: (i) => (i < 2 ? 120 : 150), level: (i) => (i < 2 ? 0.1 : 0.04) }));
  assert.ok(v?.pitch);
  // 12 * log2(150 / 120) = 3.86반음, 20 * log10(0.04 / 0.1) = -7.96dB
  assert.equal(v.pitch.driftSt, 3.9);
  assert.equal(v.loudness.driftDb, -8);
  const notes = voiceNotes(v);
  assert.ok(notes.some((n) => n.includes('3.9반음 높아졌어요')), notes.join(' / '));
  assert.ok(notes.some((n) => n.includes('작아졌어요(8dB)')), notes.join(' / '));
});

test('말 덩어리 끝을 올렸는지 내렸는지 센다', () => {
  // 끝 0.5초만 180Hz로 올린다 (150Hz에서 약 3.2반음)
  const up = analyzeVoice(track([2000, 2000, 2000, 2000], { pitch: (_i, k, n) => (k >= n - 5 ? 180 : 150) }));
  assert.ok(up?.pitch);
  assert.deepEqual([up.pitch.endsMeasured, up.pitch.risingEnds, up.pitch.fallingEnds], [4, 4, 0]);
  assert.ok(voiceNotes(up).some((n) => n.includes('4번 중 4번')));

  const down = analyzeVoice(track([2000, 2000, 2000, 2000], { pitch: (_i, k, n) => (k >= n - 5 ? 120 : 150) }));
  assert.ok(down?.pitch);
  assert.deepEqual([down.pitch.endsMeasured, down.pitch.risingEnds, down.pitch.fallingEnds], [4, 0, 4]);
  // 끝을 내려 말하는 것은 평서문의 보통 억양이라 따로 짚지 않는다
  assert.deepEqual(voiceNotes(down), []);

  // 끝에서 높이가 잡히지 않으면 그 덩어리는 재지 않는다
  const lost = analyzeVoice(track([2000, 2000, 2000, 2000], { pitch: (_i, k, n) => (k >= n - 5 ? null : 150) }));
  assert.ok(lost?.pitch);
  assert.equal(lost.pitch.endsMeasured, 0);
});

test('높이가 잡히지 않아도 음량과 리듬은 잰다', () => {
  const v = analyzeVoice(track([2000, 2000, 2000], { pitch: () => null }));
  assert.ok(v);
  assert.equal(v.pitch, null);
  assert.equal(v.pitchCoverage, 0);
  assert.equal(v.loudness.medianDb, -20);
  assert.equal(v.rhythm.phrases, 3);
  assert.ok(v.contour.pitchSt.every((x) => x === null));
  assert.ok(voiceNotes(v).some((n) => n.includes('높이가 잘 잡히지 않았어요')));
});

test('주변 소리가 말소리만큼 크면 덜 정확하다고 알려 준다', () => {
  // 말소리 0.1(-20dB), 조용한 칸 0.05(-26dB): 차이 6dB
  const v = analyzeVoice(track([2000, 2000, 2000], { quiet: 0.05 }));
  assert.ok(v);
  assert.equal(v.loudness.snrDb, 6);
  assert.ok(voiceNotes(v).some((n) => n.includes('주변 소리가 커서')));
});

test('흐름은 60칸까지로 줄이고, 말하지 않은 칸은 비운다', () => {
  const short = analyzeVoice(track([2000, 2000]));
  assert.ok(short);
  // 56칸짜리 답은 줄이지 않는다
  assert.equal(short.contour.pitchSt.length, 56);
  assert.equal(short.contour.binMs, 100);
  assert.equal(short.contour.pitchSt[0], 0);
  assert.equal(short.contour.levelDb[0], 0);
  assert.equal(short.contour.pitchSt[20], null);
  assert.equal(short.contour.levelDb[20], null);

  // 30초 답(300칸)은 0.5초씩 60칸으로
  const long = analyzeVoice(track([29200], { pitch: (_i, k, n) => (k < n / 2 ? 150 : 300) }));
  assert.ok(long);
  assert.equal(long.contour.pitchSt.length, VOICE_CONTOUR_POINTS);
  assert.equal(long.contour.levelDb.length, VOICE_CONTOUR_POINTS);
  assert.equal(long.contour.binMs, 500);
  // 뒤 절반이 한 옥타브 높다: 가운데 높이(300Hz) 기준으로 앞은 -12반음, 뒤는 0
  assert.equal(long.contour.pitchSt[0], -12);
  assert.equal(long.contour.pitchSt[40], 0);
});

test('말하기 분석이 목소리 데이터를 함께 돌려준다 (점수는 그대로)', () => {
  const base = { transcript: '저는 대학에서 데이터 분석 동아리를 운영하며 매주 발표를 준비했습니다', durationMs: 11200, timeLimitSec: 30 };
  const without = analyzeSpeech(base);
  assert.equal('voice' in without, false);
  const withVoice = analyzeSpeech({ ...base, prosody: track([2000, 2000, 2000, 2000], { pitch: (i) => (i < 2 ? 120 : 150) }) });
  assert.equal(withVoice.voice?.pitch?.driftSt, 3.9);
  assert.equal(withVoice.deliveryScore, without.deliveryScore);
  // 영어 답도 소리로만 재서 그대로 붙는다
  const en = analyzeSpeech({ transcript: 'I led a small team and we shipped the feature two weeks early', durationMs: 11200, timeLimitSec: 30, lang: 'en', prosody: track([2000, 2000, 2000, 2000]) });
  assert.equal(en.voice?.pitch?.medianHz, 150);
});

test('면접 기록을 목소리 데이터 표로 내보낸다', () => {
  const metrics = analyzeSpeech({ transcript: '저는 대학에서 데이터 분석 동아리를 운영하며 매주 발표를 준비했습니다', durationMs: 11200, timeLimitSec: 30, verbatim: true, prosody: track([2000, 2000, 2000, 2000]) });
  const answer = (questionId: string, text: string, extra: object = {}) => ({ questionId, question: { text }, metrics, ...extra });
  const sessions = [
    { id: 's2', createdAt: '2026-11-10T10:00:00.000Z', target: { company: '무신사', role: '마케터' }, answers: [answer('q1', '=HYPERLINK("http://evil.example","눌러 보세요")')] },
    {
      id: 's1',
      createdAt: '2026-11-03T10:00:00.000Z',
      target: { company: 'CJ제일제당', role: '마케팅, 신입' },
      answers: [
        answer('q1', '자기소개 해 주세요'),
        // 글로 답한 답과 목소리 데이터가 없는 예전 답은 뺀다
        answer('q2', '지원 동기는요?', { typed: true }),
        answer('q3', '강점은요?', { metrics: { ...metrics, voice: undefined } }),
        // 같은 질문에 다시 답하면 두 번째 시도
        answer('q1', '자기소개 해 주세요'),
      ],
    },
  ] as unknown as Parameters<typeof voiceRows>[0];

  const rows = voiceRows(sessions);
  assert.deepEqual(rows.map((r) => [r.session_id, r.attempt]), [['s1', 1], ['s1', 2], ['s2', 1]], '오래된 답부터, 말로 답한 것만');
  assert.equal(rows[0].pitch_median_hz, 150);
  assert.equal(rows[0].loud_median_db, -20);
  assert.equal(rows[0].lang, 'ko');
  assert.deepEqual(Object.keys(rows[0]), [...VOICE_COLUMNS]);

  const csv = voiceCsv(rows);
  assert.ok(csv.startsWith('﻿answered_at,session_id,company,'), '엑셀에서 한글이 깨지지 않게 BOM으로 시작한다');
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines.length, 4);
  // 쉼표가 든 칸은 따옴표로 감싼다
  assert.ok(lines[1].includes('CJ제일제당,"마케팅, 신입",자기소개 해 주세요,1,ko,'), lines[1]);
  // 수식으로 시작하는 질문은 앞에 작은따옴표를 붙여 엑셀이 실행하지 않게 한다
  assert.ok(lines[3].includes(`"'=HYPERLINK(""http://evil.example"",""눌러 보세요"")"`), lines[3]);
  // 빈 값은 빈 칸으로
  assert.equal(voiceCsv([{ ...rows[0], snr_db: null, pitch_median_hz: null }]).includes('null'), false);
  assert.equal(voiceCsv([]).trimEnd(), `﻿${VOICE_COLUMNS.join(',')}`);
});
