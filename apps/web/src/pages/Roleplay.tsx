import { useEffect, useRef, useState } from 'react';
import { Clock, Keyboard, MessageCircleQuestion, Mic, RotateCcw, Search, SkipForward, Square, X } from 'lucide-react';
import {
  formatElapsed,
  roleplayContext,
  roleplayShouldClose,
  roleplayStats,
  updateWeaknessMap,
  ROLEPLAY_LONG_SEC,
  ROLEPLAY_MAX_TURNS,
  ROLEPLAY_MIN_TURNS,
  ROLEPLAY_TURN_SEC,
  type AnswerRecord,
  type Goal,
  type InterviewQuestion,
  type RoleplayLine,
  type RoleplayMood,
  type RoleplayReview,
  type RoleplaySetup,
} from '@cc/core';
import { api } from '../lib/api.ts';
import { readWeakness, useAvatar, useGoals, useSettings, writeWeakness } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { AnswerRecorder, micErrorMessage, type RecorderUpdate } from '../lib/recorder.ts';
import { speak, stopSpeaking } from '../lib/voice.ts';
import { measureAnswer } from '../lib/measure.ts';
import { prefersTyped } from '../lib/answerMode.ts';
import { assetImg, avatarSrc, DEFAULT_AVATAR } from '../components/Character.tsx';
import { TypedAnswer, typedRecord } from '../components/TypedAnswer.tsx';
import { Waiting } from '../components/Waiting.tsx';
import { useBusy } from '../lib/useBusy.ts';
import '../roleplay.css';

/**
 * 영업 롤플레이: AI 고객(점주, 구매 담당자, MD)에게 물건을 팔아 본다.
 * 고객 첫마디 → 내 답(말이나 글) → 고객 반응을 4~6번 주고받고, 끝나면 질문 횟수, 고객 말 받기, 숨은 사정, 걸린 시간을 보여 준다.
 * goalId가 있으면 그 회사 제품으로, 없으면 볼펜 같은 기본 상황으로 한다
 */
export function RoleplayPage({ goalId }: { goalId?: string }) {
  const [goals, setGoals] = useGoals();
  const goal = goalId ? goals.find((g) => g.id === goalId) : undefined;
  if (goalId && !goal) return <div className="page"><p>목표를 찾지 못했어요.</p><a href="#/practice">연습으로 가기</a></div>;
  return <RoleplayRoom key={goalId ?? 'basic'} goal={goal} onSave={(patch) => goal && setGoals((list) => list.map((g) => (g.id === goal.id ? { ...g, ...patch } : g)))} />;
}

const MOOD: Record<RoleplayMood, string> = { cold: '시큰둥해요', curious: '조금 관심을 보여요', open: '마음이 풀렸어요' };
/** 고객 대답을 기다리는 동안 먼저 보여 줄 짧은 반응. 지금 기분에 맞춰 고른다 */
const FILLERS: Record<RoleplayMood, string[]> = { cold: ['음…', '흠…', '글쎄요…'], curious: ['아, 네…', '음, 그러니까…'], open: ['아, 네…', '음…'] };
const pickFiller = (mood: RoleplayMood, rand = Math.random) => {
  const list = FILLERS[mood];
  return list[Math.floor(rand() * list.length) % list.length];
};
const CUSTOMER_LOOK = 'c';

function RoleplayRoom({ goal, onSave }: { goal?: Goal; onSave: (patch: Partial<Goal>) => void }) {
  const [settings] = useSettings();
  const [avatar] = useAvatar();
  const myLook = (avatar ?? DEFAULT_AVATAR).look;
  const customerLook = myLook === CUSTOMER_LOOK ? 'e' : CUSTOMER_LOOK;
  const [setup, setSetup] = useState<RoleplaySetup | null>(null);
  const [lines, setLines] = useState<RoleplayLine[]>([]);
  const [phase, setPhase] = useState<'intro' | 'talk' | 'done'>('intro');
  const [customerTalking, setCustomerTalking] = useState(false);
  // 고객 대답을 기다리는 중 (점 세 개)
  const [thinking, setThinking] = useState(false);
  const [filler, setFiller] = useState('');
  // 내 말을 받아 적는 중
  const [transcribing, setTranscribing] = useState(false);
  const [mood, setMood] = useState<RoleplayMood>('cold');
  const [recording, setRecording] = useState(false);
  const [typing, setTyping] = useState(prefersTyped);
  const [live, setLive] = useState<RecorderUpdate | null>(null);
  const [review, setReview] = useState<RoleplayReview | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const rec = useRef<AnswerRecorder | null>(null);
  const linesRef = useRef<RoleplayLine[]>([]);
  const answers = useRef<AnswerRecord[]>([]);
  const revealed = useRef(false);
  const startedAt = useRef(0);
  const endedAt = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const prep = useBusy();
  const turn = useBusy();
  const judge = useBusy();

  useEffect(() => () => {
    rec.current?.cancel();
    stopSpeaking();
  }, []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [lines, phase, recording, thinking, transcribing]);
  // 걸린 시간을 위에 보여 준다
  useEffect(() => {
    if (phase !== 'talk') return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [phase]);
  // 시간이 다 되면 자동으로 끝낸다
  useEffect(() => {
    if (recording && live && live.elapsedMs > ROLEPLAY_TURN_SEC * 1000 + 3000) void stopMine();
  }, [live?.elapsedMs]);

  const add = (l: RoleplayLine) => {
    linesRef.current = [...linesRef.current, l];
    setLines(linesRef.current);
  };

  const prepare = (avoid: string[] = []) =>
    prep.run(async (signal) => {
      const s = await api.roleplaySetup({ provider: settings.provider, context: roleplayContext(goal), avoid }, signal);
      if (signal.aborted) return;
      setSetup(s);
    });
  useEffect(() => {
    // StrictMode에서 두 번 부르지 않게
    if (started.current) return;
    started.current = true;
    void prepare();
  }, []);

  const customerSays = async (text: string) => {
    add({ speaker: 'customer', text });
    setCustomerTalking(true);
    await speak(text, 'poker', 2);
    setCustomerTalking(false);
  };

  const begin = async () => {
    if (!setup) return;
    startedAt.current = Date.now();
    setNow(Date.now());
    setPhase('talk');
    await customerSays(setup.opening);
  };

  const myTurns = lines.filter((l) => l.speaker === 'me').length;
  const lastCustomer = [...lines].reverse().find((l) => l.speaker === 'customer')?.text ?? '';
  const turnQuestion = (k: number): InterviewQuestion => ({ id: `roleplay-${k}`, text: lastCustomer || setup!.opening, category: 'situation', intent: '영업 롤플레이', traitsProbed: ['고객 이해', '설득'], timeLimitSec: ROLEPLAY_TURN_SEC, fromPastQuestion: false, basis: null, askedBy: null });

  /** 내 말을 듣고 고객이 반응한다. 실패하면 같은 자리에서 다시 부를 수 있다 */
  const askCustomer = async () => {
    const mine = linesRef.current.filter((l) => l.speaker === 'me').length;
    let ended = false;
    let ok = false;
    setFiller(pickFiller(mood));
    setThinking(true);
    await turn.run(async (signal) => {
      const r = await api.roleplayTurn({ provider: settings.provider, setup: setup!, history: linesRef.current, last: mine >= ROLEPLAY_MAX_TURNS, revealed: revealed.current }, signal);
      setThinking(false);
      if (signal.aborted) return;
      if (r.needRevealed) revealed.current = true;
      setMood(r.mood);
      ended = r.ended;
      ok = true;
      await customerSays(r.reply);
    });
    setThinking(false);
    if (ok && roleplayShouldClose(mine, ended)) await finish();
  };

  /** 내 말을 남기고 고객 반응을 받는다 */
  const afterMine = async (record: AnswerRecord) => {
    answers.current.push(record);
    add({ speaker: 'me', text: record.transcript });
    setLive(null);
    await askCustomer();
  };

  const startMine = async () => {
    setError('');
    stopSpeaking();
    const r = new AnswerRecorder(setLive, setError);
    rec.current = r;
    try {
      await r.start();
      setRecording(true);
    } catch (e) {
      rec.current = null;
      setError(`${micErrorMessage(e)} 이번 차례는 글로 답해도 돼요.`);
      setTyping(true);
    }
  };

  const stopMine = async () => {
    const r0 = rec.current;
    if (!r0) return;
    rec.current = null;
    setRecording(false);
    // 받아 적는 동안 내 말풍선 자리를 먼저 보여 주고, 마이크가 다시 뜨지 않게 한다
    setTranscribing(true);
    const r = await r0.stop().catch((e) => {
      setTranscribing(false);
      throw e;
    });
    const { transcript, rawTranscript, segments, pauses, metrics } = await measureAnswer(r, ROLEPLAY_TURN_SEC).finally(() => setTranscribing(false));
    if (!transcript) {
      setError('목소리가 잘 들리지 않았어요. 한 번 더 말해 주세요.');
      return;
    }
    const q = turnQuestion(myTurns);
    await afterMine({ questionId: q.id, question: q, transcript, rawTranscript, segments, pauses, durationMs: r.durationMs, metrics });
  };

  const submitTyped = (text: string, writingMs: number) => {
    setError('');
    void afterMine(typedRecord(turnQuestion(myTurns), text, writingMs));
  };

  // 1분 넘게 혼자 말한 차례. 글이면 300자쯤을 1분으로 본다
  const longTurns = () => answers.current.filter((a) => (a.typed ? a.transcript.length > 300 : a.metrics.durationSec > ROLEPLAY_LONG_SEC)).length;

  const evaluate = () =>
    judge.run(async (signal) => {
      const elapsedMs = endedAt.current - startedAt.current;
      const r = await api.roleplayReview({ provider: settings.provider, setup: setup!, history: linesRef.current, revealed: revealed.current, elapsedSec: Math.round(elapsedMs / 1000), longTurns: longTurns() }, signal);
      if (signal.aborted) return;
      setReview(r);
      if (goal) {
        const stats = roleplayStats(linesRef.current);
        onSave({ roleplays: [{ id: crypto.randomUUID(), date: new Date().toISOString(), product: setup!.product, customerRole: setup!.customerRole, questions: stats.questions, needFound: r.needFound, elapsedMs }, ...(goal.roleplays ?? [])].slice(0, 20) });
      }
    });

  const finish = async () => {
    endedAt.current = Date.now();
    setPhase('done');
    // 말로 한 답은 약점 지도에도 쌓는다 (말버릇, 속도)
    const spoken = answers.current.filter((a) => !a.typed);
    if (spoken.length) writeWeakness(updateWeaknessMap(readWeakness(), spoken));
    await evaluate();
  };

  /** 같은 고객에게 다시, 또는 새 상황으로 */
  const restart = (fresh: boolean) => {
    stopSpeaking();
    linesRef.current = [];
    setLines([]);
    answers.current = [];
    revealed.current = false;
    setMood('cold');
    setReview(null);
    setError('');
    setPhase('intro');
    if (fresh && setup) {
      const avoid = [setup.product, setup.hiddenNeed];
      setSetup(null);
      void prepare(avoid);
    }
  };

  const exit = () => go(goal ? `goal/${goal.id}/practice` : 'practice');
  const myTurn = phase === 'talk' && !customerTalking && !thinking && !transcribing && !turn.busy && lines.length > 0 && lines[lines.length - 1].speaker === 'customer';
  const elapsed = phase === 'talk' ? now - startedAt.current : endedAt.current - startedAt.current;

  return (
    <div className="room debate roleplay">
      <div className="room-top">
        <button className="btn btn--ghost btn--sm" onClick={exit}>
          <X size={16} /> 나가기
        </button>
        <div className="room-title">영업 롤플레이</div>
        {phase !== 'intro' && (
          <span className="rp-clock small" aria-label="걸린 시간">
            <Clock size={14} /> {formatElapsed(elapsed)}
          </span>
        )}
      </div>

      {!setup ? (
        <div className="room-center">
          {!prep.error ? (
            <Waiting text={goal ? `${goal.company} 제품으로 만날 고객을 정하고 있어요. 30초쯤 걸려요.` : '오늘 만날 고객을 정하고 있어요. 30초쯤 걸려요.'} size={90} onCancel={() => prep.cancel('롤플레이 준비를 멈췄어요.')} />
          ) : (
            <div className="stack center">
              <div className="alert">{prep.error}</div>
              <button className="btn btn--primary btn--sm" onClick={() => prepare()}>
                다시 하기
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="debate-topic">
            <span className="eyebrow">{setup.place}</span>
            <strong>{setup.brief}</strong>
          </div>
          <div className="seats">
            <div className={`seat ${customerTalking ? 'talking' : ''} ${thinking ? 'rp-seat-thinking' : ''}`}>
              <div className="seat-img">
                <img {...assetImg(avatarSrc(customerLook, 3), 40)} alt="" />
              </div>
              <span className="seat-name">{setup.customerName}</span>
              {phase === 'talk' && <span className={`rp-mood rp-mood--${mood}`}>{MOOD[mood]}</span>}
            </div>
            <div className={`seat me ${recording ? 'talking' : ''}`}>
              <div className="seat-img">
                <img {...assetImg(avatarSrc(myLook, 1), 40)} alt="" />
              </div>
              <span className="seat-name">나</span>
            </div>
          </div>

          <div className="debate-log">
            {phase === 'intro' && (
              <div className="debate-intro rp-intro">
                <dl className="rp-who">
                  <dt>만날 사람</dt>
                  <dd>
                    {setup.customerName} <span className="muted">({setup.customerRole})</span>
                  </dd>
                  <dt>팔 것</dt>
                  <dd>{setup.product}</dd>
                </dl>
                {!setup.fromCompany && goal && <p className="muted small">{goal.company} 제품 정보가 적어서 누구나 아는 물건으로 해요.</p>}
                <ul className="rp-tips small">
                  <li>
                    <Search size={15} /> 고객은 먼저 말하지 않는 사정이 하나 있어요. 물어봐야 나와요.
                  </li>
                  <li>
                    <MessageCircleQuestion size={15} /> 장점부터 늘어놓기보다 고객 가게와 고민을 먼저 물어보세요.
                  </li>
                  <li>
                    <Clock size={15} /> {ROLEPLAY_MIN_TURNS}~{ROLEPLAY_MAX_TURNS}번 주고받으면 끝나요. 3~5분이면 돼요.
                  </li>
                </ul>
                <button className="btn btn--primary" onClick={begin}>
                  고객 만나러 가기
                </button>
              </div>
            )}
            {lines.map((l, i) => (
              <div key={i} className={`dline ${l.speaker === 'me' ? 'mine' : ''}`}>
                <span className="dname">{l.speaker === 'me' ? '나' : setup.customerName}</span>
                <div className="bubble">{l.text}</div>
              </div>
            ))}
            {transcribing && (
              <div className="dline mine">
                <span className="dname">나</span>
                <div className="bubble rp-pending">받아 적고 있어요…</div>
              </div>
            )}
            {thinking && (
              <div className="dline" aria-live="polite">
                <span className="dname">{setup.customerName}</span>
                <div className="bubble rp-thinking">
                  {filler && <span className="rp-filler">{filler}</span>}
                  <span className="typing rp-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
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
            {review && <RoleplayResult setup={setup} lines={lines} review={review} elapsedMs={elapsed} answers={answers.current} />}
            {phase === 'done' && !review && judge.busy && <Waiting text="대화를 돌아보고 있어요. 30초쯤 걸려요." size={70} onCancel={() => judge.cancel('돌아보기를 멈췄어요.')} />}
            {phase === 'done' && !review && !judge.busy && judge.error && (
              <div className="stack center">
                <div className="alert">{judge.error}</div>
                <button className="btn btn--primary btn--sm" onClick={evaluate}>
                  다시 하기
                </button>
              </div>
            )}
            {(error || turn.error) && <div className="alert">{error || turn.error}</div>}
            {turn.error && !turn.busy && phase === 'talk' && lines[lines.length - 1]?.speaker === 'me' && (
              <div className="row center">
                <button className="btn btn--primary btn--sm" onClick={() => void askCustomer()}>
                  다시 듣기
                </button>
                {myTurns >= 2 && (
                  <button className="btn btn--ghost btn--sm" onClick={() => void finish()}>
                    여기까지로 돌아보기
                  </button>
                )}
              </div>
            )}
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
                placeholder="고객에게 말하듯 써 주세요. 물어봐도 좋아요."
              />
            </div>
          )}

          <div className="room-bottom">
            {customerTalking && !thinking && (
              <button className="btn btn--ghost btn--sm" onClick={stopSpeaking}>
                <SkipForward size={16} /> 건너뛰기
              </button>
            )}
            {myTurn && !recording && !typing && (
              <>
                <span className="small">{myTurns === 0 ? '내 차례예요. 인사하고 말을 걸어 보세요.' : `${myTurns + 1}번째 차례예요.`}</span>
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
                <span className={`small ${(live?.elapsedMs ?? 0) > ROLEPLAY_LONG_SEC * 1000 ? 'rp-long' : ''}`}>
                  {Math.floor((live?.elapsedMs ?? 0) / 1000)}초{(live?.elapsedMs ?? 0) > ROLEPLAY_LONG_SEC * 1000 ? ', 고객이 지루해해요' : ''}
                </span>
                <button className="mic mic--on mic--sm" onClick={stopMine} aria-label="말하기 끝내기">
                  <Square size={24} fill="currentColor" />
                </button>
              </>
            )}
            {review && (
              <>
                <button className="btn btn--ghost btn--sm" onClick={() => restart(false)}>
                  <RotateCcw size={15} /> 같은 고객에게 다시
                </button>
                <button className="btn btn--sm" onClick={() => restart(true)}>
                  다른 상황으로
                </button>
                <button className="btn btn--primary btn--sm" onClick={exit}>
                  끝내기
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function RoleplayResult({ setup, lines, review, elapsedMs, answers }: { setup: RoleplaySetup; lines: RoleplayLine[]; review: RoleplayReview; elapsedMs: number; answers: AnswerRecord[] }) {
  const stats = roleplayStats(lines);
  const spoken = answers.filter((a) => !a.typed && a.metrics.wordsMeasured !== false);
  const fillers = spoken.reduce((n, a) => n + a.metrics.fillerTotal, 0);
  const long = answers.filter((a) => (a.typed ? a.transcript.length > 300 : a.metrics.durationSec > ROLEPLAY_LONG_SEC)).length;
  return (
    <div className="card debate-result rp-result">
      <h2>대화를 돌아봤어요</h2>
      {review.headline && <p>{review.headline}</p>}

      <div className="rp-stats">
        <div className="rp-stat">
          <span className="small muted">고객에게 질문</span>
          <strong>{stats.questions}번</strong>
        </div>
        <div className="rp-stat">
          <span className="small muted">걸린 시간</span>
          <strong>{formatElapsed(elapsedMs)}</strong>
        </div>
        <div className={`rp-stat ${review.needFound ? 'rp-stat--ok' : ''}`}>
          <span className="small muted">숨은 사정</span>
          <strong>{review.needFound ? '찾았어요' : '못 찾았어요'}</strong>
        </div>
      </div>

      <section className="rp-sec">
        <h3>내가 한 질문</h3>
        {stats.questionLines.length ? (
          <ul className="rp-quotes">
            {stats.questionLines.map((q, i) => (
              <li key={i}>“{q}”</li>
            ))}
          </ul>
        ) : (
          <p className="small">이번엔 고객에게 한 번도 묻지 않았어요. 첫 차례에 질문 하나만 넣어도 대화가 달라져요.</p>
        )}
        {stats.firstQuestionTurn && stats.firstQuestionTurn > 1 && <p className="small muted">첫 질문은 {stats.firstQuestionTurn}번째 차례에 나왔어요.</p>}
      </section>

      <section className="rp-sec">
        <h3>고객 말을 받아서 답했나요</h3>
        {review.listening.comment && <p className="small">{review.listening.comment}</p>}
        {review.listening.moments.map((m, i) => (
          <div key={i} className="rp-moment">
            <div className="small">
              <b>{setup.customerName}</b> “{m.customer}”
            </div>
            <div className="small">
              <b>나</b> “{m.mine}”
            </div>
            <div className="small">
              <span className={`badge ${m.took ? 'lv-strong' : 'lv-partial'}`}>{m.took ? '받아서 답했어요' : '흘려 넘겼어요'}</span>
              {m.comment}
            </div>
          </div>
        ))}
      </section>

      <section className="rp-sec">
        <h3>숨은 사정</h3>
        <p className="rp-need">{setup.hiddenNeed}</p>
        {review.needComment && <p className="small">{review.needComment}</p>}
        {!review.needFound && setup.needQuestions.length > 0 && (
          <>
            <p className="small muted">이렇게 물었으면 나왔을 거예요</p>
            <ul className="rp-quotes">
              {setup.needQuestions.map((q) => (
                <li key={q}>“{q}”</li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="rp-sec rp-fix">
        <h3>다음엔 이것 하나만</h3>
        <p>{review.fix.point}</p>
        {review.fix.before && (
          <p className="small">
            <span className="muted">내가 한 말</span> “{review.fix.before}”
          </p>
        )}
        {review.fix.after && (
          <p className="improved small">
            <span className="muted">이렇게 바꿔 보세요</span> “{review.fix.after}”
          </p>
        )}
      </section>

      {(spoken.length > 0 || long > 0) && (
        <p className="small muted">
          {long > 0 ? `1분 넘게 혼자 말한 차례가 ${long}번 있었어요. ` : ''}
          {spoken.length > 0 ? (fillers > 0 ? `"음", "어" 같은 말버릇은 ${fillers}번 나왔어요.` : '말버릇은 거의 없었어요.') : ''}
        </p>
      )}
      {review.good && <p className="small">잘한 점: {review.good}</p>}
    </div>
  );
}
