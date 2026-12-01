/**
 * 면접 당일 아침 10분 (#/morning/<목표 id>).
 * 면접장 가는 길에 이어폰으로 한다: 이만큼 준비했다는 말 → 질문 셋에 소리 내 답하기(답마다 어젯밤 답과 견준 한 줄) → 30초 마무리.
 * 시작을 한 번 누르면 화면을 보지 않아도 끝까지 간다. 질문을 읽어 주고, 말이 멈추면 다음으로 넘어가고,
 * "다음 질문", "다시 질문해 줘", "잠깐 멈춰"를 알아듣는다. 소리를 낼 수 없는 곳이면 글로 답한다.
 * 답은 기록으로 저장하지 않는다 (평가하지 않는 가벼운 연습이라 보고서와 약점 지도에 섞지 않는다). 끝낸 날만 이 기기에 남긴다.
 */
import { ArrowLeft, Ear, Headphones, Keyboard, Pause, Play, SkipForward } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { findDriveCommand, morningClosing, morningLine, morningOpening, morningPrep, morningQuestions, type Goal, type MorningQuestion } from '@cc/core';
import { useJourney } from '../../lib/journey.ts';
import { go } from '../../lib/router.ts';
import { AnswerRecorder, handsFreeWaitMs, micErrorMessage, speak, speechRecognitionSupported, stopSpeaking, type RecorderUpdate } from '../../lib/recorder.ts';
import { transcribeAnswer } from '../../lib/voice.ts';
import { driveAudio, keepScreenOn, onAudioInterrupted } from '../../lib/drive.ts';
import { Character, DEFAULT_AVATAR } from '../../components/Character.tsx';
import { Missing } from '../../components/Missing.tsx';
import { markMorningDone } from '../../lib/morningDone.ts';
import { RecallChip } from '../../components/RecallChip.tsx';
import { StatTiles, type StatTile } from '../../components/StatTiles.tsx';
import { PeerEveLine } from '../../components/PeerEveLine.tsx';
import '../../morningTen.css';

type Phase = 'intro' | 'opening' | 'asking' | 'answering' | 'line' | 'closing' | 'paused' | 'done';
type Finish = 'done' | 'repeat' | 'pause';

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

export function MorningTenPage({ goalId }: { goalId: string }) {
  const j = useJourney();
  const goal = j.goals.find((g) => g.id === goalId);
  if (!goal) return <Missing title="목표를 찾지 못했어요" detail="지웠거나 다른 기기에서 만든 목표일 수 있어요." href="#/goals" label="목표 목록 보기" />;
  return <MorningTen goal={goal} />;
}

function MorningTen({ goal }: { goal: Goal }) {
  const j = useJourney();
  // 시작할 때 한 번만 고른다 (하는 도중에 기록이 바뀌어도 질문이 바뀌지 않게)
  const [questions] = useState<MorningQuestion[]>(() => morningQuestions(goal, j.sessions));
  const prep = useMemo(() => morningPrep(goal, j.sessions, j.quests), []);
  const closing = useMemo(() => morningClosing(goal, j.cards, j.sessions, j.weakness), []);

  const [phase, setPhase] = useState<Phase>('intro');
  const [quiet, setQuiet] = useState(false);
  const [index, setIndex] = useState(0);
  const [lines, setLines] = useState<string[]>([]);
  const [live, setLive] = useState<RecorderUpdate | null>(null);
  const [typed, setTyped] = useState('');
  const [notice, setNotice] = useState('');

  const quietRef = useRef(false);
  const gen = useRef(0);
  const recRef = useRef<AnswerRecorder | null>(null);
  const finishRef = useRef<((f: Finish) => void) | null>(null);
  const limitRef = useRef(90);
  const indexRef = useRef(0);
  const srOk = useMemo(() => speechRecognitionSupported(), []);

  const stale = (g: number) => g !== gen.current;
  const say = async (text: string) => {
    if (!quietRef.current) await speak(text, 'warm');
  };

  const stopAll = () => {
    gen.current += 1;
    finishRef.current = null;
    recRef.current?.cancel();
    recRef.current = null;
    stopSpeaking();
  };

  useEffect(() => {
    // 전화나 블루투스 끊김으로 오디오가 끊기면 그 자리에서 멈춘다
    const off = onAudioInterrupted(() => pause());
    // 화면을 끄면 브라우저가 마이크를 끊어서, 그 질문에서 멈춰 두고 돌아오면 이어 한다
    const onHide = () => document.visibilityState === 'hidden' && pause();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      off();
      document.removeEventListener('visibilitychange', onHide);
      stopAll();
      void keepScreenOn(false);
      void driveAudio(false);
    };
  }, []);

  const phaseRef = useRef<Phase>('intro');
  phaseRef.current = phase;
  function pause() {
    const p = phaseRef.current;
    if (p === 'intro' || p === 'done' || p === 'paused') return;
    stopAll();
    setLive(null);
    setPhase('paused');
  }

  const onUpdate = (u: RecorderUpdate) => {
    setLive(u);
    const finish = finishRef.current;
    if (!finish) return;
    const heard = `${u.transcript} ${u.interim}`.trim();
    const hit = findDriveCommand(heard);
    // 명령을 말하고 잠깐 조용해지면 처리한다 (말하는 중간에 끊지 않게)
    if (hit.command && hit.command !== 'resume' && u.silentMs > (hit.onlyCommand ? 1000 : 700)) return finish(hit.command === 'next' ? 'done' : hit.command);
    // 받아쓰기가 없는 기기에서는 소리가 난 뒤 조용해지면 끝난 것으로 본다
    const spoke = srOk ? !!u.transcript.trim() : u.elapsedMs - u.silentMs > 1500;
    if (spoke && u.silentMs > handsFreeWaitMs(u.vad)) return finish('done');
    // 너무 길어지면 정리해 준다
    if (u.elapsedMs > (limitRef.current + 45) * 1000) finish('done');
  };

  const ask = async (i: number, g: number) => {
    const q = questions[i];
    indexRef.current = i;
    limitRef.current = q.timeLimitSec;
    setIndex(i);
    setLive(null);
    setTyped('');
    setPhase('asking');
    await say(`${i === 0 ? '첫' : i === 1 ? '두' : '세'} 번째 질문이에요. ${q.text}`);
    if (stale(g)) return;
    if (quietRef.current) return setPhase('answering');
    await record(i, g);
  };

  const record = async (i: number, g: number) => {
    const rec = new AnswerRecorder(onUpdate, (msg) => setNotice(msg));
    try {
      await rec.start();
    } catch (err) {
      // 마이크를 못 켜면 글로 답하기로 바꾼다
      setNotice(`${micErrorMessage(err)} 이번에는 글로 답해 주세요.`);
      quietRef.current = true;
      setQuiet(true);
      if (!stale(g)) setPhase('answering');
      return;
    }
    if (stale(g)) return rec.cancel();
    recRef.current = rec;
    setPhase('answering');
    const how = await new Promise<Finish>((resolve) => (finishRef.current = resolve));
    finishRef.current = null;
    if (stale(g)) return rec.cancel();
    if (how === 'repeat') {
      rec.cancel();
      recRef.current = null;
      return ask(i, g);
    }
    if (how === 'pause') return pause();
    const r = await rec.stop();
    recRef.current = null;
    if (stale(g)) return;
    let text = r.rawTranscript || r.transcript;
    const cmd = findDriveCommand(text);
    if (cmd.command) text = cmd.answer;
    if (!text.trim() && r.audio) text = (await transcribeAnswer(r.audio))?.text ?? '';
    if (stale(g)) return;
    const durationSec = r.speechStartMs >= 0 ? (r.speechEndMs - r.speechStartMs) / 1000 : r.durationMs / 1000;
    await afterAnswer(i, morningLine({ text, typed: false, durationSec }, questions[i].last), g);
  };

  const afterAnswer = async (i: number, line: string, g: number) => {
    setLines((ls) => {
      const next = [...ls];
      next[i] = line;
      return next;
    });
    setLive(null);
    setPhase('line');
    // 글로 할 때는 한 줄을 읽고 직접 넘긴다
    if (quietRef.current) return;
    await say(line);
    if (stale(g)) return;
    await wait(700);
    if (stale(g)) return;
    await next(i, g);
  };

  const next = async (i: number, g: number) => {
    if (i + 1 < questions.length) return ask(i + 1, g);
    setPhase('closing');
    if (quietRef.current) return;
    await say(closing.speech);
    if (stale(g)) return;
    finish();
  };

  const finish = () => {
    markMorningDone(goal.id);
    setPhase('done');
    void keepScreenOn(false);
    void driveAudio(false);
  };

  const start = async (silent: boolean) => {
    quietRef.current = silent;
    setQuiet(silent);
    setNotice('');
    const g = ++gen.current;
    if (!silent) {
      void keepScreenOn(true);
      void driveAudio(true);
    }
    setPhase('opening');
    await say(morningOpening(goal, prep));
    if (stale(g)) return;
    if (silent) return; // 글로 할 때는 준비한 것을 읽고 직접 시작한다
    await ask(0, g);
  };

  const resume = () => {
    const g = ++gen.current;
    if (!quietRef.current) void keepScreenOn(true);
    void ask(indexRef.current, g);
  };

  const submitTyped = () => void afterAnswer(index, morningLine({ text: typed, typed: true, durationSec: 0 }, questions[index].last), gen.current);

  const q = questions[index];
  const listening = phase === 'answering' && !quiet;
  const speaking = phase === 'opening' || phase === 'asking' || (phase === 'line' && !quiet) || (phase === 'closing' && !quiet);

  return (
    <div className="room morning">
      <div className="room-top">
        <a href={`#/goal/${goal.id}`} className="back small" onClick={() => stopAll()}>
          <ArrowLeft size={16} /> {goal.company}
        </a>
        <span className="room-title" />
        {phase !== 'intro' && phase !== 'done' && (
          <span className="mt-count" aria-live="polite">
            {Math.min(index + 1, questions.length)}/{questions.length}
          </span>
        )}
      </div>

      <div className="room-center mt-center">
        <div className={`mt-stage ${listening ? 'listening' : ''} ${speaking ? 'speaking' : ''}`}>
          <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={phase === 'intro' || phase === 'done' ? 220 : 180} happy={phase === 'done'} equip={j.equip} />
        </div>

        {phase === 'intro' && <Intro goal={goal} prep={prep} questions={questions} onStart={start} />}

        {phase === 'opening' && (
          <section className="mt-card" aria-live="polite">
            <span className="mt-eyebrow">이만큼 준비했어요</span>
            {prep.length ? (
              <ul className="mt-prep">
                {prep.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            ) : (
              <p>질문 세 개만 소리 내 답해 보고 가요.</p>
            )}
            {quiet && (
              <button className="btn btn--primary btn--lg mt-wide" onClick={() => void ask(0, gen.current)}>
                첫 질문 보기
              </button>
            )}
          </section>
        )}

        {(phase === 'asking' || phase === 'answering') && q && (
          <section className="mt-card" aria-live="polite">
            {q.note && <span className="mt-eyebrow">{q.note}</span>}
            <h1 className="mt-q">{q.text}</h1>
            {q.hint && <p className="muted small">떠올릴 것: {q.hint}</p>}
            {phase === 'answering' && !quiet && (
              <>
                <p className="mt-status">
                  <Ear size={18} aria-hidden /> 듣고 있어요. 말을 멈추면 다음으로 넘어가요
                </p>
                {live?.interim || live?.transcript ? <p className="mt-heard small muted">{`${live.transcript} ${live.interim}`.trim().slice(-80)}</p> : null}
                <div className="mt-actions">
                  <button className="btn btn--primary" onClick={() => finishRef.current?.('done')}>
                    다 말했어요
                  </button>
                  <button className="btn btn--ghost btn--sm" onClick={() => pause()}>
                    <Pause size={15} /> 잠깐 멈추기
                  </button>
                </div>
              </>
            )}
            {phase === 'answering' && quiet && (
              <>
                <textarea className="mt-typed" rows={4} value={typed} placeholder="떠오르는 말을 짧게 적어도 돼요" onChange={(e) => setTyped(e.target.value)} aria-label="내 답" />
                <div className="mt-actions">
                  <button className="btn btn--primary" onClick={submitTyped}>
                    답 적기 끝
                  </button>
                  <button className="btn btn--ghost btn--sm" onClick={() => void afterAnswer(index, morningLine({ text: '', typed: true, durationSec: 0 }, q.last), gen.current)}>
                    <SkipForward size={15} /> 넘어가기
                  </button>
                </div>
              </>
            )}
          </section>
        )}

        {phase === 'line' && (
          <section className="mt-card mt-line" aria-live="polite">
            <p className="mt-line-text">{lines[index]}</p>
            {quiet && (
              <button className="btn btn--primary btn--lg mt-wide" onClick={() => void next(index, gen.current)}>
                {index + 1 < questions.length ? '다음 질문' : '마무리 보기'}
              </button>
            )}
          </section>
        )}

        {(phase === 'closing' || phase === 'done') && (
          <section className="mt-card" aria-live="polite">
            <span className="mt-eyebrow">{phase === 'done' ? '오늘 아침 10분 끝' : '마지막으로 기억할 두 가지'}</span>
            <p className="mt-strength">{closing.strength}</p>
            <div className="mt-reverse">
              <strong>궁금한 점을 물으면</strong>
              <span>{closing.reverse}</span>
            </div>
            {phase === 'closing' && quiet && (
              <button className="btn btn--primary btn--lg mt-wide" onClick={finish}>
                끝내기
              </button>
            )}
            {phase === 'done' && (
              <>
                {lines.some(Boolean) && (
                  <ul className="mt-lines">
                    {questions.map((x, i) =>
                      lines[i] ? (
                        <li key={x.id}>
                          <span className="small muted">{x.text}</span>
                          <span>{lines[i]}</span>
                        </li>
                      ) : null,
                    )}
                  </ul>
                )}
                <p className="muted small">면접 보고 오면 받은 질문만 적어 두세요. 다음 면접 때 내 기출이 돼요.</p>
                <button className="btn btn--primary btn--lg mt-wide" onClick={() => go(`goal/${goal.id}/interview`)}>
                  잘 다녀올게요
                </button>
              </>
            )}
          </section>
        )}

        {phase === 'paused' && (
          <section className="mt-card">
            <span className="mt-eyebrow">잠깐 멈췄어요</span>
            <p>{q ? `${index + 1}번째 질문부터 다시 들려 드릴게요.` : '이어서 할 수 있어요.'}</p>
            <button className="btn btn--primary btn--lg mt-wide" onClick={resume}>
              <Play size={18} /> 이어서 하기
            </button>
          </section>
        )}

        {notice && (
          <p className="small mt-notice" role="status">
            {notice}
          </p>
        )}
      </div>
    </div>
  );
}

/** "이만큼 준비했어요" 줄 가운데 숫자로 셀 수 있는 것은 숫자 칸으로, 나머지는 그대로 줄로 */
const PREP_NUMS: [RegExp, string][] = [
  [/과제 (\d+)개를 끝냈어요/, '끝낸 과제'],
  [/질문에 (\d+)번 답해 봤어요/, '답해 본 질문'],
  [/받은 질문 (\d+)개를 적어 뒀어요/, '적어 둔 질문'],
];
function prepTiles(prep: string[]): { tiles: StatTile[]; rest: string[] } {
  const tiles: StatTile[] = [];
  const rest: string[] = [];
  for (const line of prep) {
    const hit = PREP_NUMS.map(([re, label]) => ({ m: line.match(re), label })).find((x) => x.m);
    if (hit?.m) tiles.push({ value: Number(hit.m[1]), label: hit.label });
    else rest.push(line);
  }
  // 칸이 하나뿐이면 숫자 칸 없이 줄로 보여 준다
  return tiles.length >= 2 ? { tiles, rest } : { tiles: [], rest: prep };
}

function Intro({ goal, prep, questions, onStart }: { goal: Goal; prep: string[]; questions: MorningQuestion[]; onStart: (silent: boolean) => void }) {
  const { tiles, rest } = prepTiles(prep);
  return (
    <>
      <h1 className="mt-title">{goal.company} 면접 가는 길 10분</h1>
      <p className="muted">이어폰만 끼면 화면은 안 봐도 돼요. 질문 세 개에 소리 내 답하면 끝나요.</p>
      <PeerEveLine goal={goal} className="mt-wide" when="today" />
      {prep.length > 0 && (
        <section className="mt-card">
          <span className="mt-eyebrow">이만큼 준비했어요</span>
          <StatTiles items={tiles} />
          {rest.length > 0 && (
            <ul className="mt-prep">
              {rest.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </section>
      )}
      <RecallChip screen="morning" className="recall--morning" ctx={{ screen: 'morning', goalId: goal.id, lasts: questions.map((q) => q.last) }} />
      <section className="mt-card">
        <span className="mt-eyebrow">오늘 답할 질문</span>
        <ol className="mt-qlist">
          {questions.map((q) => (
            <li key={q.id}>
              <span>{q.text}</span>
              {q.note && <span className="muted small">{q.note}</span>}
            </li>
          ))}
        </ol>
      </section>
      <button className="btn btn--primary btn--lg mt-wide" onClick={() => onStart(false)}>
        <Headphones size={18} /> 이어폰 끼고 시작하기
      </button>
      <button className="link-btn small" onClick={() => onStart(true)}>
        <Keyboard size={15} /> 소리 내기 어려운 곳이면 글로 하기
      </button>
      <p className="muted small mt-tip">
        말로 "다음 질문", "다시 질문해 줘", "잠깐 멈춰"라고 하면 그대로 해요. 점수는 매기지 않으니 가볍게 해요.
      </p>
    </>
  );
}
