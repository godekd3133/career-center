import { ArrowLeft, Check, Clock, Copy, FilePenLine, RotateCcw, Sparkles, WandSparkles } from 'lucide-react';
import { useState } from 'react';
import { companyFitArgs, fitChoices, fitMinutesLeft, FIT_STEPS, FIT_TOTAL_MINUTES, withJosa, type CompanyFit, type CompanyFitDoc, type FitStepKey, type Goal } from '@cc/core';
import { api } from '../../lib/api.ts';
import { useSettings } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import { toast } from '../../lib/celebrate.ts';
import { InlineWaiting } from '../../components/Waiting.tsx';
import { useBusy } from '../../lib/useBusy.ts';
import './formRewrite.css';
import './tailor.css';
import './companyFit.css';

const LINE_LABEL: Record<CompanyFit['lines'][number]['kind'], string> = { makes: '만드는 것', wants: '이 직무에게 바라는 것', note: '알아 두면 좋은 것' };

/**
 * 이 회사에 맞추기 (#/goal/<id>/fit). 20분짜리 짧은 흐름.
 * 1. 회사 세 줄 읽기 2. 내 이야기 하나 고르기 3. 첫 문단 직접 쓰기
 * 글은 대신 쓰지 않는다. 다 쓴 글은 공고에 맞춰 고치기로 이어진다.
 */
export function CompanyFitPage({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  const doc = goal.fit;
  const done = doc?.done ?? [];
  const left = fitMinutesLeft(done);
  const save = (patch: Partial<CompanyFitDoc>) => doc && update({ fit: { ...doc, ...patch, updatedAt: new Date().toISOString() } });
  const finish = (key: FitStepKey) => !done.includes(key) && save({ done: [...done, key] });

  const start = () =>
    run(async (signal) => {
      const result = await api.companyFit({ provider: settings.provider, ...companyFitArgs(goal, j.cards, j.profile.portfolioText) }, signal);
      const first = fitChoices(result)[0];
      update({ fit: { result, chosen: first?.title ?? '', opening: doc?.opening ?? '', done: [], updatedAt: new Date().toISOString() } });
    });

  return (
    <div className="page narrow form-rewrite company-fit">
      <a href={`#/goal/${goal.id}`} className="back small">
        <ArrowLeft size={16} /> {goal.company}
      </a>
      <h1>이 회사에 맞추기</h1>
      <p className="cf-time">
        <Clock size={15} aria-hidden /> {doc && left < FIT_TOTAL_MINUTES ? (left ? `남은 시간 약 ${left}분` : '다 했어요') : `약 ${FIT_TOTAL_MINUTES}분`}
      </p>
      <p className="muted">{withJosa(goal.company, '이', '가')} 무엇을 원하는지 읽고, 내 이야기 중 가장 맞는 것 하나를 골라요. 첫 문단은 직접 써요.</p>

      <ol className="cf-steps" aria-label="순서">
        {FIT_STEPS.map((s) => (
          <li key={s.key} className={done.includes(s.key) ? 'done' : ''}>
            {done.includes(s.key) ? <Check size={14} strokeWidth={3} aria-label="끝냄" /> : null}
            {s.title} <span className="muted">{s.minutes}분</span>
          </li>
        ))}
      </ol>

      {!goal.research ? (
        <div className="fr-step">
          <p className="small">회사 알아보기가 끝나야 시작할 수 있어요. 목표 화면을 열면 알아서 시작해요.</p>
          <a className="btn btn--sm" href={`#/goal/${goal.id}/research`}>
            회사 알아보기 보기
          </a>
        </div>
      ) : !doc ? (
        <>
          {error && <div className="alert">{error}</div>}
          {busy ? (
            <InlineWaiting text="회사 자료와 내 경험을 맞춰 보고 있어요. 30초쯤 걸려요." onCancel={() => cancel()} />
          ) : (
            <button className="btn btn--primary" onClick={start}>
              <Sparkles size={16} /> 시작하기
            </button>
          )}
          {j.cards.length === 0 && !j.profile.portfolioText.trim() && (
            <p className="small muted">
              경험 카드나 포트폴리오가 있으면 그중에서 골라 드려요. <a href={`#/me/discover/doc/${goal.id}`}>대화로 경험 찾기</a>
            </p>
          )}
        </>
      ) : (
        <FitSteps goal={goal} doc={doc} done={done} save={save} finish={finish} />
      )}

      {doc && (
        <div className="cf-again">
          {error && <div className="alert">{error}</div>}
          {busy ? (
            <InlineWaiting text="다시 맞춰 보고 있어요." onCancel={() => cancel()} />
          ) : (
            <button className="link-btn small" onClick={start}>
              <RotateCcw size={14} /> 다시 정리 받기 (쓴 첫 문단은 남아요)
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function FitSteps({ goal, doc, done, save, finish }: { goal: Goal; doc: CompanyFitDoc; done: FitStepKey[]; save: (p: Partial<CompanyFitDoc>) => void; finish: (k: FitStepKey) => void }) {
  const { result } = doc;
  const choices = fitChoices(result);
  const chosen = choices.find((c) => c.title === doc.chosen);
  const [text, setText] = useState(doc.opening);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('복사했어요', '지원서 칸에 붙여 넣으면 돼요');
    } catch {
      toast('복사하지 못했어요', '글을 길게 눌러 직접 복사해 주세요');
    }
  };

  return (
    <div className="cover-letter">
      <section className="fr-step">
        <h2>1. {goal.company} 세 줄</h2>
        {result.lines.length === 0 && <p className="small muted">회사 자료가 적어서 정리하지 못했어요. 공고 원문을 넣고 다시 받아 보세요.</p>}
        <ul className="cf-lines">
          {result.lines.map((l) => (
            <li key={l.kind}>
              <span className="tl-kind">{LINE_LABEL[l.kind]}</span>
              <span>{l.text}</span>
            </li>
          ))}
        </ul>
        {!done.includes('read') && (
          <button className="btn btn--sm cf-next" onClick={() => finish('read')}>
            읽었어요
          </button>
        )}
      </section>

      <section className="fr-step">
        <h2>2. 내 이야기 하나</h2>
        {choices.length === 0 ? (
          <>
            <p className="small">경험 카드와 포트폴리오에서 이 회사에 딱 맞는 이야기를 찾지 못했어요.</p>
            {result.pick.why && <p className="small muted">{result.pick.why}</p>}
            <a className="btn btn--sm" href={`#/me/discover/doc/${goal.id}`}>
              대화로 경험 찾기
            </a>
          </>
        ) : (
          <div className="tl-picks" role="radiogroup" aria-label="고를 이야기">
            {choices.map((c, i) => (
              <button key={c.title} role="radio" aria-checked={doc.chosen === c.title} className={`tl-pick ${doc.chosen === c.title ? 'on' : ''}`} onClick={() => save({ chosen: c.title })}>
                <strong>
                  {c.title} <span className="tl-kind">{c.source === 'card' ? '경험 카드' : '포트폴리오'}</span>
                  {i === 0 && <span className="cf-best small">가장 맞아요</span>}
                </strong>
                {c.why && <span className="small muted">{c.why}</span>}
              </button>
            ))}
          </div>
        )}
        {choices.length > 0 && !done.includes('pick') && (
          <button className="btn btn--sm cf-next" disabled={!chosen} onClick={() => finish('pick')}>
            이걸로 할게요
          </button>
        )}
      </section>

      <section className="fr-step">
        <h2>3. 첫 문단 직접 쓰기</h2>
        <div className="cf-hint">
          <strong className="small">첫 문단에 이 이야기를</strong>
          <p className="small">{chosen && chosen.title !== result.pick.title ? `"${chosen.title}"에서 ${goal.company}에 맞는 장면 하나로 시작해 보세요. ${chosen.why}` : result.opening || '고른 이야기에서 이 회사와 가장 가까운 장면 하나로 시작해 보세요.'}</p>
        </div>
        <textarea
          rows={7}
          value={text}
          placeholder="여기에 직접 써요. 저장은 이 목표에 돼요."
          aria-label="첫 문단"
          onChange={(e) => setText(e.target.value)}
          onBlur={() => text !== doc.opening && save({ opening: text })}
        />
        <div className="row fr-actions">
          <button
            className="btn btn--primary btn--sm"
            disabled={!text.trim()}
            onClick={() => {
              save({ opening: text, done: done.includes('write') ? done : [...done, 'write'] });
            }}
          >
            <Check size={15} /> 다 썼어요
          </button>
          <button className="btn btn--ghost btn--sm" disabled={!text.trim()} onClick={() => void copy()}>
            <Copy size={15} /> 복사
          </button>
        </div>
      </section>

      {done.includes('write') && (
        <section className="fr-step cf-after">
          <h2>이어서 할 일</h2>
          <a className="tl-pick" href={`#/goal/${goal.id}/form`}>
            <strong>
              <FilePenLine size={15} aria-hidden /> 양식에 맞춰 쓰기
            </strong>
            <span className="small muted">회사 문항에 이 첫 문단을 넣고 나머지를 써요.</span>
          </a>
          <a className="tl-pick" href={`#/goal/${goal.id}/tailor`}>
            <strong>
              <WandSparkles size={15} aria-hidden /> 공고에 맞춰 고치기
            </strong>
            <span className="small muted">다 쓴 글을 넣으면 공고와 안 맞는 곳만 골라 드려요.</span>
          </a>
        </section>
      )}
    </div>
  );
}
