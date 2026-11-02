import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Brain, ChevronRight, Gauge, ListChecks, Mic, Square, Timer } from 'lucide-react';
import { countSyllables, dailyQuestion, GENERIC_INSIGHT, PACE_SENTENCES, UNKNOWN_QUESTIONS, type InterviewQuestion } from '@cc/core';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { AnswerRecorder, micErrorMessage } from '../lib/recorder.ts';
import { transcribeAnswer } from '../lib/voice.ts';
import { itemSrc } from '../components/Character.tsx';
import { TestPrepSection } from '../components/TestPrep.tsx';

/** 연습용 면접을 만들어 바로 시작한다 */
function useStartPractice() {
  const [settings] = useSettings();
  const j = useJourney();
  const goal = j.goals.find((g) => g.research);
  return (questions: InterviewQuestion[], label: string) => {
    const id = uid();
    saveSession({
      id,
      createdAt: new Date().toISOString(),
      provider: settings.provider,
      target: { company: goal?.company ?? label, role: goal?.role ?? '기본기 연습', jobPostingText: '', extraNotes: '', interviewType: 'mixed', questionCount: questions.length },
      insight: goal?.research ?? GENERIC_INSIGHT,
      questions,
      answers: [],
      status: 'in-progress',
      goalId: goal?.id,
    });
    go(`interview/${id}`);
  };
}

/** 연습 탭: 회사와 상관없이 기본기를 다지는 곳 */
export function PracticeHub() {
  const j = useJourney();
  const daily = dailyQuestion(j.sessions, j.weakness);
  const start = useStartPractice();

  const unknownSet = (): InterviewQuestion[] => {
    const seed = Math.floor(Date.now() / 86400000);
    return [0, 1].map((k) => ({
      id: `u${k + 1}`,
      text: UNKNOWN_QUESTIONS[(seed + k * 3) % UNKNOWN_QUESTIONS.length],
      category: 'situation',
      intent: '모르는 질문에 당황하지 않고 답하기: 모르는 건 솔직히 인정하고, 아는 것과 연결하고, 어떻게 알아볼지 말하기',
      traitsProbed: ['침착함', '학습 태도'],
      timeLimitSec: 60,
      fromPastQuestion: false,
      basis: '모르는 질문을 받았을 때 침착하게 답하는 연습이에요',
      askedBy: null,
    }));
  };

  return (
    <div className="page">
      <h1>연습</h1>
      <p className="lead">회사와 상관없이 기본기를 다져요. 회사에 맞춘 모의면접은 목표에서 할 수 있어요.</p>

      <button className="daily card" onClick={() => start([daily.question], '오늘의 3분 면접')}>
        <span className="daily-tag">
          <Timer size={16} /> 오늘의 3분 면접
        </span>
        <strong className="daily-q">{daily.question.text}</strong>
        <span className="muted small">{daily.reason}</span>
        <span className="btn btn--primary btn--sm daily-go">
          <Mic size={15} /> 답해 보기
        </span>
      </button>

      <h2>말하기 습관 훈련</h2>
      <div className="grid2">
        <button className="card card--link drill" onClick={() => start(unknownSet(), '모르는 질문 받아치기')}>
          <img className="sticker" src={itemSrc('roundglasses')} alt="" aria-hidden loading="lazy" decoding="async" />
          <span className="task-body">
            <strong>모르는 질문 받아치기</strong>
            <span className="muted small">모르는 건 인정하고, 아는 것과 연결하고, 어떻게 알아볼지 말하는 연습이에요.</span>
          </span>
          <ChevronRight size={20} />
        </button>
        <a className="card card--link drill" href="#/start/warmup">
          <img className="sticker" src={itemSrc('headset')} alt="" aria-hidden loading="lazy" decoding="async" />
          <span className="task-body">
            <strong>1분 말하기 습관 재 보기</strong>
            <span className="muted small">1분 자기소개를 하면 말속도와 멈춘 곳을 바로 알려 드려요. 녹음은 저장하지 않아요.</span>
          </span>
          <ChevronRight size={20} />
        </a>
        <a className="card card--link drill" href="#/practice/pace">
          <img className="sticker" src={itemSrc('mic')} alt="" aria-hidden loading="lazy" decoding="async" />
          <span className="task-body">
            <strong>천천히 또박또박 말하기</strong>
            <span className="muted small">긴장하면 말이 빨라져요. 문장을 읽으며 편한 속도를 몸에 익혀요.</span>
          </span>
          <ChevronRight size={20} />
        </a>
      </div>

      <h2>인적성</h2>
      <div className="grid2">
        <a className="card card--link drill" href="#/practice/personality">
          <img className="sticker" src={itemSrc('ribbon')} alt="" aria-hidden loading="lazy" decoding="async" />
          <span className="task-body">
            <strong>인성검사</strong>
            <span className="muted small">40문항, 4분이면 돼요. 한결같이 솔직하게 답하는지 봐요.</span>
          </span>
          <ChevronRight size={20} />
        </a>
        <a className="card card--link drill" href="#/practice/aptitude">
          <img className="sticker" src={itemSrc('certframe')} alt="" aria-hidden loading="lazy" decoding="async" />
          <span className="task-body">
            <strong>적성검사</strong>
            <span className="muted small">수열, 응용 수리, 자료 해석, 언어 추리를 12분 동안 풀어요.</span>
          </span>
          <ChevronRight size={20} />
        </a>
      </div>
      <TestPrepSection goals={j.goals} weakness={j.weakness} />
    </div>
  );
}

/** 편한 말속도: 분당 280~340음절 */
const PACE_MIN = 280;
const PACE_MAX = 340;

export function PacePage() {
  const [i, setI] = useState(0);
  const [state, setState] = useState<'idle' | 'rec' | 'done'>('idle');
  const [results, setResults] = useState<number[]>([]);
  const [error, setError] = useState('');
  const [micBlocked, setMicBlocked] = useState(false);
  const rec = useRef<AnswerRecorder | null>(null);
  const sentence = PACE_SENTENCES[i];
  const j = useJourney();
  const startPractice = useStartPractice();
  // 화면을 떠나면 마이크와 음성 인식을 끈다
  useEffect(() => () => rec.current?.cancel(), []);

  const startRec = async () => {
    setError('');
    setMicBlocked(false);
    const r = new AnswerRecorder(() => undefined, setError);
    rec.current = r;
    try {
      await r.start();
      setState('rec');
    } catch {
      rec.current = null;
      setError('');
      setMicBlocked(true);
    }
  };
  const stopRec = async () => {
    if (!rec.current) return;
    const r = await rec.current.stop();
    rec.current = null;
    const server = await transcribeAnswer(r.audio);
    // 목소리가 들리지 않았으면 결과를 내지 않는다 (아무것도 읽지 않아도 숫자가 나오지 않게)
    const heard = (server?.text || r.transcript).trim();
    if (r.speechStartMs < 0 || (!heard && !server)) {
      setState('idle');
      setError('목소리가 잘 들리지 않았어요. 마이크 가까이에서 다시 읽어 주세요.');
      return;
    }
    setError('');
    // 말하기 시작부터 마지막 소리까지만 잰다 (다 읽고 멈춤 버튼을 누르기까지의 시간은 빼고)
    const startMs = server?.segments[0]?.startMs ?? r.speechStartMs;
    const endMs = server?.segments.at(-1)?.endMs ?? r.speechEndMs;
    const speakingMs = Math.max(800, endMs - startMs);
    const spm = Math.round(countSyllables(sentence) / (speakingMs / 60000));
    setResults([...results, spm]);
    setState('done');
  };
  const last = results.at(-1);
  const verdict = last === undefined ? '' : last > PACE_MAX ? '조금 빨라요. 쉼표에서 한 박자 쉬어 보세요.' : last < PACE_MIN ? '조금 느려요. 한 문장을 한 호흡에 말해 보세요.' : '딱 듣기 좋은 속도예요!';

  return (
    <div className="page narrow center">
      <a href="#/practice" className="back small" style={{ alignSelf: 'flex-start' }}>
        <ArrowLeft size={16} /> 연습
      </a>
      <h1>천천히 또박또박 말하기</h1>
      <p className="lead">면접관에게 말하듯 소리 내어 읽어 주세요. 듣기 편한 속도는 1분에 {PACE_MIN}~{PACE_MAX}음절이에요.</p>
      <div className="card pace-card">
        <div className="muted small">
          {i + 1} / {PACE_SENTENCES.length}
        </div>
        <p className="pace-sentence">{sentence}</p>
        {last !== undefined && state === 'done' && (
          <div className={`pace-result ${last > PACE_MAX ? 'fast' : last < PACE_MIN ? 'slow' : 'ok'}`}>
            <strong>1분에 {last}음절</strong>
            <span>{verdict}</span>
          </div>
        )}
      </div>
      {error && <div className="alert">{error}</div>}
      {micBlocked && (
        <div className="card mic-blocked">
          <strong>마이크를 켜지 못했어요</strong>
          <p className="muted small">주소창 왼쪽의 자물쇠 아이콘을 눌러 마이크를 허용한 뒤 다시 눌러 주세요. 지금 소리를 내기 어렵다면 글로 답하는 연습부터 해 봐도 좋아요.</p>
          <div className="row center">
            <button className="btn btn--sm" onClick={startRec}>
              다시 시도하기
            </button>
            <button className="btn btn--primary btn--sm" onClick={() => startPractice([dailyQuestion(j.sessions, j.weakness).question], '오늘의 3분 면접')}>
              글로 3분 면접 보기
            </button>
          </div>
        </div>
      )}
      {state === 'rec' ? (
        <button className="mic mic--on" onClick={stopRec} aria-label="다 읽었어요">
          <Square size={30} fill="currentColor" />
        </button>
      ) : (
        <button className="mic" onClick={startRec} aria-label="읽기 시작">
          <Mic size={42} strokeWidth={2.4} />
        </button>
      )}
      {state === 'done' && (
        <div className="row center">
          <button className="btn btn--ghost btn--sm" onClick={startRec}>
            한 번 더 읽기
          </button>
          {i < PACE_SENTENCES.length - 1 && (
            <button
              className="btn btn--primary btn--sm"
              onClick={() => {
                setI(i + 1);
                setState('idle');
              }}
            >
              다음 문장
            </button>
          )}
        </div>
      )}
    </div>
  );
}
