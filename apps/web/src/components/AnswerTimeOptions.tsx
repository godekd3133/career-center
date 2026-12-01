import { ANSWER_TIME_LABEL, ANSWER_TIME_MODES, LISTEN_ONLY_BLOCKED, listenOnlyAvailable, THINK_SEC_OPTIONS } from '@cc/core';
import { useAnswerPrefs } from '../lib/answerPrefs.ts';
import '../answerOptions.css';

/**
 * 답하기 설정: 질문 듣기만 하기, 답 시간, 생각할 시간, 말 막힘과 되풀이 빼기.
 * 면접 화면의 진행 방식과 설정 화면에서 같이 쓴다. 이 기기에만 저장한다 (lib/answerPrefs.ts)
 */
export function AnswerTimeOptions({ speakQuestions, compact = false }: { speakQuestions: boolean; compact?: boolean }) {
  const [p, set] = useAnswerPrefs();
  const listenOk = listenOnlyAvailable(speakQuestions);
  return (
    <div className={`answer-opts ${compact ? 'answer-opts--compact' : ''}`}>
      <label className="toggle">
        <input type="checkbox" checked={p.listenOnly && listenOk} disabled={!listenOk} onChange={(e) => set({ listenOnly: e.target.checked })} aria-describedby="listen-only-help" />
        <span className="toggle-text">
          질문 듣기만 하기
          <span id="listen-only-help" className="muted small">
            {listenOk ? '실제 면접처럼 질문 글을 가리고 한 번 듣고 답해요. 답한 뒤에 펼쳐 볼 수 있어요.' : LISTEN_ONLY_BLOCKED}
          </span>
        </span>
      </label>

      <div className="answer-opts-row" role="group" aria-labelledby="answer-time-label">
        <span id="answer-time-label" className="answer-opts-name">
          답 시간
        </span>
        <div className="chips">
          {ANSWER_TIME_MODES.map((m) => (
            <button key={m} type="button" className={`chip ${p.answerTime === m ? 'selected' : ''}`} aria-pressed={p.answerTime === m} onClick={() => set({ answerTime: m })}>
              {ANSWER_TIME_LABEL[m]}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small answer-opts-help">
        {p.answerTime === 'off' ? '시간이 지나도 저절로 끝내지 않아요. 다 말하면 직접 끝내 주세요.' : '권장 시간을 넘겨 이만큼 말하면 저절로 다음으로 넘어가요.'}
      </p>
      {p.answerTime === 'off' && (
        <label className="toggle">
          <input type="checkbox" checked={p.keepSilenceStop} onChange={(e) => set({ keepSilenceStop: e.target.checked })} />
          <span className="toggle-text">
            말이 멈추면 넘어가기는 그대로 두기
            <span className="muted small">손 대지 않고 연습할 때만 써요.</span>
          </span>
        </label>
      )}

      <label className="toggle">
        <input type="checkbox" checked={p.thinkFirst} onChange={(e) => set({ thinkFirst: e.target.checked })} /> 답하기 전 생각할 시간
      </label>
      {p.thinkFirst && (
        <div className="answer-opts-row" role="group" aria-label="생각할 시간 길이">
          <span className="answer-opts-name">생각할 시간</span>
          <div className="chips">
            {THINK_SEC_OPTIONS.map((s) => (
              <button key={s} type="button" className={`chip ${p.thinkSec === s ? 'selected' : ''}`} aria-pressed={p.thinkSec === s} onClick={() => set({ thinkSec: s })}>
                {s}초
              </button>
            ))}
          </div>
        </div>
      )}

      <label className="toggle">
        <input type="checkbox" checked={p.fluencyExempt} onChange={(e) => set({ fluencyExempt: e.target.checked })} />
        <span className="toggle-text">
          말 막힘과 되풀이를 점수와 안내에서 빼기
          <span className="muted small">말버릇, 되풀이, 긴 쉼을 세지 않고 점수도 깎지 않아요. 보고서에 이 설정을 짧게 남겨요.</span>
        </span>
      </label>
    </div>
  );
}
