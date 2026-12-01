import { cameraNotes, type CameraData } from '@cc/core';
import '../voiceData.css';
import '../cameraPractice.css';

const pct = (x: number | null) => (x === null ? '잴 만큼 보이지 않았어요' : `${Math.round(x * 100)}%`);
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** 답하는 동안 카메라를 본 흐름: 칸마다 카메라를 본 비율. 진할수록 많이 봤고, 빈칸은 얼굴이 화면 밖에 있던 때 */
function LookStrip({ c }: { c: CameraData }) {
  const { looking, binMs } = c.timeline;
  if (looking.length < 2) return null;
  return (
    <div className="voice-flow">
      <figure>
        <figcaption>카메라를 본 흐름 (진할수록 카메라를 본 때, 빈칸은 얼굴이 벗어난 때)</figcaption>
        <div className="cam-strip" role="img" aria-label={`답하는 동안 카메라를 본 흐름. 카메라를 본 비율 ${pct(c.cameraRatio)}`}>
          {looking.map((x, i) => (
            <span
              key={i}
              className={x === null ? 'is-none' : x >= 0.6 ? 'is-look' : x >= 0.2 ? 'is-mid' : ''}
              title={x === null ? `${clock(i * binMs)} 얼굴이 보이지 않았어요` : `${clock(i * binMs)} 카메라를 본 비율 ${Math.round(x * 100)}%`}
            />
          ))}
        </div>
      </figure>
      <div className="voice-axis small muted" aria-hidden>
        <span>0:00</span>
        <span>{clock(looking.length * binMs)}</span>
      </div>
    </div>
  );
}

/**
 * 답 하나의 카메라 데이터: 시선, 고개 숙임, 표정 변화, 얼굴이 벗어난 시간 (packages/core/src/cameraData.ts).
 * 점수에는 들어가지 않는다. 영상은 저장하지 않고 이 숫자만 이 기기에 남는다.
 */
export function CameraCard({ c }: { c: CameraData }) {
  const notes = cameraNotes(c);
  const rows: [string, string][] = [
    ['카메라를 본 비율', pct(c.cameraRatio)],
    ['화면 아래를 본 비율', pct(c.lowRatio)],
    ['옆을 본 비율', pct(c.sideRatio)],
    ['고개 숙임', c.headDownSec ? `${c.headDownSec}초 (가장 길게 ${c.longestHeadDownSec}초)` : '없음'],
    ['표정 변화', c.expressionRange === null ? '잴 만큼 보이지 않았어요' : `${Math.round(c.expressionRange * 100)} (0~100)`],
    ['얼굴이 벗어난 시간', c.awaySec ? `${c.awaySec}초` : '없음'],
  ];
  return (
    <details className="voice-data">
      <summary>
        카메라 데이터 보기 <span className="muted small">시선, 고개, 표정</span>
      </summary>
      <LookStrip c={c} />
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
      {!c.calibrated && <p className="muted small">시작할 때 시선을 맞추지 못해서 시선 값은 참고만 해 주세요.</p>}
      <p className="muted small">영상은 저장하지 않고 이 숫자만 이 기기에 남겨요. 점수에는 넣지 않아요.</p>
    </details>
  );
}
