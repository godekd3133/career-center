import { useState } from 'react';
import { ChevronDown, FileText, Hourglass, Mic, RotateCcw, ShieldQuestion } from 'lucide-react';
import { careerGap, GENERIC_INSIGHT, localDay, OFF_LIMITS_TIP, TOUGH_KIND_LABEL, toughDigest, toughKey, toughReady, toughSessionQuestions, type Goal, type InterviewQuestion, type InterviewTarget, type ToughQuestion } from '@cc/core';
import { api } from '../lib/api.ts';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { InlineWaiting } from './Waiting.tsx';
import { GapAnswerCard } from './GapAnswer.tsx';
import { useBusy } from '../lib/useBusy.ts';
import '../tough.css';

/** 받아 둔 곤란한 질문. 같은 이력과 공고면 다시 묻지 않는다 (이 기기에만 둔다) */
const STORE_KEY = 'cc.tough.v1';
type Saved = { key: string; questions: ToughQuestion[]; at: string };
function readSaved(slot: string): Saved | null {
  try {
    return (JSON.parse(localStorage.getItem(STORE_KEY) || '{}') as Record<string, Saved>)[slot] ?? null;
  } catch {
    return null;
  }
}
function writeSaved(slot: string, value: Saved) {
  try {
    const all = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') as Record<string, Saved>;
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...all, [slot]: value }));
  } catch {
    // 저장하지 못해도 이번 화면에서는 그대로 보여 준다
  }
}

/**
 * 내 이력에서 나올 곤란한 질문: 공백기, 계약 만료, 이직 이유, 직함과 실제 역할, 영업 실적과 거래처, 근무 조건처럼 대답하기 어려운 질문을 AI가 내 이력에서 골라 주고,
 * 모의면접 화면으로 바로 연습한다.
 * - goal이 있으면 목표 면접 연습 단계 (그 회사 공고로 고르고, 목표 연습으로 남는다)
 * - 없으면 연습 탭 (목표 회사를 하나 고를 수 있고, 연습 기록으로만 남는다)
 */
export function ToughQuestionsCard({ goal, makeTarget }: { goal?: Goal; makeTarget?: (extra: Partial<InterviewTarget>) => InterviewTarget }) {
  const [settings] = useSettings();
  const j = useJourney();
  const goals = j.goals.filter((g) => !g.archivedAt);
  const [pickedId, setPickedId] = useState(goal?.id ?? '');
  const target = goal ?? goals.find((g) => g.id === pickedId);
  const slot = goal ? goal.id : pickedId || 'any';
  const digest = toughDigest(j.profile);
  const key = toughKey(digest, target?.company, target?.role);
  const [saved, setSaved] = useState<Saved | null>(() => readSaved(slot));
  const [open, setOpen] = useState(false);
  const { busy, error, run, cancel } = useBusy();
  const ready = toughReady(j.profile);
  // 이력이나 고른 회사가 바뀌었으면 지난 질문은 보여 주지 않는다
  const current = saved && saved.key === key ? saved : null;
  const list = current?.questions ?? [];
  // 경력 공백이 보이면 공백기 첫 질문 30초 답부터 만들 수 있게 한다 (곤란한 질문에 공백기 질문이 있으면 그 질문으로)
  const gap = careerGap(j.profile, localDay());
  const gapQuestion = list.find((q) => q.kind === 'gap');
  const [gapOpen, setGapOpen] = useState<{ question: string; gapLine: string } | null>(null);
  const gapCard = gapOpen && (
    <GapAnswerCard
      question={gapOpen.question}
      gapLine={gapOpen.gapLine}
      goal={goal}
      company={target?.company ?? ''}
      role={target?.role ?? j.profile.desiredRoles[0] ?? ''}
      postingText={target?.postingText ?? ''}
      makeTarget={makeTarget}
      onClose={() => setGapOpen(null)}
    />
  );

  const pick = (id: string) => {
    setPickedId(id);
    setSaved(readSaved(goal ? goal.id : id || 'any'));
  };

  const make = () =>
    run(async (signal) => {
      const r = await api.toughQuestions({ provider: settings.provider, digest, company: target?.company ?? '', role: target?.role ?? j.profile.desiredRoles[0] ?? '', postingText: target?.postingText ?? '', today: localDay() }, signal);
      if (signal.aborted) return;
      const next = { key, questions: r.questions, at: new Date().toISOString() };
      writeSaved(slot, next);
      setSaved(next);
      setOpen(true);
    });

  const practice = (qs: ToughQuestion[]) => {
    const questions: InterviewQuestion[] = toughSessionQuestions(qs);
    if (!questions.length) return;
    const id = uid();
    if (goal?.research && makeTarget) {
      saveSession({ id, createdAt: new Date().toISOString(), provider: settings.provider, target: makeTarget({ questionCount: questions.length }), insight: goal.research, questions, answers: [], status: 'in-progress', goalId: goal.id, kind: 'goal' });
    } else {
      saveSession({
        id,
        createdAt: new Date().toISOString(),
        provider: settings.provider,
        target: { company: target?.company || '곤란한 질문 연습', role: target?.role || j.profile.desiredRoles[0] || '기본기 연습', jobPostingText: target?.postingText ?? '', extraNotes: '', interviewType: 'personality', questionCount: questions.length, interviewerStyle: 'warm' },
        insight: target?.research ?? GENERIC_INSIGHT,
        questions,
        answers: [],
        status: 'in-progress',
        kind: 'drill',
        drill: 'tough',
      });
    }
    go(`interview/${id}`);
  };

  return (
    <section className="card tough">
      <div className="tough-head">
        <span className="tough-icon" aria-hidden>
          <ShieldQuestion size={22} />
        </span>
        <div>
          <strong className="tough-title">내 이력에서 나올 곤란한 질문</strong>
          <p className="small muted">공백기, 이직 이유, 실적이 안 좋았던 때, 지방 발령처럼 막히기 쉬운 질문을 내 이력과 지원하는 직무에서 골라, 면접 전에 먼저 연습해요.</p>
        </div>
      </div>

      {!ready ? (
        <div className="tough-empty">
          <FileText size={24} />
          <p className="small">어떤 질문이 나올지 고르려면 내가 해 온 일을 알아야 해요. 경험 카드나 이력서를 먼저 채워 주세요. 기간까지 적으면 더 잘 골라요.</p>
          <div className="row">
            <a className="btn btn--sm btn--primary" href="#/me/cards">
              경험 카드 채우기
            </a>
            <a className="btn btn--sm" href="#/me/profile/docs">
              이력서 넣기
            </a>
          </div>
        </div>
      ) : (
        <>
          {!goal && goals.length > 0 && !busy && (
            <div className="chips tough-goals" role="group" aria-label="지원하는 곳">
              <button className={`chip ${!pickedId ? 'selected' : ''}`} onClick={() => pick('')}>
                회사 정하지 않고
              </button>
              {goals.slice(0, 4).map((g) => (
                <button key={g.id} className={`chip ${pickedId === g.id ? 'selected' : ''}`} onClick={() => pick(g.id)}>
                  {g.company}
                </button>
              ))}
            </div>
          )}
          {gapCard}
          {!gapOpen && gap && !gapQuestion && (
            <div className="gap-entry">
              <p className="small">
                <Hourglass size={14} aria-hidden /> 마지막 일이 끝나고 {gap.label} 지났어요. 공백기 질문은 첫 질문보다 이어지는 질문에서 더 흔들려요. 30초 답부터 같이 만들어 두면 좋아요.
              </p>
              <button className="btn btn--sm" onClick={() => setGapOpen({ question: '', gapLine: gap.line })}>
                공백기 30초 답 만들기
              </button>
            </div>
          )}
          {error && <div className="alert">{error}</div>}
          {busy ? (
            <InlineWaiting text="내 이력을 면접관 눈으로 읽고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />
          ) : !current ? (
            <button className="btn btn--primary btn--sm" onClick={make}>
              곤란한 질문 골라 보기
            </button>
          ) : list.length === 0 ? (
            <div className="tough-empty">
              <p className="small">이력에서 곤란한 질문이 될 만한 곳을 찾지 못했어요. 경험 카드에 일한 기간을 적어 두면 더 잘 골라요.</p>
              <button className="btn btn--ghost btn--sm" onClick={make}>
                <RotateCcw size={14} /> 다시 골라 보기
              </button>
            </div>
          ) : (
            <>
              <ol className="tough-list">
                {list.map((q, i) => (
                  <li key={q.id}>
                    <span className="tough-kind">{TOUGH_KIND_LABEL[q.kind] ?? TOUGH_KIND_LABEL.other}</span>
                    <strong className="tough-q">{q.text}</strong>
                    <span className="small muted">{q.why}</span>
                    {(open || i === 0) && <ToughDetail q={q} />}
                    <button className="link-btn small tough-one" onClick={() => practice([q])}>
                      <Mic size={13} /> 이것만 연습하기
                    </button>
                    {q.kind === 'gap' && (
                      <button className="link-btn small tough-one" onClick={() => setGapOpen({ question: q.text, gapLine: q.fromRecord })}>
                        <Hourglass size={13} /> 30초 답과 이어지는 질문 같이 만들기
                      </button>
                    )}
                  </li>
                ))}
              </ol>
              {!open && list.length > 1 && (
                <button className="link-btn small" onClick={() => setOpen(true)}>
                  <ChevronDown size={14} /> 다른 질문의 답 방향도 보기
                </button>
              )}
              <div className="row">
                <button className="btn btn--primary btn--sm" onClick={() => practice(list)}>
                  <Mic size={15} /> {list.length}개 모두 연습하기
                </button>
                <button className="btn btn--ghost btn--sm" onClick={make}>
                  <RotateCcw size={14} /> 다시 고르기
                </button>
              </div>
            </>
          )}
          <details className="tough-off">
            <summary className="small">{OFF_LIMITS_TIP.title}</summary>
            {OFF_LIMITS_TIP.lines.map((l) => (
              <p key={l} className="small">
                {l}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}

function ToughDetail({ q }: { q: ToughQuestion }) {
  return (
    <div className="tough-detail small">
      {q.intent && (
        <p>
          <b>면접관이 알고 싶은 것</b> {q.intent}
        </p>
      )}
      {q.direction.length > 0 && (
        <>
          <b>이렇게 답해 봐요</b>
          <ol>
            {q.direction.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ol>
        </>
      )}
      {q.avoid && <p className="muted">피하면 좋은 답: {q.avoid}</p>}
    </div>
  );
}
