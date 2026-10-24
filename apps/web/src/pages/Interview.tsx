import { Mic, Square, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { analyzeSpeech, digestProfile, updateWeaknessMap, type AnswerRecord, type InterviewQuestion, type InterviewSession } from '@cc/core';
import { api } from '../lib/api.ts';
import { getSession, readWeakness, saveSession, useProfile, useSettings, writeWeakness } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { AnswerRecorder, speak, speechRecognitionSupported, stopSpeaking, type RecorderUpdate } from '../lib/recorder.ts';
import { transcribeAnswer } from '../lib/voice.ts';

type Phase = 'ready' | 'asking' | 'recording' | 'thinking' | 'finishing';

const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function InterviewPage({ sessionId }: { sessionId: string }) {
  const initial = getSession(sessionId);
  if (!initial) return <div className="page"><p>면접을 찾을 수 없어요.</p><a href="#/goals">목표로 가기</a></div>;
  return <InterviewRoom key={sessionId} initial={initial} />;
}

function InterviewRoom({ initial }: { initial: InterviewSession }) {
  const [session, setSession] = useState<InterviewSession>(initial);
  const [settings, setSettings] = useSettings();
  const [profile] = useProfile();
  const [index, setIndex] = useState(() => new Set(initial.answers.map((a) => a.questionId)).size);
  const [phase, setPhase] = useState<Phase>('ready');
  const [live, setLive] = useState<RecorderUpdate | null>(null);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState('');
  const recorder = useRef<AnswerRecorder | null>(null);
  const sessionRef = useRef(session);
  const pendingEval = useRef(0);
  const supported = speechRecognitionSupported();

  sessionRef.current = session;
  useEffect(() => () => {
    recorder.current?.cancel();
    stopSpeaking();
  }, []);

  const commit = (next: InterviewSession) => {
    sessionRef.current = next;
    saveSession(next);
    setSession(next);
  };

  // 핸즈프리: 말한 뒤 5초 침묵하면 자동 종료
  useEffect(() => {
    if (settings.handsFree && phase === 'recording' && live && live.transcript && live.silentMs > 5000) void stopAnswer();
  }, [live?.silentMs]);

  const question: InterviewQuestion | undefined = session.questions[index];
  const total = session.questions.length;

  const ask = async () => {
    if (!question) return;
    setError('');
    if (settings.speakQuestions) {
      setPhase('asking');
      await speak(question.text, session.target.interviewerStyle);
    }
    if (settings.handsFree || !settings.speakQuestions) await startAnswer();
    else setPhase('ready');
  };

  const startAnswer = async () => {
    setError('');
    stopSpeaking();
    const rec = new AnswerRecorder(setLive, setError);
    recorder.current = rec;
    try {
      await rec.start();
      setPhase('recording');
    } catch (e) {
      setError(e instanceof Error && e.name === 'NotAllowedError' ? '마이크 권한을 허용해 주세요.' : `마이크를 켜지 못했어요. 브라우저 설정에서 마이크를 허용해 주세요.`);
      setPhase('ready');
    }
  };

  const stopAnswer = async () => {
    const rec = recorder.current;
    if (!rec || !question) return;
    recorder.current = null;
    setPhase('thinking');
    const r = await rec.stop();
    // 최신 받아쓰기 모델이 있으면 그 결과(말버릇까지 그대로)를 쓰고, 녹음은 바로 버린다
    const server = await transcribeAnswer(r.audio);
    const transcript = (server?.text || r.transcript || typed).trim();
    const rawTranscript = server?.text || r.rawTranscript;
    const segments = server?.segments.length ? server.segments : r.segments;
    const pauses = server?.segments.length ? server.pauses : r.pauses;
    const metrics = analyzeSpeech({ transcript, rawTranscript, durationMs: r.durationMs, timeLimitSec: question.timeLimitSec, pauses, segments });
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
    await evaluate(record, index);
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
        profileDigest: digestProfile(profile),
        tone: settings.coachTone,
      });
      const s = sessionRef.current!;
      const answers = s.answers.map((a) => (a === record || (a.questionId === record.questionId && a.durationMs === record.durationMs) ? { ...a, feedback: fb } : a));
      let questions = s.questions;
      // 꼬리질문은 원 질문당 한 번만, 아직 다음 질문으로 넘어가기 전일 때 끼워 넣는다
      const isFollowUp = record.question.id.includes('-f');
      if (fb.followUpQuestion && !isFollowUp && !questions.some((q) => q.id === `${record.question.id}-f`)) {
        const fq: InterviewQuestion = {
          id: `${record.question.id}-f`,
          text: fb.followUpQuestion,
          category: record.question.category,
          intent: `꼬리질문: ${record.question.intent}`,
          traitsProbed: record.question.traitsProbed,
          timeLimitSec: 60,
          fromPastQuestion: false,
          basis: null,
          askedBy: null,
        };
        questions = [...questions.slice(0, atIndex + 1), fq, ...questions.slice(atIndex + 1)];
      }
      commit({ ...s, answers, questions });
    } catch (e) {
      const s = sessionRef.current!;
      commit({ ...s, answers: s.answers.map((a) => (a.questionId === record.questionId && a.durationMs === record.durationMs ? { ...a, feedbackError: (e as Error).message } : a)) });
    } finally {
      pendingEval.current -= 1;
      setPhase((p) => (p === 'thinking' ? 'ready' : p));
      setIndex((i) => Math.max(i, atIndex + 1));
    }
  };

  const skipWait = () => {
    setPhase('ready');
    setIndex((i) => i + 1);
  };

  const finish = async () => {
    setPhase('finishing');
    // 진행 중인 평가가 끝날 때까지 잠깐 기다린다
    for (let i = 0; i < 120 && pendingEval.current > 0; i++) await new Promise((r) => setTimeout(r, 500));
    const s = sessionRef.current!;
    // 이번 면접 결과로 약점 지도 갱신 (질문마다 첫 시도만)
    const firsts = s.answers.filter((a, i, arr) => arr.findIndex((b) => b.questionId === a.questionId) === i);
    writeWeakness(updateWeaknessMap(readWeakness(), firsts));
    try {
      const summary = await api.summary(s.provider, s.target, s.insight, s.answers, settings.coachTone);
      commit({ ...s, summary, status: 'completed' });
    } catch (e) {
      commit({ ...s, status: 'completed' });
      console.warn(e);
    }
    go(`report/${s.id}`);
  };

  // 다음 질문으로 넘어가면 면접관이 질문을 읽어준다 (핸즈프리가 아닐 때는 녹음은 사용자가 시작)
  useEffect(() => {
    if (!settings.handsFree && settings.speakQuestions && phase === 'ready' && question && index > 0) void speak(question.text, session.target.interviewerStyle);
  }, [index]);

  // 핸즈프리: 다음 질문 자동 진행
  useEffect(() => {
    if (settings.handsFree && phase === 'ready' && question && index > 0) void ask();
    if (settings.handsFree && phase === 'ready' && !question && session.answers.length) void finish();
  }, [index, phase]);

  const answeredIds = new Set(session.answers.map((a) => a.questionId));
  const limitMs = (question?.timeLimitSec ?? 90) * 1000;
  const elapsed = live?.elapsedMs ?? 0;
  const over = elapsed > limitMs;

  return (
    <div className="room">
      <div className="room-top">
        <button className="btn btn--ghost btn--sm" onClick={() => go(session.goalId ? `goal/${session.goalId}` : 'today')}>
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
          <p className="muted">마지막 답변까지 살펴보고 있어요.</p>
        </div>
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
          <div className="q-meta">
            질문 {index + 1} / {total}
            {question.id.includes('-f') && <span className="badge badge--follow">꼬리질문</span>}
            {question.basis && <span className="badge badge--ok">{session.target.company} 맞춤</span>}
            {question.askedBy && <span className="badge badge--rec">{question.askedBy}</span>}
            <span className="muted"> {question.timeLimitSec}초 안에</span>
          </div>
          <h1 className="q-text">{question.text}</h1>
          {question.basis && <p className="basis">{question.basis}</p>}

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
                <textarea rows={4} value={typed} placeholder="이 브라우저는 음성 인식을 지원하지 않아요. 말한 내용을 직접 적어 주세요(시간과 말 끊김은 그대로 재요)." onChange={(e) => setTyped(e.target.value)} />
              )}
              <button className="mic mic--on" onClick={stopAnswer} aria-label="답변 끝내기">
                <Square size={30} fill="currentColor" />
              </button>
              <p className="muted small">답변을 마치면 눌러 주세요{settings.handsFree ? '. 5초 동안 말이 없으면 자동으로 넘어가요' : ''}</p>
            </>
          )}

          {phase === 'asking' && <p className="muted">면접관이 질문하는 중…</p>}

          {phase === 'thinking' && (
            <div className="stack center">
              <div className="loader small" />
              <p className="muted">면접관이 답변을 듣고 메모하고 있어요. 꼬리질문이 이어질 수 있어요.</p>
              <button className="btn btn--ghost btn--sm" onClick={skipWait}>
                기다리지 않고 다음 질문
              </button>
            </div>
          )}

          {phase === 'ready' && (
            <>
              <button className="mic" onClick={startAnswer} aria-label="답변 시작">
                <Mic size={42} strokeWidth={2.4} />
              </button>
              <div className="row center">
                <button className="btn btn--ghost btn--sm" onClick={() => speak(question.text, session.target.interviewerStyle)}>
                  <Volume2 size={16} /> 질문 다시 듣기
                </button>
                {index === session.answers.length && session.answers.length === 0 && settings.handsFree && (
                  <button className="btn btn--sm" onClick={ask}>
                    핸즈프리 시작
                  </button>
                )}
              </div>
              <p className="muted small">버튼을 누르고 실제 면접처럼 소리 내어 답해 보세요. 녹음은 저장하지 않아요.</p>
            </>
          )}
          {error && <div className="alert">{error}</div>}
        </div>
      )}

      <div className="room-bottom">
        <label className="toggle">
          <input type="checkbox" checked={settings.speakQuestions} onChange={(e) => setSettings({ ...settings, speakQuestions: e.target.checked })} /> 질문 읽어주기
        </label>
        <label className="toggle">
          <input type="checkbox" checked={settings.handsFree} onChange={(e) => setSettings({ ...settings, handsFree: e.target.checked })} /> 핸즈프리 (자동 진행)
        </label>
        {session.answers.length > 0 && question && phase === 'ready' && (
          <button className="btn btn--ghost btn--sm" onClick={finish}>
            여기까지 하고 보고서 보기
          </button>
        )}
      </div>
    </div>
  );
}
