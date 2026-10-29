import { useEffect, useRef, useState } from 'react';
import { Keyboard, Mic, SkipForward, Square, X } from 'lucide-react';
import { analyzeSpeech, updateWeaknessMap, type AnswerRecord, type DebateFeedback, type DebateSetup, type Goal } from '@cc/core';
import { api } from '../lib/api.ts';
import { readWeakness, useGoals, useSettings, writeWeakness, useAvatar } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { AnswerRecorder, type RecorderUpdate } from '../lib/recorder.ts';
import { speak, stopSpeaking, transcribeAnswer } from '../lib/voice.ts';
import { avatarSrc, Coach, DEFAULT_AVATAR } from '../components/Character.tsx';
import { TypedAnswer, typedRecord } from '../components/TypedAnswer.tsx';

/**
 * 토론 면접: 사회자(부엉이 코치)와 AI 참가자 셋, 그리고 나.
 * 순서: 사회자 → A → 나 → B → 나 → C → 나(정리 발언) → 평가
 */

interface Line {
  speaker: string;
  text: string;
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
  const prepare = () => {
    setError('');
    api
      .debateSetup({ provider: settings.provider, company: goal.company, role: goal.role, insight: goal.research! })
      .then(setSetup)
      .catch((e) => setError(e.message));
  };
  useEffect(prepare, []);

  const voiceOf = (name: string) => (name === '지원자 A' ? 1 : name === '지원자 B' ? 2 : 3);

  const runAi = async (k: number, s: DebateSetup) => {
    const speaker = ORDER[k];
    setSpeaking(speaker);
    try {
      const { utterance } = await api.debateTurn({ provider: settings.provider, setup: s, history: linesRef.current, speaker, round: Math.floor(k / 2) });
      add({ speaker, text: utterance });
      await speak(utterance, 'warm', voiceOf(speaker));
    } catch (e) {
      setError((e as Error).message);
    }
    setSpeaking(null);
    setStep(k + 1);
  };

  const begin = async () => {
    if (!setup) return;
    setSpeaking('사회자');
    const intro = `오늘의 토론 주제는 "${setup.topic}" 입니다. ${setup.background} 지원자 A부터 시작해 주세요.`;
    add({ speaker: '사회자', text: intro });
    await speak(intro, 'warm', 0);
    setSpeaking(null);
    setStep(0);
    void runAi(0, setup);
  };

  // 내 차례가 아니면 AI가 이어서 말한다
  useEffect(() => {
    if (!setup || step <= 0 || step >= ORDER.length) return;
    if (ORDER[step] !== '나') void runAi(step, setup);
  }, [step]);

  // 시간이 다 되면 자동으로 끝낸다
  useEffect(() => {
    if (recording && live && live.elapsedMs > MY_TURN_SEC * 1000 + 5000) void stopMine();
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
    } catch {
      // 마이크가 없어도 토론을 이어 갈 수 있게 글로 답하기를 연다
      setError('마이크를 켜지 못했어요. 이번 차례는 글로 답해도 돼요.');
      setTyping(true);
    }
  };

  const debateQuestion = (k: number) => ({ id: `debate-${k}`, text: setup!.topic, category: 'situation' as const, intent: '토론', traitsProbed: [], timeLimitSec: MY_TURN_SEC, fromPastQuestion: false, basis: null, askedBy: null });

  /** 내 발언을 남기고 다음 차례로 넘긴다 */
  const afterMine = async (record: AnswerRecord) => {
    myAnswers.current.push(record);
    add({ speaker: '나', text: record.transcript });
    setSpeaking(null);
    setLive(null);
    const next = step + 1;
    if (next >= ORDER.length) await finish();
    else setStep(next);
  };

  const submitTyped = (text: string, writingMs: number) => {
    setError('');
    setTyping(false);
    void afterMine(typedRecord(debateQuestion(step), text, writingMs));
  };

  const stopMine = async () => {
    const r0 = rec.current;
    if (!r0) return;
    rec.current = null;
    setRecording(false);
    const r = await r0.stop();
    const server = await transcribeAnswer(r.audio);
    const text = (server?.text || r.transcript).trim() || '(말이 잘 들리지 않았어요)';
    const metrics = analyzeSpeech({ transcript: text, rawTranscript: server?.text || r.rawTranscript, durationMs: r.durationMs, timeLimitSec: MY_TURN_SEC, pauses: server?.segments.length ? server.pauses : r.pauses });
    await afterMine({ questionId: `debate-${step}`, question: debateQuestion(step), transcript: text, rawTranscript: text, segments: [], pauses: r.pauses, durationMs: r.durationMs, metrics });
  };

  const finish = async () => {
    setStep(ORDER.length);
    writeWeakness(updateWeaknessMap(readWeakness(), myAnswers.current));
    try {
      const fb = await api.debateEvaluate({ provider: settings.provider, company: goal.company, role: goal.role, setup: setup!, history: linesRef.current });
      setFeedback(fb);
      onSave({ debates: [{ id: crypto.randomUUID(), date: new Date().toISOString(), topic: setup!.topic, score: fb.score }, ...(goal.debates ?? [])].slice(0, 20) });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const people = setup
    ? [
        { name: '사회자', img: null as string | null, stance: '진행' },
        ...setup.participants.map((p, i) => ({ name: p.name, img: avatarSrc(others[i] ?? 'b', 1), stance: p.stance })),
        { name: '나', img: avatarSrc(myLook, 1), stance: '' },
      ]
    : [];
  const myTurn = step >= 0 && step < ORDER.length && ORDER[step] === '나' && !speaking;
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
          {error ? (
            <>
              <div className="alert">{error}</div>
              <button className="btn btn--primary" onClick={prepare}>
                다시 시도하기
              </button>
            </>
          ) : <><Coach pose="think" size={90} /><div className="loader small" /><p className="muted">토론 주제와 함께할 참가자를 준비하고 있어요.</p></>}
        </div>
      ) : (
        <>
          <div className="debate-topic">
            <span className="eyebrow">토론 주제</span>
            <strong>{setup.topic}</strong>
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
                <button className="btn btn--primary" onClick={begin}>
                  토론 시작하기
                </button>
              </div>
            )}
            {lines.map((l, i) => (
              <div key={i} className={`dline ${l.speaker === '나' ? 'mine' : ''}`}>
                <span className="dname">{l.speaker}</span>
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
            {step === ORDER.length && !feedback && !error && (
              <div className="waiting">
                <Coach pose="think" size={70} />
                <p className="muted">토론을 돌아보고 있어요.</p>
              </div>
            )}
            {error && <div className="alert">{error}</div>}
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
                <button className="mic mic--on mic--sm" onClick={stopMine} aria-label="말하기 끝내기">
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
