import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookmarkPlus, Check, Mic, RotateCcw, MessageCircle } from 'lucide-react';
import {
  isBlankStoryAnswer,
  isProductionRole,
  storyCard,
  storyContext,
  storyDone,
  storyRemaining,
  storySessionQuestions,
  STORY_FIRST_QUESTION,
  STORY_GOALS,
  STORY_INSIGHT,
  STORY_MAX_TURNS,
  STORY_TRIES,
  type StoryDraft,
  type StoryGoal,
  type StoryTurn,
} from '@cc/core';
import { api } from '../lib/api.ts';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { useBusy } from '../lib/useBusy.ts';
import { toast } from '../lib/celebrate.ts';
import { Coach } from '../components/Character.tsx';
import { SpokenAnswerBox } from '../components/SpokenAnswerBox.tsx';
import '../numbers.css';
import '../story.css';

/**
 * 경험을 질문으로 끌어내 1분짜리 말로: "그때 뭐가 제일 힘들었어요?"처럼 짧은 질문을 하나씩 묻고,
 * 짧게 답한 것을 모아 1분 면접 답을 만든다. 그 답을 소리 내어 몇 번 해 보는 모의면접으로 이어 가고,
 * 원하면 경험 카드로 저장한다. 질문과 1분 답은 AI가 만들고 말하지 않은 숫자는 서버에서 걸러 낸다
 */
export function StoryDigPage() {
  const j = useJourney();
  const [settings] = useSettings();
  const [goal, setGoal] = useState<StoryGoal | null>(null);
  const [turns, setTurns] = useState<StoryTurn[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [draft, setDraft] = useState<StoryDraft | null>(null);
  const [saved, setSaved] = useState(false);
  const { busy, error, run, cancel } = useBusy();
  const role = j.profile.desiredRoles.find(isProductionRole) ?? j.goals.find((g) => !g.archivedAt && isProductionRole(g.role))?.role ?? j.profile.desiredRoles[0] ?? '';
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), [turns.length, pending, draft]);

  const args = (g: StoryGoal, t: StoryTurn[]) => ({ provider: settings.provider, goal: g, role, turns: t });

  const finish = (g: StoryGoal, t: StoryTurn[]) =>
    run(async (signal) => {
      setPending(null);
      const d = await api.storyDraft(args(g, t), signal);
      if (signal.aborted) return;
      setDraft(d);
    });

  const ask = (g: StoryGoal, t: StoryTurn[]) =>
    run(async (signal) => {
      const next = await api.storyNext(args(g, t), signal);
      if (signal.aborted) return;
      if (next.question) setPending(next.question);
      else {
        const d = await api.storyDraft(args(g, t), signal);
        if (!signal.aborted) setDraft(d);
      }
    });

  const begin = (g: StoryGoal) => {
    setGoal(g);
    setTurns([]);
    setDraft(null);
    setSaved(false);
    // 첫 질문은 정해 두어 기다리지 않는다
    setPending(STORY_FIRST_QUESTION);
  };

  const answer = (text: string, skipped: boolean) => {
    if (!goal || !pending) return;
    const t = [...turns, { question: pending, answer: skipped ? '생각이 안 나요' : text.trim() }];
    setTurns(t);
    setPending(null);
    if (storyDone(t)) void finish(goal, t);
    else void ask(goal, t);
  };

  const reset = () => {
    cancel();
    setGoal(null);
    setTurns([]);
    setPending(null);
    setDraft(null);
    setSaved(false);
  };

  const practice = () => {
    if (!goal || !draft?.answer) return;
    const id = uid();
    const qs = storySessionQuestions(goal);
    saveSession({
      id,
      createdAt: new Date().toISOString(),
      provider: settings.provider,
      target: {
        company: STORY_GOALS[goal].label,
        role: role || '내 경험 말하기',
        jobPostingText: '',
        extraNotes: '',
        interviewType: 'personality',
        questionCount: qs.length,
        interviewerStyle: 'warm',
        storyContext: storyContext(draft.answer, turns),
      },
      insight: STORY_INSIGHT,
      questions: qs,
      answers: [],
      status: 'in-progress',
      kind: 'drill',
      drill: 'story',
    });
    go(`interview/${id}`);
  };

  const saveCard = () => {
    if (!draft) return;
    const now = new Date().toISOString();
    j.setProfile({ ...j.profile, experiences: [...j.profile.experiences, storyCard(draft, uid(), now)], updatedAt: now });
    setSaved(true);
    toast('경험 카드에 저장했어요', draft.title || '1분 답으로 정리한 경험', { action: { label: '이력서에서 보기', run: () => go('me/resume') } });
  };

  const answered = turns.filter((t) => !isBlankStoryAnswer(t.answer)).length;
  const step = Math.min(turns.length + 1, STORY_MAX_TURNS);

  return (
    <div className="page narrow story">
      <a href="#/practice" className="back small">
        <ArrowLeft size={16} /> 연습
      </a>
      {!goal ? (
        <>
          <div className="story-hero">
            <Coach pose="note" size={120} />
            <div>
              <h1>내 경험을 1분 말로</h1>
              <p className="lead">짧게 몇 번 물어볼게요. 답을 모아 면접에서 할 1분 답을 만들어 드려요.</p>
            </div>
          </div>
          <p className="small muted story-note">5분쯤 걸려요. 시킨 일이라도 괜찮아요.</p>
          <div className="story-goals">
            {(['hardship', 'intro'] as const).map((g) => (
              <button key={g} className="card card--link story-goal" onClick={() => begin(g)}>
                <strong>{STORY_GOALS[g].label}</strong>
                <span className="small muted">"{STORY_GOALS[g].question}"</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="story-progress" aria-label={draft ? '다 물었어요' : `질문 ${step}/${STORY_MAX_TURNS}`}>
            <span className="small">
              <b>{STORY_GOALS[goal].label}</b> {draft ? '다 물었어요' : `${storyRemaining(turns)}개 남았어요`}
            </span>
            <span className="story-dots" aria-hidden>
              {Array.from({ length: STORY_MAX_TURNS }, (_, i) => (
                <i key={i} className={i < turns.length ? 'done' : i === turns.length && !draft ? 'now' : ''} />
              ))}
            </span>
          </div>
          <div className="chat">
            {turns.map((t, i) => (
              <div key={i} className="numbers-turn">
                <div className="bubble-row coach">
                  <div className="bubble-line">
                    <Coach pose="think" size={44} />
                    <div className="bubble">{t.question}</div>
                  </div>
                </div>
                <div className="bubble-row user">
                  <div className={`bubble ${isBlankStoryAnswer(t.answer) ? 'numbers-unknown' : ''}`}>{t.answer}</div>
                </div>
              </div>
            ))}
            {pending && (
              <div className="bubble-row coach numbers-now">
                <div className="bubble-line">
                  <Coach pose="think" size={56} />
                  <div className="bubble story-q">{pending}</div>
                </div>
              </div>
            )}
            {busy && (
              <div className="bubble-row coach">
                <div className="bubble-line">
                  <Coach pose="think" size={44} />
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
          </div>
          {error && (
            <div className="alert">
              {error}{' '}
              <button className="link-btn small" onClick={() => (storyDone(turns) ? finish(goal, turns) : ask(goal, turns))}>
                다시 하기
              </button>
            </div>
          )}
          {pending && !busy && <SpokenAnswerBox key={turns.length} className="numbers-answer" onAnswer={answer} rows={2} placeholder="한두 마디면 돼요. 예: 체결기 토크 값을 적었어요" skipLabel="생각이 안 나요" />}
          {draft && !busy && (
            <div className="card story-draft">
              <div className="story-draft-head">
                <Coach pose="cheer" size={72} />
                <p className="story-why">{draft.why}</p>
              </div>
              {draft.answer ? (
                <>
                  <span className="small muted">말씀하신 것만으로 만든 1분 답이에요</span>
                  <p className="story-answer">{draft.answer}</p>
                  {/\(.+?\)/.test(draft.answer) && <p className="small muted">괄호 자리는 기억나는 대로 채워서 말해 보세요.</p>}
                  <button className="btn btn--primary" onClick={practice}>
                    <Mic size={16} /> 소리 내어 {STORY_TRIES}번 해 보기
                  </button>
                  <p className="small muted story-note">한 번 할 때마다 고칠 점을 하나만 알려 드려요.</p>
                  <div className="row">
                    {saved ? (
                      <span className="small ok">
                        <Check size={14} /> 경험 카드에 저장했어요
                      </span>
                    ) : (
                      <button className="btn btn--sm" onClick={saveCard}>
                        <BookmarkPlus size={15} /> 경험 카드로 저장
                      </button>
                    )}
                    <button className="btn btn--ghost btn--sm" onClick={reset}>
                      <RotateCcw size={14} /> 다른 경험으로
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="small">{answered ? '들은 것만으로는 1분 답을 만들기 어려웠어요. 한 번 더 해 볼까요?' : '답을 하나도 못 들었어요. 생각나는 일 하나만 떠올려 다시 해 봐요.'}</p>
                  <button className="btn btn--sm" onClick={() => begin(goal)}>
                    <RotateCcw size={15} /> 다시 하기
                  </button>
                </>
              )}
            </div>
          )}
          <div ref={endRef} />
        </>
      )}
    </div>
  );
}

/** 연습 탭 입구 */
export function StoryDigEntry({ highlight = false }: { highlight?: boolean }) {
  return (
    <a className={`card card--link story-entry ${highlight ? 'story-entry--on' : ''}`} href="#/practice/story">
      <MessageCircle size={22} aria-hidden />
      <span className="task-body">
        <strong>내 경험을 1분 말로</strong>
        <span className="muted small">"그때 뭐가 제일 힘들었어요?"처럼 짧게 물어요. 답을 모아 면접에서 할 1분 답을 만들어 드려요.</span>
      </span>
    </a>
  );
}
