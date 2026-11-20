import { useEffect, useRef, useState } from 'react';
import { Keyboard, Mic, SkipForward, Square, Timer, X } from 'lucide-react';
import { DEBATE_CUT_IN_SEC, DEBATE_TOTAL_SEC, DEBATE_WRAP_SEC, debateHabitOf, updateWeaknessMap, type AnswerRecord, type DebateFeedback, type DebateSetup, type Goal } from '@cc/core';
import { api } from '../lib/api.ts';
import { readWeakness, useGoals, useSettings, writeWeakness, useAvatar } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { AnswerRecorder, micErrorMessage, type RecorderUpdate } from '../lib/recorder.ts';
import { speak, stopSpeaking } from '../lib/voice.ts';
import { measureAnswer } from '../lib/measure.ts';
import { avatarSrc, Coach, DEFAULT_AVATAR } from '../components/Character.tsx';
import { TypedAnswer, typedRecord } from '../components/TypedAnswer.tsx';
import { Waiting } from '../components/Waiting.tsx';
import { useBusy } from '../lib/useBusy.ts';

/**
 * 토론 면접: 사회자(코치 햄스터)와 AI 참가자 셋, 그리고 나.
 * 순서: 사회자 → A → 나 → B → 나 → C → 나(정리 발언) → 평가
 * 참가자는 말을 자르는 사람(A), 거의 말 안 하는 사람(B), 결론 없이 긴 사람(C).
 * 토론 시간이 정해져 있고, 시간이 얼마 안 남거나 마지막 차례가 오면 사회자가 결론을 재촉한다.
 * 내 말이 길어지면 끼어드는 참가자가 한 번 말을 자른다.
 */

interface Line {
  speaker: string;
  text: string;
  /** 말하는 도중에 잘린 내 발언 */
  cut?: boolean;
}

const ORDER = ['지원자 A', '나', '지원자 B', '나', '지원자 C', '나'] as const;
const LOOKS = ['b', 'd', 'f', 'c', 'e', 'a'];
const MY_TURN_SEC = 60;

export function DebatePage({ goalId }: { goalId: string }) {
  const [goals, setGoals] = useGoals();
  const goal = goals.find((g) => g.id === goalId);
  if (!goal?.research) return <div className="page"><p>회사부터 알아보면 토론 면접을 할 수 있어요.</p><a href="#/goals">목표로 가기</a></div>;
  return <DebateRoom goal={goal} onSave={(patch) => setGoals((list) => list.map((g) => (g.id === goal.id ? { ...g, ...patch } : g)))} />;
}

function DebateRoom({ goal, onSave }: { goal: Goal; onSave: (patch: Partial<Goal>) => void }) {
  const [settings] = useSettings();
  const [avatar] = useAvatar();
  const myLook = (avatar ?? DEFAULT_AVATAR).look;
  const others = LOOKS.filter((l) => l !== myLook);
  const [setup, setSetup] = useState<DebateSetup | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [step, setStep] = useState(-1); // -1: 준비, 0..ORDER.length-1: 진행, ORDER.length: 평가
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [typing, setTyping] = useState(false);
  const [live, setLive] = useState<RecorderUpdate | null>(null);
  const [feedback, setFeedback] = useState<DebateFeedback | null>(null);
  const [error, setError] = useState('');
  const rec = useRef<AnswerRecorder | null>(null);
  const linesRef = useRef<Line[]>([]);
  const myAnswers = useRef<AnswerRecord[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const prep = useBusy();
  const turn = useBusy();
  const review = useBusy();
  const started = useRef(false);
  // 토론 시계: 시작한 때, 사회자가 결론을 재촉했는지, 말 자르기를 했는지
  const startedAt = useRef(0);
  const [now, setNow] = useState(() => Date.now());
  const wrapAsked = useRef(false);
  const cutDone = useRef(false);

  useEffect(() => () => {
    rec.current?.cancel();
    stopSpeaking();
  }, []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [lines, step]);

  const add = (l: Line) => {
    linesRef.current = [...linesRef.current, l];
    setLines(linesRef.current);
  };

  // 준비: 주제와 참가자 만들기
  const prepare = () =>
    prep.run(async (signal) => {
      setSetup(await api.debateSetup({ provider: settings.provider, company: goal.company, role: goal.role, insight: goal.research! }, signal));
    });
  useEffect(() => {
    // StrictMode에서 두 번 부르지 않게
    if (started.current) return;
    started.current = true;
    void prepare();
  }, []);

  const voiceOf = (name: string) => (name === '지원자 A' ? 1 : name === '지원자 B' ? 2 : 3);

  const leftSec = () => (startedAt.current ? DEBATE_TOTAL_SEC - Math.floor((Date.now() - startedAt.current) / 1000) : DEBATE_TOTAL_SEC);

  /** AI 참가자 한 마디. cutIn이면 내 말을 자르며 끼어드는 발언 */
  const say = async (speaker: string, round: number, s: DebateSetup, cutIn = false) => {
    setSpeaking(speaker);
    // 실패하면 그 참가자는 건너뛰고 이어 간다
    await turn.run(async (signal) => {
      const { utterance } = await api.debateTurn({ provider: settings.provider, setup: s, history: linesRef.current, speaker, round, cutIn, wrapUp: wrapAsked.current }, signal);
      add({ speaker, text: utterance });
      await speak(utterance, 'warm', voiceOf(speaker));
    });
    setSpeaking(null);
  };

  const runAi = async (k: number, s: DebateSetup) => {
    // 토론 시간이 다 됐으면 남은 참가자는 건너뛰고 내 정리 발언으로
    if (leftSec() <= 0) {
      setStep(ORDER.length - 1);
      return;
    }
    await say(ORDER[k], Math.floor(k / 2), s);
    setStep(k + 1);
  };

  /** 사회자: 시간이 얼마 안 남았으니 결론을 내 달라고 재촉한다 (토론 한 번에 한 번) */
  const askWrap = async () => {
    wrapAsked.current = true;
    const left = Math.max(0, leftSec());
    const text = left > 0 ? `시간이 ${Math.max(1, Math.round(left / 60))}분쯤 남았어요. 이제 결론 내 주세요.` : '시간이 다 됐어요. 이제 결론 내 주세요.';
    setSpeaking('사회자');
    add({ speaker: '사회자', text });
    await speak(text, 'warm', 0);
    setSpeaking(null);
  };

  const begin = async () => {
    if (!setup) return;
    setSpeaking('사회자');
    const intro = `오늘의 토론 주제는 "${setup.topic}" 입니다. ${setup.background} 지원자 A부터 시작해 주세요.`;
    add({ speaker: '사회자', text: intro });
    await speak(intro, 'warm', 0);
    setSpeaking(null);
    startedAt.current = Date.now();
    setNow(Date.now());
    setStep(0);
    void runAi(0, setup);
  };

  // 내 차례가 아니면 AI가 이어서 말한다. 내 마지막 차례이거나 시간이 얼마 안 남았으면 사회자가 먼저 재촉한다
  useEffect(() => {
    if (!setup || step <= 0 || step >= ORDER.length) return;
    if (ORDER[step] !== '나') void runAi(step, setup);
    else if (!wrapAsked.current && (step === ORDER.length - 1 || leftSec() <= DEBATE_WRAP_SEC)) void askWrap();
  }, [step]);

  // 토론 시계는 1초마다
  useEffect(() => {
    if (step < 0 || step >= ORDER.length) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [step]);

  // 내 차례 시간이 다 되면 자동으로 끝낸다. 마지막 정리 발언이 아닌데 말이 길어지면 끼어드는 참가자가 한 번 자른다
  useEffect(() => {
    if (!recording || !live) return;
    if (live.elapsedMs > MY_TURN_SEC * 1000 + 5000) void stopMine();
    else if (!cutDone.current && step < ORDER.length - 1 && live.elapsedMs > DEBATE_CUT_IN_SEC * 1000) void stopMine(true);
  }, [live?.elapsedMs]);

  const startMine = async () => {
    setError('');
    stopSpeaking();
    const r = new AnswerRecorder(setLive, setError);
    rec.current = r;
    try {
      await r.start();
      setRecording(true);
      setSpeaking('나');
    } catch (e) {
      rec.current = null;
      // 마이크가 없어도 토론을 이어 갈 수 있게 글로 답하기를 연다
      setError(`${micErrorMessage(e)} 이번 차례는 글로 답해도 돼요.`);
      setTyping(true);
    }
  };

  const debateQuestion = (k: number) => ({ id: `debate-${k}`, text: setup!.topic, category: 'situation' as const, intent: '토론', traitsProbed: [], timeLimitSec: MY_TURN_SEC, fromPastQuestion: false, basis: null, askedBy: null });

  /** 내 발언을 남기고 다음 차례로 넘긴다. cut이면 끼어드는 참가자가 먼저 한 마디 한다 */
  const afterMine = async (record: AnswerRecord, cut = false) => {
    myAnswers.current.push(record);
    add({ speaker: '나', text: record.transcript, cut });
    setSpeaking(null);
    setLive(null);
    if (cut && setup) {
      cutDone.current = true;
      const who = setup.participants.find((_, i) => debateHabitOf(i) === 'interrupter')?.name ?? '지원자 A';
      await say(who, Math.floor(step / 2), setup, true);
    }
    const next = step + 1;
    if (next >= ORDER.length) await finish();
    else setStep(next);
  };

  const submitTyped = (text: string, writingMs: number) => {
    setError('');
    setTyping(false);
    void afterMine(typedRecord(debateQuestion(step), text, writingMs));
  };

  const stopMine = async (cut = false) => {
    const r0 = rec.current;
    if (!r0) return;
    rec.current = null;
    setRecording(false);
    const r = await r0.stop();
    const { transcript, metrics } = await measureAnswer(r, MY_TURN_SEC);
    const text = transcript || '(말이 잘 들리지 않았어요)';
    await afterMine({ questionId: `debate-${step}`, question: debateQuestion(step), transcript: text, rawTranscript: text, segments: [], pauses: r.pauses, durationMs: r.durationMs, metrics }, cut);
  };

  const evaluate = () =>
    review.run(async (signal) => {
      const fb = await api.debateEvaluate({ provider: settings.provider, company: goal.company, role: goal.role, setup: setup!, history: linesRef.current }, signal);
      setFeedback(fb);
      onSave({ debates: [{ id: crypto.randomUUID(), date: new Date().toISOString(), topic: setup!.topic, score: fb.score }, ...(goal.debates ?? [])].slice(0, 20) });
    });

  const finish = async () => {
    setStep(ORDER.length);
    writeWeakness(updateWeaknessMap(readWeakness(), myAnswers.current));
    await evaluate();
  };

  const people = setup
    ? [
        { name: '사회자', img: null as string | null, stance: '진행' },
        ...setup.participants.map((p, i) => ({ name: p.name, img: avatarSrc(others[i] ?? 'b', 1), stance: p.stance })),
        { name: '나', img: avatarSrc(myLook, 1), stance: '' },
      ]
    : [];
  const myTurn = step >= 0 && step < ORDER.length && ORDER[step] === '나' && !speaking;
  const running = step >= 0 && step < ORDER.length && startedAt.current > 0;
  const left = running ? Math.max(0, DEBATE_TOTAL_SEC - Math.floor((now - startedAt.current) / 1000)) : DEBATE_TOTAL_SEC;
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const isLast = step === ORDER.length - 1;

  return (
    <div className="room debate">
      <div className="room-top">
        <button className="btn btn--ghost btn--sm" onClick={() => go(`goal/${goal.id}`)}>
          <X size={16} /> 나가기
        </button>
        <div className="room-title">{goal.company} 토론 면접</div>
      </div>

      {!setup ? (
        <div className="room-center">
          {!prep.error ? (
            <Waiting text="토론 주제와 함께할 참가자를 준비하고 있어요. 1분쯤 걸려요." size={90} onCancel={() => prep.cancel('토론 준비를 멈췄어요.')} />
          ) : (
            <div className="stack center">
              <div className="alert">{prep.error}</div>
              <button className="btn btn--primary btn--sm" onClick={prepare}>
                다시 하기
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="debate-topic">
            <span className="eyebrow">토론 주제</span>
            <strong>{setup.topic}</strong>
            {running && (
              <span className={`debate-clock ${left <= DEBATE_WRAP_SEC ? 'is-low' : ''}`} aria-live="off">
                <Timer size={14} aria-hidden /> 남은 시간 {clock}
              </span>
            )}
          </div>
          <div className="seats">
            {people.map((p) => (
              <div key={p.name} className={`seat ${speaking === p.name ? 'talking' : ''} ${p.name === '나' ? 'me' : ''}`}>
                <div className="seat-img">{p.img ? <img src={p.img} alt="" /> : <Coach pose="note" size={64} />}</div>
                <span className="seat-name">{p.name}</span>
              </div>
            ))}
          </div>

          <div className="debate-log">
            {step === -1 && lines.length === 0 && (
              <div className="debate-intro">
                <p>{setup.background}</p>
                <ul className="small">
                  {setup.participants.map((p) => (
                    <li key={p.name}>
                      <strong>{p.name}</strong>: {p.stance}
                    </li>
                  ))}
                </ul>
                <p className="muted small">내 차례가 세 번 와요. 마지막은 토론을 정리하는 발언이에요. 한 번에 {MY_TURN_SEC}초까지 말할 수 있어요.</p>
                <p className="muted small">
                  토론은 {DEBATE_TOTAL_SEC / 60}분이에요. 실제처럼 말을 자르는 사람, 거의 말이 없는 사람, 결론 없이 길게 말하는 사람이 함께해요. 내 말이 {DEBATE_CUT_IN_SEC}초를 넘으면 끼어들 수 있고, 시간이 얼마 안 남으면 사회자가 결론을 재촉해요.
                </p>
                <button className="btn btn--primary" onClick={begin}>
                  토론 시작하기
                </button>
              </div>
            )}
            {lines.map((l, i) => (
              <div key={i} className={`dline ${l.speaker === '나' ? 'mine' : ''}`}>
                <span className="dname">
                  {l.speaker}
                  {l.cut && <span className="dcut"> 말이 잘렸어요</span>}
                </span>
                <div className="bubble">{l.text}</div>
              </div>
            ))}
            {speaking && speaking !== '나' && !lines.some((l, i) => i === lines.length - 1 && l.speaker === speaking) && (
              <div className="dline">
                <span className="dname">{speaking}</span>
                <div className="bubble typing">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            )}
            {recording && (
              <div className="dline mine">
                <span className="dname">나</span>
                <div className="bubble">
                  {live?.transcript} <span className="interim">{live?.interim}</span>
                  {!live?.transcript && !live?.interim && '듣고 있어요…'}
                </div>
              </div>
            )}
            {feedback && <DebateResult fb={feedback} />}
            {step === ORDER.length && !feedback && review.busy && (
              <Waiting text="토론을 돌아보고 있어요. 1분쯤 걸려요." size={70} onCancel={() => review.cancel('토론 돌아보기를 멈췄어요.')} />
            )}
            {step === ORDER.length && !feedback && !review.busy && review.error && (
              <div className="stack center">
                <div className="alert">{review.error}</div>
                <button className="btn btn--primary btn--sm" onClick={evaluate}>
                  다시 하기
                </button>
              </div>
            )}
            {(error || turn.error) && <div className="alert">{error || turn.error}</div>}
            <div ref={endRef} />
          </div>

          {myTurn && typing && (
            <div className="debate-typed">
              <TypedAnswer
                compact
                onSubmit={submitTyped}
                onVoice={() => {
                  setTyping(false);
                  void startMine();
                }}
                placeholder={isLast ? '지금까지 나온 의견을 묶어 팀의 결론을 정리해 주세요.' : '앞사람 말을 받아서 내 의견과 이유를 써 주세요.'}
              />
            </div>
          )}

          <div className="room-bottom">
            {speaking && speaking !== '나' && lines[lines.length - 1]?.speaker === speaking && (
              <button className="btn btn--ghost btn--sm" onClick={stopSpeaking}>
                <SkipForward size={16} /> 건너뛰기
              </button>
            )}
            {myTurn && !recording && !typing && (
              <>
                <span className="small">{isLast ? '이제 토론을 정리해 주세요.' : '내 차례예요. 앞사람 말을 받아서 이어 가 보세요.'}</span>
                <button className="btn btn--ghost btn--sm" onClick={() => setTyping(true)}>
                  <Keyboard size={16} /> 글로 답하기
                </button>
                <button className="mic mic--sm" onClick={startMine} aria-label="말하기 시작">
                  <Mic size={30} />
                </button>
              </>
            )}
            {recording && (
              <>
                <span className="small">
                  {Math.floor((live?.elapsedMs ?? 0) / 1000)}초 / {MY_TURN_SEC}초
                </span>
                <button className="mic mic--on mic--sm" onClick={() => void stopMine()} aria-label="말하기 끝내기">
                  <Square size={24} fill="currentColor" />
                </button>
              </>
            )}
            {feedback && (
              <button className="btn btn--primary" onClick={() => go(`goal/${goal.id}`)}>
                목표로 돌아가기
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

const LEVEL = { strong: '잘했어요', partial: '조금 아쉬워요', missing: '안 보였어요' } as const;

function DebateResult({ fb }: { fb: DebateFeedback }) {
  return (
    <div className="card debate-result">
      <div className="row spread">
        <h2>토론을 돌아봤어요</h2>
        <span className="big-num">{fb.score}</span>
      </div>
      <p>{fb.summary}</p>
      <ul className="traits">
        {(
          [
            ['listening', '잘 듣기'],
            ['logic', '이유를 들어 말하기'],
            ['collaboration', '함께 풀어 가기'],
            ['leadership', '흐름 정리'],
          ] as const
        ).map(([k, label]) => (
          <li key={k}>
            <span className={`badge lv-${fb[k].level}`}>{LEVEL[fb[k].level]}</span>
            <div>
              <strong>{label}</strong>: {fb[k].comment}
            </div>
          </li>
        ))}
      </ul>
      {fb.bestLine && <p className="improved">가장 좋았던 말: “{fb.bestLine}”</p>}
      <h3>다음엔 이렇게</h3>
      <ul>
        {fb.improvements.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  );
}
