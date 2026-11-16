import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ClipboardList, Mic, RotateCcw, Square } from 'lucide-react';
import {
  addNumberChecks,
  applyLine,
  completedLine,
  drillDone,
  figureLines,
  fillNumberCheck,
  isUnknownAnswer,
  NUMBER_ANGLE_LABEL,
  openNumberChecks,
  type FigureLine,
  type NumberAngle,
  type NumberCheck,
  type NumberDrillWrap,
  type NumberTurn,
} from '@cc/core';
import { api } from '../lib/api.ts';
import { uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { useBusy } from '../lib/useBusy.ts';
import { AnswerRecorder, micErrorMessage } from '../lib/recorder.ts';
import { transcribeAnswer } from '../lib/voice.ts';
import { toast } from '../lib/celebrate.ts';
import { Coach } from '../components/Character.tsx';
import { InlineWaiting } from '../components/Waiting.tsx';
import { readChecks, writeChecks } from '../lib/numberChecks.ts';
import '../numbers.css';

type Pending = { question: string; angle: NumberAngle; need: string };

/**
 * 성과 숫자 털기: 이력서나 경험 카드 한 줄을 골라 면접관이 "시장 대비는요?", "본인이 한 건요?"를 2~3번 파고든다.
 * 답은 말이나 글로 하고, 끝나면 말한 숫자만으로 다시 쓴 줄을 보여 준다. 카드나 이력서에는 사용자가 고른 뒤에만 넣는다.
 * cardId가 있으면 그 카드의 줄만, goalId가 있으면 그 회사 면접관으로 묻는다
 */
export function NumberDrillPage({ cardId, goalId }: { cardId?: string; goalId?: string }) {
  const j = useJourney();
  const [settings] = useSettings();
  const goal = goalId ? j.goals.find((g) => g.id === goalId) : undefined;
  const all = useMemo(() => figureLines(j.profile, 30), [j.profile.experiences, j.profile.resumeText]);
  const lines = cardId ? all.filter((l) => l.source.kind === 'card' && l.source.cardId === cardId) : all.slice(0, 12);
  const [picked, setPicked] = useState<FigureLine | null>(() => (cardId ? (lines.find((l) => l.hasNumber) ?? null) : null));
  const [turns, setTurns] = useState<NumberTurn[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [wrap, setWrap] = useState<NumberDrillWrap | null>(null);
  const [placed, setPlaced] = useState<'' | 'saved' | 'skipped'>('');
  const [checks, setChecks] = useState<NumberCheck[]>(readChecks);
  const { busy, error, run, cancel } = useBusy();
  const back = goal ? { href: `#/goal/${goal.id}/practice`, label: goal.company } : cardId ? { href: '#/me/cards', label: '경험 카드' } : { href: '#/practice', label: '연습' };

  const argsFor = (line: FigureLine, t: NumberTurn[]) => ({ provider: settings.provider, line: line.text, context: line.context, company: goal?.company ?? '', role: goal?.role ?? j.profile.desiredRoles[0] ?? '', turns: t });

  const ask = (line: FigureLine, t: NumberTurn[]) =>
    run(async (signal) => {
      const next = await api.numberNext(argsFor(line, t), signal);
      if (signal.aborted) return;
      if (next.question) setPending({ question: next.question, angle: next.angle, need: next.need });
      else await finish(line, t, signal);
    });

  const finish = async (line: FigureLine, t: NumberTurn[], signal: AbortSignal) => {
    setPending(null);
    const w = await api.numberWrap(argsFor(line, t), signal);
    if (signal.aborted) return;
    setWrap(w);
    // 답하지 못한 숫자는 이 기기의 확인할 숫자 목록에 남긴다
    if (t.some((x) => x.unknown)) {
      const list = addNumberChecks(readChecks(), { line: line.text, turns: t, template: w.template, source: line.source, now: new Date().toISOString(), makeId: uid });
      writeChecks(list);
      setChecks(list);
    }
  };

  const start = (line: FigureLine) => {
    setPicked(line);
    setTurns([]);
    setWrap(null);
    setPlaced('');
    void ask(line, []);
  };
  // 카드에서 바로 왔으면 그 카드의 숫자 줄로 바로 시작한다
  const started = useRef(false);
  useEffect(() => {
    if (picked && !started.current && !turns.length && !pending) {
      started.current = true;
      void ask(picked, []);
    }
  }, []);

  const answer = (text: string, unknown: boolean) => {
    if (!picked || !pending) return;
    const t: NumberTurn[] = [...turns, { ...pending, answer: text.trim() || '지금은 몰라요', unknown: unknown || isUnknownAnswer(text) }];
    setTurns(t);
    setPending(null);
    if (drillDone(t)) void run((signal) => finish(picked, t, signal));
    else void ask(picked, t);
  };

  const place = (sentence: string) => {
    if (!picked) return;
    j.setProfile(applyLine(j.profile, picked.source, picked.text, sentence, new Date().toISOString()));
    setPlaced('saved');
    toast(picked.source.kind === 'resume' ? '이력서 줄을 바꿨어요' : '경험 카드에 넣었어요', `"${sentence}"`);
  };

  const reset = () => {
    cancel();
    setPicked(null);
    setTurns([]);
    setPending(null);
    setWrap(null);
    setPlaced('');
  };

  return (
    <div className="page narrow numbers">
      <a href={back.href} className="back small">
        <ArrowLeft size={16} /> {back.label}
      </a>
      {!picked ? (
        <>
          <div className="numbers-hero">
            <Coach pose="note" size={120} />
            <div>
              <h1>성과 숫자 털기</h1>
              <p className="lead">경력 면접은 "그 숫자 정말 직접 만든 거 맞아요?"를 확인하는 자리예요. 이력서 한 줄을 골라 주시면 면접관처럼 두세 번 파고들게요.</p>
            </div>
          </div>
          <p className="small muted numbers-note">회사 자료나 엑셀은 필요 없어요. 기억나는 만큼 대충 말해도 되고, 모르면 "몰라요"를 누르면 회사에서 확인할 숫자로 남겨 둘게요.</p>
          {lines.length === 0 ? (
            <div className="card numbers-empty">
              <p className="small">파고들 숫자가 있는 줄을 찾지 못했어요. 경험 카드 결과에 "매출 12% 성장"이나 "반품률 개선"처럼 해낸 일을 적어 주세요.</p>
              <div className="row">
                <a className="btn btn--sm btn--primary" href="#/me/cards">
                  경험 카드 채우기
                </a>
                <a className="btn btn--sm" href="#/me/profile/docs">
                  이력서 넣기
                </a>
              </div>
            </div>
          ) : (
            <ol className="numbers-lines">
              {lines.map((l) => (
                <li key={l.id}>
                  <button className="card card--link numbers-line" onClick={() => start(l)}>
                    <span className={`numbers-tag ${l.hasNumber ? 'on' : ''}`}>{l.hasNumber ? '숫자 있는 줄' : '숫자 없이 크게 말한 줄'}</span>
                    <strong>{l.text}</strong>
                    {l.context && <span className="small muted">{l.context}</span>}
                  </button>
                </li>
              ))}
            </ol>
          )}
          <CheckList checks={checks} setChecks={setChecks} onPlace={(c, sentence) => {
            if (!c.source) return;
            j.setProfile(applyLine(j.profile, c.source, c.line, sentence, new Date().toISOString()));
            toast(c.source.kind === 'resume' ? '이력서 줄을 바꿨어요' : '경험 카드에 넣었어요', `"${sentence}"`);
          }} />
        </>
      ) : (
        <>
          <div className="card numbers-target">
            <span className="numbers-tag on">파고드는 줄</span>
            <strong>{picked.text}</strong>
            {picked.context && <span className="small muted">{picked.context}</span>}
          </div>
          <div className="chat">
            {turns.map((t, i) => (
              <div key={i} className="numbers-turn">
                <div className="bubble-row coach">
                  <div className="bubble-line">
                    <Coach pose="think" size={44} />
                    <div className="bubble">
                      <span className="numbers-angle">{NUMBER_ANGLE_LABEL[t.angle]}</span>
                      {t.question}
                    </div>
                  </div>
                </div>
                <div className="bubble-row user">
                  <div className={`bubble ${t.unknown ? 'numbers-unknown' : ''}`}>{t.unknown ? `지금은 몰라요. 회사에서 확인할 숫자로 남길게요 (${t.need})` : t.answer}</div>
                </div>
              </div>
            ))}
            {pending && (
              <div className="bubble-row coach numbers-now">
                <div className="bubble-line">
                  <Coach pose="think" size={56} />
                  <div className="bubble">
                    <span className="numbers-angle">
                      {NUMBER_ANGLE_LABEL[pending.angle]} {turns.length + 1}번째
                    </span>
                    {pending.question}
                  </div>
                </div>
              </div>
            )}
            {busy && (
              <div className="bubble-row coach">
                <div className="bubble-line">
                  <Coach pose="think" size={44} />
                  <div className="bubble typing">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
                <button className="link-btn small" onClick={() => cancel('기다리지 않고 멈췄어요.')}>
                  그만두기
                </button>
              </div>
            )}
          </div>
          {error && (
            <div className="alert">
              {error}{' '}
              <button className="link-btn small" onClick={() => (drillDone(turns) ? run((s) => finish(picked, turns, s)) : ask(picked, turns))}>
                다시 하기
              </button>
            </div>
          )}
          {pending && !busy && <AnswerBox key={turns.length} onAnswer={answer} />}
          {wrap && !busy && <WrapResult wrap={wrap} turns={turns} line={picked} placed={placed} onPlace={place} onSkip={() => setPlaced('skipped')} />}
          {(wrap || error) && !busy && (
            <div className="row">
              <button className="btn btn--ghost btn--sm" onClick={reset}>
                <RotateCcw size={14} /> 다른 줄 파고들기
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** 말이나 글로 답하기. 말로 답하면 받아 적은 글을 고친 뒤 보낸다 */
function AnswerBox({ onAnswer }: { onAnswer: (text: string, unknown: boolean) => void }) {
  const [text, setText] = useState('');
  const [recording, setRecording] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [err, setErr] = useState('');
  const rec = useRef<AnswerRecorder | null>(null);
  useEffect(() => () => rec.current?.cancel(), []);

  const startRec = async () => {
    setErr('');
    const r = new AnswerRecorder((u) => setText((u.transcript + ' ' + u.interim).trim()), setErr);
    rec.current = r;
    try {
      await r.start();
      setRecording(true);
    } catch (e) {
      rec.current = null;
      setErr(`${micErrorMessage(e)} 글로 답해도 돼요.`);
    }
  };
  const stopRec = async () => {
    const r0 = rec.current;
    if (!r0) return;
    rec.current = null;
    setRecording(false);
    setHearing(true);
    try {
      const r = await r0.stop();
      const server = await transcribeAnswer(r.audio);
      const heard = (server?.text || r.transcript).trim();
      if (heard) setText(heard);
      else setErr('목소리가 잘 들리지 않았어요. 다시 말하거나 글로 적어 주세요.');
    } finally {
      setHearing(false);
    }
  };

  return (
    <div className="card numbers-answer">
      <textarea rows={3} value={text} placeholder="대충이라도 괜찮아요. 예: 작년 매출은 80억쯤이었어요" onChange={(e) => setText(e.target.value)} disabled={recording || hearing} />
      {err && <p className="small alert">{err}</p>}
      <div className="row">
        {recording ? (
          <button className="btn btn--sm numbers-rec" onClick={stopRec}>
            <Square size={14} /> 다 말했어요
          </button>
        ) : (
          <button className="btn btn--sm" onClick={startRec} disabled={hearing}>
            <Mic size={15} /> {hearing ? '받아 적는 중' : '말로 답하기'}
          </button>
        )}
        <button className="btn btn--primary btn--sm" disabled={!text.trim() || recording || hearing} onClick={() => onAnswer(text, false)}>
          답하기
        </button>
        <button className="btn btn--ghost btn--sm" disabled={recording || hearing} onClick={() => onAnswer(text, true)}>
          지금은 몰라요
        </button>
      </div>
    </div>
  );
}

function WrapResult({ wrap, turns, line, placed, onPlace, onSkip }: { wrap: NumberDrillWrap; turns: NumberTurn[]; line: FigureLine; placed: '' | 'saved' | 'skipped'; onPlace: (s: string) => void; onSkip: () => void }) {
  const unknown = turns.filter((t) => t.unknown);
  const where = line.source.kind === 'resume' ? '이력서 줄을 이걸로 바꿀까요?' : '경험 카드에 이 줄로 넣을까요?';
  return (
    <div className="card numbers-wrap">
      <div className="numbers-wrap-head">
        <Coach pose="cheer" size={72} />
        <strong>말씀하신 숫자로만 다시 써 봤어요</strong>
      </div>
      {wrap.sentence ? (
        <>
          <p className="numbers-sentence">{wrap.sentence}</p>
          <p className="small muted">원래 줄: {line.text}</p>
          {placed === 'saved' ? (
            <span className="small ok">
              <Check size={14} /> 넣었어요
            </span>
          ) : placed === 'skipped' ? (
            <span className="small muted">넣지 않았어요. 면접에서 말할 때만 써도 좋아요.</span>
          ) : (
            <>
              <p className="small">{where}</p>
              <div className="row">
                <button className="btn btn--primary btn--sm" onClick={() => onPlace(wrap.sentence)}>
                  {line.source.kind === 'resume' ? '이력서 줄 바꾸기' : '경험 카드에 넣기'}
                </button>
                <button className="btn btn--ghost btn--sm" onClick={onSkip}>
                  그대로 두기
                </button>
              </div>
            </>
          )}
        </>
      ) : (
        <p className="small">말씀하신 숫자만으로는 한 줄을 새로 쓰기 어려웠어요. 아래 숫자를 확인하면 더 단단한 줄이 돼요.</p>
      )}
      {unknown.length > 0 && (
        <div className="numbers-todo">
          <b className="small">
            <ClipboardList size={14} /> 회사에서 확인할 숫자로 남겼어요
          </b>
          <ul className="small">
            {unknown.map((t) => (
              <li key={t.need}>{t.need}</li>
            ))}
          </ul>
          <p className="small muted">이 기기에만 남겨요. 확인하면 연습 탭의 성과 숫자 털기에서 숫자만 채우면 돼요.</p>
        </div>
      )}
    </div>
  );
}

/** 회사에서 확인할 숫자: 확인한 숫자만 채우면 비워 둔 문장이 완성된다 */
function CheckList({ checks, setChecks, onPlace }: { checks: NumberCheck[]; setChecks: (l: NumberCheck[]) => void; onPlace: (c: NumberCheck, sentence: string) => void }) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [placedLines, setPlacedLines] = useState<Set<string>>(new Set());
  if (!checks.length) return null;
  const open = openNumberChecks(checks);
  const save = (c: NumberCheck) => {
    const list = fillNumberCheck(checks, c.id, draft[c.id] ?? '', new Date().toISOString());
    writeChecks(list);
    setChecks(list);
  };
  const remove = (id: string) => {
    const list = checks.filter((c) => c.id !== id);
    writeChecks(list);
    setChecks(list);
  };
  // 같은 줄끼리 묶는다
  const groups = [...new Map(checks.map((c) => [c.line, checks.filter((x) => x.line === c.line)])).entries()];
  return (
    <section className="numbers-checks">
      <h2>
        <ClipboardList size={18} /> 회사에서 확인할 숫자 {open.length > 0 && <span className="numbers-count">{open.length}</span>}
      </h2>
      <p className="small muted">회사 자료를 볼 수 있을 때 숫자만 확인해서 채워 주세요. 이 기기에만 있어요.</p>
      {groups.map(([line, items]) => {
        const done = completedLine(checks, line);
        const source = items.find((c) => c.source)?.source;
        const template = items.find((c) => c.template)?.template;
        return (
          <div key={line} className="card numbers-check">
            <span className="small muted">{line}</span>
            {items.map((c) => (
              <div key={c.id} className="numbers-check-row">
                <span className="small">
                  <b>{c.need}</b>
                </span>
                {c.value ? (
                  <span className="small ok">
                    {c.value}{' '}
                    <button className="link-btn small" onClick={() => { setDraft({ ...draft, [c.id]: c.value }); const list = fillNumberCheck(checks, c.id, '', new Date().toISOString()); writeChecks(list); setChecks(list); }}>
                      고치기
                    </button>
                  </span>
                ) : (
                  <span className="row">
                    <input className="numbers-input" value={draft[c.id] ?? ''} placeholder="확인한 숫자" onChange={(e) => setDraft({ ...draft, [c.id]: e.target.value })} />
                    <button className="btn btn--sm" disabled={!(draft[c.id] ?? '').trim()} onClick={() => save(c)}>
                      채우기
                    </button>
                    <button className="link-btn small" onClick={() => remove(c.id)}>
                      지우기
                    </button>
                  </span>
                )}
              </div>
            ))}
            {template && !done && <p className="small muted">채우면 완성될 줄: {template.replace(/\{([^{}]+)\}/g, (_, n: string) => `(${n})`)}</p>}
            {done && (
              <div className="numbers-done">
                <p className="numbers-sentence">{done}</p>
                {source && !placedLines.has(line) && (
                  <button
                    className="btn btn--primary btn--sm"
                    onClick={() => {
                      onPlace(items[0], done);
                      setPlacedLines(new Set([...placedLines, line]));
                    }}
                  >
                    {source.kind === 'resume' ? '이력서 줄 바꾸기' : '경험 카드에 넣기'}
                  </button>
                )}
                {placedLines.has(line) && <span className="small ok">넣었어요</span>}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
