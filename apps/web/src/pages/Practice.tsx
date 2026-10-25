import { useRef, useState } from 'react';
import { ArrowLeft, Brain, ChevronRight, Gauge, ListChecks, Mic, Square, Timer } from 'lucide-react';
import { countSyllables, dailyQuestion, GENERIC_INSIGHT, PACE_SENTENCES, UNKNOWN_QUESTIONS, type InterviewQuestion } from '@cc/core';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { AnswerRecorder } from '../lib/recorder.ts';
import { transcribeAnswer } from '../lib/voice.ts';
import { Coach } from '../components/Character.tsx';

/** 연습 탭: 회사와 상관없이 기본기를 다지는 곳 */
export function PracticeHub() {
  const [settings] = useSettings();
  const j = useJourney();
  const daily = dailyQuestion(j.sessions, j.weakness);
  const goal = j.goals.find((g) => g.research);

  const start = (questions: InterviewQuestion[], label: string) => {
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
      <div className="hello">
        <Coach pose="cheer" size={88} />
        <div>
          <h1>연습</h1>
          <p className="lead">회사와 상관없이 기본기를 다져요. 회사에 맞춘 모의면접은 목표에서 할 수 있어요.</p>
        </div>
      </div>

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
          <span className="task-icon ti-discovery">
            <Brain size={24} />
          </span>
          <span className="task-body">
            <strong>모르는 질문 받아치기</strong>
            <span className="muted small">모르는 건 인정하고, 아는 것과 연결하고, 어떻게 알아볼지 말하는 연습이에요.</span>
          </span>
          <ChevronRight size={20} />
        </button>
        <a className="card card--link drill" href="#/practice/pace">
          <span className="task-icon ti-interview">
            <Gauge size={24} />
          </span>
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
          <span className="task-icon ti-quest">
            <ListChecks size={24} />
          </span>
          <span className="task-body">
            <strong>인성검사</strong>
            <span className="muted small">40문항, 4분이면 돼요. 한결같이 솔직하게 답하는지 봐요.</span>
          </span>
          <ChevronRight size={20} />
        </a>
        <a className="card card--link drill" href="#/practice/aptitude">
          <span className="task-icon ti-goal">
            <Brain size={24} />
          </span>
          <span className="task-body">
            <strong>적성검사</strong>
            <span className="muted small">수열, 응용 수리, 자료 해석, 언어 추리를 12분 동안 풀어요.</span>
          </span>
          <ChevronRight size={20} />
        </a>
      </div>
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
  const rec = useRef<AnswerRecorder | null>(null);
  const sentence = PACE_SENTENCES[i];

  const startRec = async () => {
    setError('');
    const r = new AnswerRecorder(() => undefined, setError);
    rec.current = r;
    try {
      await r.start();
      setState('rec');
    } catch {
      setError('마이크를 켜지 못했어요. 브라우저 설정에서 마이크를 허용해 주세요.');
    }
  };
  const stopRec = async () => {
    if (!rec.current) return;
    const r = await rec.current.stop();
    rec.current = null;
    const server = await transcribeAnswer(r.audio);
    // 말하기 시작부터 끝까지만 잰다
    const lead = r.pauses.find((p) => p.startMs === 0)?.durationMs ?? 0;
    const speakingMs = Math.max(800, (server?.segments.at(-1)?.endMs ?? r.durationMs) - (server?.segments[0]?.startMs ?? lead));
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
