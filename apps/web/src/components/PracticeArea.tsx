import { useState } from 'react';
import { FileText, Mic, RotateCcw, Sparkles } from 'lucide-react';
import { ANSWER_KIND, digestProfile, topWeaknesses, type AnswerKind, type Goal, type InterviewQuestion, type InterviewTarget } from '@cc/core';
import { api } from '../lib/api.ts';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { InlineWaiting, Waiting } from './Waiting.tsx';
import { useBusy } from '../lib/useBusy.ts';

type Mode = 'mock' | 'answers' | 'doc';

/** 목표 ④ 면접 연습: 모의면접, 내 답변 만들기, 자소서에서 나올 질문 */
export function PracticeArea({ goal, update, makeTarget }: { goal: Goal; update: (patch: Partial<Goal>) => void; makeTarget: (extra: Partial<InterviewTarget>) => InterviewTarget }) {
  const [mode, setMode] = useState<Mode>('mock');
  if (!goal.research) return <p className="muted">회사부터 알아보면 이 회사 질문으로 연습할 수 있어요.</p>;
  return (
    <>
      <div className="seg seg--wide" role="tablist">
        {(
          [
            ['mock', '모의면접'],
            ['answers', '내 답변 만들기'],
            ['doc', '자소서에서 나올 질문'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>
            {label}
          </button>
        ))}
      </div>
      {mode === 'mock' && <MockSetup goal={goal} makeTarget={makeTarget} />}
      {mode === 'answers' && <AnswerVersions goal={goal} update={update} makeTarget={makeTarget} />}
      {mode === 'doc' && <DocQuestions goal={goal} update={update} makeTarget={makeTarget} />}
    </>
  );
}

function startSession(goal: Goal, target: InterviewTarget, questions: InterviewQuestion[], provider: ReturnType<typeof useSettings>[0]['provider']) {
  const id = uid();
  saveSession({ id, createdAt: new Date().toISOString(), provider, target, insight: goal.research!, questions, answers: [], status: 'in-progress', goalId: goal.id, kind: 'goal' });
  go(`interview/${id}`);
}

const FORMATS = [
  ['one', '1:1 면접'],
  ['pt', 'PT 발표'],
  ['panel', '다대일'],
  ['debate', '토론'],
] as const;
const STYLES = [
  ['warm', '다정한 면접관'],
  ['deep', '꼬리를 무는 면접관'],
  ['poker', '무표정한 면접관'],
] as const;

function MockSetup({ goal, makeTarget }: { goal: Goal; makeTarget: (extra: Partial<InterviewTarget>) => InterviewTarget }) {
  const [settings] = useSettings();
  const j = useJourney();
  const [format, setFormat] = useState<NonNullable<InterviewTarget['format']> | 'debate'>('one');
  const [style, setStyle] = useState<NonNullable<InterviewTarget['interviewerStyle']>>('warm');
  const [type, setType] = useState<InterviewTarget['interviewType']>('mixed');
  const [count, setCount] = useState(5);
  const { busy, error, run, cancel } = useBusy();
  // 시작만 하고 한 문항도 답하지 않은 면접은 지난 연습에 보이지 않는다
  const sessions = j.sessions.filter((s) => s.goalId === goal.id && s.answers.length > 0);

  const start = async () => {
    if (format === 'debate') return go(`debate/${goal.id}`);
    await run(async (signal) => {
      const target = makeTarget({ interviewType: type, questionCount: count, format, interviewerStyle: style });
      const weak = topWeaknesses(j.weakness, 3).map((w) => w.label);
      // 공고 비교에서 비어 있거나 약했던 요건을 면접관처럼 파고들게 넘긴다
      const gaps = (goal.roadmap?.gaps ?? []).filter((g) => g.coverage !== 'covered').map((g) => g.meaning || g.target).slice(0, 8);
      const { questions } = await api.questions(settings.provider, target, goal.research!, digestProfile(j.profile), weak, signal, gaps);
      // 그만뒀거나 화면을 떠났으면 면접 화면으로 넘어가지 않는다
      if (signal.aborted) return;
      startSession(goal, target, questions, settings.provider);
    });
  };

  if (busy) return <Waiting text={`${goal.company} 면접관이 물어볼 질문을 고르고 있어요. 1~2분 걸려요.`} onCancel={() => cancel()} />;
  return (
    <>
      {error && <div className="alert">{error}</div>}
      <div className="opt">
        <span className="opt-label">면접 형식</span>
        <div className="chips">
          {FORMATS.map(([k, l]) => (
            <button key={k} className={`chip ${format === k ? 'selected' : ''}`} onClick={() => setFormat(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {format === 'debate' ? (
        <p className="muted small">AI 지원자 세 명과 한 주제로 토론해요. 이기는 것보다 잘 듣고, 이유를 들어 말하고, 흐름을 정리하는 모습을 봐요.</p>
      ) : (
      <>
      <div className="opt">
        <span className="opt-label">면접관</span>
        <div className="chips">
          {STYLES.map(([k, l]) => (
            <button key={k} className={`chip ${style === k ? 'selected' : ''}`} onClick={() => setStyle(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className="row">
        <select value={type} onChange={(e) => setType(e.target.value as InterviewTarget['interviewType'])} aria-label="질문 종류">
          <option value="mixed">인성과 직무 함께</option>
          <option value="personality">인성 위주</option>
          <option value="technical">직무 위주</option>
        </select>
        <select value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label="질문 수">
          {[3, 5, 7, 10].map((n) => (
            <option key={n} value={n}>
              질문 {n}개
            </option>
          ))}
        </select>
      </div>
      </>
      )}
      <button className="btn btn--primary" onClick={start}>
        <Mic size={18} /> {format === 'debate' ? '토론 면접 시작하기' : '모의면접 시작하기'}
      </button>
      {(goal.debates?.length ?? 0) > 0 && (
        <p className="muted small">지난 토론: {goal.debates!.slice(0, 3).map((d) => `${d.score}점`).join(', ')}</p>
      )}
      {sessions.length > 0 && (
        <>
          <h3>지난 연습</h3>
          <ul className="list">
            {sessions.map((s) => (
              <li key={s.id}>
                <a href={s.status === 'completed' ? `#/report/${s.id}` : `#/interview/${s.id}`}>
                  {new Date(s.createdAt).toLocaleDateString('ko-KR')} {s.status === 'completed' ? (s.summary ? `${s.summary.overallScore}점` : '끝까지 했어요') : `${s.answers.length}/${s.questions.length} 답하고 멈췄어요`}
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function AnswerVersions({ goal, update, makeTarget }: { goal: Goal; update: (patch: Partial<Goal>) => void; makeTarget: (extra: Partial<InterviewTarget>) => InterviewTarget }) {
  const [settings] = useSettings();
  const j = useJourney();
  const [making, setMaking] = useState<AnswerKind | null>(null);
  const { busy: running, error, run, cancel } = useBusy();
  const busy = running ? making : null;
  const answers = goal.answers ?? {};
  // 내가 실제로 말한 답변 일부를 말투 참고로 넘긴다
  const styleSample = j.sessions
    .flatMap((s) => s.answers)
    .map((a) => a.rawTranscript || a.transcript)
    .filter(Boolean)
    .slice(-3)
    .join('\n');

  const make = (kind: AnswerKind) => {
    setMaking(kind);
    return run(async (signal) => {
      const k = ANSWER_KIND[kind];
      const r = await api.answerVersion({ provider: settings.provider, company: goal.company, role: goal.role, kind: k.label, seconds: k.seconds, question: k.question, insight: goal.research!, profileDigest: digestProfile(j.profile), styleSample }, signal);
      update({ answers: { ...answers, [kind]: { text: r.text, keywords: r.keywords, updatedAt: new Date().toISOString() } } });
    });
  };

  const practice = (kind: AnswerKind) => {
    const k = ANSWER_KIND[kind];
    const q: InterviewQuestion = { id: `v-${kind}`, text: k.question, category: kind === 'motivation' ? 'motivation' : 'intro', intent: `${k.label}을 ${k.seconds}초 안에 말하기`, traitsProbed: [], timeLimitSec: k.seconds, fromPastQuestion: false, basis: null, askedBy: null };
    startSession(goal, makeTarget({ questionCount: 1 }), [q], settings.provider);
  };

  return (
    <>
      <p className="muted small">내 경험 카드와 평소 말투로 {goal.company}에 맞춘 답변을 만들어요. 외우지 말고 키워드만 기억해 주세요.</p>
      {error && <div className="alert">{error}</div>}
      <div className="versions">
        {(Object.keys(ANSWER_KIND) as AnswerKind[]).map((kind) => {
          const a = answers[kind];
          return (
            <div key={kind} className="version">
              <div className="row spread">
                <strong>{ANSWER_KIND[kind].label}</strong>
                {a && busy !== kind && (
                  <button className="link-btn small" disabled={!!busy} onClick={() => make(kind)}>
                    <RotateCcw size={13} /> 다시 만들기
                  </button>
                )}
              </div>
              {busy === kind && <InlineWaiting text="내 경험 카드로 답변을 쓰고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />}
              {a ? (
                <>
                  <div className="chips">
                    {a.keywords.map((k) => (
                      <span key={k} className="chip static">
                        {k}
                      </span>
                    ))}
                  </div>
                  <details>
                    <summary>전체 문장 보기</summary>
                    <p className="improved">{a.text}</p>
                  </details>
                  <button className="btn btn--primary btn--sm" onClick={() => practice(kind)}>
                    <Mic size={15} /> {ANSWER_KIND[kind].seconds}초 안에 말해 보기
                  </button>
                </>
              ) : busy === kind ? null : (
                <button className="btn btn--sm" disabled={!!busy} onClick={() => make(kind)}>
                  <Sparkles size={15} /> 만들기
                </button>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function DocQuestions({ goal, update, makeTarget }: { goal: Goal; update: (patch: Partial<Goal>) => void; makeTarget: (extra: Partial<InterviewTarget>) => InterviewTarget }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  const doc = [j.profile.resumeText, j.profile.portfolioText].filter(Boolean).join('\n\n');
  const list = goal.docFollowUps ?? [];

  const make = () =>
    run(async (signal) => {
      const r = await api.docFollowUps({ provider: settings.provider, company: goal.company, role: goal.role, docText: doc }, signal);
      update({ docFollowUps: r.items });
    });

  const practice = () => {
    const qs: InterviewQuestion[] = list.slice(0, 6).map((x, i) => ({
      id: `doc${i + 1}`,
      text: x.question,
      category: 'experience',
      intent: `서류에 쓴 "${x.sentence.slice(0, 40)}"를 확인하는 질문`,
      traitsProbed: [],
      timeLimitSec: 90,
      fromPastQuestion: false,
      basis: '내 자소서 문장에서 나온 질문이에요',
      askedBy: null,
    }));
    startSession(goal, makeTarget({ questionCount: qs.length }), qs, settings.provider);
  };

  if (!doc)
    return (
      <div className="empty-mini">
        <FileText size={28} />
        <p>이력서나 자기소개서를 넣으면, 면접관이 문장마다 물어볼 질문을 미리 보여 드려요.</p>
        <a className="btn btn--sm" href="#/me/profile">
          서류 넣으러 가기
        </a>
      </div>
    );
  return (
    <>
      {error && <div className="alert">{error}</div>}
      {list.length === 0 ? (
        <>
          <p className="muted small">면접관은 서류에 쓴 숫자와 "주도했다" 같은 말부터 파고들어요. 미리 확인해 볼까요?</p>
          {busy ? (
            <InlineWaiting text="서류를 문장마다 읽고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />
          ) : (
            <button className="btn btn--primary btn--sm" onClick={make}>
              나올 질문 보기
            </button>
          )}
        </>
      ) : (
        <>
          <ul className="docq">
            {list.map((x) => (
              <li key={x.sentence}>
                <div className="quote small">“{x.sentence}”</div>
                <strong>{x.question}</strong>
                <div className="small muted">{x.prepare}</div>
              </li>
            ))}
          </ul>
          <div className="row">
            <button className="btn btn--primary btn--sm" onClick={practice}>
              <Mic size={15} /> 이 질문들로 연습하기
            </button>
            {busy ? (
              <InlineWaiting text="서류를 다시 읽고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />
            ) : (
              <button className="btn btn--ghost btn--sm" onClick={make}>
                서류를 고쳤다면 다시 보기
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
}
