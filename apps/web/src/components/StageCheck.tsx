import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  answerStageCheck,
  FORMAT_STRATEGY,
  INTERVIEW_FORMATS,
  nextRound,
  pendingStageChecks,
  type Goal,
  type InterviewFormat,
  type InterviewRound,
  type NextInterview,
  type StageAnswer,
  type StageCheck,
  withJosa,
} from '@cc/core';
import { removeGoal, restoreGoal, updateGoals, useGoals } from '../lib/store.ts';
import { toast } from '../lib/celebrate.ts';
import { go } from '../lib/router.ts';
import { Coach } from './Character.tsx';
import { Dialog, DialogCloseButton } from './Dialog.tsx';
import '../stageCheck.css';
import { rememberAppliedResume } from '../lib/resumeVersions.ts';

/**
 * 앱을 열면 날짜가 지났는데 소식이 없는 목표에 하나씩 묻는다 (서류 냈는지, 서류 결과, 면접 날짜, 면접 결과).
 * "나중에"는 이번에만 닫고, "아직이에요"는 며칠 뒤에 다시 묻는다.
 */

const DISMISS_KEY = 'cc.stagecheck.dismissed';
const dismissed = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(DISMISS_KEY) || '[]') as string[];
  } catch {
    return [];
  }
};
const keyOf = (c: StageCheck) => `${c.goalId}:${c.kind}`;

function patchGoal(id: string, patch: Partial<Goal>) {
  updateGoals((list) => list.map((g) => (g.id === id ? { ...g, ...patch } : g)));
}

/** 다른 창(선물, 레벨업 등)이 떠 있는 동안은 기다렸다가, 화면이 조용해지면 연다 */
function useQuietScreen(): boolean {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    let calm = 0;
    const t = window.setInterval(() => {
      calm = document.querySelector('[role="dialog"][aria-modal="true"]') ? 0 : calm + 1;
      setQuiet(calm >= 2);
    }, 700);
    return () => window.clearInterval(t);
  }, []);
  return quiet;
}

export function StageCheckHost() {
  const [goals] = useGoals();
  const [skip, setSkip] = useState(dismissed);
  const quiet = useQuietScreen();
  // 연 질문은 답한 뒤에도 (다음 면접 전략을 보여 주느라) 사용자가 닫을 때까지 그대로 둔다
  const [active, setActive] = useState<StageCheck | null>(null);
  const check = pendingStageChecks(goals).find((c) => !skip.includes(keyOf(c)));
  useEffect(() => {
    if (!active && check && quiet) setActive(check);
  }, [active, check && keyOf(check), quiet]);
  const goal = active && goals.find((g) => g.id === active.goalId);
  if (!active || !goal) return null;
  /** answered가 아니면 이번에는 다시 묻지 않는다 */
  const close = (answered: boolean) => {
    if (!answered) {
      const next = [...skip, keyOf(active)];
      setSkip(next);
      try {
        sessionStorage.setItem(DISMISS_KEY, JSON.stringify(next));
      } catch {
        /* noop */
      }
    }
    setActive(null);
  };
  return <StageCheckSheet key={keyOf(active)} check={active} goal={goal} onClose={close} />;
}

type Step = 'ask' | 'next' | 'date' | 'strategy' | 'review';

/** 결과 기다리는 서류에 "결과 알려 주기"를 눌렀을 때처럼, 날짜와 상관없이 열 때도 쓴다 */
export function StageCheckSheet({ check, goal, onClose }: { check: StageCheck; goal: Goal; onClose: (answered: boolean) => void }) {
  const firstStep: Step = check.kind === 'interviewDate' ? 'date' : 'ask';
  const [step, setStep] = useState<Step>(firstStep);
  const [saved, setSaved] = useState<InterviewFormat | undefined>();
  const [answered, setAnswered] = useState(false);
  const [silent, setSilent] = useState(false);
  const answer = (a: StageAnswer, done = true) => {
    const patch = answerStageCheck(goal, a);
    setAnswered(true);
    if (patch === 'delete') {
      const removed = removeGoal(goal.id);
      if (removed) toast('목표에서 지웠어요', `${goal.company} ${goal.role}`, { ms: 6000, action: { label: '되돌리기', run: () => restoreGoal(removed) } });
    } else patchGoal(goal.id, patch);
    if (done) onClose(true);
  };
  const applied = () => {
    answer({ kind: 'applied', applied: true });
    rememberAppliedResume(goal);
    toast('잘했어요', '서류 결과가 나올 즈음 다시 여쭤볼게요.');
  };

  const pass = () => setStep('next');
  const later = () => answer({ kind: 'later', check: check.kind });
  const fail = (noNews = false) => {
    if (check.kind === 'docResult') {
      // 서류는 닫지 않고 돌아보기를 언제 할지 고르게 한다 (기본은 다음 날 아침)
      answer({ kind: 'docResult', result: noNews ? 'silent' : 'fail' }, false);
      setSilent(noNews);
      setStep('review');
    } else {
      answer({ kind: 'interviewResult', result: 'fail' });
      toast('결과를 적어 뒀어요', '받은 질문을 남겨 두면 다음 면접에 쓸 수 있어요.', { ms: 6000, action: { label: '복기하기', run: () => go(`goal/${goal.id}`) } });
    }
  };
  const saveNext = (next: NextInterview | 'final') => {
    const last = next === 'final';
    if (check.kind === 'docResult' && next !== 'final') answer({ kind: 'docResult', result: 'pass', next }, false);
    else answer({ kind: 'interviewResult', result: 'pass', next }, last);
    if (last) return toast(`${goal.company} 최종 합격 축하해요!`, '여기까지 오는 길, 정말 멋졌어요.');
    // 바로 닫히지 않게: 저장한 다음 면접 종류의 전략을 보여 준다
    setSaved(next.format);
    setStep('strategy');
  };

  return (
    <Dialog backdrop="sheet-wrap" className="sheet stage-sheet" label={check.title} onClose={() => onClose(answered)} closeOnBackdrop>
      <span className="sheet-grip" aria-hidden />
      <DialogCloseButton className="sheet-x" label="나중에 하기">
        <X size={20} />
      </DialogCloseButton>
      {step === 'ask' && (
        <>
          <div className="stage-ask">
            <Coach pose="think" size={96} />
            <div>
              <h2>{check.title}</h2>
              <p className="muted">{check.body}</p>
            </div>
          </div>
          {check.kind === 'applied' ? (
            <div className="stage-actions">
              <button className="btn btn--primary grow" onClick={applied}>
                냈어요
              </button>
              <button className="btn grow" onClick={() => answer({ kind: 'applied', applied: false })}>
                안 냈어요
              </button>
            </div>
          ) : (
            <div className="stage-actions">
              <button className="btn btn--primary grow" onClick={pass}>
                붙었어요
              </button>
              <button className="btn grow" onClick={() => fail()}>
                떨어졌어요
              </button>
              {check.kind === 'docResult' && (
                <button className="btn grow" onClick={() => fail(true)}>
                  연락이 없어요
                </button>
              )}
              <button className="btn btn--ghost grow" onClick={later}>
                아직 몰라요
              </button>
            </div>
          )}
        </>
      )}
      {step === 'next' && (
        <NextForm
          title={check.kind === 'docResult' ? '축하해요! 면접은 언제예요?' : '축하해요! 다음 전형이 있나요?'}
          round={check.kind === 'docResult' ? '1차 면접' : nextRound(check.round)}
          canFinal={check.kind === 'interviewResult'}
          onSave={saveNext}
        />
      )}
      {step === 'date' && (
        <DateForm
          title={check.title}
          format={goal.interviewFormat}
          onSave={(date, time, format) => {
            answer({ kind: 'interviewDate', date, time, format }, false);
            setSaved(format ?? goal.interviewFormat);
            setStep('strategy');
          }}
          onLater={later}
        />
      )}
      {step === 'review' && (
        <>
          <div className="stage-ask">
            <Coach pose="wave" size={96} />
            <div>
              <h2>{silent ? '기다리느라 수고 많았어요' : '수고 많았어요'}</h2>
              <p className="muted">{silent ? `연락 없이 끝나는 곳도 많아요. ${goal.company} 목표는 보관해 둘게요.` : `${goal.company} 목표는 보관해 둘게요. 쌓은 경험은 그대로 남아 있어요.`}</p>
            </div>
          </div>
          <p className="small stage-review-note">떨어진 이유는 회사만 알아요. 그래도 공고와 낸 서류를 나란히 놓으면 다음에 바꿀 것 하나는 찾을 수 있어요.</p>
          <div className="stage-actions">
            <button className="btn btn--primary grow" onClick={() => onClose(true)}>
              내일 아침에 같이 봐요
            </button>
            <button
              className="btn grow"
              onClick={() => {
                onClose(true);
                go(`goal/${goal.id}/doc-review`);
              }}
            >
              지금 볼래요
            </button>
            <button
              className="btn btn--ghost grow"
              onClick={() => {
                updateGoals((list) => list.map((g) => (g.id === goal.id ? { ...g, docReview: { ...g.docReview, skipped: true } } : g)));
                onClose(true);
              }}
            >
              괜찮아요
            </button>
          </div>
        </>
      )}
      {step === 'strategy' && (
        <>
          <div className="stage-ask">
            <Coach pose="cheer" size={96} />
            <div>
              <h2>저장했어요</h2>
              <p className="muted">면접 전날 밤과 시작 전에 알려 드릴게요. 날짜를 아직 모르면 며칠 뒤에 다시 물어볼게요.</p>
            </div>
          </div>
          {saved && <FormatStrategyCard format={saved} />}
          <div className="stage-actions">
            <button
              className="btn btn--primary grow"
              onClick={() => {
                onClose(true);
                go(`goal/${goal.id}`);
              }}
            >
              면접 준비하러 가기
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}

/** 면접 종류 고르기 */
export function FormatPick({ value, onChange }: { value?: InterviewFormat; onChange: (f: InterviewFormat) => void }) {
  return (
    <div className="chips stage-formats" role="radiogroup" aria-label="면접 종류">
      {INTERVIEW_FORMATS.map((f) => (
        <button key={f} role="radio" aria-checked={value === f} className={`chip ${value === f ? 'selected' : ''}`} onClick={() => onChange(f)}>
          {f}
        </button>
      ))}
    </div>
  );
}

function NextForm({ title, round: initial, canFinal, onSave }: { title: string; round: InterviewRound; canFinal: boolean; onSave: (n: NextInterview | 'final') => void }) {
  const [round, setRound] = useState<InterviewRound>(initial);
  const [format, setFormat] = useState<InterviewFormat | undefined>();
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const rounds: InterviewRound[] = ['1차 면접', '2차 면접', '임원 면접'];
  return (
    <>
      <h2 className="stage-title">{title}</h2>
      <div className="stage-field">
        <span className="small muted">몇 번째 면접인가요?</span>
        <div className="chips" role="radiogroup" aria-label="면접 차수">
          {rounds.map((r) => (
            <button key={r} role="radio" aria-checked={round === r} className={`chip ${round === r ? 'selected' : ''}`} onClick={() => setRound(r)}>
              {r}
            </button>
          ))}
        </div>
      </div>
      <div className="stage-field">
        <span className="small muted">어떤 면접인가요? 종류에 맞는 준비법을 알려 드려요</span>
        <FormatPick value={format} onChange={setFormat} />
      </div>
      <div className="stage-field">
        <span className="small muted">날짜 (아직 모르면 비워 두세요)</span>
        <div className="stage-when">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="면접 날짜" />
          <input type="time" value={time} disabled={!date} onChange={(e) => setTime(e.target.value)} aria-label="시작 시각" />
        </div>
      </div>
      <div className="stage-actions">
        <button className="btn btn--primary grow" onClick={() => onSave({ round, format, date, ...(time ? { time } : {}) })}>
          {date ? '저장하기' : '날짜는 나중에 넣기'}
        </button>
        {canFinal && (
          <button className="btn grow" onClick={() => onSave('final')}>
            최종 합격이에요
          </button>
        )}
      </div>
    </>
  );
}

function DateForm({ title, format: initial, onSave, onLater }: { title: string; format?: InterviewFormat; onSave: (date: string, time: string | undefined, format?: InterviewFormat) => void; onLater: () => void }) {
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [format, setFormat] = useState(initial);
  return (
    <>
      <div className="stage-ask">
        <Coach pose="think" size={96} />
        <div>
          <h2>{title}</h2>
          <p className="muted">날짜를 넣으면 그날에 맞춰 준비 순서를 짜 드려요.</p>
        </div>
      </div>
      <div className="stage-when">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="면접 날짜" />
        <input type="time" value={time} disabled={!date} onChange={(e) => setTime(e.target.value)} aria-label="시작 시각" />
      </div>
      {!initial && (
        <div className="stage-field">
          <span className="small muted">어떤 면접인가요?</span>
          <FormatPick value={format} onChange={setFormat} />
        </div>
      )}
      <div className="stage-actions">
        <button className="btn btn--primary grow" disabled={!date} onClick={() => onSave(date, time || undefined, format)}>
          저장하기
        </button>
        <button className="btn btn--ghost grow" onClick={onLater}>
          아직 미정이에요
        </button>
      </div>
    </>
  );
}

/** 면접 종류별 준비 전략 */
export function FormatStrategyCard({ format }: { format: InterviewFormat }) {
  const s = FORMAT_STRATEGY[format];
  return (
    <div className="format-strategy">
      <strong>{format} 이렇게 준비해요</strong>
      <p className="small muted">
        {withJosa(s.who, '이', '가')} {s.focus} 봐요.
      </p>
      <ul>
        {s.tips.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </div>
  );
}
