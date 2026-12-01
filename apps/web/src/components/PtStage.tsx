import { useEffect, useState } from 'react';
import { Check, ChevronDown, Clock, FileText, NotebookPen, Presentation } from 'lucide-react';
import { clock, PT_PREP_CHOICES, PT_STEPS, ptPrepLeftSec, ptReduce, type PtState, type PtStep } from '@cc/core';
import '../rehearsal.css';
import '../pt.css';
import { kv } from '../lib/kv.ts';

/**
 * PT 면접 화면 조각: 순서 표시, 주제 보기, 준비(타이머와 메모), 발표 중 메모 보기.
 * 단계 바꾸기는 core의 ptReduce가 정하고, 저장은 면접 화면(Interview.tsx)이 한다.
 * 메모는 이 기기에만 둔다 (면접 기록과 함께 동기화하지 않는다).
 */

const notesKey = (sessionId: string) => `cc.ptNotes.${sessionId}`;
export function readPtNotes(sessionId: string): string {
  try {
    return kv.getItem(notesKey(sessionId)) ?? '';
  } catch {
    return '';
  }
}
function writePtNotes(sessionId: string, text: string) {
  try {
    if (text) kv.setItem(notesKey(sessionId), text);
    else kv.removeItem(notesKey(sessionId));
  } catch {
    // 저장소를 못 쓰면 이 화면에서만 들고 있는다
  }
}

export function PtSteps({ step }: { step: PtStep }) {
  const at = PT_STEPS.findIndex((s) => s.key === step);
  return (
    <ol className="rh-steps pt-steps" aria-label="PT 면접 순서">
      {PT_STEPS.map((s, i) => (
        <li key={s.key} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>
          <span className="rh-dot">{i < at ? <Check size={14} strokeWidth={3} /> : i + 1}</span>
          <span className="rh-label">{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

function TopicCard({ pt }: { pt: PtState }) {
  const t = pt.topic;
  return (
    <div className="pt-topic">
      <span className="pt-eyebrow">
        <Presentation size={16} /> 발표 주제
      </span>
      <h2 className="pt-title">{t.title}</h2>
      {t.situation && <p className="pt-situation">{t.situation}</p>}
      {t.materials.length > 0 && (
        <div className="pt-materials">
          <span className="pt-sub">
            <FileText size={15} /> 자료 <span className="pt-fake">연습용으로 만든 숫자예요</span>
          </span>
          <ul>
            {t.materials.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {t.ask && <p className="pt-ask">{t.ask}</p>}
    </div>
  );
}

/** 1단계 주제 보기: 주제와 자료, 발표 시간, 준비 시간 고르기 */
export function PtBrief({ pt, onChange }: { pt: PtState; onChange: (next: PtState) => void }) {
  const prepMin = Math.round(pt.prepSec / 60);
  return (
    <div className="pt-stage">
      <TopicCard pt={pt} />
      <div className="pt-times">
        <div className="pt-time">
          <span className="pt-sub">발표</span>
          <strong>{Math.round(pt.presentSec / 60)}분</strong>
        </div>
        <div className="pt-time">
          <span className="pt-sub">준비 시간</span>
          <div className="chips" role="radiogroup" aria-label="준비 시간">
            {PT_PREP_CHOICES.map((m) => (
              <button key={m} role="radio" aria-checked={prepMin === m} className={`chip ${prepMin === m ? 'selected' : ''}`} onClick={() => onChange(ptReduce(pt, { type: 'setPrep', minutes: m }))}>
                {m}분
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="muted small">실제 면접처럼 준비하고, 발표하고, 질문을 받아요. 발표가 끝나면 면접관이 발표 내용으로 질문 4개를 해요.</p>
      <button className="btn btn--primary btn--lg pt-go" onClick={() => onChange(ptReduce(pt, { type: 'startPrep' }))}>
        <Clock size={18} /> 준비 시작하기
      </button>
    </div>
  );
}

/** 2단계 준비: 남은 시간, 메모장, 일찍 끝내기. 시간이 다 되면 발표로 넘어간다 */
export function PtPrep({ pt, sessionId, onChange }: { pt: PtState; sessionId: string; onChange: (next: PtState) => void }) {
  const [left, setLeft] = useState(() => ptPrepLeftSec(pt));
  const [notes, setNotes] = useState(() => readPtNotes(sessionId));
  useEffect(() => {
    const t = window.setInterval(() => setLeft(ptPrepLeftSec(pt)), 500);
    return () => window.clearInterval(t);
  }, [pt.prepStartedAt, pt.prepSec]);
  useEffect(() => {
    if (left <= 0) onChange(ptReduce(pt, { type: 'endPrep' }));
  }, [left <= 0]);
  const ratio = pt.prepSec ? left / pt.prepSec : 0;
  return (
    <div className="pt-stage">
      <div className={`pt-clock ${left <= 60 ? 'soon' : ''}`} role="timer" aria-live="off">
        <span className="pt-sub">준비 시간</span>
        <strong>{clock(left)}</strong>
        <div className="timebar">
          <div className="timebar-fill" style={{ width: `${Math.max(0, Math.min(100, ratio * 100))}%` }} />
        </div>
        {left <= 60 && <span className="small">곧 발표를 시작해요</span>}
      </div>
      <details className="pt-fold" open>
        <summary>
          주제와 자료 다시 보기 <ChevronDown size={16} />
        </summary>
        <TopicCard pt={pt} />
      </details>
      <label className="pt-notes">
        <span className="pt-sub">
          <NotebookPen size={15} /> 메모
        </span>
        <textarea
          rows={7}
          value={notes}
          placeholder={'결론: 무엇을 하자고 할지\n이유: 자료의 어떤 숫자 때문인지\n실행: 누가, 언제, 무엇을\n마무리: 기대 효과 한 줄'}
          onChange={(e) => {
            setNotes(e.target.value);
            writePtNotes(sessionId, e.target.value);
          }}
        />
        <span className="muted small">메모는 이 기기에만 남아요. 발표할 때도 볼 수 있어요.</span>
      </label>
      <button className="btn btn--primary btn--lg pt-go" onClick={() => onChange(ptReduce(pt, { type: 'endPrep' }))}>
        준비 끝, 발표하기
      </button>
    </div>
  );
}

/** 3단계 발표 중: 메모와 자료를 접어 두고 필요할 때 펼쳐 본다 */
export function PtNotesPeek({ pt, sessionId }: { pt: PtState; sessionId: string }) {
  const notes = readPtNotes(sessionId);
  return (
    <details className="pt-peek">
      <summary>
        <NotebookPen size={16} /> 메모와 자료 보기 <ChevronDown size={16} />
      </summary>
      {notes ? <pre className="pt-peek-notes">{notes}</pre> : <p className="muted small">적어 둔 메모가 없어요.</p>}
      {pt.topic.materials.length > 0 && (
        <ul className="pt-peek-mat">
          {pt.topic.materials.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      )}
    </details>
  );
}
