import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ClipboardCheck, RotateCcw, Search, SkipForward } from 'lucide-react';
import {
  SALARY_ASKER_LABEL,
  SALARY_LOOKUPS,
  SALARY_MAX_TURNS,
  SALARY_SCENE_LABEL,
  salaryShouldClose,
  TITLE_OFFER_CHECKS,
  type SalaryAsker,
  type SalaryLine,
  type SalaryReview,
  type SalaryScene,
} from '@cc/core';
import { api, type SalaryTalkArgs } from '../lib/api.ts';
import { useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { useBusy } from '../lib/useBusy.ts';
import { speak, stopSpeaking } from '../lib/voice.ts';
import { Coach } from '../components/Character.tsx';
import { SpokenAnswerBox } from '../components/SpokenAnswerBox.tsx';
import '../salaryTalk.css';

/**
 * 연봉 이야기 연습: 면접 끝에 대표나 인사 담당자가 "지금 연봉은요?"라고 묻거나 이사 직함에 낮춘 연봉을 제안하면,
 * 말이나 글로 답하고 꼬리를 물어 두세 번 주고받는다. 끝나면 내가 한 말을 인용한 고칠 점 하나와,
 * 비슷한 회사 연봉을 직접 찾아볼 곳, 직함 제안에서 따질 것을 보여 준다. 연봉 숫자를 대신 보여 주지 않는다.
 * goalId가 있으면 그 회사 면접관으로 묻는다
 */
export function SalaryTalkPage({ goalId }: { goalId?: string }) {
  const j = useJourney();
  const [settings] = useSettings();
  const goal = goalId ? j.goals.find((g) => g.id === goalId) : undefined;
  const back = goal ? { href: `#/goal/${goal.id}/practice`, label: goal.company } : { href: '#/practice', label: '연습' };
  const [asker, setAsker] = useState<SalaryAsker>('ceo');
  const [scene, setScene] = useState<SalaryScene>('ask');
  const [current, setCurrent] = useState('');
  const [offer, setOffer] = useState('');
  const [phase, setPhase] = useState<'setup' | 'talk' | 'done'>('setup');
  const [lines, setLines] = useState<SalaryLine[]>([]);
  const [review, setReview] = useState<SalaryReview | null>(null);
  const [talking, setTalking] = useState(false);
  const linesRef = useRef<SalaryLine[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const turn = useBusy();
  const judge = useBusy();

  useEffect(() => () => stopSpeaking(), []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [lines, review, turn.busy, judge.busy]);

  const who = SALARY_ASKER_LABEL[asker];
  const args = (history: SalaryLine[]): SalaryTalkArgs => ({ provider: settings.provider, company: goal?.company ?? '', role: goal?.role ?? j.profile.desiredRoles[0] ?? '', asker, scene, current: current.trim(), offer: offer.trim(), history });
  const myTurns = lines.filter((l) => l.speaker === 'me').length;

  const set = (next: SalaryLine[]) => {
    linesRef.current = next;
    setLines(next);
  };

  const evaluate = () =>
    judge.run(async (signal) => {
      const r = await api.salaryReview(args(linesRef.current), signal);
      if (signal.aborted) return;
      setReview(r);
    });

  /** 면접관의 다음 말을 받는다. 마무리할 때면 결과로 넘어간다 */
  const askInterviewer = async () => {
    const got: { line?: string; ended?: boolean; mine?: number } = {};
    await turn.run(async (signal) => {
      const history = linesRef.current;
      const r = await api.salaryTurn(args(history), signal);
      if (signal.aborted) return;
      set([...history, { speaker: 'interviewer', text: r.line }]);
      Object.assign(got, { line: r.line, ended: r.ended, mine: history.filter((l) => l.speaker === 'me').length });
    });
    if (!got.line) return;
    // 마무리 말이면 들려주는 동안 바로 돌아보기를 시작한다
    if ((got.mine ?? 0) > 0 && salaryShouldClose(got.mine ?? 0, !!got.ended)) {
      setPhase('done');
      void evaluate();
    }
    setTalking(true);
    await speak(got.line, 'poker', 2).catch(() => undefined);
    setTalking(false);
  };

  const begin = () => {
    set([]);
    setReview(null);
    setPhase('talk');
    void askInterviewer();
  };

  const answer = (text: string) => {
    const t = text.trim();
    if (!t) return;
    stopSpeaking();
    set([...linesRef.current, { speaker: 'me', text: t }]);
    void askInterviewer();
  };

  const reset = () => {
    stopSpeaking();
    turn.cancel();
    judge.cancel();
    set([]);
    setReview(null);
    setPhase('setup');
  };

  const myTurn = phase === 'talk' && !turn.busy && lines.length > 0 && lines[lines.length - 1].speaker === 'interviewer';

  return (
    <div className="page narrow salary">
      <a href={back.href} className="back small">
        <ArrowLeft size={16} /> {back.label}
      </a>
      {phase === 'setup' ? (
        <>
          <div className="salary-hero">
            <Coach pose="note" size={120} />
            <div>
              <h1>연봉 이야기 연습</h1>
              <p className="lead">"지금 연봉은요?"에 실제로 뭐라고 답하는지 연습해요. {goal ? `${goal.company} ` : ''}면접관이 꼬리를 물고 두세 번 되물어요.</p>
            </div>
          </div>
          <div className="card salary-setup">
            <fieldset>
              <legend className="small">누가 물어요</legend>
              <div className="chips">
                {(Object.keys(SALARY_ASKER_LABEL) as SalaryAsker[]).map((k) => (
                  <button key={k} className={`chip ${asker === k ? 'selected' : ''}`} aria-pressed={asker === k} onClick={() => setAsker(k)}>
                    {SALARY_ASKER_LABEL[k]}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="small">어떤 이야기예요</legend>
              <div className="chips">
                {(Object.keys(SALARY_SCENE_LABEL) as SalaryScene[]).map((k) => (
                  <button key={k} className={`chip ${scene === k ? 'selected' : ''}`} aria-pressed={scene === k} onClick={() => setScene(k)}>
                    {SALARY_SCENE_LABEL[k]}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="salary-field">
              <span className="small">지금 연봉 (말하는 그대로, 안 써도 돼요)</span>
              <input value={current} maxLength={40} placeholder="예: 7천 초반" onChange={(e) => setCurrent(e.target.value)} />
            </label>
            {scene === 'lower' && (
              <label className="salary-field">
                <span className="small">회사가 제시할 금액 (모르면 비워 두세요)</span>
                <input value={offer} maxLength={40} placeholder="비워 두면 금액 없이 낮춰 말해요" onChange={(e) => setOffer(e.target.value)} />
              </label>
            )}
            <p className="small muted">적은 금액은 이번 연습의 면접관 말에만 쓰고 저장하지 않아요. 면접관은 여기 적은 금액과 내가 말한 금액 말고는 숫자를 꺼내지 않아요.</p>
            <button className="btn btn--primary" onClick={begin}>
              {who}와 이야기 시작하기
            </button>
          </div>
          <Lookups />
        </>
      ) : (
        <>
          <div className="card salary-target">
            <span className="salary-tag">{SALARY_SCENE_LABEL[scene]}</span>
            <span className="small muted">{[goal?.company, who].filter(Boolean).join(', ')}</span>
          </div>
          <div className="chat">
            {lines.map((l, i) => (
              <div key={i} className={`bubble-row ${l.speaker === 'me' ? 'user' : 'coach'} salary-line`}>
                {l.speaker === 'me' ? (
                  <div className="bubble">{l.text}</div>
                ) : (
                  <div className="bubble-line">
                    <Coach pose="think" size={44} />
                    <div className="bubble">
                      <span className="salary-who">{who}</span>
                      {l.text}
                    </div>
                  </div>
                )}
              </div>
            ))}
            {turn.busy && (
              <div className="bubble-row coach">
                <div className="bubble-line">
                  <Coach pose="think" size={44} />
                  <div className="bubble typing">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              </div>
            )}
          </div>
          {turn.error && (
            <div className="alert">
              {turn.error}{' '}
              <button className="link-btn small" onClick={() => void askInterviewer()}>
                다시 하기
              </button>
            </div>
          )}
          {talking && (
            <button className="btn btn--ghost btn--sm" onClick={stopSpeaking}>
              <SkipForward size={15} /> 건너뛰기
            </button>
          )}
          {myTurn && (
            <>
              <p className="small muted">
                {myTurns + 1}번째 답이에요 (많아야 {SALARY_MAX_TURNS}번). 면접장에서 말하듯 답해 보세요.
              </p>
              <SpokenAnswerBox key={myTurns} className="salary-answer" onAnswer={(t) => answer(t)} placeholder="예: 지금은 7천 초반이고, 성과급은 따로예요" />
            </>
          )}
          {phase === 'done' && judge.busy && <p className="small muted">내 답을 돌아보고 있어요</p>}
          {phase === 'done' && judge.error && (
            <div className="alert">
              {judge.error}{' '}
              <button className="link-btn small" onClick={() => void evaluate()}>
                다시 하기
              </button>
            </div>
          )}
          {review && <ReviewCard review={review} scene={scene} />}
          {(review || phase === 'done') && !judge.busy && (
            <div className="row">
              <button className="btn btn--sm" onClick={begin}>
                <RotateCcw size={14} /> 한 번 더
              </button>
              <button className="btn btn--ghost btn--sm" onClick={reset}>
                장면 바꾸기
              </button>
            </div>
          )}
          <div ref={endRef} />
        </>
      )}
    </div>
  );
}

function ReviewCard({ review, scene }: { review: SalaryReview; scene: SalaryScene }) {
  return (
    <>
      <div className="card salary-review">
        {review.headline && <p>{review.headline}</p>}
        <h3>고칠 점 하나</h3>
        {review.fix.quote && (
          <p className="small">
            <span className="muted">내가 한 말</span> “{review.fix.quote}”
          </p>
        )}
        {review.fix.point && <p>{review.fix.point}</p>}
        {review.fix.after && (
          <p className="improved small">
            <span className="muted">이렇게 바꿔 보세요</span> “{review.fix.after}”
          </p>
        )}
        {review.good && <p className="small">잘한 점: {review.good}</p>}
      </div>
      {scene === 'lower' && <TitleChecks open />}
      <Lookups />
      {scene !== 'lower' && <TitleChecks />}
    </>
  );
}

/** 비슷한 회사 연봉을 직접 찾아볼 곳. 우리가 숫자를 보여 주지 않는다 */
function Lookups() {
  return (
    <section className="card salary-info">
      <h3>
        <Search size={16} aria-hidden /> 비슷한 회사 연봉은 직접 찾아봐요
      </h3>
      <p className="small muted">비슷한 규모와 지역 회사 연봉은 저희도 확실한 자료가 없어서 숫자로 보여 드리지 않아요. 아래에서 찾아보고 범위를 정해 가세요.</p>
      <ul className="small">
        {SALARY_LOOKUPS.map((l) => (
          <li key={l.name}>
            <b>{l.name}</b> {l.how}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 이사 직함에 연봉을 낮추는 제안이면 따져 볼 것 */
function TitleChecks({ open = false }: { open?: boolean }) {
  return (
    <details className="card salary-info" open={open}>
      <summary>
        <ClipboardCheck size={16} aria-hidden /> 이사 직함에 연봉을 낮추는 제안이면 이것부터 물어요
      </summary>
      <ul className="small">
        {TITLE_OFFER_CHECKS.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </details>
  );
}
