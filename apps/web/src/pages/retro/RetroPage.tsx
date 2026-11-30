import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { retroDigest, retroOutcome, type Goal, type Retro, type RetroAnswer, type RetroOutcome, type RetroQuestions } from '@cc/core';
import { api } from '../../lib/api.ts';
import { useJourney } from '../../lib/journey.ts';
import { useSettings } from '../../lib/store.ts';
import { useBusy } from '../../lib/useBusy.ts';
import { toast } from '../../lib/celebrate.ts';
import { Character, Coach, DEFAULT_AVATAR } from '../../components/Character.tsx';
import { Missing } from '../../components/Missing.tsx';
import { RetroReportView } from './RetroReportView.tsx';
import './retro.css';
import { kv } from '../../lib/kv.ts';

type Question = RetroQuestions['questions'][number];

function readDraft(key: string): { questions: Question[]; answers: RetroAnswer[] } | null {
  try {
    return JSON.parse(kv.getItem(key) || 'null');
  } catch {
    return null;
  }
}

/**
 * 이번 지원 돌아보기: 햄스터가 3~5개를 짧게 묻고 → AI가 리포트를 만든다.
 * 이미 만든 리포트가 있으면 바로 보여 주고, "다시 돌아보기"로 새로 만들 수 있다.
 */
export function RetroPage({ goalId }: { goalId: string }) {
  const j = useJourney();
  const goal = j.goals.find((g) => g.id === goalId);
  const ended = goal ? retroOutcome(goal) : null;
  const saved = goal?.retro;
  // 저장한 리포트가 지금 결과와 같은 복기에 대한 것이면 그대로 보여 준다
  const fresh = !!saved && (!ended || saved.debriefId === ended.debrief.id);
  const [redo, setRedo] = useState(false);

  if (!goal) return <Missing title="목표를 찾지 못했어요" detail="지웠거나 다른 기기에만 있는 목표예요." href="#/goals" label="목표 목록 보기" />;
  if (saved && fresh && !redo) return <RetroReportView goal={goal} retro={saved} onRedo={ended ? () => setRedo(true) : undefined} />;
  // 서류에서 끝난 지원은 공고와 낸 서류를 비교하는 서류 돌아보기로 (면접 기록이 없어 여기서 물을 것이 없다)
  if (!ended && goal.application?.result === 'fail' && !(goal.debriefs ?? []).length)
    return <Missing title="서류에서 끝난 지원이에요" detail="공고와 낸 서류를 나란히 놓고 다음에 바꿀 것 하나를 찾아봐요." href={`#/goal/${goal.id}/doc-review`} label="서류 돌아보기" />;
  if (!ended) return <Missing title="아직 돌아볼 때가 아니에요" detail="최종 합격이나 불합격을 기록하면 이번 지원을 함께 돌아볼 수 있어요." href={`#/goal/${goal.id}/interview`} label="결과 기록하러 가기" />;
  return <RetroChat goal={goal} outcome={ended.outcome} debriefId={ended.debrief.id} onDone={() => setRedo(false)} />;
}

function RetroChat({ goal, outcome, debriefId, onDone }: { goal: Goal; outcome: RetroOutcome; debriefId: string; onDone: () => void }) {
  const j = useJourney();
  const [settings] = useSettings();
  const { busy, error, run, cancel } = useBusy();
  // 대화 중간에 다른 화면에 다녀와도 이어서 하도록 이 기기에 초안으로 남긴다
  const draftKey = `cc.draft.retro.${goal.id}.${debriefId}`;
  const [draft] = useState(() => readDraft(draftKey));
  const [questions, setQuestions] = useState<Question[] | null>(draft?.questions ?? null);
  const [answers, setAnswers] = useState<RetroAnswer[]>(draft?.answers ?? []);
  useEffect(() => {
    try {
      if (questions) kv.setItem(draftKey, JSON.stringify({ questions, answers }));
    } catch {
      /* 저장 공간이 없으면 초안만 못 남긴다 */
    }
  }, [questions, answers]);
  const [input, setInput] = useState('');
  const [making, setMaking] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const digest = retroDigest(goal, j.sessions, j.quests);
  const pass = outcome === 'pass';
  const gpt = settings.provider === 'chatgpt-subscription';

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [answers.length, questions, busy]);

  const start = () =>
    run(async (signal) => {
      const out = await api.retroQuestions({ provider: settings.provider, outcome, digest }, signal);
      setQuestions(out.questions);
    });

  const current = questions?.[answers.length];
  const finished = !!questions && answers.length >= questions.length;
  const reply = (text: string) => {
    if (!current) return;
    setAnswers((a) => [...a, { question: current.text, answer: text.trim() }]);
    setInput('');
  };

  const makeReport = () => {
    setMaking(true);
    void run(async (signal) => {
      try {
        const real = (goal.debriefs ?? []).flatMap((d) => [...d.questions.map((q) => q.text), d.note]).filter(Boolean);
        const report = await api.retroReport({ provider: settings.provider, outcome, digest, company: goal.company, role: goal.role, answers, real }, signal);
        const retro: Retro = { outcome, debriefId, answers, report, createdAt: new Date().toISOString() };
        j.setGoals((list) => list.map((g) => (g.id === goal.id ? { ...g, retro } : g)));
        try {
          kv.removeItem(draftKey);
        } catch {
          /* 지우지 못해도 다음 돌아보기에서 새로 묻는다 */
        }
        toast('돌아보기 리포트가 나왔어요', '다음 지원에 가져갈 것을 정리했어요');
        onDone();
      } finally {
        setMaking(false);
      }
    });
  };

  if (!questions)
    return (
      <div className="page narrow retro-page">
        <a href={`#/goal/${goal.id}/interview`} className="back small">
          <ArrowLeft size={16} /> {goal.company}
        </a>
        <div className="retro-hero">
          <div className="retro-hamster">
            <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={200} equip={j.equip} happy={pass} />
          </div>
          <h1>이번 지원 돌아보기</h1>
          <p className="retro-lead">
            {pass
              ? `${goal.company} 최종 합격 축하해요! 무엇이 통했는지 같이 정리해 두면 다음에도 그대로 꺼내 쓸 수 있어요.`
              : `${goal.company} 지원, 정말 수고 많았어요. 다음엔 무엇만 바꾸면 될지 같이 찾아봐요.`}
          </p>
          <p className="muted small">햄스터가 짧게 몇 가지만 물어볼게요. 기억나는 만큼만 답해도 괜찮아요.</p>
          {gpt ? (
            <div className="alert">
              돌아보기는 ChatGPT로 만들 수 없어요. <a href="#/me/plan">AI와 구독에서 다른 AI를 골라 주세요.</a>
            </div>
          ) : busy ? (
            <div className="retro-thinking" role="status">
              <span className="spinner-dot" aria-hidden />
              <span className="small">지금까지 쌓인 기록을 읽고 있어요</span>
              <button className="link-btn small" onClick={() => cancel()}>
                그만두기
              </button>
            </div>
          ) : (
            <button className="btn btn--primary retro-start" onClick={start}>
              돌아보기 시작하기
            </button>
          )}
          {error && <div className="alert">{error}</div>}
        </div>
      </div>
    );

  return (
    <div className="page narrow chat-page retro-page">
      <a href={`#/goal/${goal.id}/interview`} className="back small">
        <ArrowLeft size={16} /> {goal.company}
      </a>
      <h1>이번 지원 돌아보기</h1>
      <div className="retro-progress" aria-label={`${questions.length}개 중 ${Math.min(answers.length + 1, questions.length)}번째`}>
        {questions.map((q, i) => (
          <span key={q.id} className={i < answers.length ? 'done' : i === answers.length ? 'now' : ''} />
        ))}
      </div>
      <div className="chat">
        {questions.slice(0, answers.length + 1).map((q, i) => (
          <div key={q.id} className="retro-turn">
            <div className="bubble-row coach">
              <div className="bubble-line">
                <Coach pose={i === 0 ? 'wave' : 'note'} size={52} />
                <div className="bubble">{q.text}</div>
              </div>
            </div>
            {answers[i] && (
              <div className="bubble-row user">
                <div className="bubble">{answers[i].answer || '넘어갔어요'}</div>
              </div>
            )}
          </div>
        ))}
        {finished && !making && (
          <div className="bubble-row coach retro-turn">
            <div className="bubble-line">
              <Coach pose="cheer" size={52} />
              <div className="bubble">고마워요! 이제 리포트로 정리해 볼게요.</div>
            </div>
          </div>
        )}
        {making && busy && (
          <div className="bubble-row coach">
            <div className="bubble-line">
              <Coach pose="think" size={52} />
              <div className="bubble typing">
                <span />
                <span />
                <span />
              </div>
            </div>
            <button className="link-btn small" onClick={() => cancel('기다리지 않고 멈췄어요.')}>
              그만두기
            </button>
          </div>
        )}
        <div ref={endRef} />
      </div>
      {error && (
        <div className="alert">
          {error}{' '}
          {finished && (
            <button className="btn btn--sm" onClick={makeReport}>
              다시 해 보기
            </button>
          )}
        </div>
      )}
      <div className="composer">
        {finished ? (
          !busy && (
            <button className="btn btn--primary retro-make" onClick={makeReport}>
              리포트 만들기
            </button>
          )
        ) : (
          <>
            {current && current.suggestions.length > 0 && (
              <div className="chips">
                {current.suggestions.map((s) => (
                  <button key={s} className="chip" onClick={() => reply(s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}
            <div className="row">
              <textarea
                rows={2}
                value={input}
                placeholder="기억나는 만큼 적어 주세요"
                onChange={(e) => setInput(e.target.value.slice(0, 2000))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && input.trim()) {
                    e.preventDefault();
                    reply(input);
                  }
                }}
              />
              <button className="btn btn--primary" disabled={!input.trim()} onClick={() => reply(input)}>
                보내기
              </button>
            </div>
            <button className="link-btn small retro-skip" onClick={() => reply('')}>
              잘 기억나지 않아요, 넘어갈게요
            </button>
          </>
        )}
      </div>
    </div>
  );
}
