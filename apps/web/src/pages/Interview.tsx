import { toast } from '../lib/celebrate.ts';
import { Car, ChevronDown, Mic, Pause, Square, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { countSyllables, decideNextOne, isDrill, screenOfQuestion, storyAnswerOf, lastNextOne, updateWeaknessMap, type AnswerRecord, type FollowUp, type InterviewSession, type SessionQuestion } from '@cc/core';
import { api } from '../lib/api.ts';
import { getSession, readWeakness, sessionDigest, saveSession, useProfile, useSessions, useSettings, writeWeakness } from '../lib/store.ts';
import { runSummary } from '../lib/summaryJob.ts';
import { blockLeave, go } from '../lib/router.ts';
import { AnswerRecorder, handsFreeWaitMs, micErrorMessage, speak, speechRecognitionSupported, stopSpeaking, type RecorderUpdate } from '../lib/recorder.ts';
import { DemoNote } from '../components/DemoNote.tsx';
import { Coach } from '../components/Character.tsx';
import { TypedAnswer, typedRecord } from '../components/TypedAnswer.tsx';
import { askerVoice, prefetchSpeech } from '../lib/voice.ts';
import { measureAnswer } from '../lib/measure.ts';
import { answerModeChosen, prefersTyped, setPrefersTyped } from '../lib/answerMode.ts';
import { InterviewEntrance } from '../components/InterviewEntrance.tsx';
import { AnswerModePick } from '../components/AnswerModePick.tsx';
import { RehearsalSteps } from './goal/Rehearsal.tsx';
import { ScreenPeek } from './ScreenAsk.tsx';
import { GlossaryChips } from './ForeignAsk.tsx';
import { speechRateOf } from '@cc/core';
import { isPtFlow, isPtPresentation, panelAskers, PT_QNA_COUNT, ptPresentationQuestion, ptQnaQuestions, ptReduce, ptResume, startPt, topicFromQuestion, type PtState } from '@cc/core';
import { PtBrief, PtNotesPeek, PtPrep, PtSteps } from '../components/PtStage.tsx';
import { PanelIntro, PanelSeats } from '../components/PanelSeats.tsx';
import { DRIVE_FOLLOW_UP_WAIT_MS, DRIVE_THINKING_LINE, driveMinutesLabel, drivePauseLine, driveResultSpeech, driveResumeNumber, driveResumeQuestion, driveWaitMs, findDriveCommand, fitDriveQuestions, hasAnswerContent, pauseDrive, resumeDrive, startDrive, type CommandHit, type DriveCommand, type DrivePauseReason } from '@cc/core';
import { canKeepScreenOn, CommandListener, driveAudio, keepScreenOn, onAudioInterrupted } from '../lib/drive.ts';
import { driveQueue, driveQueueStart, nativeAnswersToRecord, queueItem, wantsDriveFollowUp, type NativeDriveAnswer } from '@cc/core';
import { nativeAnswerToResult, nativeDrive, nativeDriveSupported, onNativeDrive, speechAudio, startNativeDrive, type NativeDriveState } from '../lib/driveNative.ts';
import { canAskFollowUp, followUpDepth, isEnglish, overlapsUpcoming } from '@cc/core';
import '../story.css';

type Phase = 'ready' | 'asking' | 'recording' | 'thinking' | 'finishing';

const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** 답을 마친 뒤 꼬리질문을 기다리는 최대 시간. 늦으면 꼬리질문 없이 다음 질문으로.
 * 답을 집어 파고드는 꼬리질문은 구독 AI로 16~50초 걸려서 넉넉히 둔다 (기다리는 동안 "기다리지 않고 다음 질문"으로 넘어갈 수 있다) */
const FOLLOW_UP_WAIT_MS = 45_000;
/** PT 발표를 마친 뒤 질의응답 질문을 기다리는 최대 시간. 늦으면 처음 만든 질문으로 */
const PT_QNA_WAIT_MS = 30_000;
/** 꼬리질문 답이면 앞 질문과 답, 면접관이 집은 말을 평가에 함께 보낸다. 막힌 곳을 어떻게 말하면 되는지 앞 답의 사실로 보여 주게 */
function followUpContext(s: InterviewSession, record: AnswerRecord) {
  const probe = record.question.followUp;
  if (!record.question.id.endsWith('-f')) return undefined;
  const parentId = record.question.id.slice(0, -2);
  const parent = s.answers.find((a) => a.questionId === parentId);
  if (!parent) return undefined;
  return { question: parent.question.text, transcript: parent.transcript, quote: probe?.quote ?? null, probe: probe?.probe ?? null };
}

export function InterviewPage({ sessionId }: { sessionId: string }) {
  const initial = getSession(sessionId);
  if (!initial) return <div className="page"><p>면접을 찾을 수 없어요.</p><a href="#/goals">목표로 가기</a></div>;
  return <InterviewRoom key={sessionId} initial={initial} />;
}

function InterviewRoom({ initial }: { initial: InterviewSession }) {
  const [all] = useSessions();
  // 지난 면접에서 정해 둔 한 가지를 이번 면접에 붙여 둔다. 끝나고 보고서에서 지켰는지 알려 준다
  const [session, setSession] = useState<InterviewSession>(() => {
    if (initial.focus || initial.answers.length) return initial;
    const focus = lastNextOne(all, initial.id);
    if (!focus) return initial;
    const next = { ...initial, focus };
    saveSession(next);
    return next;
  });
  const [settings, setSettings] = useSettings();
  const [profile] = useProfile();
  // 운전 연습은 말로 건너뛴 질문이 있을 수 있어서 아직 답하지 않은 첫 질문부터 이어 간다
  const [index, setIndex] = useState(() => (initial.driving ? driveResumeNumber(initial) - 1 : new Set(initial.answers.map((a) => a.questionId)).size));
  const [phase, setPhase] = useState<Phase>('ready');
  const [live, setLive] = useState<RecorderUpdate | null>(null);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState('');
  // 글로 답하기: 마이크를 쓸 수 없거나 소리 내기 어려운 곳에서
  // 서류 합격 직후 첫 연습처럼 글로 시작하라고 정해 둔 면접은 글로 답하기부터
  const [textMode, setTextModeState] = useState(() => (initial.startTyped !== undefined && !initial.answers.length ? initial.startTyped : prefersTyped()));
  // 고른 방법은 다음 면접에도 이어 간다
  const setTextMode = (typed: boolean) => {
    setTextModeState(typed);
    setPrefersTyped(typed);
  };
  const [notice, setNotice] = useState('');
  // 면접장 앞: 처음 연 면접이면 답하는 방법을 확인하고 "면접장 들어가기"로 시작한다.
  // 질문 하나 연습은 빨리 끝나서, 답하는 방법을 이미 골라 뒀으면 바로 질문으로 간다. 이어 하는 면접과 운전 연습도 바로
  const [chosen] = useState(answerModeChosen);
  const [entered, setEntered] = useState(() => initial.status !== 'in-progress' || initial.answers.length > 0 || !!initial.driving || (!!initial.single && chosen));
  const recorder = useRef<AnswerRecorder | null>(null);
  const sessionRef = useRef(session);
  const pendingEval = useRef(0);
  // 면접 마무리: 무엇을 기다리는지, 그만두기, 화면을 떠났는지
  const [finishStep, setFinishStep] = useState<'evals' | 'summary'>('evals');
  const finishCtrl = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const supported = speechRecognitionSupported();
  // PT 면접: 주제를 받는 중인지, 질의응답 질문을 기다리는 중인지
  const [ptLoading, setPtLoading] = useState(false);
  const ptWait = useRef<AbortController | null>(null);

  sessionRef.current = session;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      finishCtrl.current?.abort();
      recorder.current?.cancel();
      stopSpeaking();
      // 운전 연습 중에 화면을 떠나면 그 자리에서 멈춰 둔다. 다시 열면 남은 질문부터
      commands.current?.stop();
      if (nativeOn.current) void nativeDrive.stop();
      const s = sessionRef.current;
      if (s?.driving?.step === 'driving' && s.status === 'in-progress') saveSession({ ...s, driving: pauseDrive(s.driving, 'background') });
      if (s?.driving) {
        void keepScreenOn(false);
        void driveAudio(false);
      }
    };
  }, []);

  const commit = (next: InterviewSession) => {
    sessionRef.current = next;
    saveSession(next);
    setSession(next);
  };

  // ───── 운전하면서: 시작 전에 정하면 화면을 보지 않고 끝까지. 말 명령, 멈춤과 이어 하기 ─────
  const driveOn = !!session.driving;
  const drivePaused = session.driving?.step === 'paused';
  const drivingNow = () => sessionRef.current?.driving?.step === 'driving';
  const drivePausedNow = () => sessionRef.current?.driving?.step === 'paused';
  // 운전 연습은 설정과 상관없이 질문을 읽어 주고 저절로 넘어간다
  const auto = settings.handsFree || driveOn;
  const speakOn = settings.speakQuestions || driveOn;
  const commands = useRef<CommandListener | null>(null);
  const handlingCmd = useRef(false);
  // 이어 하기는 멈춘 뒤 한참 지나 부를 수 있어서 늘 지금 그린 함수를 부른다
  const askRef = useRef<() => Promise<void>>(async () => undefined);
  const resumeRef = useRef<() => Promise<void>>(async () => undefined);
  const listen = (accept: DriveCommand[], onCommand: (c: DriveCommand) => void) => {
    commands.current?.stop();
    commands.current = alive.current ? new CommandListener(accept, onCommand) : null;
  };
  const stopListening = () => {
    commands.current?.stop();
    commands.current = null;
  };

  const pauseDriving = (reason: DrivePauseReason, fromNative = false) => {
    const s = sessionRef.current;
    if (!s?.driving || s.driving.step === 'paused' || s.status !== 'in-progress') return;
    // 아이폰 앱이 진행 중이면 앱이 멈추고 멈춤 안내를 읽은 뒤 "이어서 해"를 듣는다
    if (nativeOn.current) {
      if (!fromNative) void nativeDrive.pause();
      commit({ ...s, driving: pauseDrive(s.driving, reason) });
      return;
    }
    // 말하던 답은 버리고 이 질문부터 다시 한다
    recorder.current?.cancel();
    recorder.current = null;
    setLive(null);
    stopListening();
    stopSpeaking();
    commit({ ...s, driving: pauseDrive(s.driving, reason) });
    if (phaseRef.current !== 'thinking' && phaseRef.current !== 'finishing') setPhase('ready');
    if (reason === 'voice') {
      // 차 안에 그대로 있으면 "이어서 해"로 다시 시작한다 (5분 지나면 마이크를 끈다)
      void speak(drivePauseLine('voice')).then(() => {
        if (alive.current && drivePausedNow()) listen(['resume'], () => void resumeRef.current());
      });
    } else void keepScreenOn(false);
  };

  const resumeDriving = async () => {
    const s = sessionRef.current;
    if (!s?.driving) return;
    stopListening();
    commit({ ...s, driving: resumeDrive(s.driving) });
    void keepScreenOn(true);
    void driveAudio(true);
    // 아이폰 앱: 멈춰 있는 앱 진행을 이어 가고, 앱이 이미 꺼졌으면 남은 질문으로 새로 맡긴다
    if (nativeOn.current && (await nativeDrive.resume())) return;
    if (await nativeDriveSupported()) {
      if (!sessionRef.current!.questions[driveQueueStart(sessionRef.current!)]) return void finish();
      if (await startNative('resume')) return;
    }
    // 꼬리질문을 기다리는 중에 멈췄으면 기다림이 끝나는 대로 다음 질문을 읽는다
    if (phaseRef.current === 'thinking') return;
    if (!sessionRef.current!.questions[indexRef.current]) return void finish();
    await speak('이어서 할게요.');
    await askRef.current();
  };
  resumeRef.current = resumeDriving;

  const startDriving = async () => {
    const s = sessionRef.current!;
    setTextModeState(false);
    setNotice('');
    commit({ ...s, questions: fitDriveQuestions(s.questions, s.answers.length), driving: startDrive() });
    void keepScreenOn(true);
    void driveAudio(true);
    if (await startNative()) return;
    await askRef.current();
  };

  // 말 명령: 답하는 중에 "다음 질문", "다시 질문해 줘", "잠깐 멈춰"
  const onDriveCommand = async (c: DriveCommand, hit?: CommandHit) => {
    if (handlingCmd.current) return;
    handlingCmd.current = true;
    try {
      if (phaseRef.current === 'thinking') {
        if (c === 'next') skipWait();
        if (c === 'pause') pauseDriving('voice');
        return;
      }
      if (c === 'pause') return pauseDriving('voice');
      // 답을 말한 뒤 "다음 질문"이면 답으로 저장한다 (명령은 받아쓰기에서 뺀다)
      // 꼬리질문을 기다리는 동안에도 명령을 받게 끝날 때까지 붙잡지 않는다
      if (c === 'next' && phaseRef.current === 'recording' && hit && hasAnswerContent(hit.answer)) return void stopAnswer();
      recorder.current?.cancel();
      recorder.current = null;
      setLive(null);
      if (c === 'repeat') {
        handlingCmd.current = false;
        return void (await askRef.current());
      }
      // 답하지 않고 넘긴 질문은 답으로 치지 않는다
      if (c === 'next') {
        setPhase('ready');
        setIndex((i) => i + 1);
      }
    } finally {
      handlingCmd.current = false;
    }
  };

  // ───── 아이폰 앱: 화면이 잠기거나 다른 앱을 열어도 앱이 진행한다 (질문 읽기, 녹음, 말 멈춤, 말 명령) ─────
  // 웹은 녹음을 받아 가서 받아쓰고 평가하고, 깨어 있으면 꼬리질문을 붙인다. 화면이 꺼진 동안의 녹음은 다시 켰을 때 한꺼번에
  const nativeOn = useRef(false);
  const nativeSeen = useRef(new Set<string>());
  const nativeHold = useRef('');
  const nativeHeldAt = useRef(0);
  const nativeFinished = useRef(false);
  const nativePulling = useRef<Promise<NativeDriveState | undefined> | null>(null);
  const nativeItems = () => {
    const s = sessionRef.current!;
    return driveQueue(s, driveQueueStart(s), (i) => askerVoice(s.questions, i), `${s.id}.${Date.now()}`);
  };
  const mineNative = (id: string) => id.includes(`#${sessionRef.current!.id}.`);

  const startNative = async (intro?: 'resume'): Promise<boolean> => {
    if (!(await nativeDriveSupported())) return false;
    const s = sessionRef.current!;
    setPhase('asking');
    try {
      await startNativeDrive({
        items: nativeItems(),
        style: s.target.interviewerStyle ?? 'warm',
        lang: s.target.language ?? 'ko',
        intro,
        waitMs: 12_000,
        after: speak('질문을 준비하고 있어요. 잠깐만 기다려 주세요.'),
      });
      nativeOn.current = true;
      nativeFinished.current = false;
      return true;
    } catch {
      nativeOn.current = false;
      setPhase('ready');
      return false;
    }
  };

  // 앱이 꼬리질문을 기다리는 동안 받아 오면 앱 질문 줄에 끼워 넣는다. 앱이 이미 다음으로 갔으면 버린다
  const nativeFollowUp = async (record: AnswerRecord, holdId: string) => {
    try {
      const s0 = sessionRef.current!;
      if (!wantsDriveFollowUp(s0, record.question.id, record.transcript)) return;
      const at = s0.questions.findIndex((q) => q.id === record.question.id);
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), Math.max(3000, nativeHeldAt.current + DRIVE_FOLLOW_UP_WAIT_MS - 6000 - Date.now()));
      const upcoming = s0.questions.slice(at + 1).map((q) => q.text);
      const asked = s0.questions.flatMap((q) => [q.followUp?.quote, q.followUp?.docQuote].filter((x): x is string => !!x));
      const fu = await api.followUp({ provider: s0.provider, target: s0.target, question: record.question, transcript: record.transcript, upcoming, asked, profileDigest: sessionDigest(profile, s0) }, ctrl.signal).catch(() => null);
      window.clearTimeout(timer);
      const text = fu?.followUpQuestion;
      if (!text || nativeHold.current !== holdId || sessionRef.current!.questions.some((q) => q.id === `${record.question.id}-f`) || overlapsUpcoming(text, upcoming)) return;
      const fq: SessionQuestion = {
        id: `${record.question.id}-f`,
        text,
        category: record.question.category,
        intent: `꼬리질문: ${record.question.intent}`,
        traitsProbed: record.question.traitsProbed,
        timeLimitSec: 60,
        fromPastQuestion: false,
        basis: null,
        askedBy: null,
        followUp: { quote: fu?.quote ?? null, probe: fu?.probe ?? null, docQuote: fu?.docQuote ?? null },
      };
      const voice = askerVoice(s0.questions, at);
      const audio = await Promise.race([speechAudio(text, s0.target.interviewerStyle ?? 'warm', voice, s0.target.language ?? 'ko'), new Promise<null>((r) => window.setTimeout(() => r(null), 5000))]);
      if (!(await nativeDrive.insert(holdId, { ...queueItem(fq, voice, `${s0.id}.${Date.now()}`), ...(audio ? { audio } : {}) }))) return;
      const s = sessionRef.current!;
      const pos = s.questions.findIndex((q) => q.id === record.question.id);
      commit({ ...s, questions: [...s.questions.slice(0, pos + 1), fq, ...s.questions.slice(pos + 1)] });
    } finally {
      if (nativeHold.current === holdId) {
        nativeHold.current = '';
        void nativeDrive.release(holdId);
      }
    }
  };

  const recordNative = async (a: NativeDriveAnswer) => {
    const s0 = sessionRef.current!;
    const q = s0.questions.find((x) => x.id === a.questionId);
    if (!q) return;
    const r = nativeAnswerToResult(a);
    const { transcript, rawTranscript, segments, pauses, metrics } = await measureAnswer(r, q.timeLimitSec, '', { driving: true, lang: s0.target.language });
    const base = sessionRef.current!;
    if (base.answers.some((x) => x.questionId === q.id)) return;
    const record: AnswerRecord = { questionId: q.id, question: q, transcript, rawTranscript, segments, pauses, durationMs: r.durationMs, metrics };
    commit({ ...base, answers: [...base.answers, record] });
    void evaluate(record, base.questions.indexOf(q));
    if (nativeHold.current === a.id) await nativeFollowUp(record, a.id);
  };

  /** 앱에 쌓인 녹음을 받아 가 기록에 넣는다. 받는 사이 더 쌓이면 이어서 받는다 */
  const pullNative = (): Promise<NativeDriveState | undefined> =>
    (nativePulling.current ??= (async () => {
      let state: NativeDriveState | undefined;
      try {
        for (let round = 0; round < 10; round++) {
          const got = await nativeDrive.take();
          state = got.state;
          const fresh = (got.answers ?? []).filter((a) => mineNative(a.id) && !nativeSeen.current.has(a.id));
          if (!fresh.length) break;
          const keep = new Set(nativeAnswersToRecord(sessionRef.current!, fresh).map((a) => a.id));
          for (const a of fresh) {
            nativeSeen.current.add(a.id);
            if (keep.has(a.id)) await recordNative(a).catch((e) => console.warn(e));
            else if (nativeHold.current === a.id) {
              nativeHold.current = '';
              void nativeDrive.release(a.id);
            }
            await nativeDrive.ack([a.id]);
          }
        }
      } finally {
        nativePulling.current = null;
      }
      return state;
    })());

  const nativeDone = async () => {
    if (nativeFinished.current) return;
    nativeFinished.current = true;
    // 웹이 깨어 있으면 결과를 정리해서 읽어 준다 (앱은 마무리 말을 읽지 않는다)
    await nativeDrive.hold('done');
    await pullNative();
    nativeOn.current = false;
    void finish();
  };

  // 앱이 알려 주는 진행 단계를 화면에 맞춘다 (운전 중에는 보지 않지만, 세웠을 때 어디까지 했는지 보이게)
  const onNativeState = (st: NativeDriveState) => {
    const s = sessionRef.current;
    if (!nativeOn.current || !s?.driving || s.status !== 'in-progress') return;
    if (st.phase === 'paused') return pauseDriving(st.reason === 'voice' ? 'voice' : 'audio', true);
    if (st.phase === 'idle') return;
    // "이어서 해"로 앱이 다시 시작했으면 화면도 이어 간다
    if (s.driving.step === 'paused') commit({ ...s, driving: resumeDrive(s.driving) });
    const at = s.questions.findIndex((q) => q.id === st.questionId);
    if (at >= 0) setIndex(at);
    setPhase(st.phase === 'recording' ? 'recording' : st.phase === 'asking' ? 'asking' : 'thinking');
  };

  const nativeRef = useRef({ onNativeState, pullNative, nativeDone });
  nativeRef.current = { onNativeState, pullNative, nativeDone };
  useEffect(() => {
    const offs = [
      onNativeDrive('driveState', (d) => nativeRef.current.onNativeState(d as unknown as NativeDriveState)),
      onNativeDrive('driveAnswer', (d) => {
        const id = String(d.id ?? '');
        const s = sessionRef.current;
        if (!nativeOn.current || !s || !mineNative(id)) return;
        void (async () => {
          // 꼬리질문을 받아 볼 답이면 앱에 잠깐 기다려 달라고 한다 (받아쓰기와 꼬리질문 만들기에 시간이 걸린다)
          if (!d.skipped && !String(d.questionId ?? '').includes('-f') && !s.rehearsal && (await nativeDrive.hold(id))) {
            nativeHold.current = id;
            nativeHeldAt.current = Date.now();
          }
          await nativeRef.current.pullNative();
        })();
      }),
      onNativeDrive('driveDone', () => nativeOn.current && void nativeRef.current.nativeDone()),
    ];
    // 화면을 다시 켜면 그동안 쌓인 녹음을 받아 가고, 앱이 다 끝냈으면 결과를 정리한다
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !nativeOn.current) return;
      void nativeRef.current.pullNative().then((st) => {
        if (st?.phase === 'done') void nativeRef.current.nativeDone();
        else if (st) nativeRef.current.onNativeState(st);
      });
    };
    document.addEventListener('visibilitychange', onVisible);
    // 웹 화면이 새로 열렸는데 앱이 이 연습을 진행 중이면 그대로 이어 받는다. 끝난 연습의 남은 녹음도 받아 간다
    void (async () => {
      const s = sessionRef.current;
      if (!s?.driving || s.status !== 'in-progress' || !(await nativeDriveSupported())) return;
      const { state } = await nativeDrive.take();
      if (state && state.phase !== 'idle' && mineNative(state.itemId)) {
        nativeOn.current = true;
        if (state.phase === 'done') return void nativeRef.current.nativeDone();
        nativeRef.current.onNativeState(state);
      }
      await nativeRef.current.pullNative();
    })();
    return () => {
      offs.forEach((off) => off());
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // 앱이 뒤로 가거나 화면이 꺼지거나 오디오가 끊기면 그 자리에서 멈춘다
  useEffect(() => {
    // 앱이 갑자기 꺼져서 멈춤을 저장하지 못했으면 다시 열 때 멈춘 것으로 본다
    const s0 = sessionRef.current;
    if (s0?.driving?.step === 'driving' && s0.status === 'in-progress') commit({ ...s0, driving: pauseDrive(s0.driving, 'background') });
    const onHide = () => {
      // 아이폰 앱이 진행 중이면 화면이 꺼져도 앱이 이어 간다
      if (document.visibilityState === 'hidden' && drivingNow() && !nativeOn.current) pauseDriving('background');
    };
    const onPageHide = () => drivingNow() && !nativeOn.current && pauseDriving('background');
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    const off = onAudioInterrupted(() => drivingNow() && pauseDriving('audio'));
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      off();
    };
  }, []);

  // 핸즈프리: 말한 뒤 조용하면 자동 종료. 목소리 감지로 재면 소음에 속지 않아 더 빨리 넘긴다
  // 운전 중에는 신호나 끼어들기로 말이 끊기기 쉬워 더 넉넉히 기다리고, 말 명령을 먼저 본다
  useEffect(() => {
    if (phase !== 'recording' || !live) return;
    if (drivingNow() && !handlingCmd.current) {
      const hit = findDriveCommand(`${live.transcript} ${live.interim}`);
      // 명령을 말하고 잠깐 조용해지면 처리한다 (말하는 중간에 끊지 않게)
      if (hit.command && hit.command !== 'resume' && live.silentMs > (hit.onlyCommand ? 1000 : 700)) return void onDriveCommand(hit.command, hit);
    }
    if (auto && live.transcript && live.silentMs > (driveOn ? driveWaitMs(live.vad) : handsFreeWaitMs(live.vad))) void stopAnswer();
  }, [live?.silentMs]);

  const question: SessionQuestion | undefined = session.questions[index];
  const total = session.questions.length;

  // 답변 시작과 끝내기는 서로 다른 버튼이라, 단계가 바뀌면 초점이 사라진다.
  // 마지막 초점이 마이크 버튼이었으면 다음에 나타나는 마이크 버튼으로 초점을 옮긴다
  const micRef = useRef<HTMLButtonElement>(null);
  const micFocused = useRef(false);
  useEffect(() => {
    const on = (e: FocusEvent) => {
      micFocused.current = e.target instanceof HTMLElement && e.target.classList.contains('mic');
    };
    document.addEventListener('focusin', on);
    return () => document.removeEventListener('focusin', on);
  }, []);
  useEffect(() => {
    if (!micFocused.current || !micRef.current) return;
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected) micRef.current.focus();
  }, [phase, index, textMode]);

  // 화면을 못 보는 사람에게 지금 단계와 질문 번호, 평가가 왔는지 알린다
  const [liveMsg, setLiveMsg] = useState('');
  useEffect(() => {
    if (phase === 'recording') setLiveMsg('듣고 있어요');
    else if (phase === 'thinking') setLiveMsg('답을 살펴보고 있어요');
    else if (phase === 'asking') setLiveMsg('면접관이 질문하고 있어요');
    else if (phase === 'finishing') setLiveMsg('결과를 정리하고 있어요');
    else if (question) setLiveMsg(`질문 ${index + 1}, 모두 ${total}개 중이에요`);
    else setLiveMsg('모든 질문에 답했어요');
  }, [phase, index, !!question]);
  const feedbackCount = session.answers.filter((a) => a.feedback).length;
  const seenFeedback = useRef(feedbackCount);
  useEffect(() => {
    if (feedbackCount > seenFeedback.current) setLiveMsg('답변 평가가 도착했어요');
    seenFeedback.current = feedbackCount;
  }, [feedbackCount]);

  const ask = async () => {
    if (!question) return;
    setError('');
    const driving = drivingNow();
    if (speakOn || driving) {
      setPhase('asking');
      await speak(question.text, session.target.interviewerStyle, askerVoice(session.questions, index), session.target.language, speechRateOf(session.target));
      // 읽는 동안 화면을 떠났거나 운전 연습을 멈췄으면 녹음을 시작하지 않는다
      if (!alive.current || drivePausedNow()) return;
    }
    if (driving || (!textMode && (auto || !speakOn))) await startAnswer();
    else setPhase('ready');
  };
  askRef.current = ask;

  const startAnswer = async () => {
    if (!alive.current) return;
    setError('');
    stopSpeaking();
    if (drivePausedNow()) return;
    const rec = new AnswerRecorder(setLive, setError, () => drivingNow() && pauseDriving('audio'));
    rec.language = session.target.language ?? 'ko';
    recorder.current = rec;
    try {
      await rec.start();
      setPhase('recording');
    } catch (e) {
      // 마이크를 쓸 수 없으면 멈추지 않고 글로 답하도록 바꾼다
      recorder.current = null;
      if (!alive.current) return;
      // 운전 중에는 글로 답할 수 없으니 멈추고 소리로 알린다
      if (drivingNow()) {
        pauseDriving('audio');
        void speak('마이크를 켜지 못해서 연습을 멈췄어요. 차를 세운 뒤에 다시 시작해 주세요.');
        return;
      }
      // 이번만 글로 바꾼다. 다음 면접은 다시 말로 시작한다
      setTextModeState(true);
      setNotice(`${micErrorMessage(e)} 그동안은 글로 답하도록 바꿨어요.`);
      setPhase('ready');
    }
  };

  const submitTyped = async (text: string, writingMs: number) => {
    if (!question) return;
    stopSpeaking();
    setPhase('thinking');
    const record = typedRecord(question, text, writingMs);
    const base = sessionRef.current!;
    commit({ ...base, answers: [...base.answers, record] });
    await afterAnswer(record, index);
  };

  const stopAnswer = async () => {
    // 아이폰 앱이 녹음 중이면 앱에서 답을 끝낸다
    if (nativeOn.current) return void nativeDrive.endAnswer();
    const rec = recorder.current;
    if (!rec || !question) return;
    recorder.current = null;
    setPhase('thinking');
    const r = await rec.stop();
    const driving = !!sessionRef.current?.driving;
    const { transcript, rawTranscript, segments, pauses, metrics } = await measureAnswer(r, question.timeLimitSec, typed, { driving, lang: session.target.language });
    // 운전 중: 네비 안내나 말 명령만 들어왔으면 답으로 치지 않고 한 번 더 듣는다
    if (driving && !hasAnswerContent(transcript) && !relistened.current.has(question.id)) {
      relistened.current.add(question.id);
      setLive(null);
      if (drivingNow()) await startAnswer();
      else setPhase('ready');
      return;
    }
    const record: AnswerRecord = {
      questionId: question.id,
      question,
      transcript,
      rawTranscript,
      segments,
      pauses,
      durationMs: r.durationMs,
      metrics,
    };
    setTyped('');
    setLive(null);
    const base = sessionRef.current!;
    commit({ ...base, answers: [...base.answers, record] });
    await afterAnswer(record, index);
  };

  const evaluate = async (record: AnswerRecord, atIndex: number) => {
    const s0 = sessionRef.current!;
    pendingEval.current += 1;
    try {
      const fb = await api.evaluate({
        provider: s0.provider,
        target: s0.target,
        insight: s0.insight,
        question: record.question,
        transcript: record.transcript,
        metrics: record.metrics,
        // 이 회사에 쓴 자소서도 함께 보내야 자소서와 다르게 말한 곳을 짚는다
        profileDigest: sessionDigest(profile, s0),
        tone: settings.coachTone,
        typed: record.typed,
        upcoming: s0.questions.slice(atIndex + 1).map((q) => q.text),
        followUpOf: followUpContext(s0, record),
        segments: record.typed ? undefined : record.segments,
        pauses: record.typed ? undefined : record.pauses,
        // 같은 문장을 여러 답에 되풀이했는지 보려고 앞 답들을 함께 보낸다
        earlier: s0.answers.filter((a) => a !== record && !(a.questionId === record.questionId && a.durationMs === record.durationMs)).map((a) => ({ transcript: a.transcript, typed: a.typed })),
      });
      const s = sessionRef.current!;
      const answers = s.answers.map((a) => (a === record || (a.questionId === record.questionId && a.durationMs === record.durationMs) ? { ...a, feedback: fb } : a));
      commit({ ...s, answers });
    } catch (e) {
      const s = sessionRef.current!;
      commit({ ...s, answers: s.answers.map((a) => (a.questionId === record.questionId && a.durationMs === record.durationMs ? { ...a, feedbackError: (e as Error).message } : a)) });
    } finally {
      pendingEval.current -= 1;
    }
  };

  // 답을 마치면: 평가 전체는 뒤에서 돌리고, 꼬리질문만 잠깐(최대 15초) 기다린다.
  // 늦으면 꼬리질문 없이 다음 질문으로 넘어간다 (답할 때마다 1분씩 기다리지 않게)
  const waitingFor = useRef(-1);
  const relistened = useRef(new Set<string>());
  const afterAnswer = async (record: AnswerRecord, atIndex: number) => {
    if (isPtPresentation(record.question)) return afterPresentation(record, atIndex);
    void evaluate(record, atIndex);
    waitingFor.current = atIndex;
    const s0 = sessionRef.current!;
    let fu: FollowUp | null = null;
    // 꼬리질문은 원 질문 하나에 하나, 영어 연습은 꼬리질문의 답에 한 번 더(둘까지).
    // 전날 30분 연습은 질문 5개로 시간을 맞춰서 붙이지 않고, 운전 중에는 25분에 맞춰 하나만
    const english = isEnglish(s0.target);
    const depth = followUpDepth(record.question.id);
    if (!s0.single && canAskFollowUp(record.question.id, { english, rehearsal: !!s0.rehearsal || s0.drill === 'story', driving: drivingNow() }) && countSyllables(record.transcript) >= 10) {
      const ctrl = new AbortController();
      // 운전 중에는 말없이 오래 기다리지 않게 짧게. 기다리는 동안 소리로 알려 주고 "다음 질문"을 듣는다
      const driving = drivingNow();
      const timer = window.setTimeout(() => ctrl.abort(), driving ? DRIVE_FOLLOW_UP_WAIT_MS : FOLLOW_UP_WAIT_MS);
      if (driving)
        void speak(DRIVE_THINKING_LINE).then(() => {
          if (alive.current && waitingFor.current === atIndex && drivingNow()) listen(['next', 'pause'], (c) => void onDriveCommand(c));
        });
      try {
        const upcoming = s0.questions.slice(atIndex + 1).map((q) => q.text);
        // 이 면접에서 이미 파고든 말은 다시 집지 않게
        const asked = s0.questions.flatMap((q) => [q.followUp?.quote, q.followUp?.docQuote].filter((x): x is string => !!x));
        // 두 번째 꼬리질문은 앞 꼬리질문과 다른 종류로 묻게 앞 종류를 넘긴다
        const prevProbe = depth > 0 ? (record.question.followUp?.probe ?? null) : undefined;
        // 내 서류를 함께 보내 답에 없는 숫자를 "자소서엔 ~라고 쓰셨는데"로 잇게 한다
        fu = await api.followUp({ provider: s0.provider, target: s0.target, question: record.question, transcript: record.transcript, upcoming, asked, prevProbe, profileDigest: sessionDigest(profile, s0) }, ctrl.signal);
      } catch {
        fu = null;
      } finally {
        window.clearTimeout(timer);
        // 기다리는 사이 멈췄으면 "이어서 해"를 듣는 중이라 끄지 않는다
        if (driving && !drivePausedNow()) stopListening();
      }
    }
    // "기다리지 않고 다음 질문"을 눌렀으면 늦게 온 꼬리질문은 버린다
    if (waitingFor.current !== atIndex) return;
    waitingFor.current = -1;
    const s = sessionRef.current!;
    const upcoming = s.questions.slice(atIndex + 1).map((q) => q.text);
    const text = fu?.followUpQuestion ?? null;
    if (text && !s.questions.some((q) => q.id === `${record.question.id}-f`) && !overlapsUpcoming(text, upcoming)) {
      const fq: SessionQuestion = {
        id: `${record.question.id}-f`,
        text,
        category: record.question.category,
        intent: record.question.intent.startsWith('꼬리질문: ') ? record.question.intent : `꼬리질문: ${record.question.intent}`,
        traitsProbed: record.question.traitsProbed,
        timeLimitSec: 60,
        fromPastQuestion: false,
        basis: null,
        askedBy: null,
        followUp: { quote: fu?.quote ?? null, probe: fu?.probe ?? null, docQuote: fu?.docQuote ?? null },
      };
      commit({ ...s, questions: [...s.questions.slice(0, atIndex + 1), fq, ...s.questions.slice(atIndex + 1)] });
    }
    setPhase((p) => (p === 'thinking' ? 'ready' : p));
    setIndex((i) => Math.max(i, atIndex + 1));
  };

  // ───── PT 면접: 주제 보기 → 준비 → 발표 → 질의응답. 단계는 session.pt에 저장해 나갔다 와도 이어 간다 ─────
  const setPt = (next: PtState) => commit({ ...sessionRef.current!, pt: next });
  const setupPt = async () => {
    const s0 = sessionRef.current!;
    setPtLoading(true);
    const seed = s0.questions[0];
    const topic = await api.ptTopic({ provider: s0.provider, target: s0.target, insight: s0.insight, seed: seed?.text }).catch(() => topicFromQuestion(seed, s0.target.role));
    setPtLoading(false);
    // 받는 사이 화면을 떠났으면 다음에 열 때 다시 고른다
    if (!alive.current) return;
    const pt = startPt({ topic, company: s0.target.company, questions: s0.questions });
    commit({ ...sessionRef.current!, pt, questions: [ptPresentationQuestion(pt)] });
    setIndex(0);
  };
  // 발표를 마치면: 평가는 뒤에서 돌리고, 발표 내용으로 질의응답 질문을 받는다. 늦거나 못 받으면 처음 만든 질문으로 묻는다
  const afterPresentation = async (record: AnswerRecord, atIndex: number, evaluateToo = true) => {
    if (evaluateToo) void evaluate(record, atIndex);
    const s0 = sessionRef.current!;
    if (!s0.pt) return;
    const ctrl = new AbortController();
    ptWait.current = ctrl;
    const timer = window.setTimeout(() => ctrl.abort(), PT_QNA_WAIT_MS);
    let fromAi: string[] = [];
    try {
      if (countSyllables(record.transcript) >= 10) fromAi = (await api.ptQna({ provider: s0.provider, target: s0.target, topic: s0.pt.topic, transcript: record.transcript, count: PT_QNA_COUNT }, ctrl.signal)).questions;
    } catch {
      fromAi = [];
    } finally {
      window.clearTimeout(timer);
      ptWait.current = null;
    }
    const s = sessionRef.current!;
    if (s.pt?.step !== 'present') return;
    commit({ ...s, questions: [...s.questions.slice(0, atIndex + 1), ...ptQnaQuestions(fromAi, s.pt.spare)], pt: ptReduce(s.pt, { type: 'qnaReady' }) });
    setPhase((p) => (p === 'thinking' ? 'ready' : p));
    setIndex((i) => Math.max(i, atIndex + 1));
  };
  useEffect(() => {
    const s = sessionRef.current;
    if (!isPtFlow(s)) return;
    if (!s.pt) return void setupPt();
    // 준비 중에 나갔다가 준비 시간이 지나서 돌아오면 발표로
    const pt = ptResume(s.pt);
    if (pt !== s.pt) {
      commit({ ...s, pt });
      toast('준비 시간이 끝났어요', '이제 발표를 시작해 볼까요?');
    }
    // 발표를 마치고 질의응답 질문을 받기 전에 나갔으면 다시 받는다
    const presented = s.answers.find((a) => isPtPresentation(a.question));
    if (pt.step === 'present' && presented) {
      setIndex(0);
      setPhase('thinking');
      void afterPresentation(presented, 0, false);
    }
  }, []);

  // 녹음 중이거나 평가를 기다리는 동안은 나가기와 새로고침 전에 한 번 더 묻는다
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const indexRef = useRef(index);
  indexRef.current = index;
  const isBusy = () => phaseRef.current === 'recording' || phaseRef.current === 'thinking' || phaseRef.current === 'finishing' || pendingEval.current > 0;
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!isBusy()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    // 뒤로 가기(브라우저, 안드로이드 뒤로 버튼)로 주소가 바뀔 때도 녹음, 평가 중이면 먼저 묻는다
    const unblock = blockLeave(() => (isBusy() ? leaveMessage() : null));
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      unblock();
    };
  }, []);
  const leaveMessage = () => (phaseRef.current === 'recording' ? '지금 말하던 답은 저장되지 않아요. 나갈까요?' : '아직 답변을 평가하고 있어요. 나가면 이 답은 다음에 다시 열 때 평가해요. 나갈까요?');
  const leave = () => {
    if (isBusy() && !confirm(leaveMessage())) return;
    go(session.goalId ? `goal/${session.goalId}${session.rehearsal ? '/rehearsal' : ''}` : isDrill(session) ? 'practice' : 'today', { force: true });
  };

  // 평가를 기다리다 나갔거나 새로고침한 답은 다시 열 때 평가한다
  const reEvaluated = useRef(false);
  useEffect(() => {
    if (initial.status !== 'in-progress' || reEvaluated.current) return;
    reEvaluated.current = true;
    initial.answers.forEach((a) => {
      if (a.feedback || a.feedbackError) return;
      const at = initial.questions.findIndex((q) => q.id === a.questionId);
      if (at >= 0) void evaluate(a, at);
    });
  }, []);

  const skipWait = () => {
    // 아이폰 앱이 꼬리질문을 기다리는 중이면 기다리지 않고 다음 질문으로
    if (nativeOn.current) return void (nativeHold.current && nativeDrive.release(nativeHold.current));
    // PT 발표 뒤면 기다리지 않고 처음 만든 질문으로 질의응답을 시작한다
    if (ptWait.current) return ptWait.current.abort();
    waitingFor.current = -1;
    setPhase('ready');
    setIndex((i) => i + 1);
  };

  const finish = async () => {
    // 질문 하나 연습은 답하자마자 저절로 끝내서, 버튼과 겹쳐 두 번 끝내지 않게 막는다
    if (finishCtrl.current && !finishCtrl.current.signal.aborted) return;
    // 멈춘 운전 연습을 여기서 끝내면 앱 진행도 끈다
    if (nativeOn.current) {
      nativeOn.current = false;
      void nativeDrive.stop();
    }
    const ctrl = new AbortController();
    finishCtrl.current = ctrl;
    setPhase('finishing');
    setFinishStep('evals');
    const driving = !!sessionRef.current?.driving;
    stopListening();
    if (driving) void speak('마지막 질문까지 끝났어요. 결과를 정리하고 있어요. 1분쯤 걸려요.');
    // 진행 중인 평가가 끝날 때까지 잠깐 기다린다 (최대 60초)
    for (let i = 0; i < 120 && pendingEval.current > 0 && !ctrl.signal.aborted; i++) await new Promise((r) => setTimeout(r, 500));
    const s0 = sessionRef.current!;
    // 이번 면접 결과로 약점 지도 갱신 (질문마다 첫 시도만)
    const firsts = s0.answers.filter((a, i, arr) => arr.findIndex((b) => b.questionId === a.questionId) === i);
    const weakness = updateWeaknessMap(readWeakness(), firsts);
    writeWeakness(weakness);
    // 다음 면접에서 고칠 한 가지를 정해 둔다. 다음 면접을 시작할 때 다시 보여 준다. 정리를 받으면 AI가 정한 행동으로 바꾼다
    commit({ ...sessionRef.current!, nextOne: decideNextOne(s0, weakness) ?? undefined });
    // 운전 중이나 전날 30분 연습이 아니면 전체 정리를 기다리지 않는다. 보고서를 바로 열고 정리는 뒤에서 받아 채운다 (summaryJob)
    if (!driving && !s0.rehearsal && s0.provider !== 'demo' && !ctrl.signal.aborted) {
      commit({ ...sessionRef.current!, status: 'completed' });
      void runSummary(s0.id);
      if (!alive.current) return;
      toast('모의면접 끝! 수고했어요', '고칠 점은 정리되는 대로 보고서에 채워 드릴게요');
      return go(`report/${s0.id}`, { force: true });
    }
    let summarized = false;
    // 질문 하나만 답하는 연습은 답 평가만으로 결과를 보여 준다. 전체 정리를 1분씩 기다리지 않는다
    if (!ctrl.signal.aborted && !s0.single) {
      setFinishStep('summary');
      // 운전 중에는 결과를 읽어 줄 때까지 너무 오래 기다리지 않게 1분에서 끊는다 (자세한 정리는 보고서에서 다시 받을 수 있다)
      if (driving) window.setTimeout(() => ctrl.abort(), 60_000);
      try {
        const summary = await api.summary(s0.provider, s0.target, s0.insight, s0.answers, settings.coachTone, ctrl.signal);
        const done = { ...sessionRef.current!, summary, status: 'completed' as const };
        commit({ ...done, nextOne: decideNextOne(done, weakness) ?? undefined });
        summarized = true;
      } catch (e) {
        if ((e as Error).name !== 'AbortError') console.warn(e);
      }
    }
    if (!summarized) commit({ ...sessionRef.current!, status: 'completed' });
    // 전날 30분 연습이면 결과 보기 단계로 넘어간다
    if (sessionRef.current!.rehearsal) commit({ ...sessionRef.current!, rehearsal: { ...sessionRef.current!.rehearsal, step: 'result' } });
    // 다른 화면으로 떠났으면 보고서로 끌고 가지 않는다
    if (!alive.current) return;
    // 운전 중이면 점수와 고칠 점 하나만 짧게 읽어 준다. 자세한 보고서는 나중에
    if (driving) {
      await speak(driveResultSpeech(sessionRef.current!));
      void keepScreenOn(false);
      void driveAudio(false);
      if (!alive.current) return;
    }
    if (s0.single) toast('답했어요', '바로 결과를 보여 드릴게요');
    else if (summarized) toast('모의면접 끝! 수고했어요', '결과를 정리했어요');
    else if (ctrl.signal.aborted) toast('모의면접 끝! 수고했어요', '전체 정리는 보고서에서 다시 할 수 있어요');
    else toast('전체 정리를 하지 못했어요', '보고서에서 "전체 정리하기"를 눌러 주세요');
    go(s0.rehearsal && s0.goalId ? `goal/${s0.goalId}/rehearsal` : `report/${s0.id}`, { force: true });
  };

  // 질문 하나만 답하는 연습은 답하자마자 결과로 간다 ("보고서 보기"를 한 번 더 누르지 않게)
  useEffect(() => {
    if (session.single && !question && session.status !== 'completed' && session.answers.length) void finish();
  }, [question, session.single]);

  // 지금 질문과 다음 질문의 목소리를 미리 만들어 둔다 (구글 목소리는 만드는 데 시간이 걸린다)
  useEffect(() => {
    if (!speakOn) return;
    for (const k of [index, index + 1]) {
      const q = session.questions[k];
      if (q) void prefetchSpeech(q.text, session.target.interviewerStyle, askerVoice(session.questions, k), session.target.language);
    }
  }, [index, session.questions.length]);

  // 다음 질문으로 넘어가면 면접관이 질문을 읽어준다 (핸즈프리가 아닐 때는 녹음은 사용자가 시작)
  useEffect(() => {
    if (!auto && speakOn && phase === 'ready' && question && index > 0) void speak(question.text, session.target.interviewerStyle, askerVoice(session.questions, index), session.target.language, speechRateOf(session.target));
  }, [index]);

  // 핸즈프리: 다음 질문 자동 진행
  useEffect(() => {
    // 운전 연습을 멈춘 동안은 넘어가지 않는다. 아이폰 앱이 진행할 때는 앱이 넘긴다
    if (drivePaused || nativeOn.current) return;
    if (auto && phase === 'ready' && question && index > 0) void ask();
    if (auto && phase === 'ready' && !question && (session.answers.length || driveOn)) void finish();
  }, [index, phase]);

  // 들어가면 면접관이 첫 질문을 읽는다. 핸즈프리면 읽고 나서 바로 녹음까지
  const onEntered = () => {
    setEntered(true);
    if (!question || isPtFlow(session)) return;
    if (auto) void ask();
    else if (speakOn) void speak(question.text, session.target.interviewerStyle, askerVoice(session.questions, index), session.target.language, speechRateOf(session.target));
  };

  if (!entered)
    return (
      <div className="room">
        {session.rehearsal && <RehearsalSteps step="answer" />}
        <div className="room-top">
          <button className="btn btn--ghost btn--sm" onClick={leave}>
            <X size={16} /> 나가기
          </button>
        </div>
        <InterviewEntrance session={session} typed={textMode} chosen={chosen} preset={initial.startTyped !== undefined} onMode={setTextMode}
          onMicFallback={() => {
            setPrefersTyped(false);
            setTextModeState(true);
          }}
          onEntered={onEntered} />
      </div>
    );

  const answeredIds = new Set(session.answers.map((a) => a.questionId));
  const limitMs = (question?.timeLimitSec ?? 90) * 1000;
  const elapsed = live?.elapsedMs ?? 0;
  const over = elapsed > limitMs;
  // PT 면접에서 발표 전 단계(주제 받기, 주제 보기, 준비)는 따로 그린다
  const pt = session.pt;
  const ptScreen = !isPtFlow(session) ? null : !pt ? (
    <>
      <div className="loader" />
      <h2>발표 주제를 고르고 있어요</h2>
      <p className="muted">{ptLoading ? '주제와 자료를 한 묶음으로 준비해요. 30초쯤 걸려요.' : '잠시만요.'}</p>
    </>
  ) : pt.step === 'brief' ? (
    <PtBrief pt={pt} onChange={setPt} />
  ) : pt.step === 'prep' ? (
    <PtPrep pt={pt} sessionId={session.id} onChange={setPt} />
  ) : null;
  const panel = panelAskers(session.questions).length >= 2;

  return (
    <div className="room">
      <p className="sr-only" role="status" aria-live="polite">
        {liveMsg}
      </p>
      {session.rehearsal && <RehearsalSteps step="answer" />}
      {pt && <PtSteps step={pt.step} />}
      <div className="room-top">
        <button className="btn btn--ghost btn--sm" onClick={leave}>
          <X size={16} /> 나가기
        </button>
        <div className="room-title">
          {session.target.company} {session.target.role}
        </div>
        <div className="progress-dots">
          {session.questions.map((q, i) => (
            <span key={q.id} className={`pd ${answeredIds.has(q.id) ? 'done' : ''} ${i === index ? 'cur' : ''} ${q.id.includes('-f') ? 'follow' : ''}`} />
          ))}
        </div>
      </div>

      {phase === 'finishing' ? (
        <div className="room-center">
          <div className="loader" />
          <h2>결과를 정리하고 있어요</h2>
          <p className="muted">{finishStep === 'evals' ? '마지막 답변 평가를 기다리고 있어요. 1분 안에 끝나요.' : '답변을 모아 고칠 점을 정리하고 있어요. 1~2분 걸려요.'}</p>
          <button className="btn btn--ghost btn--sm" onClick={() => finishCtrl.current?.abort()}>
            기다리지 않고 보고서 보기
          </button>
        </div>
      ) : drivePaused && question ? (
        <div className="room-center drive-paused">
          <span className="drive-icon">
            <Car size={36} />
          </span>
          <h2>{driveResumeQuestion(session)}</h2>
          <p className="muted">운전하면서 하던 연습이에요. 이어서 하면 질문을 다시 읽어 드려요.</p>
          {session.driving?.reason === 'voice' && supported && <p className="muted small">차 안이면 "이어서 해"라고 말해도 돼요.</p>}
          <button className="btn btn--primary btn--lg" onClick={() => void resumeDriving()}>
            <Car size={18} /> 이어서 하기
          </button>
          {session.answers.length > 0 && (
            <button className="btn btn--ghost btn--sm" onClick={finish}>
              여기까지 하고 보고서 보기
            </button>
          )}
        </div>
      ) : ptScreen ? (
        <div className="room-center">{ptScreen}</div>
      ) : !question ? (
        <div className="room-center">
          <h2>모든 질문에 답했어요</h2>
          <p className="muted">{session.answers.length}개 질문에 답했어요. 결과를 정리해 볼까요?</p>
          <button className="btn btn--primary btn--lg" onClick={finish}>
            보고서 보기
          </button>
        </div>
      ) : (
        <div className="room-center">
          {/* 면접관 코치: 묻는 동안은 고개를 갸웃, 답하는 동안은 받아 적는다 */}
          <span className="room-coach">
            <Coach pose={phase === 'recording' ? 'note' : 'think'} size={150} />
          </span>
          {/* 다대일: 면접관 자리와 지금 묻는 사람 */}
          <PanelSeats questions={session.questions} index={index} speaking={phase === 'asking'} />
          {index === 0 && session.answers.length === 0 && <PanelIntro questions={session.questions} />}
          <div className="q-meta">
            {isPtPresentation(question) ? '발표' : pt ? `질의응답 ${index} / ${total - 1}` : `질문 ${index + 1} / ${total}`}
            {question.id.includes('-f') && <span className="badge badge--follow">꼬리질문</span>}
            {question.basis && !isDrill(session) && <span className="badge badge--ok">{session.target.company} 맞춤</span>}
            {question.askedBy && !panel && <span className="badge badge--rec">{question.askedBy}</span>}
            <span className="muted"> {question.timeLimitSec >= 120 && question.timeLimitSec % 60 === 0 ? `${question.timeLimitSec / 60}분` : `${question.timeLimitSec}초`} 안에</span>
          </div>
          {/* 꼬리질문이 내 답의 어느 말을 듣고 묻는지 */}
          {question.followUp?.quote && <p className="follow-heard">내 답에서 "{question.followUp.quote}"</p>}
          <h1 className="q-text">{question.text}</h1>
          {/* 외국인 지원자 질문 연습: 어려울 만한 단어를 누르면 쉬운 한국어 풀이 */}
          {question.glossary?.length ? <GlossaryChips key={question.id} words={question.glossary} /> : null}
          {question.basis && <p className="basis">{question.basis}</p>}
          {/* 내 화면으로 포트폴리오 면접: 이 질문이 짚는 화면 (이 기기에 그림이 있을 때만) */}
          {session.drill === 'screens' && <ScreenPeek sessionId={session.id} screen={screenOfQuestion(question.id)} />}
          {/* 1분 답 연습: 처음엔 보면서, 다음부터는 접어 두고 */}
          {session.drill === 'story' && storyAnswerOf(session.target.storyContext) && (
            <details key={index} className="story-peek" open={index === 0}>
              <summary>내 1분 답 보기</summary>
              <p>{storyAnswerOf(session.target.storyContext)}</p>
            </details>
          )}
          {pt && isPtPresentation(question) && (phase === 'ready' || phase === 'recording') && <PtNotesPeek pt={pt} sessionId={session.id} />}
          {session.focus && phase !== 'recording' && (
            <div className="focus-pill">
              <span className="focus-pill-tag">지난번에 정한 것</span>
              <strong>{session.focus.title}</strong>
            </div>
          )}

          {phase === 'recording' && (
            <>
              <div className={`timer ${over ? 'over' : ''}`}>
                {fmt(elapsed)} <span className="muted">/ {fmt(limitMs)}</span>
              </div>
              <div className="timebar">
                <div className="timebar-fill" style={{ width: `${Math.min(100, (elapsed / limitMs) * 100)}%` }} />
              </div>
              <div className="level">
                <div className="level-fill" style={{ transform: `scaleX(${Math.min(1, (live?.level ?? 0) * 12)})` }} />
              </div>
              <p className="live-transcript">
                {live?.transcript} <span className="interim">{live?.interim}</span>
                {!live?.transcript && !live?.interim && <span className="muted">듣고 있어요… 편하게 말해 보세요.</span>}
              </p>
              {!supported && (
                <textarea rows={4} value={typed} aria-label="말한 내용 적기" placeholder="이 브라우저는 음성 인식을 지원하지 않아요. 말한 내용을 직접 적어 주세요(시간과 말 끊김은 그대로 재요)." onChange={(e) => setTyped(e.target.value)} />
              )}
              <button ref={micRef} className="mic mic--on" onClick={stopAnswer} aria-label="답변 끝내기">
                <Square size={30} fill="currentColor" />
              </button>
              <p className="muted small">
                {driveOn
                  ? `운전 모드예요. ${driveWaitMs(!!live?.vad) / 1000}초 동안 말이 없으면 다음으로 넘어가요`
                  : `답변을 마치면 눌러 주세요${settings.handsFree ? `. ${handsFreeWaitMs(!!live?.vad) / 1000}초 동안 말이 없으면 자동으로 넘어가요` : ''}`}
              </p>
            </>
          )}

          {phase === 'asking' && <p className="muted">면접관이 질문하고 있어요</p>}

          {phase === 'thinking' && (
            <div className="stack center">
              <div className="loader small" />
              <p className="muted">{isPtPresentation(question) ? '면접관이 발표를 듣고 물어볼 질문을 고르고 있어요.' : '면접관이 답변을 듣고 있어요. 꼬리질문이 이어질 수 있어요.'}</p>
              <button className="btn btn--ghost btn--sm" onClick={skipWait}>
                기다리지 않고 다음 질문
              </button>
            </div>
          )}

          {phase === 'ready' && (
            <AnswerModePick
              compact={session.answers.length > 0 || answerModeChosen()}
              typed={textMode}
              onChange={(typed) => {
                setTextMode(typed);
                setNotice('');
              }}
            />
          )}

          {phase === 'ready' && textMode && (
            <>
              <TypedAnswer key={question.id} hint={false} onSubmit={submitTyped} demoQuestion={question.text} />
              {notice && <p className="muted small typed-note">{notice}</p>}
              <DemoNote what={isDrill(session) ? '답변 내용 평가와 꼬리질문을 받아요' : '이 회사 질문과 꼬리질문을 받아요'} />
            </>
          )}

          {phase === 'ready' && !textMode && (
            <>
              <button ref={micRef} className="mic" onClick={startAnswer} aria-label="답변 시작하기">
                <Mic size={42} strokeWidth={2.4} />
              </button>
              <div className="row center">
                <button className="btn btn--ghost btn--sm" onClick={() => speak(question.text, session.target.interviewerStyle, askerVoice(session.questions, index), session.target.language, speechRateOf(session.target))}>
                  <Volume2 size={16} /> 질문 다시 듣기
                </button>
                {index === session.answers.length && session.answers.length === 0 && settings.handsFree && (
                  <button className="btn btn--sm" onClick={ask}>
                    핸즈프리 시작
                  </button>
                )}
              </div>
              <p className="muted small">버튼을 누르고 실제 면접처럼 소리 내어 답해 보세요. 녹음은 저장하지 않아요.</p>
              <DemoNote what={isDrill(session) ? '답변 내용 평가와 꼬리질문을 받아요' : '이 회사 질문과 꼬리질문을 받아요'} />
            </>
          )}
          {/* 운전 모드는 첫 질문 전에만, 주요 버튼(마이크) 아래에 접어 둔다 */}
          {phase === 'ready' && index === 0 && session.answers.length === 0 && !driveOn && !pt && (
            <DriveStart questions={session.questions} commandsWork={supported} onStart={() => void startDriving()} />
          )}
          {error && <div className="alert">{error}</div>}
        </div>
      )}

      <div className="room-bottom">
        {driveOn && !drivePaused && phase !== 'finishing' && question && (
          <button className="btn btn--ghost btn--sm" onClick={() => pauseDriving('voice')}>
            <Pause size={16} /> 잠깐 멈추기
          </button>
        )}
        {/* 면접에 집중하게 진행 방식은 접어 둔다. 설정에서도 바꿀 수 있다 */}
        {!driveOn && phase !== 'recording' && (
          <details className="room-opts">
            <summary>진행 방식</summary>
            <div className="room-opts-body">
              <label className="toggle">
                <input type="checkbox" checked={settings.speakQuestions} onChange={(e) => setSettings({ ...settings, speakQuestions: e.target.checked })} /> 질문 읽어주기
              </label>
              <label className="toggle">
                <input type="checkbox" checked={settings.handsFree} onChange={(e) => setSettings({ ...settings, handsFree: e.target.checked })} /> 핸즈프리 (자동 진행)
              </label>
            </div>
          </details>
        )}
        {session.answers.length > 0 && question && phase === 'ready' && (
          <button className="btn btn--ghost btn--sm" onClick={finish}>
            여기까지 하고 보고서 보기
          </button>
        )}
      </div>
    </div>
  );
}

/** 시작 화면의 "운전하면서 하기". 시작 전에 다 정해 두면 화면을 보지 않고 끝까지 간다 */
function DriveStart({ questions, commandsWork, onStart }: { questions: SessionQuestion[]; commandsWork: boolean; onStart: () => void }) {
  const fit = fitDriveQuestions(questions);
  // 아이폰 앱은 화면이 잠겨도 질문이 이어진다
  const [lockOk, setLockOk] = useState(false);
  useEffect(() => {
    void nativeDriveSupported().then(setLockOk);
  }, []);
  return (
    <details className="drive-start">
      <summary className="drive-start-head">
        <span className="drive-icon">
          <Car size={22} />
        </span>
        <div className="grow">
          <strong>운전하면서 하기</strong>
          <span className="muted small">
            {' '}
            {driveMinutesLabel(fit)}, 질문 {fit.length}개
          </span>
        </div>
        <ChevronDown size={18} className="drive-start-chev" />
      </summary>
      <ul className="drive-start-list small">
        <li>질문을 읽어 드리고, 말이 멈추면 다음 질문으로 넘어가요.</li>
        {commandsWork ? <li>"다음 질문", "다시 질문해 줘", "잠깐 멈춰", "이어서 해"로 말해서 조작해요.</li> : <li>이 기기는 말 명령을 알아듣지 못해요. 말이 멈추면 저절로 넘어가요.</li>}
        <li>도착해서 멈추면 다음에 그 질문부터 이어서 해요.</li>
        <li>끝나면 점수와 고칠 점 하나를 읽어 드려요. 자세한 건 나중에 보고서에서 봐요.</li>
      </ul>
      <p className="drive-start-note small">
        {lockOk
          ? '출발 전에 시작하세요. 화면이 잠기거나 다른 앱을 열어도 질문이 이어져요.'
          : `출발 전에 시작하고, 화면을 켜 둔 채 거치대에 두세요.${canKeepScreenOn() ? '' : ' 이 기기는 화면이 저절로 꺼질 수 있어요. 자동 잠금을 꺼 두면 끊기지 않아요.'}`}
      </p>
      <button className="btn" onClick={onStart}>
        <Car size={18} /> 운전 모드로 시작
      </button>
    </details>
  );
}
