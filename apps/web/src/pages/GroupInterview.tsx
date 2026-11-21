import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Hand, Keyboard, Mic, SkipForward, Square, Users } from 'lucide-react';
import {
  groupCompare,
  groupCompareLine,
  groupOrder,
  groupStats,
  GROUP_MINUTES,
  GROUP_STYLE_LABEL,
  GROUP_TURN_SEC,
  INTERVIEWER,
  isProductionRole,
  ME,
  spokenSec,
  updateWeaknessMap,
  type AnswerRecord,
  type GroupLine,
  type GroupQuestion,
  type GroupReview,
  type GroupStyle,
  type InterviewQuestion,
} from '@cc/core';
import { api } from '../lib/api.ts';
import { readWeakness, useAvatar, useSettings, writeWeakness } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { AnswerRecorder, micErrorMessage, type RecorderUpdate } from '../lib/recorder.ts';
import { askerVoice, speak, stopSpeaking } from '../lib/voice.ts';
import { measureAnswer } from '../lib/measure.ts';
import { avatarSrc, Coach, DEFAULT_AVATAR } from '../components/Character.tsx';
import { PanelSeats } from '../components/PanelSeats.tsx';
import { TypedAnswer, typedRecord } from '../components/TypedAnswer.tsx';
import { Waiting } from '../components/Waiting.tsx';
import { useBusy } from '../lib/useBusy.ts';
import '../story.css';
import '../group.css';

/**
 * 조별 인성면접: 지원자 다섯 명(AI 넷과 나)이 같은 질문에 돌아가며 답한다. 15분, 질문 셋과 마지막 "하고 싶은 말".
 * 면접관 둘은 다대일 면접 자리(PanelSeats)를, 지원자 자리와 말풍선은 토론 면접 모양을 그대로 쓴다.
 * 끝나면 내가 몇 번 몇 초 말했는지 다른 지원자와 견주고, 고칠 점 하나를 따라 할 예시와 함께 보여 준다
 */

interface Member {
  name: string;
  style: GroupStyle;
  intro: string;
  answers: string[];
  closing: string;
}
interface Setup {
  questions: GroupQuestion[];
  members: Member[];
}
type Phase = 'ready' | 'playing' | 'mine' | 'choose' | 'done';

const LOOKS = ['b', 'd', 'f', 'c', 'e', 'a'];
/** 지원자 목소리 (면접관은 0, 1) */
const MEMBER_VOICES = [2, 3, 4, 5];

export function GroupInterviewPage() {
  const j = useJourney();
  const [settings] = useSettings();
  const [avatar] = useAvatar();
  const myLook = (avatar ?? DEFAULT_AVATAR).look;
  const others = LOOKS.filter((l) => l !== myLook);
  const role = j.profile.desiredRoles.find(isProductionRole) ?? j.goals.find((g) => !g.archivedAt && isProductionRole(g.role))?.role ?? j.profile.desiredRoles[0] ?? '';
  const [setup, setSetup] = useState<Setup | null>(null);
  const [lines, setLines] = useState<GroupLine[]>([]);
  const [phase, setPhase] = useState<Phase>('ready');
  const [qi, setQi] = useState(0);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [typing, setTyping] = useState(false);
  const [live, setLive] = useState<RecorderUpdate | null>(null);
  const [review, setReview] = useState<GroupReview | null>(null);
  const [error, setError] = useState('');
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const rec = useRef<AnswerRecorder | null>(null);
  const linesRef = useRef<GroupLine[]>([]);
  const turnRef = useRef({ qi: 0, pos: 0 });
  const myAnswers = useRef<AnswerRecord[]>([]);
  const alive = useRef(true);
  const endRef = useRef<HTMLDivElement>(null);
  const prep = useBusy();
  const judge = useBusy();
  const started = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      rec.current?.cancel();
      stopSpeaking();
    };
  }, []);
  useEffect(() => endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), [lines.length, phase, review]);
  // 지난 시간 (15분 중)
  useEffect(() => {
    if (!startedAt || phase === 'done') return;
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, [startedAt, phase]);

  const prepare = () =>
    prep.run(async (signal) => {
      const s = await api.groupSetup({ provider: settings.provider, role, company: '' }, signal);
      if (!signal.aborted) setSetup(s);
    });
  useEffect(() => {
    // StrictMode에서 두 번 부르지 않게
    if (started.current) return;
    started.current = true;
    void prepare();
  }, []);

  const names = setup?.members.map((m) => m.name) ?? [];
  // 면접관 둘이 번갈아 묻는다 (다대일 자리 그대로)
  const panel = (setup?.questions ?? []).map((_, i) => ({ askedBy: i % 2 ? '면접관 2' : '면접관 1' }));
  const orderOf = (s: Setup, k: number) => {
    const q = s.questions[k];
    return groupOrder(k, s.members.map((m) => m.name), q.volunteer ? s.members.filter((m) => m.closing).map((m) => m.name) : undefined);
  };

  const add = (l: GroupLine) => {
    linesRef.current = [...linesRef.current, l];
    setLines(linesRef.current);
  };

  /** 질문 k의 pos번째 사람부터 이어 간다. pos -1이면 면접관이 묻는다 */
  const play = async (s: Setup, k: number, pos: number) => {
    if (!alive.current) return;
    if (k >= s.questions.length) return finish(s);
    const q = s.questions[k];
    setQi(k);
    if (pos < 0) {
      setPhase('playing');
      setSpeaking(INTERVIEWER);
      const ask = k === 0 ? `반갑습니다. 오늘은 다섯 분께 같은 질문을 차례로 드릴게요. 첫 질문입니다. ${q.text}` : q.text;
      add({ speaker: INTERVIEWER, text: q.text, question: k, sec: 0 });
      await speak(ask, 'warm', askerVoice(panel, k));
      setSpeaking(null);
      return play(s, k, 0);
    }
    const order = orderOf(s, k);
    if (pos >= order.length) return play(s, k + 1, -1);
    const who = order[pos];
    turnRef.current = { qi: k, pos };
    if (who === ME) {
      setPhase(q.volunteer ? 'choose' : 'mine');
      return;
    }
    const m = s.members.find((x) => x.name === who);
    const text = (q.volunteer ? m?.closing : m?.answers[k]) ?? '';
    if (text) {
      setPhase('playing');
      setSpeaking(who);
      add({ speaker: who, text, question: k, sec: spokenSec(text) });
      await speak(text, 'warm', MEMBER_VOICES[s.members.indexOf(m!) % MEMBER_VOICES.length]);
      setSpeaking(null);
    }
    return play(s, k, pos + 1);
  };

  const begin = () => {
    if (!setup) return;
    setStartedAt(Date.now());
    setNow(Date.now());
    void play(setup, 0, -1);
  };

  const sessionQuestion = (k: number): InterviewQuestion => ({ id: `group-${k}`, text: setup!.questions[k].text, category: 'culture', intent: setup!.questions[k].intent || '조별 인성면접', traitsProbed: [], timeLimitSec: GROUP_TURN_SEC, fromPastQuestion: false, basis: null, askedBy: null });

  /** 내 답을 남기고 다음 사람에게 넘긴다 */
  const afterMine = (record: AnswerRecord | null, sec: number, typed: boolean) => {
    const { qi: k, pos } = turnRef.current;
    if (record) {
      myAnswers.current.push(record);
      add({ speaker: ME, text: record.transcript, question: k, sec, typed });
    }
    setSpeaking(null);
    setLive(null);
    setTyping(false);
    void play(setup!, k, pos + 1);
  };

  // 시간이 다 되면 자동으로 끝낸다
  useEffect(() => {
    if (recording && live && live.elapsedMs > GROUP_TURN_SEC * 1000 + 5000) void stopMine();
  }, [live?.elapsedMs]);

  const startMine = async () => {
    setError('');
    stopSpeaking();
    const r = new AnswerRecorder(setLive, setError);
    rec.current = r;
    try {
      await r.start();
      setRecording(true);
      setPhase('mine');
      setSpeaking(ME);
    } catch (e) {
      rec.current = null;
      setError(`${micErrorMessage(e)} 이번 차례는 글로 답해도 돼요.`);
      setPhase('mine');
      setTyping(true);
    }
  };

  const stopMine = async () => {
    const r0 = rec.current;
    if (!r0) return;
    rec.current = null;
    setRecording(false);
    const r = await r0.stop();
    const k = turnRef.current.qi;
    const { transcript, metrics } = await measureAnswer(r, GROUP_TURN_SEC);
    const text = transcript || '(말이 잘 들리지 않았어요)';
    afterMine({ questionId: `group-${k}`, question: sessionQuestion(k), transcript: text, rawTranscript: text, segments: [], pauses: r.pauses, durationMs: r.durationMs, metrics }, Math.round(r.durationMs / 1000), false);
  };

  const submitTyped = (text: string, writingMs: number) => {
    setError('');
    afterMine(typedRecord(sessionQuestion(turnRef.current.qi), text, writingMs), spokenSec(text), true);
  };

  const evaluate = (s: Setup) => {
    const said = linesRef.current.filter((l) => l.speaker !== INTERVIEWER);
    const compare = groupCompareLine(groupCompare(groupStats(said, s.members.map((m) => m.name))));
    return judge.run(async (signal) => {
      const r = await api.groupReview({ provider: settings.provider, role, questions: s.questions.map((q) => ({ text: q.text })), lines: said, compare }, signal);
      if (!signal.aborted) setReview(r);
    });
  };

  const finish = (s: Setup) => {
    setPhase('done');
    setQi(s.questions.length - 1);
    if (myAnswers.current.length) writeWeakness(updateWeaknessMap(readWeakness(), myAnswers.current));
    // 한 번도 답하지 않았으면 돌아볼 것이 없다
    if (linesRef.current.some((l) => l.speaker === ME)) void evaluate(s);
  };

  const people = setup ? setup.members.map((m, i) => ({ name: m.name, img: avatarSrc(others[i] ?? 'b', 1) })).concat([{ name: ME, img: avatarSrc(myLook, 1) }]) : [];
  const total = setup?.questions.length ?? 0;
  const q = setup?.questions[qi];
  const elapsedMin = startedAt ? Math.min(GROUP_MINUTES, Math.floor((now - startedAt) / 60000)) : 0;
  const order = setup && q ? orderOf(setup, qi) : [];
  const myPlace = order.indexOf(ME) + 1;
  const said = lines.filter((l) => l.speaker !== INTERVIEWER);
  const stats = setup ? groupStats(said, names) : [];
  const compare = groupCompare(stats);
  const maxSec = Math.max(1, ...stats.map((s) => s.sec));

  return (
    <div className="room debate group">
      <div className="room-top">
        <a className="btn btn--ghost btn--sm" href="#/practice">
          <ArrowLeft size={16} /> 연습
        </a>
        <div className="room-title">조별 인성면접</div>
      </div>

      {!setup ? (
        <div className="room-center">
          {!prep.error ? (
            <Waiting text="같이 볼 지원자 넷과 질문을 준비하고 있어요. 1분쯤 걸려요." size={90} onCancel={() => prep.cancel('준비를 멈췄어요.')} />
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
          <PanelSeats questions={panel} index={qi} speaking={speaking === INTERVIEWER} />
          <div className="seats group-seats">
            {people.map((p) => (
              <div key={p.name} className={`seat ${speaking === p.name ? 'talking' : ''} ${p.name === ME ? 'me' : ''}`}>
                <div className="seat-img">
                  <img src={p.img} alt="" />
                </div>
                <span className="seat-name">{p.name}</span>
              </div>
            ))}
          </div>
          {phase !== 'ready' && phase !== 'done' && q && (
            <div className="group-status small" aria-live="polite">
              <span>
                질문 {qi + 1}/{total}
              </span>
              <span>
                {elapsedMin}분 / {GROUP_MINUTES}분
              </span>
              {!q.volunteer && myPlace > 0 && <span>나는 {myPlace}번째</span>}
            </div>
          )}

          <div className="debate-log">
            {phase === 'ready' && (
              <div className="debate-intro group-intro">
                <p>
                  지원자 다섯 명이 한 줄로 앉아 {GROUP_MINUTES}분 동안 같은 질문에 차례로 답해요. 앞사람 답을 먼저 듣고 내 차례가 와요.
                </p>
                <ul className="small">
                  {setup.members.map((m) => (
                    <li key={m.name}>
                      <strong>{m.name}</strong> {m.intro && <span>{m.intro}, </span>}
                      <span className="muted">{GROUP_STYLE_LABEL[m.style]}</span>
                    </li>
                  ))}
                </ul>
                <p className="muted small">질문 {total - 1}개와 마지막 "하고 싶은 말"이에요. 한 번에 {GROUP_TURN_SEC}초까지 말할 수 있어요.</p>
                <button className="btn btn--primary" onClick={begin}>
                  <Users size={16} /> 면접장 들어가기
                </button>
              </div>
            )}
            {lines.map((l, i) => (
              <div key={i} className={`dline ${l.speaker === ME ? 'mine' : ''} ${l.speaker === INTERVIEWER ? 'group-ask' : ''}`}>
                <span className="dname">{l.speaker === INTERVIEWER ? (panel[l.question]?.askedBy ?? INTERVIEWER) : l.speaker}</span>
                <div className="bubble">{l.text}</div>
              </div>
            ))}
            {recording && (
              <div className="dline mine">
                <span className="dname">{ME}</span>
                <div className="bubble">
                  {live?.transcript} <span className="interim">{live?.interim}</span>
                  {!live?.transcript && !live?.interim && '듣고 있어요…'}
                </div>
              </div>
            )}
            {phase === 'done' && <GroupResult stats={stats} maxSec={maxSec} line={groupCompareLine(compare)} review={review} />}
            {phase === 'done' && judge.busy && <Waiting text="면접관 자리에서 돌아보고 있어요." size={70} onCancel={() => judge.cancel('돌아보기를 멈췄어요.')} />}
            {phase === 'done' && !judge.busy && judge.error && setup && (
              <div className="stack center">
                <div className="alert">{judge.error}</div>
                <button className="btn btn--primary btn--sm" onClick={() => evaluate(setup)}>
                  다시 하기
                </button>
              </div>
            )}
            {error && <div className="alert">{error}</div>}
            <div ref={endRef} />
          </div>

          {phase === 'mine' && typing && (
            <div className="debate-typed">
              <TypedAnswer
                compact
                onSubmit={submitTyped}
                onVoice={() => {
                  setTyping(false);
                  void startMine();
                }}
                placeholder="면접관에게 말하듯 써 주세요."
              />
            </div>
          )}

          <div className="room-bottom">
            {phase === 'playing' && speaking && speaking !== INTERVIEWER && (
              <button className="btn btn--ghost btn--sm" onClick={stopSpeaking}>
                <SkipForward size={16} /> 건너뛰기
              </button>
            )}
            {phase === 'choose' && (
              <>
                <span className="small">손 들고 한마디 할까요?</span>
                <button className="btn btn--ghost btn--sm" onClick={() => afterMine(null, 0, false)}>
                  넘어가기
                </button>
                <button className="btn btn--primary btn--sm" onClick={() => setPhase('mine')}>
                  <Hand size={16} /> 손 들기
                </button>
              </>
            )}
            {phase === 'mine' && !recording && !typing && (
              <>
                <span className="small">내 차례예요.</span>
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
                  {Math.floor((live?.elapsedMs ?? 0) / 1000)}초 / {GROUP_TURN_SEC}초
                </span>
                <button className="mic mic--on mic--sm" onClick={stopMine} aria-label="말하기 끝내기">
                  <Square size={24} fill="currentColor" />
                </button>
              </>
            )}
            {phase === 'done' && (
              <a className="btn btn--primary" href="#/practice">
                연습으로 돌아가기
              </a>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function GroupResult({ stats, maxSec, line, review }: { stats: ReturnType<typeof groupStats>; maxSec: number; line: string; review: GroupReview | null }) {
  return (
    <div className="card group-result">
      <h2>다섯 명 중 나는</h2>
      <ul className="group-bars">
        {stats.map((s, i) => (
          <li key={s.speaker} className={s.speaker === ME ? 'me' : ''} style={{ animationDelay: `${i * 0.05}s` }}>
            <span className="group-bar-name">{s.speaker}</span>
            <span className="group-bar-track" aria-hidden>
              <span className="group-bar-fill" style={{ width: `${Math.round((s.sec / maxSec) * 100)}%` }} />
            </span>
            <span className="group-bar-num small">
              {s.turns}번, {s.sec}초
            </span>
          </li>
        ))}
      </ul>
      <p className="small muted">다른 지원자 시간은 글자 수로 어림했어요.</p>
      <p>{line}</p>
      {review && (
        <div className="group-review">
          {review.heard && (
            <div className="group-heard">
              <Coach pose="think" size={52} />
              <p>{review.heard}</p>
            </div>
          )}
          {review.fix && (
            <div className="group-fix">
              <b>다음엔 이것 하나만</b>
              <p>{review.fix}</p>
              {review.example && <p className="group-example">예: {review.example}</p>}
            </div>
          )}
          {review.bestLine && <p className="improved">괜찮았던 말: “{review.bestLine}”</p>}
        </div>
      )}
    </div>
  );
}

/** 연습 탭 입구 */
export function GroupInterviewEntry({ highlight = false }: { highlight?: boolean }) {
  return (
    <a className={`card card--link story-entry ${highlight ? 'story-entry--on' : ''}`} href="#/practice/group">
      <Users size={22} aria-hidden />
      <span className="task-body">
        <strong>조별 인성면접</strong>
        <span className="muted small">다섯 명이 15분 동안 차례로 답해요. 다른 지원자 답을 먼저 듣고, 끝나면 내가 몇 초 말했는지 견줘 봐요.</span>
      </span>
    </a>
  );
}
