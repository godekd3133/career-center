import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Mic, MessageSquareQuote, Repeat, Square } from 'lucide-react';
import { DEBRIEF_SLIP_LABEL, enoughTold, mergeTold, repeatedSlips, toldText, type Debrief, type DebriefTold, type Goal } from '@cc/core';
import { api } from '../lib/api.ts';
import { useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { useBusy } from '../lib/useBusy.ts';
import { AnswerRecorder, micErrorMessage } from '../lib/recorder.ts';
import { transcribeAnswer } from '../lib/voice.ts';
import { InlineWaiting } from './Waiting.tsx';
import { AiPrivacyNote } from './AiPrivacyNote.tsx';
import '../debriefTalk.css';
import { kv } from '../lib/kv.ts';

type Draft = { answers: Record<string, string>; free: string };
const draftKey = (goalId: string, debriefId: string) => `cc.draft.debriefTalk.${goalId}.${debriefId}`;
function readDraft(key: string): Draft {
  try {
    const v = JSON.parse(kv.getItem(key) ?? 'null') as Draft | null;
    return v && typeof v.free === 'string' ? v : { answers: {}, free: '' };
  } catch {
    return { answers: {}, free: '' };
  }
}
function writeDraft(key: string, d: Draft | null) {
  try {
    if (d) kv.setItem(key, JSON.stringify(d));
    else kv.removeItem(key);
  } catch {
    /* 이 기기에 못 남겨도 지금 화면에서는 이어서 쓸 수 있다 */
  }
}

/**
 * 면접 본 날 말로 털어놓는 복기. 적어 둔 질문이 있으면 질문마다 "뭐라고 답했어요?"를 짧게 묻고,
 * 없으면 기억나는 질문과 답을 한꺼번에 털어놓게 한다. 정리를 받으면 질문마다 면접관에게 어떻게 들렸을지와
 * 다음엔 이렇게를 보여 주고, 지난 면접들에서도 같은 데서 넘어졌는지 함께 보여 준다 (core debriefTalk.ts)
 */
export function DebriefTalk({ goal, base, onSave, onCancel }: { goal: Goal; base: Debrief; onSave: (d: Debrief) => void; onCancel: () => void }) {
  const [settings] = useSettings();
  const j = useJourney();
  const key = draftKey(goal.id, base.id);
  const [draft, setDraftState] = useState<Draft>(() => readDraft(key));
  const setDraft = (d: Draft) => {
    setDraftState(d);
    writeDraft(key, d);
  };
  const [told, setTold] = useState<DebriefTold | null>(null);
  const { busy, error, run, cancel } = useBusy();
  const questions = base.questions.map((q) => q.text);
  const text = toldText(
    questions.map((q) => ({ question: q, said: draft.answers[q] ?? '' })),
    draft.free,
  );

  const review = () =>
    run(async (signal) => {
      const r = await api.debriefReview(
        {
          provider: settings.provider,
          company: goal.company,
          role: goal.role,
          round: base.round,
          format: base.format ?? '',
          postingText: goal.postingText,
          traits: (goal.research?.talentTraits ?? []).map((t) => t.trait),
          told: text,
        },
        signal,
      );
      if (signal.aborted) return;
      setTold({ at: new Date().toISOString(), transcript: text, items: r.items, pattern: r.pattern });
    });

  const save = () => {
    if (!told) return;
    writeDraft(key, null);
    onSave(mergeTold(base, told));
  };

  if (told) {
    // 이번 복기를 넣고 세어야 이번 면접까지 포함한 되풀이가 보인다
    const others = j.goals.map((g) => (g.id === goal.id ? { ...g, debriefs: [{ ...base, told }, ...(g.debriefs ?? []).filter((d) => d.id !== base.id)] } : g));
    const repeats = repeatedSlips(others).filter((r) => told.items.some((i) => i.slip === r.slip));
    return (
      <div className="talk">
        <ToldView told={told} repeats={repeats} />
        <div className="row">
          <button className="btn btn--primary btn--sm" onClick={save}>
            복기 저장하기
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => setTold(null)}>
            더 말하기
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="talk">
      <h3>말로 털어놓기</h3>
      <p className="muted small talk-lead">
        기억나는 질문과 내가 한 답을 그냥 말해 주세요. 순서가 섞이거나 말이 엉켜도 괜찮아요. 면접관 자리에서 어떻게 들렸을지 질문마다 짚어 드릴게요.
      </p>
      {questions.length > 0 && (
        <ol className="talk-qs">
          {questions.map((q) => (
            <li key={q}>
              <strong>{q}</strong>
              <TellBox value={draft.answers[q] ?? ''} rows={2} placeholder="뭐라고 답했어요? 기억나는 만큼만" onChange={(v) => setDraft({ ...draft, answers: { ...draft.answers, [q]: v } })} />
            </li>
          ))}
        </ol>
      )}
      <TellBox
        label={questions.length ? '그 밖에 기억나는 질문과 답' : '기억나는 질문과 내가 한 답'}
        value={draft.free}
        rows={questions.length ? 3 : 6}
        placeholder={questions.length ? '안 적은 질문이 더 있었으면 말해 주세요' : '예: 처음에 자기소개 시켰고, 그다음에 왜 나오셨냐고 물어서 조직 개편이 있었다고 했어요. 그랬더니 희망퇴직이시죠? 하고 다시 물으셨어요.'}
        onChange={(v) => setDraft({ ...draft, free: v })}
      />
      <p className="small muted talk-hint">한 번에 2분 안쪽으로, 여러 번 이어서 말해도 돼요. 받아 적은 글은 고칠 수 있어요.</p>
      <AiPrivacyNote spoken />
      {busy ? (
        <InlineWaiting text="면접관 자리에서 다시 들어 보는 중이에요." onCancel={() => cancel('기다리지 않고 멈췄어요.')} />
      ) : (
        <div className="row">
          <button className="btn btn--primary btn--sm" disabled={!enoughTold(text)} onClick={() => void review()}>
            어떻게 들렸을지 보기 <ArrowRight size={14} />
          </button>
          <button className="btn btn--ghost btn--sm" onClick={onCancel}>
            글로 적을래요
          </button>
        </div>
      )}
      {error && !busy && <div className="alert">{error}</div>}
    </div>
  );
}

/** 말로 하거나 글로 적는 칸. 말하면 지금 적힌 글 뒤에 이어 붙인다 */
function TellBox({ label, value, rows, placeholder, onChange }: { label?: string; value: string; rows: number; placeholder: string; onChange: (v: string) => void }) {
  const [recording, setRecording] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [err, setErr] = useState('');
  const rec = useRef<AnswerRecorder | null>(null);
  const before = useRef('');
  useEffect(() => () => rec.current?.cancel(), []);
  const join = (a: string, b: string) => [a.trim(), b.trim()].filter(Boolean).join(' ');

  const start = async () => {
    setErr('');
    before.current = value;
    const r = new AnswerRecorder((u) => onChange(join(before.current, `${u.transcript} ${u.interim}`)), setErr);
    rec.current = r;
    try {
      await r.start();
      setRecording(true);
    } catch (e) {
      rec.current = null;
      setErr(`${micErrorMessage(e)} 글로 적어도 돼요.`);
    }
  };
  const stop = async () => {
    const r0 = rec.current;
    if (!r0) return;
    rec.current = null;
    setRecording(false);
    setHearing(true);
    try {
      const r = await r0.stop();
      const server = await transcribeAnswer(r.audio);
      const heard = (server?.text || r.transcript).trim();
      if (heard) onChange(join(before.current, heard));
      else setErr('목소리가 잘 들리지 않았어요. 다시 말하거나 글로 적어 주세요.');
    } finally {
      setHearing(false);
    }
  };

  const box = (
    <>
      <textarea rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} disabled={recording || hearing} />
      <div className="talk-mic">
        {recording ? (
          <button className="btn btn--sm talk-rec" onClick={() => void stop()}>
            <Square size={14} /> 다 말했어요
          </button>
        ) : (
          <button className="btn btn--sm" onClick={() => void start()} disabled={hearing}>
            <Mic size={15} /> {hearing ? '받아 적는 중' : value.trim() ? '이어서 말하기' : '말로 하기'}
          </button>
        )}
      </div>
      {err && <p className="small alert">{err}</p>}
    </>
  );
  return label ? (
    <label className="talk-box">
      <span className="small">{label}</span>
      {box}
    </label>
  ) : (
    <div className="talk-box">{box}</div>
  );
}

/** 정리 결과: 이번 면접 되풀이, 지난 면접들에서도 되풀이, 질문마다 내 말과 들렸을 모습과 다음엔 이렇게 */
export function ToldView({ told, repeats }: { told: DebriefTold; repeats: { label: string; times: number; companies: string[] }[] }) {
  return (
    <div className="told">
      {repeats.length > 0 && (
        <div className="told-repeat">
          <Repeat size={18} aria-hidden />
          <div>
            {repeats.slice(0, 2).map((r) => (
              <p key={r.label}>
                <strong>지난 면접 {r.times}번에서 모두: {r.label}</strong>
                <span className="small muted"> {r.companies.join(', ')}</span>
              </p>
            ))}
          </div>
        </div>
      )}
      {told.pattern && <p className="told-pattern">{told.pattern}</p>}
      <ol className="told-items">
        {told.items.map((it, i) => (
          <li key={i} className={`told-item ${it.slip === 'ok' ? 'ok' : ''}`}>
            <span className="told-q">{it.question}</span>
            {it.quote && (
              <span className="told-quote">
                <MessageSquareQuote size={14} aria-hidden /> "{it.quote}"
              </span>
            )}
            {it.slip !== 'ok' && <span className="told-slip">{DEBRIEF_SLIP_LABEL[it.slip]}</span>}
            {it.heard && <p className="told-heard">{it.heard}</p>}
            {it.next && (
              <div className="told-next">
                <span className="small">다음엔 이렇게</span>
                <p>{it.next}</p>
              </div>
            )}
            {it.followUp && <p className="small muted told-follow">이어서 물었을 법한 말: {it.followUp}</p>}
          </li>
        ))}
      </ol>
      <p className="small muted">기억으로 털어놓은 말이라 실제 답과 다를 수 있어요. 괄호는 내가 채울 자리예요.</p>
    </div>
  );
}
