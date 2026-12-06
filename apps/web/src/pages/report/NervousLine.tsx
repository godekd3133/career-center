import { looksNervous, nervousSignals, type AnswerRecord } from '@cc/core';
import '../../voiceData.css';

/**
 * 이 질문에서 긴장한 것 같은지 한 줄로. 평소 답(answerBaseline)과 견줘 말속도, 군말, 떨림, 목소리 높이 중 둘 넘게 겹쳤을 때만 보인다.
 * 칩 아래에 평소와 이번 숫자를 적는다 (휴대폰에서는 올려 두기가 없어서). 점수에는 넣지 않는다
 */
export function NervousLine({ a, baseline }: { a: AnswerRecord; baseline: AnswerRecord[] }) {
  const signals = nervousSignals(a, baseline);
  if (!looksNervous(signals)) return null;
  return (
    <div className="nervous-line">
      <h4>이 질문에서 긴장한 것 같아요</h4>
      <div className="chips">
        {signals.map((s) => (
          <span key={s.kind} className="chip static warn">
            {s.label}
          </span>
        ))}
      </div>
      <ul className="nervous-detail small muted">
        {signals.map((s) => (
          <li key={s.kind}>{s.detail}</li>
        ))}
      </ul>
      <p className="small">답하기 전에 숨을 한 번 쉬고, 첫 문장을 천천히 시작해 보세요.</p>
    </div>
  );
}
