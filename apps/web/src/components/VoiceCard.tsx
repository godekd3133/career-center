import { tremorTrend, voiceNotes, type VoiceData } from '@cc/core';
import '../voiceData.css';

const W = 300;
const H = 56;
const signed = (x: number) => (x > 0 ? `+${x}` : String(x));
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/**
 * 답이 흐르는 동안 목소리 높낮이와 크기가 어떻게 바뀌었는지.
 * 높낮이(반음)와 크기(dB)는 자가 달라 한 그림에 겹치지 않고 위아래 두 그림으로 나눠 그린다. 가로는 둘 다 답한 시간이다.
 * 칸마다 보이지 않는 띠를 깔아 올려 두면 시각과 값을 알려 준다. 숫자는 아래 표에 따로 있다.
 */
function VoiceFlow({ v }: { v: VoiceData }) {
  const { pitchSt, levelDb, binMs } = v.contour;
  const n = levelDb.length;
  if (n < 2) return null;
  const step = W / n;
  const x = (i: number) => (i + 0.5) * step;

  // 높낮이: 가운데 높이(0)를 한가운데 두고 위아래로 같은 폭
  const pitched = pitchSt.filter((p): p is number => p !== null);
  const span = Math.max(4, ...pitched.map((p) => Math.abs(p)));
  const yPitch = (st: number) => H / 2 - (st / span) * (H / 2 - 4);
  // 높이가 잡히지 않은 칸에서 선을 끊는다
  const runs: string[] = [];
  let run: string[] = [];
  pitchSt.forEach((p, i) => {
    if (p === null) {
      if (run.length > 1) runs.push(run.join(' '));
      run = [];
      return;
    }
    run.push(`${x(i).toFixed(1)},${yPitch(p).toFixed(1)}`);
  });
  if (run.length > 1) runs.push(run.join(' '));

  // 크기: 가장 작게 말한 칸을 바닥으로 두고 막대 높이로
  const levels = levelDb.filter((l): l is number => l !== null);
  const low = Math.min(...levels);
  const high = Math.max(...levels);
  const barH = (db: number) => 6 + ((db - low) / Math.max(1, high - low)) * (H - 10);

  const total = clock(n * binMs);
  return (
    <div className="voice-flow">
      <figure>
        <figcaption>높낮이 (가운데 높이에서 위아래 {Math.round(span)}반음까지)</figcaption>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`답하는 동안의 목소리 높낮이. 높이가 잡힌 곳 ${pitched.length}칸`}>
          <line className="voice-mid" x1="0" x2={W} y1={H / 2} y2={H / 2} />
          {runs.map((points, i) => (
            <polyline key={i} className="voice-line" points={points} />
          ))}
          {pitchSt.map((p, i) => (
            <rect key={i} className="voice-hit" x={i * step} y="0" width={step} height={H}>
              <title>{p === null ? `${clock(i * binMs)} 높이가 잡히지 않았어요` : `${clock(i * binMs)} ${signed(p)}반음`}</title>
            </rect>
          ))}
        </svg>
      </figure>
      <figure>
        <figcaption>크기 (비어 있는 곳은 말하지 않은 때)</figcaption>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`답하는 동안의 목소리 크기. 쉰 곳 ${v.rhythm.pauses}번`}>
          {levelDb.map((l, i) =>
            l === null ? null : <rect key={i} className="voice-bar" x={i * step + step * 0.15} y={H - barH(l)} width={step * 0.7} height={barH(l)} rx="1" />,
          )}
          {levelDb.map((l, i) => (
            <rect key={i} className="voice-hit" x={i * step} y="0" width={step} height={H}>
              <title>{l === null ? `${clock(i * binMs)} 말하지 않았어요` : `${clock(i * binMs)} 가운데 크기보다 ${signed(l)}dB`}</title>
            </rect>
          ))}
        </svg>
      </figure>
      <div className="voice-axis small muted" aria-hidden>
        <span>0:00</span>
        <span>{total}</span>
      </div>
    </div>
  );
}

/**
 * 답 하나의 목소리 데이터: 높이, 크기, 리듬(새 녹음은 음색과 떨림도)을 숫자와 흐름으로 보여 준다 (packages/core/src/voiceData.ts).
 * 점수에는 들어가지 않는다. 숫자는 이 기기에만 남는다 (다시 듣기용 녹음은 answerAudio.ts가 따로 기기에만 둔다).
 * past: 지난 연습 답들의 목소리 데이터 (pastVoices). 있으면 떨림을 지난 연습과 견준다 (tremorTrend)
 */
export function VoiceCard({ v, past = [] }: { v: VoiceData; past?: VoiceData[] }) {
  const trend = tremorTrend(v, past);
  const notes = [
    ...(trend?.change === 'down' ? ['지난 연습 때보다 목소리가 덜 떨렸어요.'] : trend?.change === 'up' ? ['지난 연습 때보다 목소리가 더 떨렸어요. 첫 문장을 천천히 시작해 보세요.'] : []),
    ...voiceNotes(v),
  ];
  const p = v.pitch;
  const rows: [string, string][] = [
    ...(p
      ? ([
          ['목소리 높이', `${p.medianHz}Hz (${p.lowHz}~${p.highHz}Hz)`],
          ['높낮이 폭', `${p.rangeSt}반음`],
          ['억양 움직임', `1초에 ${p.moveStPerSec}반음`],
          ['처음과 끝 높이', `${signed(p.driftSt)}반음`],
          ...(p.endsMeasured > 0 ? ([['말끝을 올린 곳', `${p.endsMeasured}번 중 ${p.risingEnds}번`]] as [string, string][]) : []),
        ] as [string, string][])
      : []),
    ['크기 변화 폭', `${v.loudness.rangeDb}dB`],
    ['처음과 끝 크기', `${signed(v.loudness.driftDb)}dB`],
    ['말한 시간', `${v.voicedSec}초 (전체의 ${Math.round(v.voicedRatio * 100)}%)`],
    ['이어 말한 덩어리', `${v.rhythm.phrases}개, 평균 ${v.rhythm.meanPhraseSec}초`],
    ['쉼', v.rhythm.pauses ? `${v.rhythm.pauses}번, 평균 ${v.rhythm.meanPauseSec}초` : '없음'],
    // 음색과 떨림은 새 녹음에만 있다. 마이크마다 절대값이 달라 앞뒤 변화를 함께 보여 준다
    ...(v.timbre
      ? ([
          ['목소리 밝기', `${v.timbre.centroidHz}Hz (처음보다 끝이 ${signed(v.timbre.centroidDriftHz)}Hz)`],
          ['숨소리 섞임', `${v.timbre.flatness} (끝이 처음의 ${v.timbre.flatnessRatio}배)`],
        ] as [string, string][])
      : []),
    ...(v.tremor
      ? ([
          [
            '목소리 떨림',
            `주기 ${v.tremor.jitterPct}%, 크기 ${v.tremor.shimmerDb}dB${v.tremor.earlyJitterPct !== null && v.tremor.lateJitterPct !== null ? ` (처음 ${v.tremor.earlyJitterPct}%, 끝 ${v.tremor.lateJitterPct}%)` : ''}`,
          ],
        ] as [string, string][])
      : []),
    ...(v.tremor?.spikes?.length ? ([['떨린 곳', `${v.tremor.spikes.length}군데`]] as [string, string][]) : []),
    ...(trend ? ([['지난 연습과 떨림', `${trend.before}% → ${trend.now}% (지난 답 ${trend.count}개)`]] as [string, string][]) : []),
  ];
  return (
    <details className="voice-data">
      <summary>
        목소리 데이터 보기 <span className="muted small">{v.tremor || v.timbre ? '높낮이, 크기, 쉼, 떨림' : '높낮이, 크기, 쉼'}</span>
      </summary>
      <VoiceFlow v={v} />
      <dl className="voice-grid">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {notes.length > 0 && (
        <ul className="notes">
          {notes.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      <p className="muted small">이 숫자는 이 기기에만 남고, 점수에 넣거나 AI로 보내지 않아요.</p>
    </details>
  );
}
