import { useState } from 'react';
import { Check, ChevronRight, FileText, MessageCircle, Mic, RotateCcw, Sparkles } from 'lucide-react';
import { AI_ANSWER_MAX_SEC, AI_ANSWER_MIN_SEC, AI_PREP_SEC, PT_QNA_COUNT, ptDefaults, questionsWaitText } from '@cc/core';
import { ANSWER_KIND, FOCUS_TYPE, answeredIn, coverLetterText, digestProfile, withCoverLetter, recommendMock, topWeaknesses, type AnswerKind, type MockFocus, type Goal, type InterviewQuestion, type InterviewTarget } from '@cc/core';
import { api } from '../lib/api.ts';
import { mockInputs, takePrefetched } from '../lib/mockPrefetch.ts';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { startLetterPractice, useLetterQuestions } from '../lib/letterPractice.ts';
import { InlineWaiting, Waiting } from './Waiting.tsx';
import { useBusy } from '../lib/useBusy.ts';
import { prefetchOpening, useDiscoveryArgs } from '../lib/discoveryOpening.ts';
import { prefersTyped, setPrefersTyped } from '../lib/answerMode.ts';
import { AnswerModePick } from './AnswerModePick.tsx';
import { ToughQuestionsCard } from './ToughQuestions.tsx';
import { NumberDrillEntry } from './NumberDrillEntry.tsx';
import { SalaryTalkEntry } from './SalaryTalkEntry.tsx';
import { RoleplayCard } from './RoleplayCard.tsx';
import { DriveResumeCard } from './DriveResume.tsx';
import { isSalesRole } from '@cc/core';
import { ENGLISH_INTRO, englishPracticeHint, englishQuestionCount, type EnglishIntroKind } from '@cc/core';
import { EnglishIntro } from './EnglishIntro.tsx';
import { useFirstWeek } from '../lib/firstWeek.ts';
import { InfoSheet } from './unfold/InfoSheet.tsx';
import { SlideDeck } from './unfold/SlideDeck.tsx';
import '../focusPick.css';

type Mode = 'mock' | 'answers' | 'doc';

/** 목표 ④ 면접 연습: 모의면접, 내 답변 만들기, 자소서에서 나올 질문 */
export function PracticeArea({ goal, update, makeTarget, start }: { goal: Goal; update: (patch: Partial<Goal>) => void; makeTarget: (extra: Partial<InterviewTarget>) => InterviewTarget; start?: string }) {
  const [mode, setMode] = useState<Mode>(start === 'answers' || start === 'doc' ? start : 'mock');
  // 첫 일주일에는 모의면접 하나를 앞에 두고, 곁가지 연습은 "다른 연습 더 보기"에 접어 둔다 (lib/firstWeek.ts)
  const { focus, needs } = useFirstWeek();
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
      {mode === 'mock' && focus && (
        <>
          {isSalesRole(goal.role) && <RoleplayCard goal={goal} />}
          <DriveResumeCard goalId={goal.id} />
          <MockSetup goal={goal} makeTarget={makeTarget} />
          {needs.salary && <SalaryTalkEntry goalId={goal.id} />}
          <details className="other-practice">
            <summary>
              <strong>다른 연습 더 보기</strong>
              <span className="muted small">곤란한 질문, 숫자 말하기{isSalesRole(goal.role) ? '' : ', 영업 롤플레이'}</span>
            </summary>
            <div className="other-practice-list">
              <ToughQuestionsCard goal={goal} makeTarget={makeTarget} />
              <NumberDrillEntry goalId={goal.id} />
              {!isSalesRole(goal.role) && <RoleplayCard goal={goal} />}
            </div>
          </details>
        </>
      )}
      {mode === 'mock' && !focus && (
        <>
          {/* 영업 직무면 영업 롤플레이를 모의면접 위에 둔다 */}
          {isSalesRole(goal.role) && <RoleplayCard goal={goal} />}
          <DriveResumeCard goalId={goal.id} />
          <MockSetup goal={goal} makeTarget={makeTarget} />
          {/* 곁가지 연습은 세로로 쌓지 않고 한 장씩 넘겨 본다 */}
          <h3 className="other-deck-title">다른 연습</h3>
          <SlideDeck
            label="다른 연습"
            chips
            className="other-deck"
            slides={[
              { key: 'tough', label: '곤란한 질문', body: <ToughQuestionsCard goal={goal} makeTarget={makeTarget} /> },
              { key: 'numbers', label: '숫자 털기', body: <NumberDrillEntry goalId={goal.id} /> },
              { key: 'salary', label: '연봉 이야기', body: <SalaryTalkEntry goalId={goal.id} /> },
              ...(isSalesRole(goal.role) ? [] : [{ key: 'roleplay', label: '영업 롤플레이', body: <RoleplayCard goal={goal} /> }]),
            ]}
          />
        </>
      )}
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
  ['exec', '임원면접'],
  ['ai', 'AI 면접'],
  ['debate', '토론'],
] as const;
const STYLES = [
  ['warm', '다정한 면접관'],
  ['deep', '꼬리를 무는 면접관'],
  ['poker', '무표정한 면접관'],
  ['pressure', '압박 면접관'],
] as const;

const FOCUS_LABEL: Record<MockFocus, string> = { talent: '인재상 중심', role: '직무 중심', resume: '내 서류 중심' };

/**
 * 모의면접 세 갈래 고르기. 갈래마다 내 기록을 짚어 무엇을 묻는지 한 줄로 보여 준다
 * - 인재상: 회사가 찾는 사람인지 (조사한 인재상 이름)
 * - 직무: 공고의 일을 해 봤는지 (직무 이름)
 * - 내 서류: 이력서와 자소서에 쓴 것을 파고든다 (경험 카드 수)
 */
function FocusPick({ goal, value, onChange, hasDocs, cards, recommended }: { goal: Goal; value: MockFocus; onChange: (f: MockFocus) => void; hasDocs: boolean; cards: number; recommended?: MockFocus }) {
  const traits = (goal.research?.talentTraits ?? []).slice(0, 2).map((t) => t.trait);
  const rows: { key: MockFocus; sub: string; off?: boolean }[] = [
    { key: 'resume', sub: hasDocs ? (cards ? `경험 카드 ${cards}개와 자소서에 쓴 걸 파고들어요` : '이력서와 자소서에 쓴 걸 파고들어요') : '서류를 먼저 만들면 열려요', off: !hasDocs },
    { key: 'role', sub: `${goal.role} 일을 해 봤는지, 어떻게 할지 물어요` },
    { key: 'talent', sub: traits.length ? `${traits.join(', ')}에 맞는 사람인지 봐요` : `${goal.company}가 찾는 사람인지 봐요` },
  ];
  return (
    <div className="focus-pick" role="radiogroup" aria-label="무엇을 중심으로 물을까요">
      {rows.map((r) => (
        <button key={r.key} role="radio" aria-checked={value === r.key} disabled={r.off} className={`focus-opt ${value === r.key ? 'on' : ''}`} onClick={() => onChange(r.key)}>
          <strong>
            {FOCUS_LABEL[r.key]}
            {recommended === r.key && <span className="rec-tag">추천</span>}
          </strong>
          <span className="small">{r.sub}</span>
        </button>
      ))}
    </div>
  );
}

function MockSetup({ goal, makeTarget }: { goal: Goal; makeTarget: (extra: Partial<InterviewTarget>) => InterviewTarget }) {
  const [settings] = useSettings();
  const j = useJourney();
  // 처음엔 추천 카드와 시작 버튼만 보여 준다. 바꾸고 싶을 때만 선택지를 펼친다
  const [plan] = useState(() => recommendMock(goal, j.sessions));
  const [editing, setEditing] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);
  const [format, setFormat] = useState<NonNullable<InterviewTarget['format']> | 'debate'>(plan.format);
  const [style, setStyle] = useState<NonNullable<InterviewTarget['interviewerStyle']>>(plan.style);
  const [type, setType] = useState<InterviewTarget['interviewType']>(plan.type);
  // 세 갈래: 인재상, 직무, 내 서류. 내 서류가 없으면 서류 중심은 고를 수 없다
  const hasDocs = j.cards.length > 0 || !!j.profile.resumeText.trim() || !!coverLetterText(goal).trim();
  const [focus, setFocusState] = useState<MockFocus>(plan.focus === 'resume' && !hasDocs ? 'role' : plan.focus);
  const setFocus = (f: MockFocus) => {
    setFocusState(f);
    setType(FOCUS_TYPE[f]);
  };
  const [count, setCount] = useState(plan.count);
  // 말로 답할지 글로 답할지 시작 전에 고른다. 면접 화면이 이 값으로 시작한다
  const [typed, setTyped] = useState(prefersTyped);
  // 영어로 답하기: 영어 자기소개(와 지원 동기)에 영어 꼬리질문이 붙는 짧은 세트. 외국계나 영어 면접 공고면 권한다
  const [english, setEnglish] = useState(false);
  const [enMotivation, setEnMotivation] = useState(false);
  const enHint = englishPracticeHint(goal);
  const { busy, error, run, cancel } = useBusy();
  // 시작만 하고 한 문항도 답하지 않은 면접은 지난 연습에 보이지 않는다
  const sessions = j.sessions.filter((s) => s.goalId === goal.id && s.answers.length > 0);
  const debate = format === 'debate';
  const asPlanned = format === plan.format && (debate || (style === plan.style && focus === plan.focus && count === plan.count));
  // 세 갈래는 1:1과 다대일 면접에서 고른다 (토론, PT, 임원, AI 면접은 형식이 질문을 정한다)
  const focusable = !english && (format === 'one' || format === 'panel');
  const typeLabel = FOCUS_LABEL[focus];
  const summary = english
    ? ['영어로 답하기', enMotivation ? '자기소개와 지원 동기' : '자기소개', '영어 꼬리질문']
    : debate
      ? [FORMATS.find(([k]) => k === format)![1]]
      : format === 'ai'
        ? ['AI 면접', `질문 ${count}개`]
        : [FORMATS.find(([k]) => k === format)![1], STYLES.find(([k]) => k === style)![1], `${typeLabel} 질문 ${count}개`];
  // 이유는 가장 와닿는 한 줄만: 공고에서 형식을 읽었으면 그걸, 아니면 면접관을 고른 이유
  const why = plan.format !== 'one' ? plan.reasons.format : focus === plan.focus ? plan.reasons.focus : plan.reasons.style;

  // 추천 조합과 이유 (연습 방식 창 맨 위)
  const recSummary =
    plan.format === 'debate'
      ? [FORMATS.find(([k]) => k === plan.format)![1]]
      : plan.format === 'ai'
        ? ['AI 면접', `질문 ${plan.count}개`]
        : [FORMATS.find(([k]) => k === plan.format)![1], STYLES.find(([k]) => k === plan.style)![1], `${FOCUS_LABEL[plan.focus === 'resume' && !hasDocs ? 'role' : plan.focus]} 질문 ${plan.count}개`];
  const recWhy = [...new Set([plan.format !== 'one' ? plan.reasons.format : '', plan.reasons.focus, plan.reasons.style].filter(Boolean))].slice(0, 3);

  const reset = () => {
    setFormat(plan.format);
    setStyle(plan.style);
    setFocus(plan.focus === 'resume' && !hasDocs ? 'role' : plan.focus);
    setCount(plan.count);
    setEnglish(false);
  };

  const start = async () => {
    if (debate && !english) return go(`debate/${goal.id}`);
    await run(async (signal) => {
      const target = english
        ? makeTarget({ interviewType: 'personality', questionCount: englishQuestionCount(enMotivation), format: 'one', interviewerStyle: style, language: 'en' })
        : makeTarget({ interviewType: type, focus: focusable ? focus : undefined, questionCount: count, format: format === 'debate' ? 'one' : format, interviewerStyle: style });
      // 공고 비교에서 비어 있거나 약했던 요건, 지난 약점, 최근에 물은 질문을 함께 넘긴다 (lib/mockPrefetch.ts mockInputs)
      const inputs = mockInputs(goal);
      // 같은 설정으로 7일 안에 미리 만들어 둔 질문이 있으면 기다리지 않고 바로 쓴다
      const ready = english ? null : takePrefetched(goal.id, target, inputs);
      const { questions } = ready ? { questions: ready } : await api.questions(settings.provider, target, goal.research!, inputs.profileDigest, inputs.weaknesses, signal, inputs.gaps, inputs.avoid, inputs.mismatches);
      // 그만뒀거나 화면을 떠났으면 면접 화면으로 넘어가지 않는다
      if (signal.aborted) return;
      startSession(goal, target, questions, settings.provider);
    });
  };

  if (busy) return <Waiting text={`${goal.company} 면접관이 물어볼 질문을 고르고 있어요. ${questionsWaitText(settings.provider)}.`} onCancel={() => cancel()} />;
  return (
    <>
      {error && <div className="alert">{error}</div>}
      {enHint && !english && (
        <div className="en-hint">
          <span className="small">{enHint.reason}</span>
          <button className="btn btn--sm" onClick={() => setEnglish(true)}>
            영어로 연습하기
          </button>
        </div>
      )}
      <div className="mock-plan">
        <span className="opt-label">{asPlanned && !english ? '이렇게 연습해 볼게요' : '직접 고른 방식이에요'}</span>
        <strong className="mock-plan-title">{summary.join(', ')}</strong>
        {english ? (
          <>
            <span className="small muted">면접관이 영어로 자기소개를 시키고, 내 답에서 한 마디를 집어 영어로 한 번 더 물어요. 피드백은 한국어로 드려요.</span>
            <label className="small">
              <input type="checkbox" checked={enMotivation} onChange={(e) => setEnMotivation(e.target.checked)} /> 지원 동기도 영어로 해 보기
            </label>
            <button className="link-btn small" onClick={() => setEnglish(false)}>
              한국어로 돌아가기
            </button>
          </>
        ) : asPlanned ? (
          <span className="small muted">{debate ? 'AI 지원자 세 명과 한 주제로 토론해요. 잘 듣고, 이유를 들어 말하는 모습을 봐요.' : why}</span>
        ) : (
          <button className="link-btn small" onClick={reset}>
            추천대로 되돌리기
          </button>
        )}
      </div>
      {!english && format === 'pt' && <p className="muted small">주제와 자료를 받고 {ptDefaults(goal.company).prepMin}분 준비해요. {ptDefaults(goal.company).presentMin}분 발표하면 면접관이 발표 내용으로 질문 {PT_QNA_COUNT}개를 해요.</p>}
      {!english && format === 'ai' && (
        <p className="muted small">
          화면 속 AI가 자기소개, 상황 판단, 가치관 고르기를 차례로 물어요. 질문마다 준비 {AI_PREP_SEC}초가 지나면 바로 녹음이 시작되고, {AI_ANSWER_MIN_SEC}~{AI_ANSWER_MAX_SEC}초가 끝나면 그 자리에서 끊겨요. 다시 답하기와 꼬리질문은 없어요.
        </p>
      )}
      {!english && format === 'panel' && <p className="muted small">면접관 3명이 번갈아 물어요. 목소리도 사람마다 달라서 누가 묻는지 화면에서 보여 줘요.</p>}
      {!english && format === 'exec' && (
        <p className="muted small">
          {goal.research?.businessFacts?.length ? '임원 2명이 회사 사업과 실적을 들어 3년 뒤 수익원, 가장 큰 위험 같은 걸 물어요. 답하면 숫자로 다시 파고들어요.' : '임원 2명이 회사 사업을 물어요. 회사를 다시 알아보면 실적과 수익원까지 넣어서 더 깊게 물어요.'}
        </p>
      )}
      {/* 무엇을 중심으로, 면접 형식, 면접관, 질문 수는 화면에 늘어놓지 않고 아래에서 올라오는 창에서 바꾼다 */}
      {editing && (
        <InfoSheet title="연습 방식 바꾸기" sub="추천대로 해도 되고, 하나씩 골라도 돼요" onClose={() => setEditing(false)}>
          {/* 추천을 따로 두지 않고 이 창 맨 위에 합친다: 추천 조합, 고른 이유, 한 번에 되돌리기 */}
          <div className={`mock-rec ${asPlanned && !english ? 'on' : ''}`}>
            <span className="rec-tag">추천</span>
            <strong>{recSummary.join(', ')}</strong>
            <ul className="mock-rec-why small">
              {recWhy.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
            {asPlanned && !english ? (
              <span className="small mock-rec-now">
                <Check size={14} strokeWidth={3} aria-hidden /> 지금 추천대로예요
              </span>
            ) : (
              <button className="btn btn--sm btn--primary" onClick={reset}>
                추천대로 하기
              </button>
            )}
          </div>
          {focusable && (
            <>
              <span className="opt-label">무엇을 중심으로 물을까요</span>
              <FocusPick goal={goal} value={focus} onChange={setFocus} hasDocs={hasDocs} cards={j.cards.length} recommended={plan.focus} />
            </>
          )}
        <div className="mock-edit">
          <div className="opt">
            <span className="opt-label">답하는 말</span>
            <div className="chips">
              <button className={`chip ${!english ? 'selected' : ''}`} onClick={() => setEnglish(false)}>
                한국어
              </button>
              <button className={`chip ${english ? 'selected' : ''}`} onClick={() => setEnglish(true)}>
                영어로
              </button>
            </div>
          </div>
          {!english && (
          <div className="opt">
            <span className="opt-label">면접 형식</span>
            <div className="chips">
              {FORMATS.map(([k, l]) => (
                <button key={k} className={`chip ${format === k ? 'selected' : ''}`} onClick={() => setFormat(k)}>
                  {l}
                  {k === plan.format && <span className="rec-tag">추천</span>}
                </button>
              ))}
            </div>
          </div>
          )}
          {(!debate || english) && (
            <>
              {/* AI 면접은 사람 면접관이 없어 고르지 않는다 */}
              {(format !== 'ai' || english) && (
              <div className="opt">
                <span className="opt-label">면접관</span>
                <div className="chips">
                  {STYLES.map(([k, l]) => (
                    <button key={k} className={`chip ${style === k ? 'selected' : ''}`} onClick={() => setStyle(k)}>
                      {l}
                      {k === plan.style && <span className="rec-tag">추천</span>}
                    </button>
                  ))}
                </div>
                {style === 'pressure' && <p className="muted small">숫자와 사실을 끝까지 파고들어요</p>}
              </div>
              )}
              {!english && (
              <div className="opt">
                <span className="opt-label">질문</span>
                <div className="row">
                  <select value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label="질문 수">
                    {[3, 5, 7, 10].map((n) => (
                      <option key={n} value={n}>
                        질문 {n}개{n === plan.count ? ' (추천)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              )}
            </>
          )}
        </div>
          <button className="btn btn--primary" onClick={() => setEditing(false)}>
            이대로 할게요
          </button>
        </InfoSheet>
      )}
      {(!debate || english) && (
        <AnswerModePick
          typed={typed}
          onChange={(t) => {
            setTyped(t);
            setPrefersTyped(t);
          }}
        />
      )}
      <div className="row">
        <button className="btn btn--primary" onClick={start}>
          <Mic size={18} /> {english ? '영어로 답하기 시작하기' : debate ? '토론 면접 시작하기' : '모의면접 시작하기'}
        </button>
        <button className="btn btn--ghost btn--sm" onClick={() => setEditing(true)} aria-haspopup="dialog">
          직접 바꾸기
        </button>
      </div>
      {(goal.debates?.length ?? 0) > 0 && (
        <p className="muted small">지난 토론: {goal.debates!.slice(0, 3).map((d) => `${d.score}점`).join(', ')}</p>
      )}
      {/* 지난 연습은 한 줄로. 누르면 아래 창에서 전부 본다 */}
      {sessions.length > 0 && (
        <button type="button" className="rs-open-row mock-past-row" onClick={() => setPastOpen(true)}>
          <span>
            <strong>지난 연습 {sessions.length}번</strong>
            <span className="small muted">
              최근 {new Date(sessions[0].createdAt).toLocaleDateString('ko-KR')}
              {sessions[0].summary ? `, ${sessions[0].summary.overallScore}점` : ''}
            </span>
          </span>
          <ChevronRight size={18} aria-hidden />
        </button>
      )}
      {pastOpen && (
        <InfoSheet title="지난 연습" sub={`${goal.company} 모의면접 기록이에요`} onClose={() => setPastOpen(false)}>
          <ul className="list">
            {sessions.map((s) => (
              <li key={s.id}>
                <a href={s.status === 'completed' ? `#/report/${s.id}` : `#/interview/${s.id}`}>
                  {new Date(s.createdAt).toLocaleDateString('ko-KR')} {s.status === 'completed' ? (s.summary ? `${s.summary.overallScore}점` : '끝까지 했어요') : `${s.answers.length}/${s.questions.length} 답하고 멈췄어요`}
                </a>
              </li>
            ))}
          </ul>
        </InfoSheet>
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

  // 저장한 영어 자기소개로 말해 보기: 영어 면접관이 묻고, 답을 듣고 영어 꼬리질문을 붙인다
  const practiceEn = (kind: EnglishIntroKind) => {
    const k = ENGLISH_INTRO[kind];
    const q: InterviewQuestion = { id: `en-${kind}`, text: k.question, category: 'intro', intent: `영어로 ${k.seconds}초 안에 내 경력을 결론부터 말하기`, traitsProbed: [], timeLimitSec: k.seconds, fromPastQuestion: false, basis: null, askedBy: null };
    startSession(goal, makeTarget({ questionCount: 1, interviewType: 'personality', format: 'one', language: 'en' }), [q], settings.provider);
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
      <EnglishIntro goal={goal} update={update} onPractice={practiceEn} />
    </>
  );
}

function DocQuestions({ goal, update, makeTarget }: { goal: Goal; update: (patch: Partial<Goal>) => void; makeTarget: (extra: Partial<InterviewTarget>) => InterviewTarget }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { doc, list, readiness, make, busy, error, cancel } = useLetterQuestions(goal, update);
  const chatArgs = useDiscoveryArgs(goal.id);
  // 누르려고 할 때 첫 질문을 미리 받아 둔다
  const warm = () => prefetchOpening(chatArgs);
  const toChat = (primary: boolean) => (
    <a className={`btn btn--sm ${primary ? 'btn--primary' : ''}`} href={`#/me/discover/doc/${goal.id}`} onPointerEnter={warm} onFocus={warm} onTouchStart={warm}>
      <MessageCircle size={15} /> 지금 대화로 완성하러 가기
    </a>
  );

  const practice = () => startLetterPractice(goal, list.slice(0, 6).map((item, index) => ({ item, index })), settings.provider);
  const answered = (q: string) => answeredIn(j.sessions, goal.id, q);

  if (!doc)
    return (
      <div className="empty-mini">
        <FileText size={28} />
        <p>이력서나 자기소개서를 넣으면, 면접관이 문장마다 물어볼 질문을 미리 보여 드려요.</p>
        <p className="small">아직 서류가 없다면 내 경험 카드로 자소서부터 써 봐요.</p>
        <div className="row">
          <a className="btn btn--sm btn--primary" href={`#/goal/${goal.id}/form`}>
            자소서 쓰기
          </a>
          {toChat(false)}
          <a className="btn btn--sm" href="#/me/profile/docs">
            서류 넣으러 가기
          </a>
        </div>
      </div>
    );
  return (
    <>
      {error && <div className="alert">{error}</div>}
      {readiness && !readiness.complete && (
        <div className="doc-thin">
          <p className="small">{readiness.note || '서류에 아직 덜 채워진 곳이 있어요.'}</p>
          {readiness.missing.length > 0 && (
            <ul className="small">
              {readiness.missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
          {toChat(false)}
        </div>
      )}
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
            {list.map((x, index) => (
              <li key={x.sentence}>
                <div className="quote small">“{x.sentence}”</div>
                <strong>{x.question}</strong>
                <div className="small muted">{x.prepare}</div>
                <button className="btn btn--ghost btn--sm docq-one" onClick={() => startLetterPractice(goal, [{ item: x, index }], settings.provider)}>
                  {answered(x.question) ? <><Check size={14} /> 답했어요, 다시 답하기</> : <><Mic size={14} /> 이것만 말로 답해 보기</>}
                </button>
              </li>
            ))}
          </ul>
          <div className="row">
            <button className="btn btn--primary btn--sm" onClick={practice}>
              <Mic size={15} /> {Math.min(list.length, 6)}문항 이어서 연습하기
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
