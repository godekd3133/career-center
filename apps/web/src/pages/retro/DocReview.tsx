import { ArrowLeft, ChevronRight, FileText, Lightbulb } from 'lucide-react';
import { useState } from 'react';
import { DOC_REVIEW_KIND_TEXT, docEndedWithoutPass, goalTraitsText, nextTailorHref, submittedLetters, type DocReview, type DocReviewLetter, type Goal } from '@cc/core';
import { api } from '../../lib/api.ts';
import { useJourney } from '../../lib/journey.ts';
import { useSettings } from '../../lib/store.ts';
import { useBusy } from '../../lib/useBusy.ts';
import { toast } from '../../lib/celebrate.ts';
import { Character, Coach, DEFAULT_AVATAR } from '../../components/Character.tsx';
import { Missing } from '../../components/Missing.tsx';
import './docReview.css';

/**
 * 떨어진 서류 돌아보기 (#/goal/<id>/doc-review).
 * 이 목표에 낸 자소서(없으면 붙여 넣기)를 공고와 비교해서 덜 보였을 것 1~3개와 다음 지원에서 바꿀 것 하나를 보여 준다.
 * 떨어진 이유는 회사만 안다는 걸 먼저 말하고, 단정하지 않는다. 면접까지 간 지원의 돌아보기는 RetroPage가 맡는다.
 */
export function DocReviewPage({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const saved = goal.docReview?.review;
  const [redo, setRedo] = useState(false);
  if (!docEndedWithoutPass(goal) && !saved)
    return <Missing title="아직 돌아볼 때가 아니에요" detail="서류 결과를 알려 주면, 떨어졌을 때 공고와 낸 서류를 함께 돌아볼 수 있어요." href={`#/goal/${goal.id}`} label="목표로 돌아가기" />;
  if (saved && !redo) return <DocReviewView goal={goal} review={saved} onRedo={() => setRedo(true)} />;
  return <DocReviewStart goal={goal} update={update} onDone={() => setRedo(false)} />;
}

function Back({ goal }: { goal: Goal }) {
  return (
    <a href={`#/goal/${goal.id}`} className="back small">
      <ArrowLeft size={16} /> {goal.company}
    </a>
  );
}

function DocReviewStart({ goal, update, onDone }: { goal: Goal; update: (patch: Partial<Goal>) => void; onDone: () => void }) {
  const j = useJourney();
  const [settings] = useSettings();
  const { busy, error, run, cancel } = useBusy();
  const found = submittedLetters(goal);
  const before = goal.docReview?.letters ?? [];
  const [pasted, setPasted] = useState(() => (found.length ? '' : before.map((l) => l.text).join('\n\n')));
  const [paste, setPaste] = useState(!found.length);
  const letters: DocReviewLetter[] = paste ? (pasted.trim().length >= 20 ? [{ question: '', text: pasted.trim().slice(0, 8000) }] : []) : found;
  const traits = goalTraitsText(goal);
  const hasPosting = !!goal.postingText.trim() || !!traits;
  const gpt = settings.provider === 'chatgpt-subscription';

  const go = () =>
    run(async (signal) => {
      const review = await api.docReview(
        { provider: settings.provider, company: goal.company, role: goal.role, postingText: goal.postingText, traits, letters, noNews: !!goal.application?.noNews },
        signal,
      );
      update({ docReview: { ...goal.docReview, review, letters, createdAt: new Date().toISOString() } });
      toast('돌아보기를 정리했어요', '다음 공고에서 바꿀 것 하나를 담아 뒀어요');
      onDone();
    });

  return (
    <div className="page narrow docreview-page">
      <Back goal={goal} />
      <div className="docreview-hero">
        <div className="docreview-hamster">
          <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={180} equip={j.equip} />
        </div>
        <h1>떨어진 서류 돌아보기</h1>
        <p className="docreview-lead">떨어진 이유는 회사만 알아요. 그래도 공고와 낸 서류를 나란히 놓으면, 덜 보였던 것과 다음에 바꿀 것 하나는 찾을 수 있어요.</p>
      </div>

      <section className="docreview-input">
        {found.length > 0 && !paste ? (
          <>
            <h2>이 글로 비교할게요</h2>
            <ul className="docreview-letters">
              {found.map((l) => (
                <li key={l.text.slice(0, 40)}>
                  <FileText size={16} aria-hidden />
                  <span>
                    <strong>{l.question || '자소서'}</strong>
                    <span className="small muted">{l.text.slice(0, 60)}...</span>
                  </span>
                </li>
              ))}
            </ul>
            <button className="link-btn small" onClick={() => setPaste(true)}>
              실제로 낸 글이 달라요. 붙여 넣을게요
            </button>
          </>
        ) : (
          <>
            <h2>낸 자소서를 붙여 넣어 주세요</h2>
            <p className="small muted">{found.length ? '앱에서 쓴 글 대신 붙여 넣은 글로 비교해요.' : '이 목표에서 쓴 자소서가 없어서, 실제로 낸 글을 붙여 넣어 주세요.'}</p>
            <textarea className="docreview-paste" value={pasted} onChange={(e) => setPasted(e.target.value)} rows={8} placeholder="문항과 답을 그대로 붙여 넣어도 괜찮아요" aria-label="낸 자소서" />
            {found.length > 0 && (
              <button className="link-btn small" onClick={() => setPaste(false)}>
                앱에서 쓴 글로 비교할게요
              </button>
            )}
          </>
        )}
      </section>

      {!hasPosting && (
        <div className="alert">
          공고 원문이 없으면 비교하기 어려워요. <a href={`#/goal/${goal.id}/posting`}>공고 원문을 넣어 주세요.</a>
        </div>
      )}
      {gpt ? (
        <div className="alert">
          돌아보기는 ChatGPT로 만들 수 없어요. <a href="#/me/plan">AI와 구독에서 다른 AI를 골라 주세요.</a>
        </div>
      ) : busy ? (
        <div className="docreview-thinking" role="status">
          <Coach pose="think" size={52} />
          <span className="small">공고와 낸 글을 나란히 읽고 있어요</span>
          <button className="link-btn small" onClick={() => cancel()}>
            그만두기
          </button>
        </div>
      ) : (
        <button className="btn btn--primary docreview-go" disabled={!letters.length || !hasPosting} onClick={go}>
          공고와 비교해 보기
        </button>
      )}
      {error && <div className="alert">{error}</div>}
    </div>
  );
}

function DocReviewView({ goal, review, onRedo }: { goal: Goal; review: DocReview; onRedo: () => void }) {
  const j = useJourney();
  const next = review.nextChange;
  const tailor = nextTailorHref(j.goals, goal.id);
  const primary = next.needsExperience ? { href: '#/me/discover', label: '꺼낼 경험부터 찾기' } : { href: tailor, label: '다음 공고에서 이렇게 고쳐 보기' };
  const secondary = next.needsExperience ? { href: tailor, label: '다음 공고에 맞춰 고치기' } : { href: '#/me/discover', label: '더 꺼낼 경험 찾기' };
  return (
    <div className="page narrow docreview-page">
      <Back goal={goal} />
      <h1>떨어진 서류 돌아보기</h1>
      <div className="docreview-intro">
        <Coach pose="note" size={56} />
        <p>
          떨어진 이유는 회사만 알아요. {goal.company} 공고와 비교하면 {review.lessShown.length ? '이런 게 덜 보였어요.' : '크게 덜 보인 곳은 없었어요.'}
        </p>
      </div>

      <ol className="docreview-points">
        {review.lessShown.map((p, i) => (
          <li key={p.point} className="docreview-point" style={{ animationDelay: `${i * 90}ms` }}>
            <div className="docreview-point-head">
              <strong>{p.point}</strong>
              <span className="docreview-kind small">{DOC_REVIEW_KIND_TEXT[p.kind]}</span>
            </div>
            <p className="docreview-quote small">
              <span className="muted">{p.kind === 'trait' ? '회사가 찾는 모습' : '공고'}</span> {p.postingQuote}
            </p>
            {p.myQuote && (
              <p className="docreview-quote docreview-quote--mine small">
                <span className="muted">내 글</span> {p.myQuote}
              </p>
            )}
            <p className="docreview-note">{p.note}</p>
          </li>
        ))}
      </ol>

      {review.wellShown.length > 0 && (
        <section className="docreview-well">
          <h2>잘 보인 것도 있어요</h2>
          <ul>
            {review.wellShown.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </section>
      )}

      {next.title && (
        <section className="docreview-next">
          <span className="docreview-next-label small">
            <Lightbulb size={16} aria-hidden /> 다음 지원에서 바꿀 것 하나
          </span>
          <strong>{next.title}</strong>
          {next.how && <p>{next.how}</p>}
          <a className="btn btn--primary" href={primary.href}>
            {primary.label} <ChevronRight size={16} />
          </a>
          <a className="link-btn small" href={secondary.href}>
            {secondary.label}
          </a>
        </section>
      )}

      <button className="link-btn small docreview-redo" onClick={onRedo}>
        다른 글로 다시 돌아보기
      </button>
    </div>
  );
}
