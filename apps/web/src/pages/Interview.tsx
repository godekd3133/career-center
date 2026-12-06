import { toast } from '../lib/celebrate.ts';
import { Car, ChevronDown, Mic, Pause, Square, Volume2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { countSyllables, decideNextOne, isDrill, screenOfQuestion, storyAnswerOf, lastNextOne, type AnswerRecord, type FollowUp, type InterviewSession, type SessionQuestion } from '@cc/core';
import { api, SKIPPED_MESSAGE, skippedOf } from '../lib/api.ts';
import { getSession, sessionDigest, saveSession, useProfile, useSessions, useSettings } from '../lib/store.ts';
import { runSummary } from '../lib/summaryJob.ts';
import { blockLeave, go } from '../lib/router.ts';
import { AnswerRecorder, handsFreeWaitMs, micErrorMessage, shouldAutoStop, speak, speechRecognitionSupported, stopSpeaking, unlockAudio, type RecorderUpdate } from '../lib/recorder.ts';
import { saveAnswerAudio } from '../lib/answerAudio.ts';
import { applyFinishWeakness, attemptOf, evaluateArgs, evaluateWithRetry, sameAnswer, settleLateWeakness } from '../lib/answerEval.ts';
import { answerKeyterms } from '../lib/keyterms.ts';
import { ReverseTurn, wantsReverseTurn } from '../components/ReverseTurn.tsx';
import { DemoNote } from '../components/DemoNote.tsx';
import { Coach } from '../components/Character.tsx';
import { InterviewFinale, type FinaleStep } from '../components/InterviewFinale.tsx';
import { TypedAnswer, typedRecord } from '../components/TypedAnswer.tsx';
import { askerVoice, prefetchSpeech } from '../lib/voice.ts';
import { measureAnswer } from '../lib/measure.ts';
import { evalFailedOffline, ownSession, pendingDevice, sttMissedOffline } from '../lib/pendingResume.ts';
import { isPending, PENDING_EVAL_ERROR, withPending } from '../lib/pendingAnswers.ts';
import { OfflineLine } from '../components/PendingAnswer.tsx';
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
import { followUpDepth, followUpKind, followUpRulesFor, isEnglish, keepDigging, maxFollowUps, overlapsUpcoming, FOLLOW_UP_DEPTH_LABEL, type FollowUpDepthSetting } from '@cc/core';
import { AI_KIND_LABEL, aiQuestionKind, interviewTiming, wantsThinkTime } from '@cc/core';
import { answerCut, cutToastBody, listenOnlyAvailable, silenceStopOn } from '@cc/core';
import { useAnswerPrefs } from '../lib/answerPrefs.ts';
import { AnswerTimeOptions } from '../components/AnswerTimeOptions.tsx';
import { ListenOnlyQuestion } from '../components/ListenOnlyQuestion.tsx';
import '../story.css';
import '../aiInterview.css';
import { CameraPreview, type CameraHandle } from '../components/CameraPractice.tsx';

type Phase = 'ready' | 'asking' | 'pondering' | 'recording' | 'thinking' | 'finishing';

const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** 답을 마친 뒤 꼬리질문을 기다리는 최대 시간. 늦으면 꼬리질문 없이 다음 질문으로 넘어간다 (실제 면접관도 오래 뜸 들이지 않는다).
 * 녹음을 멈추자마자 기기 받아쓰기 글로 미리 묻기 시작해서, 서버 받아쓰기를 기다리는 시간만큼 먼저 받아 둔다 */
const FOLLOW_UP_WAIT_MS = 12_000;
/** 답이 짧을 때 AI 없이 바로 묻는 부드러운 꼬리질문 (서버 GENTLE_PROBE와 같은 말) */
const GENTLE_PROBE_TEXT = '천천히 하셔도 괜찮아요. 그때 있었던 일 하나만 예로 들어 말씀해 주시겠어요?';
const WRAP_UP_LINE = '정리해서 말씀해 주시겠어요?';
// 저절로 마치는 시점(답 시간)과 생각할 시간은 답하기 설정을 따른다 (lib/answerPrefs.ts, core interviewTiming.ts)
/** PT 발표를 마친 뒤 질의응답 질문을 기다리는 최대 시간. 늦으면 처음 만든 질문으로 */
const PT_QNA_WAIT_MS = 30_000;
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
  // 면접 형식의 시간 규칙. AI 면접은 준비 30초, 답 시간에서 정확히 끊기, 마무리 알림과 다시 답하기 없음
  const timing = interviewTiming(initial.target.format);
  const aiMode = initial.target.format === 'ai';
  // 받아쓰기가 잘 알아듣게 넘길 낱말: 회사, 직무, 내 서류에 나온 기술과 경험 이름
  const keyterms = useMemo(() => answerKeyterms(initial.target, profile), [initial.target.company, initial.target.role, profile]);
  // 답하기 설정 (이 기기에만): 질문 듣기만 하기, 답 시간, 생각할 시간, 말 막힘과 되풀이 빼기
  const [prefs] = useAnswerPrefs();
  const thinkFirst = prefs.thinkFirst;
  // 생각할 시간: AI 면접은 형식의 준비 시간, 그 밖은 내가 고른 5, 15, 30초
  const thinkSec = timing.thinkAlways ? timing.thinkSec : prefs.thinkSec;
  const [ponderLeft, setPonderLeft] = useState(0);
  const ponderSkip = useRef<(() => void) | null>(null);
  // 권장 시간이 지났을 때 보이는 안내: 'over' 시간이 됐어요, 'wrap' 면접관이 정리를 부탁했어요
  const [nudge, setNudge] = useState<'' | 'over' | 'wrap'>('');
  const nudgeTimer = useRef(0);
  // 살펴보지 않은 답(너무 짧음, 영어로 답함): 다시 답하기를 권한다. 다시 답하면 보던 질문으로 돌아온다
  const [skipped, setSkipped] = useState<{ questionId: string; at: number; kind: 'short' | 'english' } | null>(null);
  const returnTo = useRef<number | null>(null);
  // 녹음을 멈추자마자 기기 받아쓰기로 미리 물어 둔 꼬리질문
  const prefetched = useRef<{ questionId: string; promise: Promise<FollowUp | null>; ctrl: AbortController } | null>(null);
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
  // 화상면접 연습: 카메라를 켰으면 답마다 시선과 표정을 잰다 (components/CameraPractice.tsx)
  const cam = useRef<CameraHandle>(null);
  const sessionRef = useRef(session);
  const pendingEval = useRef(0);
  // 면접 마무리: 무엇을 기다리는지, 그만두기, 화면을 떠났는지
  const [finishStep, setFinishStep] = useState<FinaleStep>('evals');
  const finishCtrl = useRef<AbortController | null>(null);
  // 마무리 화면을 잠깐 보여 주는 동안 "보고서 보기"를 누르면 바로 넘어가게
  const finaleHold = useRef<(() => void) | null>(null);
  const alive = useRef(true);
  const supported = speechRecognitionSupported();
  // PT 면접: 주제를 받는 중인지, 질의응답 질문을 기다리는 중인지
  const [ptLoading, setPtLoading] = useState(false);
  const ptWait = useRef<AbortController | null>(null);

  // sessionRef는 commit만 바꾼다. 그릴 때마다 상태로 덮으면, commit의 saveSession이 일으킨 즉시 다시 그리기에서
  // 아직 바뀌기 전 상태로 돌아가서, 곧바로 실패한 평가(AI 없음, 한도 초과)가 답이 빠진 옛 기록으로 저장을 덮어쓴다
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      finishCtrl.current?.abort();
      recorder.current?.cancel();
      ponderSkip.current?.();
      window.clearTimeout(nudgeTimer.current);
      prefetched.current?.ctrl.abort();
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
  // 연결이 끊긴 동안 한 답을 다시 연결되어 이어서 받으면 이 화면이 들고 있는 기록을 고친다 (pendingResume.ts)
  useEffect(() => ownSession(initial.id, { read: () => sessionRef.current!, write: commit }), []);

  // ───── 운전하면서: 시작 전에 정하면 화면을 보지 않고 끝까지. 말 명령, 멈춤과 이어 하기 ─────
  const driveOn = !!session.driving;
  const drivePaused = session.driving?.step === 'paused';
  const drivingNow = () => sessionRef.current?.driving?.step === 'driving';
  const drivePausedNow = () => sessionRef.current?.driving?.step === 'paused';
  // 운전 연습은 설정과 상관없이 질문을 읽어 주고 저절로 넘어간다
  const auto = settings.handsFree || driveOn;
  const speakOn = settings.speakQuestions || driveOn;
  // 질문 듣기만 하기: 질문을 소리로 읽어 줄 때만. 운전 연습은 원래 화면을 보지 않는다
  const listenOnly = prefs.listenOnly && listenOnlyAvailable(settings.speakQuestions) && !driveOn;
  // 질문마다 다시 들은 횟수 (화면용 상태와, 늦게 불리는 함수가 읽을 ref)
  const [replays, setReplays] = useState<Record<string, number>>({});
  const replaysRef = useRef(replays);
  // 답한 뒤 펼쳐 본 질문
  const [revealed, setRevealed] = useState<string | null>(null);
  const listenMark = (id: string) => (listenOnly ? { listenOnly: true, ...(replaysRef.current[id] ? { replays: replaysRef.current[id] } : {}) } : {});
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
    unlockAudio();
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
    unlockAudio();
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
      const audio = await speechAudio(text, s0.target.interviewerStyle ?? 'warm', voice, s0.target.language ?? 'ko');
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
    const { transcript, rawTranscript, segments, pauses, metrics } = await measureAnswer(r, q.timeLimitSec, '', { driving: true, lang: s0.target.language, keyterms });
    const base = sessionRef.current!;
    if (base.answers.some((x) => x.questionId === q.id)) return;
    const record: AnswerRecord = { questionId: q.id, question: q, transcript, rawTranscript, segments, pauses, durationMs: r.durationMs, metrics, answeredAt: new Date().toISOString() };
    void saveAnswerAudio(base.id, q.id, 0, r.audio, { durationMs: r.durationMs });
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
    // 목소리 감지로 말을 시작했는지 보면 브라우저 받아쓰기가 없어도 멈춘다. 감지 모델이 없으면 받아 적은 글이 있을 때만
    const wait = driveOn ? driveWaitMs(live.vad) : handsFreeWaitMs(live.vad);
    // 답 시간을 껐으면 말이 멈춰도 넘어가기는 사용자가 고른 대로 (운전 연습은 늘 넘어간다)
    const silenceOk = driveOn || silenceStopOn(prefs.answerTime, prefs.keepSilenceStop);
    if (auto && silenceOk && (shouldAutoStop(live, wait) || (!!live.transcript && live.silentMs > wait))) void stopAnswer();
  }, [live?.silentMs]);

  const question: SessionQuestion | undefined = session.questions[index];
  const total = session.questions.length;
  // 모든 질문에 답했으면 마지막으로 역질문 차례 (답을 받거나 넘기기 전까지 저절로 끝내지 않는다)
  const reverseOpen = !question && wantsReverseTurn(session) && !session.reverseTurn?.answer && !session.reverseTurn?.skipped;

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
    else if (phase === 'pondering') setLiveMsg(`${timing.thinkLabel} ${thinkSec}초예요`);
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
    unlockAudio();
    if (!question) return;
    setError('');
    const driving = drivingNow();
    if (speakOn || driving) {
      setPhase('asking');
      await speak(question.text, session.target.interviewerStyle, askerVoice(session.questions, index), session.target.language, speechRateOf(session.target));
      // 읽는 동안 화면을 떠났거나 운전 연습을 멈췄으면 녹음을 시작하지 않는다
      if (!alive.current || drivePausedNow()) return;
    }
    if (driving || (!textMode && (auto || !speakOn || timing.autoFlow))) await startAnswer();
    else setPhase('ready');
  };
  askRef.current = ask;

  /** 질문 듣기만 하기의 "다시 들려 주세요": 한 번 누르면 한 번 읽고, 몇 번 들었는지 센다 (보고서에 짧게) */
  const replayQuestion = () => {
    unlockAudio();
    if (!question) return;
    const next = { ...replaysRef.current, [question.id]: (replaysRef.current[question.id] ?? 0) + 1 };
    replaysRef.current = next;
    setReplays(next);
    void speak(question.text, session.target.interviewerStyle, askerVoice(session.questions, index), session.target.language, speechRateOf(session.target));
  };

  /** 생각할 시간: 형식의 시간(보통은 설정한 5, 15, 30초, AI 면접 준비 30초)을 센 뒤 녹음을 시작한다. "바로 답하기"로 건너뛸 수 있다 */
  const ponder = () =>
    new Promise<void>((resolve) => {
      let left = thinkSec;
      setPonderLeft(left);
      setPhase('pondering');
      const done = () => {
        window.clearInterval(t);
        ponderSkip.current = null;
        setPonderLeft(0);
        resolve();
      };
      const t = window.setInterval(() => {
        left -= 1;
        if (left <= 0) done();
        else setPonderLeft(left);
      }, 1000);
      ponderSkip.current = done;
    });

  const startAnswer = async (opts: { now?: boolean } = {}) => {
    // 눌러서 시작한 동작 안에서 소리를 풀어 둔다 (await 전에)
    unlockAudio();
    if (!alive.current || !question) return;
    setError('');
    stopSpeaking();
    if (drivePausedNow()) return;
    if (wantsThinkTime(timing, thinkFirst) && !opts.now && !drivingNow() && phaseRef.current !== 'pondering') {
      await ponder();
      if (!alive.current || drivePausedNow()) return;
      // 준비 시간에 "다시 들려 주세요"로 읽던 질문이 녹음에 섞이지 않게 멈춘다
      stopSpeaking();
    }
    // 녹음을 실제로 시작하면 이 질문을 다시 저절로 물어도 된다 (글로 답하는 중에는 다시 묻지 않게 막아 둔 것을 푼다)
    autoAsked.current = null;
    const limit = question.timeLimitSec * 1000;
    // 저절로 마치는 시점: 답 시간 설정(보통 1.5배, 넉넉히 2배, 끄기). 정확히 끊는 형식이면 strict로 넘긴다
    const cut = answerCut({ limitSec: question.timeLimitSec, mode: prefs.answerTime, strict: aiMode });
    // AI 면접인데 답 시간을 꺼 두었으면 끊지 않는다고 처음 한 번 알린다
    if (cut.note && !cutNoted.current) {
      cutNoted.current = true;
      toast('답 시간을 꺼 두셨어요', cut.note);
    }
    setNudge('');
    window.clearTimeout(nudgeTimer.current);
    const rec: AnswerRecorder = new AnswerRecorder(setLive, setError, () => drivingNow() && pauseDriving('audio'), {
      // 말을 시작하면 면접관이 읽던 질문을 멈춘다 (말 끊고 들어오기)
      bargeIn: true,
      onSpeechStart: () => stopSpeaking(),
      // 권장 시간이 되면 화면에 살짝 알리고, 15초 더 말하면 면접관이 한 번 정리를 부탁한다 (AI 면접은 알림 없이 끊는다)
      warnAtMs: timing.wrapUpWarning ? limit : undefined,
      onWarn: () => {
        if (recorder.current !== rec) return;
        setNudge('over');
        nudgeTimer.current = window.setTimeout(() => {
          if (recorder.current !== rec || !alive.current) return;
          setNudge('wrap');
          const s = sessionRef.current!;
          if (speakOn) void speak(WRAP_UP_LINE, s.target.interviewerStyle, askerVoice(s.questions, indexRef.current), s.target.language);
        }, timing.wrapUpAfterMs);
      },
      // 답 시간 설정만큼 지나면 답을 마친다. 끄기면 사용자가 끝낼 때까지
      ...(cut.maxMs
        ? {
            maxMs: cut.maxMs,
            onLimit: () => {
              if (recorder.current !== rec) return;
              if (aiMode && cut.ratio != null) toast('답 시간이 끝났어요', '실제 AI 면접처럼 여기서 끊고 다음 질문으로 넘어가요');
              else toast('답이 길어져서 여기서 마쳤어요', cutToastBody(cut));
              void stopAnswer();
            },
          }
        : {}),
    });
    rec.language = session.target.language ?? 'ko';
    recorder.current = rec;
    try {
      await rec.start();
      setPhase('recording');
      cam.current?.beginAnswer();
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
    const record: AnswerRecord = { ...typedRecord(question, text, writingMs), ...listenMark(question.id), answeredAt: new Date().toISOString() };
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
    window.clearTimeout(nudgeTimer.current);
    setNudge('');
    setPhase('thinking');
    const r = await rec.stop();
    const camera = cam.current?.endAnswer();
    const driving = !!sessionRef.current?.driving;
    // 서버 받아쓰기를 기다리는 동안 기기 받아쓰기 글로 꼬리질문을 미리 묻는다
    prefetchFollowUp(question, r.transcript, index);
    const skipAt = skipEpoch.current;
    const { transcript, rawTranscript, segments, pauses, metrics, filledPauses, server } = await measureAnswer(r, question.timeLimitSec, typed, { driving, lang: session.target.language, keyterms, fluencyExempt: prefs.fluencyExempt });
    // 연결이 끊겨 서버 받아쓰기를 못 받았으면 녹음만 두고, 다시 연결되면 이어서 받는다
    const offline = !driving && (await sttMissedOffline(r.audio, server));
    // 운전 중: 네비 안내나 말 명령만 들어왔으면 답으로 치지 않고 한 번 더 듣는다
    if (driving && !hasAnswerContent(transcript) && !relistened.current.has(question.id)) {
      relistened.current.add(question.id);
      setLive(null);
      if (drivingNow()) await startAnswer();
      else setPhase('ready');
      return;
    }
    const answered: AnswerRecord = {
      questionId: question.id,
      question,
      transcript,
      rawTranscript,
      segments,
      pauses,
      durationMs: r.durationMs,
      metrics: camera ? { ...metrics, camera } : metrics,
      ...(filledPauses?.length ? { filledPauses } : {}),
      ...listenMark(question.id),
      answeredAt: new Date().toISOString(),
    };
    const record = offline ? withPending(answered, { stt: true, eval: true }, pendingDevice()) : answered;
    // 다시 듣기용 녹음은 이 기기에만 둔다 (동기화와 백업에 들어가지 않는다)
    void saveAnswerAudio(sessionRef.current!.id, question.id, attemptOf(sessionRef.current!, question.id), r.audio, { durationMs: r.durationMs });
    setTyped('');
    setLive(null);
    const base = sessionRef.current!;
    commit({ ...base, answers: [...base.answers, record] });
    // 받아 적는 사이 "기다리지 않고 다음 질문"을 눌렀으면 꼬리질문은 붙이지 않고 평가만 한다 (이미 시작한 다음 질문이 바뀌지 않게)
    if (skipEpoch.current !== skipAt) {
      prefetched.current?.ctrl.abort();
      prefetched.current = null;
      return void evaluate(record, index);
    }
    await afterAnswer(record, index);
  };

  // 평가: 실패하면 쉬었다가 두 번 더 해 본다. 그래도 안 되면 오류를 남기고 결과 화면에서 "다시 평가하기"로 받는다
  const evaluate = async (record: AnswerRecord, _atIndex?: number) => {
    // 연결이 끊긴 동안 한 답은 다시 연결되면 pendingResume.ts가 받아쓰기부터 이어서 받는다
    if (isPending(record)) return;
    const s0 = sessionRef.current!;
    pendingEval.current += 1;
    try {
      const fb = await evaluateWithRetry(evaluateArgs(s0, record, { profile, tone: settings.coachTone }));
      const s = sessionRef.current!;
      const answers = s.answers.map((a) => (sameAnswer(a, record) ? { ...a, feedback: fb, feedbackError: undefined } : a));
      const done = answers.find((a) => sameAnswer(a, record));
      // 면접을 마친 뒤에 온 평가면 약점 지도에 이 답을 더한다
      commit(done ? settleLateWeakness({ ...s, answers }, done) : { ...s, answers });
      // 너무 짧거나 영어로 한 답이면 다시 답하기를 권한다. 짧은 답에 "예를 들어 주세요" 꼬리질문이 붙었으면 그걸로 대신한다
      const kind = skippedOf(fb);
      if (kind && alive.current && timing.retry && (kind === 'english' || !sessionRef.current!.questions.some((q) => q.id === `${record.questionId}-f`))) {
        const at = sessionRef.current!.questions.findIndex((q) => q.id === record.questionId);
        if (at >= 0) setSkipped({ questionId: record.questionId, at, kind });
      }
    } catch (e) {
      const s = sessionRef.current!;
      // 연결이 끊겨 못 받았으면 표시를 남겨 다시 연결될 때 이어서 받는다
      const offline = evalFailedOffline(e);
      const answers = s.answers.map((a) => (sameAnswer(a, record) ? (offline ? { ...withPending(a, { eval: true }, pendingDevice()), feedbackError: PENDING_EVAL_ERROR } : { ...a, feedbackError: (e as Error).message }) : a));
      const failed = answers.find((a) => sameAnswer(a, record));
      commit(failed ? settleLateWeakness({ ...s, answers }, failed) : { ...s, answers });
    } finally {
      pendingEval.current -= 1;
    }
  };

  /** 살펴보지 않은 답을 다시 답한다. 답하고 나면 보던 질문으로 돌아온다 */
  const retrySkipped = () => {
    if (!skipped) return;
    returnTo.current = indexRef.current;
    setSkipped(null);
    setPhase('ready');
    setIndex(skipped.at);
  };

  /** 꼬리질문을 어떻게 붙일지: 'example'(짧은 답에 예를 들어 달라고), 'probe'(AI가 파고들기), null(붙이지 않음) */
  const followUpPlan = (q: SessionQuestion, transcript: string) => {
    const s0 = sessionRef.current!;
    if (s0.single || returnTo.current !== null) return null;
    return followUpKind(q.id, chainRules(q), transcript);
  };

  /** 꼬리질문 규칙: 기술 질문이면 더 깊이, 압박 면접관 +1, 진행 방식의 꼬리질문 깊이, AI 면접은 없음 */
  const chainRules = (q: SessionQuestion) => {
    const s0 = sessionRef.current!;
    return { ...followUpRulesFor(s0.target, q, { rehearsal: !!s0.rehearsal || s0.drill === 'story', driving: drivingNow(), depth: settings.followUpDepth }), english: isEnglish(s0.target) };
  };

  const askFollowUp = (q: SessionQuestion, transcript: string, atIndex: number, signal: AbortSignal): Promise<FollowUp | null> => {
    const s0 = sessionRef.current!;
    const upcoming = s0.questions.slice(atIndex + 1).map((x) => x.text);
    // 이 면접에서 이미 파고든 말은 다시 집지 않게
    const asked = s0.questions.flatMap((x) => [x.followUp?.quote, x.followUp?.docQuote].filter((y): y is string => !!y));
    // 두 번째 꼬리질문은 앞 꼬리질문과 다른 종류로 묻게 앞 종류를 넘긴다
    const prevProbe = followUpDepth(q.id) > 0 ? (q.followUp?.probe ?? null) : undefined;
    // 내 서류를 함께 보내 답에 없는 숫자를 "자소서엔 ~라고 쓰셨는데"로 잇게 한다
    // 사슬에서 지금 자리: 서버가 더 내려갈지(continue) 정할 때 본다
    const chain = { depth: followUpDepth(q.id), max: maxFollowUps(chainRules(q)) };
    return api.followUp({ provider: s0.provider, target: s0.target, question: q, transcript, upcoming, asked, prevProbe, profileDigest: sessionDigest(profile, s0), chain }, signal).catch(() => null);
  };

  /** 녹음을 멈춘 즉시 기기 받아쓰기 글로 꼬리질문을 미리 묻는다. 서버 받아쓰기가 끝나면 그 결과를 그대로 쓴다 */
  const prefetchFollowUp = (q: SessionQuestion, deviceText: string, atIndex: number) => {
    prefetched.current?.ctrl.abort();
    prefetched.current = null;
    if (isPtPresentation(q) || followUpPlan(q, deviceText) !== 'probe') return;
    // 따로 시간 제한을 두지 않는다: 서버 받아쓰기가 길어져도(최대 2.5분) 꼬리질문이 먼저 끊기지 않게.
    // 받아 간 쪽(afterAnswer)이 기다리는 시간을 정하고, 다음 미리 묻기와 화면을 떠날 때 멈춘다
    const ctrl = new AbortController();
    prefetched.current = { questionId: q.id, promise: askFollowUp(q, deviceText, atIndex, ctrl.signal), ctrl };
  };

  // 답을 마치면: 평가 전체는 뒤에서 돌리고, 꼬리질문만 잠깐(최대 15초) 기다린다.
  // 늦으면 꼬리질문 없이 다음 질문으로 넘어간다 (답할 때마다 1분씩 기다리지 않게)
  const waitingFor = useRef(-1);
  /** "기다리지 않고 다음 질문"을 누를 때마다 하나씩 오른다 */
  const skipEpoch = useRef(0);
  /** 핸즈프리와 AI 면접에서 저절로 물은 질문 id (같은 질문을 되풀이해 묻지 않게) */
  const autoAsked = useRef<string | null>(null);
  /** 답 시간 끄기 안내를 이미 띄웠는지 */
  const cutNoted = useRef(false);
  const relistened = useRef(new Set<string>());
  const afterAnswer = async (record: AnswerRecord, atIndex: number) => {
    if (isPtPresentation(record.question)) return afterPresentation(record, atIndex);
    void evaluate(record, atIndex);
    waitingFor.current = atIndex;
    const s0 = sessionRef.current!;
    let fu: FollowUp | null = null;
    // 꼬리질문은 원 질문 하나에 하나, 꼬리를 무는 면접관과 압박 면접관, 영어 연습은 둘까지.
    // 전날 30분 연습은 질문 5개로 시간을 맞춰서 붙이지 않고, 운전 중에는 25분에 맞춰 하나만
    // 받아 적지 못한 답(연결 끊김)에는 꼬리질문을 붙이지 않는다
    const plan = record.offlinePending?.stt ? null : followUpPlan(record.question, record.transcript);
    const pre = prefetched.current?.questionId === record.question.id ? prefetched.current : null;
    prefetched.current = null;
    // 답이 짧으면 AI를 기다리지 않고 장면 하나를 예로 들어 달라고 바로 묻는다 (영어 연습과 내 코드, 화면, 구조 면접은 AI가 자료로 파고든다)
    const aiOnly = isEnglish(s0.target) || !!s0.target.codeContext || !!s0.target.screenContext || !!s0.target.structureContext;
    if (plan === 'example' && !aiOnly) {
      pre?.ctrl.abort();
      fu = { followUpQuestion: GENTLE_PROBE_TEXT, quote: null, probe: 'example' };
    } else if (plan) {
      const ctrl = pre?.ctrl ?? new AbortController();
      // 운전 중에는 말없이 오래 기다리지 않게 짧게. 기다리는 동안 소리로 알려 주고 "다음 질문"을 듣는다
      const driving = drivingNow();
      const timer = window.setTimeout(() => ctrl.abort(), driving ? DRIVE_FOLLOW_UP_WAIT_MS : FOLLOW_UP_WAIT_MS);
      if (driving)
        void speak(DRIVE_THINKING_LINE).then(() => {
          if (alive.current && waitingFor.current === atIndex && drivingNow()) listen(['next', 'pause'], (c) => void onDriveCommand(c));
        });
      try {
        fu = await (pre?.promise ?? askFollowUp(record.question, record.transcript, atIndex, ctrl.signal));
      } finally {
        window.clearTimeout(timer);
        // 기다리는 사이 멈췄으면 "이어서 해"를 듣는 중이라 끄지 않는다
        if (driving && !drivePausedNow()) stopListening();
      }
    } else pre?.ctrl.abort();
    // "기다리지 않고 다음 질문"을 눌렀으면 늦게 온 꼬리질문은 버린다
    if (waitingFor.current !== atIndex) return;
    waitingFor.current = -1;
    const s = sessionRef.current!;
    const upcoming = s.questions.slice(atIndex + 1).map((q) => q.text);
    // 첫 꼬리질문 아래로는 답의 질을 보고 AI가 정한 대로 더 내려갈지 (답이 무너졌으면 쉬운 확인 질문으로)
    const text = keepDigging(record.question.id, fu) ? (fu?.followUpQuestion ?? null) : null;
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
    // 살펴보지 않은 답을 다시 답했으면 보던 질문으로 돌아간다
    const back = returnTo.current;
    returnTo.current = null;
    setIndex((i) => Math.max(i, atIndex + 1, back ?? 0));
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
    // 평가하지 못했던 답도 다시 열 때 한 번 더 받아 본다
    initial.answers.forEach((a) => {
      if (a.feedback) return;
      const at = initial.questions.findIndex((q) => q.id === a.questionId);
      if (at >= 0) void evaluate(a, at);
    });
  }, []);

  const skipWait = () => {
    // 아이폰 앱이 꼬리질문을 기다리는 중이면 기다리지 않고 다음 질문으로
    if (nativeOn.current) return void (nativeHold.current && nativeDrive.release(nativeHold.current));
    // PT 발표 뒤면 기다리지 않고 처음 만든 질문으로 질의응답을 시작한다
    if (ptWait.current) return ptWait.current.abort();
    skipEpoch.current += 1;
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
    const finaleStart = Date.now();
    // 마무리 화면("수고 많았어요!")을 적어도 이만큼은 보여 준다. 누르면 바로 넘어간다
    const holdFinale = (minMs: number) =>
      new Promise<void>((resolve) => {
        const left = minMs - (Date.now() - finaleStart);
        if (left <= 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return resolve();
        const t = window.setTimeout(done, left);
        function done() {
          window.clearTimeout(t);
          finaleHold.current = null;
          resolve();
        }
        finaleHold.current = done;
      });
    const driving = !!sessionRef.current?.driving;
    stopListening();
    if (driving) void speak('마지막 질문까지 끝났어요. 결과를 정리하고 있어요. 1분쯤 걸려요.');
    // 진행 중인 평가가 끝날 때까지 잠깐 기다린다 (최대 60초)
    for (let i = 0; i < 120 && pendingEval.current > 0 && !ctrl.signal.aborted; i++) await new Promise((r) => setTimeout(r, 500));
    const s0 = sessionRef.current!;
    // 이번 면접 결과로 약점 지도 갱신 (질문마다 첫 시도만). 아직 평가를 기다리는 답은 평가가 오면 더한다 (settleLateWeakness)
    const { weakness, weaknessApplied } = applyFinishWeakness(s0);
    // 다음 면접에서 고칠 한 가지를 정해 둔다. 다음 면접을 시작할 때 다시 보여 준다. 정리를 받으면 AI가 정한 행동으로 바꾼다
    commit({ ...sessionRef.current!, weaknessApplied, nextOne: decideNextOne(s0, weakness) ?? undefined });
    // 운전 중이나 전날 30분 연습이 아니면 전체 정리를 기다리지 않는다. 보고서를 바로 열고 정리는 뒤에서 받아 채운다 (summaryJob)
    if (!driving && !s0.rehearsal && s0.provider !== 'demo' && !ctrl.signal.aborted) {
      commit({ ...sessionRef.current!, status: 'completed' });
      void runSummary(s0.id);
      if (!alive.current) return;
      // 마무리 화면에서 한 것을 세어 보여 주고 보고서로 간다. 정리는 보고서에서 이어서 채운다
      setFinishStep('done');
      await holdFinale(s0.single ? 1400 : 3600);
      if (!alive.current) return;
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
    if (alive.current) setFinishStep('done');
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
    if (!driving) await holdFinale(2400);
    if (!alive.current) return;
    if (s0.single) toast('답했어요', '바로 결과를 보여 드릴게요');
    else if (summarized) toast('결과를 정리했어요', '고칠 점부터 보여 드릴게요');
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
    if (!auto && !timing.autoFlow && speakOn && phase === 'ready' && question && index > 0) void speak(question.text, session.target.interviewerStyle, askerVoice(session.questions, index), session.target.language, speechRateOf(session.target));
  }, [index]);

  // 핸즈프리: 다음 질문 자동 진행
  useEffect(() => {
    // 운전 연습을 멈춘 동안은 넘어가지 않는다. 아이폰 앱이 진행할 때는 앱이 넘긴다
    if (drivePaused || nativeOn.current) return;
    // AI 면접은 핸즈프리가 아니어도 다음 질문이 저절로 이어진다
    // 글로 답할 때는 ask()가 읽고 나서 다시 ready로 돌아오므로, 같은 질문은 한 번만 저절로 묻는다 (녹음을 시작하면 풀린다)
    if ((auto || timing.autoFlow) && phase === 'ready' && question && index > 0 && autoAsked.current !== question.id) {
      autoAsked.current = question.id;
      void ask();
    }
    if (auto && phase === 'ready' && !question && (session.answers.length || driveOn) && !reverseOpen) void finish();
  }, [index, phase]);

  // 들어가면 면접관이 첫 질문을 읽는다. 핸즈프리면 읽고 나서 바로 녹음까지
  const onEntered = () => {
    unlockAudio();
    setEntered(true);
    if (!question || isPtFlow(session)) return;
    if (auto || timing.autoFlow) void ask();
    else if (speakOn) void speak(question.text, session.target.interviewerStyle, askerVoice(session.questions, index), session.target.language, speechRateOf(session.target));
  };

  if (!entered) {
    // 면접 중에는 설정을 꺼내지 않는다. 진행 방식과 운전 모드는 면접장 앞에서만 고른다
    const lobbyOptions = !driveOn ? (
      <div className="room-opts-body">
          <label className="toggle">
            <input type="checkbox" checked={settings.speakQuestions} onChange={(e) => setSettings({ ...settings, speakQuestions: e.target.checked })} /> 질문 읽어주기
          </label>
          <label className="toggle">
            <input type="checkbox" checked={settings.handsFree} onChange={(e) => setSettings({ ...settings, handsFree: e.target.checked })} /> 핸즈프리 (자동 진행)
          </label>
          {timing.thinkAlways && <p className="muted small">{timing.thinkLabel} {timing.thinkSec}초가 지나면 녹음이 시작되고, 답 시간이 끝나면 끊겨요</p>}
          {/* 질문 듣기만 하기, 답 시간, 생각할 시간, 말 막힘과 되풀이 빼기 (이 기기에만) */}
          <AnswerTimeOptions speakQuestions={settings.speakQuestions} compact />
          {!aiMode && (
            <div className="room-opts-row">
              <span className="small">꼬리질문 깊이</span>
              <div className="chips">
                {(Object.keys(FOLLOW_UP_DEPTH_LABEL) as FollowUpDepthSetting[]).map((k) => (
                  <button key={k} className={`chip ${(settings.followUpDepth ?? 'normal') === k ? 'selected' : ''}`} onClick={() => setSettings({ ...settings, followUpDepth: k })} aria-pressed={(settings.followUpDepth ?? 'normal') === k}>
                    {FOLLOW_UP_DEPTH_LABEL[k]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
    ) : null;
    const canDrive = index === 0 && session.answers.length === 0 && !driveOn && !isPtFlow(session) && !aiMode;
    return (
      <div className="room room--lobby">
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
          onEntered={onEntered}
          options={lobbyOptions}
          drive={canDrive ? (
            <DriveStart
              questions={session.questions}
              commandsWork={supported}
              onStart={() => {
                setEntered(true);
                void startDriving();
              }}
            />
          ) : undefined}
          changeHref={session.goalId && session.kind === 'goal' && !session.rehearsal ? `#/goal/${session.goalId}/practice` : undefined} />
      </div>
    );
  }

  const answeredIds = new Set(session.answers.map((a) => a.questionId));
  // 질문 듣기만 하기: 읽는 동안과 답하는 동안 글을 가리고, 답한 뒤 펼쳐 보면 보여 준다
  const hideQuestion = !!question && listenOnly && revealed !== question.id;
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
  // 본 질문 번호: 꼬리질문은 그 본 질문의 번호를 그대로 쓴다
  const isFollow = (q: SessionQuestion) => q.id.includes('-f');
  const mains = session.questions.filter((q) => !isFollow(q));
  const curMain = [...session.questions.slice(0, index + 1)].reverse().find((q) => !isFollow(q));
  const mainNo = curMain ? mains.indexOf(curMain) + 1 : mains.length;
  const mainTotal = mains.length;
  // 휴대폰에서는 면접관을 줄여 질문과 답하는 자리가 한 화면에 들어오게
  const narrow = typeof window !== 'undefined' && window.innerWidth < 560;

  return (
    <div className={`room room--stage ${question && isFollow(question) ? 'is-follow' : ''}`}>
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
        {/* 본 질문만 점으로. 꼬리질문이 붙어도 전체 개수가 늘지 않는다 */}
        <div className="progress-dots" aria-label={`질문 ${mainNo} / ${mainTotal}`}>
          {mains.map((q) => (
            <span key={q.id} className={`pd ${answeredIds.has(q.id) && q.id !== curMain?.id ? 'done' : ''} ${q.id === curMain?.id ? 'cur' : ''}`} />
          ))}
        </div>
      </div>

      {entered && !textMode && !driveOn && phase !== 'finishing' && <CameraPreview ref={cam} />}
      {phase === 'finishing' ? (
        <InterviewFinale session={session} step={finishStep} onSkip={() => finishCtrl.current?.abort()} onOpen={() => finaleHold.current?.()} />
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
      ) : !question && wantsReverseTurn(session) ? (
        <ReverseTurn
          session={session}
          speakOn={speakOn}
          voice={!textMode}
          keyterms={keyterms}
          onDone={(turn) => commit({ ...sessionRef.current!, reverseTurn: turn })}
          onFinish={() => void finish()}
        />
      ) : !question ? (
        <div className="room-center">
          <span className="room-coach">
            <Coach pose="cheer" size={150} />
          </span>
          <h2 className="q-in">모든 질문에 답했어요</h2>
          <p className="muted">{session.answers.length}개 질문에 답했어요. 결과를 정리해 볼까요?</p>
          <OfflineLine session={session} />
          <button className="btn btn--primary btn--lg" onClick={finish}>
            보고서 보기
          </button>
        </div>
      ) : (
        <div className="room-center">
          {/* 면접관 코치: 묻는 동안은 고개를 갸웃, 답하는 동안은 받아 적는다. AI 면접은 얼굴 대신 단순한 화면 */}
          {aiMode ? (
            <div className={`ai-screen ai-screen--${phase}`} aria-hidden>
              <span className="ai-screen-dot" />
              <span className="ai-screen-label">{phase === 'recording' ? '답변 녹화 중' : phase === 'pondering' ? timing.thinkLabel : AI_KIND_LABEL[aiQuestionKind(question)]}</span>
            </div>
          ) : (
            <span className="room-coach">
              <Coach pose={phase === 'recording' || phase === 'thinking' ? 'note' : 'think'} size={narrow ? 92 : 150} />
            </span>
          )}
          {/* 다대일: 면접관 자리와 지금 묻는 사람 */}
          <PanelSeats questions={session.questions} index={index} speaking={phase === 'asking'} />
          {index === 0 && session.answers.length === 0 && <PanelIntro questions={session.questions} />}
          <div className="q-meta q-in" key={`m-${question.id}`}>
            {isPtPresentation(question) ? '발표' : pt ? `질의응답 ${index} / ${total - 1}` : `질문 ${mainNo} / ${mainTotal}`}
            {question.id.includes('-f') && <span className="badge badge--follow">꼬리질문</span>}
            {question.basis && !isDrill(session) && <span className="badge badge--ok">{session.target.company} 맞춤</span>}
            {question.askedBy && !panel && <span className="badge badge--rec">{question.askedBy}</span>}
            <span className="muted"> {question.timeLimitSec >= 120 && question.timeLimitSec % 60 === 0 ? `${question.timeLimitSec / 60}분` : `${question.timeLimitSec}초`} 안에</span>
          </div>
          {/* 꼬리질문이 내 답의 어느 말을 듣고 묻는지 */}
          {question.followUp?.quote && (
            <p key={`h-${question.id}`} className="follow-heard q-in">
              내 답에서 "{question.followUp.quote}"
            </p>
          )}
          {hideQuestion ? (
            <ListenOnlyQuestion
              text={question.text}
              answered={phase === 'thinking' || answeredIds.has(question.id)}
              canReplay={phase === 'ready' || phase === 'pondering'}
              replays={replays[question.id] ?? 0}
              onReplay={replayQuestion}
              onReveal={() => setRevealed(question.id)}
            />
          ) : (
            <h1 key={question.id} className={`q-text q-in ${listenOnly ? 'q-revealed' : ''} ${question.id.includes('-f') ? 'q-text--follow' : ''}`}>
              {question.text}
            </h1>
          )}
          {/* AI 면접 가치관 고르기: 둘 중 하나를 고르고 이유를 말한다 */}
          {question.choices?.length === 2 && (
            <div className="ai-choices">
              <span className="ai-choice">{question.choices[0]}</span>
              <span className="ai-choice-or">또는</span>
              <span className="ai-choice">{question.choices[1]}</span>
            </div>
          )}
          {/* 외국인 지원자 질문 연습: 어려울 만한 단어를 누르면 쉬운 한국어 풀이 */}
          {question.glossary?.length && !hideQuestion ? <GlossaryChips key={question.id} words={question.glossary} /> : null}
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
          <OfflineLine session={session} />
          {session.focus && phase !== 'recording' && (
            <div className="focus-pill">
              <span className="focus-pill-tag">지난번에 정한 것</span>
              <strong>{session.focus.title}</strong>
            </div>
          )}

          {skipped && phase === 'ready' && skipped.questionId !== question.id && (
            <div className="skip-note" role="status">
              <p className="small">
                <strong>질문 {skipped.at + 1}</strong> {SKIPPED_MESSAGE[skipped.kind]}
              </p>
              <div className="row center">
                <button className="btn btn--sm" onClick={retrySkipped}>
                  다시 답하기
                </button>
                <button className="btn btn--ghost btn--sm" onClick={() => setSkipped(null)}>
                  그냥 넘어가기
                </button>
              </div>
            </div>
          )}

          {phase === 'pondering' && (
            <div className={`ponder ${aiMode ? 'ponder--ai' : ''}`}>
              <p className="muted small">{timing.thinkLabel}</p>
              <p className="ponder-num" aria-hidden>
                {ponderLeft}
              </p>
              <p className="muted small">숫자가 끝나면 녹음을 시작해요</p>
              <button className="btn btn--primary btn--sm" onClick={() => ponderSkip.current?.()}>
                바로 답하기
              </button>
            </div>
          )}

          {phase === 'recording' && (
            <>
              <div className={`timer ${over ? 'over' : ''}`}>
                {aiMode ? (
                  <>
                    <span className="muted small">남은 시간 </span>
                    {fmt(limitMs - elapsed)}
                  </>
                ) : (
                  <>
                    {fmt(elapsed)} <span className="muted">/ {fmt(limitMs)}</span>
                  </>
                )}
              </div>
              <div className="timebar">
                <div className="timebar-fill" style={{ width: `${Math.min(100, (elapsed / limitMs) * 100)}%` }} />
              </div>
              {nudge && (
                <p className="time-nudge" role="status">
                  {nudge === 'wrap' ? `면접관: "${WRAP_UP_LINE}"` : '권장 시간이 됐어요. 하던 말을 마무리해 볼까요?'}
                </p>
              )}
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
              <button ref={micRef} className="mic mic--on" onClick={() => void stopAnswer()} aria-label="답변 끝내기">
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
            <div className="stack center iv-hearing">
              <span className="iv-dots" aria-hidden>
                <i />
                <i />
                <i />
              </span>
              <p className="muted">{isPtPresentation(question) ? '면접관이 발표를 듣고 물어볼 질문을 고르고 있어요.' : '면접관이 답을 받아 적고 있어요. 꼬리질문이 이어질 수 있어요.'}</p>
              <button className="btn btn--ghost btn--sm" onClick={skipWait}>
                기다리지 않고 다음 질문
              </button>
            </div>
          )}

          {phase === 'ready' && (
            <AnswerModePick
              compact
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
              <button ref={micRef} className="mic" onClick={() => void startAnswer()} aria-label="답변 시작하기">
                <Mic size={42} strokeWidth={2.4} />
              </button>
              <div className="row center">
                {timing.replay && !hideQuestion && (
                  <button className="btn btn--ghost btn--sm" onClick={() => speak(question.text, session.target.interviewerStyle, askerVoice(session.questions, index), session.target.language, speechRateOf(session.target))}>
                    <Volume2 size={16} /> 질문 다시 듣기
                  </button>
                )}
                {index === session.answers.length && session.answers.length === 0 && settings.handsFree && (
                  <button className="btn btn--sm" onClick={() => void ask()}>
                    핸즈프리 시작
                  </button>
                )}
              </div>
              <p className="muted small">버튼을 누르고 실제 면접처럼 소리 내어 답해 보세요. 녹음은 다시 듣기용으로 이 기기에만 남아요.</p>
              <DemoNote what={isDrill(session) ? '답변 내용 평가와 꼬리질문을 받아요' : '이 회사 질문과 꼬리질문을 받아요'} />
            </>
          )}
          {error && <div className="alert">{error}</div>}
        </div>
      )}

      {phase !== 'finishing' && <div className="room-bottom">
        {driveOn && !drivePaused && question && (
          <button className="btn btn--ghost btn--sm" onClick={() => pauseDriving('voice')}>
            <Pause size={16} /> 잠깐 멈추기
          </button>
        )}
        {session.answers.length > 0 && question && phase === 'ready' && (
          <button className="btn btn--ghost btn--sm" onClick={finish}>
            여기까지 하고 보고서 보기
          </button>
        )}
      </div>}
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
          ? '출발 전에 시작해 주세요. 화면이 잠기거나 다른 앱을 열어도 질문이 이어져요.'
          : `출발 전에 시작하고, 화면을 켜 둔 채 거치대에 놓아 주세요.${canKeepScreenOn() ? '' : ' 이 기기는 화면이 저절로 꺼질 수 있어요. 자동 잠금을 꺼 두면 끊기지 않아요.'}`}
      </p>
      <button className="btn" onClick={onStart}>
        <Car size={18} /> 운전 모드로 시작
      </button>
    </details>
  );
}
