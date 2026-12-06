import { toast } from '../lib/celebrate.ts';
import { Check, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { FINAL_ROUND, repeatedSlips, buildEveCard, daysUntil, ddayPlan, localDay, debriefPracticeQuestions, recentInterviewFor, morningHref, type Debrief, type Goal, type InterviewRound, withJosa } from '@cc/core';
import { api } from '../lib/api.ts';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { Coach } from './Character.tsx';
import { InlineWaiting } from './Waiting.tsx';
import { useBusy } from '../lib/useBusy.ts';
import { RetroCta } from '../pages/retro/RetroCta.tsx';
import { FormatPick, FormatStrategyCard } from './StageCheck.tsx';
import { DebriefTalk, ToldView } from './DebriefTalk.tsx';
import { DemoDebriefFill } from '../lib/demoSlots.ts';
import { morningDoneDays } from '../lib/morningDone.ts';
import { peerConsent, shareDebrief } from '../lib/peer.ts';
import { PeerConsentAsk } from './PeerShare.tsx';
import { PeerEveLine } from './PeerEveLine.tsx';
import { InfoSheet } from './unfold/InfoSheet.tsx';
import { PracticedMatch, QueuedPractice } from './PracticedMatch.tsx';
import { AfterReject } from './AfterReject.tsx';
import { kv } from '../lib/kv.ts';

const ROUNDS: InterviewRound[] = ['서류', '인적성', '1차 면접', '2차 면접', '임원 면접'];

/** 면접 보기를 나눠 볼 때의 묶음: 날짜와 방식(D-day 표 포함), 전날 핵심 카드와 역질문, 복기 */
export type InterviewPart = 'when' | 'prep' | 'after';

/** 면접이 지났거나 복기가 있거나 저녁 알림으로 들어왔으면 복기부터 */
export function defaultInterviewPart(goal: Goal, start?: string): InterviewPart {
  const dday = goal.interviewDate ? daysUntil(goal.interviewDate) : null;
  return start === 'debrief' || (dday !== null && dday < 0) || (goal.debriefs ?? []).length ? 'after' : 'when';
}

/**
 * 목표 ⑤ 면접 보기: 날짜, 전날 핵심 카드, 역질문, 실제 면접 복기와 결과.
 * start="debrief"면 면접 날 저녁 알림으로 들어온 것이라 받은 질문 적기를 바로 연다.
 * part를 주면 그 묶음만 보여 준다 (날짜 칸은 늘 위에)
 */
export function InterviewDay({ goal, update, start, part }: { goal: Goal; update: (patch: Partial<Goal>) => void; start?: string; part?: InterviewPart }) {
  const quick = start === 'debrief';
  const dday = goal.interviewDate ? daysUntil(goal.interviewDate) : null;
  const after = dday !== null && dday < 0;
  const debriefs = goal.debriefs ?? [];

  const sections = [
    <section key="dday" className="day-sec">
      <DdayView goal={goal} />
    </section>,
    <section key="eve" className="day-sec">
      {/* 면접 전이면 다른 지원자와 견줘 내일 꺼낼 것 하나 (나누기를 켜고 순위가 있을 때만) */}
      {!after && <PeerEveLine goal={goal} when="interview" />}
      <EveCardView goal={goal} />
    </section>,
    <section key="reverse" className="day-sec">
      <ReverseQuestionsView goal={goal} update={update} />
    </section>,
    <section key="debrief" className="day-sec">
      <DebriefView goal={goal} update={update} quick={quick} />
    </section>,
  ];
  // 면접이 지났거나 복기가 있으면 복기를 먼저, D-day 표는 면접 전에만
  if (after) sections.shift();
  if (after || debriefs.length || quick) sections.unshift(sections.pop()!);
  const PART_OF: Record<string, InterviewPart> = { dday: 'when', eve: 'prep', reverse: 'prep', debrief: 'after' };
  const shown = part ? sections.filter((x) => PART_OF[String(x.key)] === part) : sections;

  // 복기 묶음에서는 면접이 이미 지나서 날짜 칸을 숨긴다. 날짜가 비었거나 붙어서 다음 전형 날짜를 넣을 때만 보인다
  const showWhen = !part || part === 'when' || !goal.interviewDate || debriefs[0]?.outcome === 'pass';
  return (
    <>
      {showWhen && (
        <div className="day-when">
          <label className="small day-date">
            면접 날짜
            <input id={dateInputId(goal.id)} type="date" value={goal.interviewDate} onChange={(e) => update({ interviewDate: e.target.value })} />
          </label>
          <label className="small day-date">
            시작 시각
            <input type="time" value={goal.interviewTime ?? ''} onChange={(e) => update({ interviewTime: e.target.value })} />
          </label>
        </div>
      )}
      {goal.interviewTbd && !goal.interviewDate && <p className="small muted">{goal.interviewRound ?? '면접'} 날짜가 아직 안 나왔어요. 정해지면 위에 넣어 주세요. 며칠마다 여쭤볼게요.</p>}
      {/* 날짜와 방식 묶음에서는 할 일 표가 먼저, 면접 방식 고르기는 그 아래 */}
      {part === 'when' && shown}
      {/* 다음 면접의 종류: 종류마다 보는 것이 달라서 준비법을 따로 알려 준다 */}
      {(goal.interviewDate || goal.interviewTbd) && (!part || part === 'when') && (
        <section className="day-sec">
          <h3>{goal.interviewRound ? `${withJosa(goal.interviewRound, '은', '는')} 어떤 방식인가요?` : '어떤 방식의 면접인가요?'}</h3>
          <FormatPick value={goal.interviewFormat} onChange={(f) => update({ interviewFormat: f })} />
          {goal.interviewFormat && <FormatStrategyToggle key={goal.interviewFormat} format={goal.interviewFormat} />}
        </section>
      )}
      {part !== 'when' && shown}
    </>
  );
}

const dateInputId = (goalId: string) => `interview-date-${goalId}`;

/** 위쪽 면접 날짜 칸으로 옮겨 가서 날짜를 고르게 한다 */
function focusDate(goalId: string) {
  const el = document.getElementById(dateInputId(goalId)) as HTMLInputElement | null;
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.focus({ preventScroll: true });
  try {
    el.showPicker?.();
  } catch {
    /* 고르는 창을 못 띄우는 브라우저는 칸에 초점만 둔다 */
  }
}

/** 떨어졌다고 적은 뒤: 이 목표를 보관할지 한 번 묻는다 */
function AskArchive({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const [later, setLater] = useState(false);
  if (goal.archivedAt || later) return null;
  const archive = () => {
    update({ archivedAt: new Date().toISOString() });
    toast('목표를 보관했어요', '오늘 할 일에서 빠지고, 기록은 그대로 남아요', { ms: 5000, action: { label: '되돌리기', run: () => update({ archivedAt: undefined }) } });
  };
  return (
    <div className="ask-archive">
      <p className="small">이 목표를 보관할까요? 오늘 할 일에서 빠지고, 복기와 연습 기록은 그대로 남아요.</p>
      <div className="row">
        <button className="btn btn--sm" onClick={archive}>
          보관하기
        </button>
        <button className="btn btn--ghost btn--sm" onClick={() => setLater(true)}>
          그대로 둘게요
        </button>
      </div>
    </div>
  );
}

function EveCardView({ goal }: { goal: Goal }) {
  const j = useJourney();
  const [open, setOpen] = useState(false);
  const eve = buildEveCard(goal, j.cards, j.sessions, j.weakness);
  if (!open)
    return (
      <div className="row spread">
        <div>
          <h3>면접 전날 핵심 카드</h3>
          <p className="muted small">꼭 떠올릴 키워드를 한 장에 모았어요.</p>
        </div>
        <button className="btn btn--sm" onClick={() => setOpen(true)}>
          카드 보기
        </button>
      </div>
    );
  return (
    <div className="eve">
      <div className="row spread">
        <h3>{goal.company} 면접 핵심 카드</h3>
        <button className="btn btn--ghost btn--sm" onClick={() => window.print()}>
          PDF로 저장하기
        </button>
      </div>
      {eve.traits.length > 0 && (
        <div className="eve-block">
          <h4>이 회사가 찾는 모습</h4>
          <div className="chips">
            {eve.traits.map((t) => (
              <span key={t} className="chip static">
                {t}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="eve-block">
        <h4>꺼낼 이야기</h4>
        {eve.stories.length ? (
          <ol>
            {eve.stories.map((s) => (
              <li key={s.title}>
                <strong>{s.title}</strong>
                {s.keywords.length > 0 && <span className="muted small"> {s.keywords.join(', ')}</span>}
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted small">
            경험 카드가 아직 없어요. <a href="#/me/discover">대화로 경험 찾기</a>를 해 보세요.
          </p>
        )}
      </div>
      {eve.expected.length > 0 && (
        <div className="eve-block">
          <h4>나올 것 같은 질문</h4>
          <ul>
            {eve.expected.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </div>
      )}
      {eve.watchOuts.length > 0 && (
        <div className="eve-block">
          <h4>내일 조심할 것</h4>
          <ul>
            {eve.watchOuts.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      {eve.reverse.length > 0 && (
        <div className="eve-block">
          <h4>마지막에 할 질문</h4>
          <ul>
            {eve.reverse.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function ReverseQuestionsView({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const [settings] = useSettings();
  const { busy, error, run, cancel } = useBusy();
  const list = goal.reverseQuestions ?? [];
  const make = () =>
    run(async (signal) => {
      if (!goal.research) return;
      const r = await api.reverseQuestions({ provider: settings.provider, company: goal.company, role: goal.role, insight: goal.research, postingText: goal.postingText }, signal);
      update({ reverseQuestions: r.items.map((i, k) => ({ ...i, picked: k < 2 })) });
    });
  const waiting = <InlineWaiting text="이 회사에 맞는 역질문을 고르고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />;
  const toggle = (k: number) => update({ reverseQuestions: list.map((r, i) => (i === k ? { ...r, picked: !r.picked } : r)) });
  return (
    <>
      <h3>"궁금한 점 있으세요?"에 답할 질문</h3>
      {error && <div className="alert">{error}</div>}
      {list.length === 0 ? (
        <>
          <p className="muted small">면접 끝에 물어볼 질문을 미리 골라 둘 수 있어요.</p>
          {busy ? (
            waiting
          ) : (
            <button className="btn btn--sm" disabled={!goal.research} onClick={make}>
              역질문 추천받기
            </button>
          )}
          {!goal.research && <p className="muted small">회사부터 알아보면 추천해 드릴 수 있어요.</p>}
        </>
      ) : (
        <>
          <p className="muted small">마음에 드는 질문을 고르면 핵심 카드에 들어가요.</p>
          <ul className="reverse">
            {list.map((r, k) => (
              <li key={r.question}>
                <button className={`pick ${r.picked ? 'on' : ''}`} onClick={() => toggle(k)} aria-pressed={r.picked}>
                  {r.picked ? <Check size={16} strokeWidth={3} /> : <Plus size={16} strokeWidth={3} />}
                </button>
                <div>
                  <div>{r.question}</div>
                  <div className="muted small">{r.why}</div>
                </div>
              </li>
            ))}
          </ul>
          {busy ? (
            waiting
          ) : (
            <button className="btn btn--ghost btn--sm" onClick={make}>
              다른 질문 추천받기
            </button>
          )}
        </>
      )}
    </>
  );
}

function readDraft(key: string): { draft: Debrief; lines: string } | null {
  try {
    return JSON.parse(kv.getItem(key) || 'null');
  } catch {
    return null;
  }
}

const isFinalPass = (d: Debrief) => d.outcome === 'pass' && (d.final || d.round === FINAL_ROUND);

const emptyDebrief = (): Debrief => ({ id: uid(), date: localDay(), round: '1차 면접', questions: [], outcome: 'waiting', note: '' });

function DebriefView({ goal, update, quick = false }: { goal: Goal; update: (patch: Partial<Goal>) => void; quick?: boolean }) {
  const [settings] = useSettings();
  // 쓰던 복기는 이 기기에 초안으로 남겨 둔다 (다른 화면에 다녀오거나 새로고침해도 이어서 쓴다)
  const draftKey = `cc.draft.debrief.${goal.id}`;
  const saved = readDraft(draftKey);
  // 복기 알림으로 들어왔고 그 면접의 복기가 아직 없으면, 날짜와 전형을 채운 빈 복기를 바로 연다
  const [draft, setDraftState] = useState<Debrief | null>(() => {
    if (saved?.draft) return saved.draft;
    if (!quick) return null;
    const recent = recentInterviewFor(goal);
    if ((goal.debriefs ?? []).some((d) => d.date >= recent.date)) return null;
    return { ...emptyDebrief(), ...recent };
  });
  const linesRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!quick || !linesRef.current) return;
    linesRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    linesRef.current.focus({ preventScroll: true });
  }, [quick]);
  const [lines, setLinesState] = useState(saved?.lines ?? '');
  // 한 번의 입력에서 setLines와 setDraft를 잇달아 불러도 둘 다 최신 값으로 남게 ref로 들고 있는다
  const latest = useRef({ draft, lines });
  const keep = (d: Debrief | null, l: string) => {
    latest.current = { draft: d, lines: l };
    try {
      if (d) kv.setItem(draftKey, JSON.stringify({ draft: d, lines: l }));
      else kv.removeItem(draftKey);
    } catch {
      /* 저장 공간이 없으면 초안만 못 남긴다 */
    }
  };
  const setDraft = (d: Debrief | null) => {
    setDraftState(d);
    keep(d, d ? latest.current.lines : '');
  };
  const setLines = (l: string) => {
    setLinesState(l);
    keep(latest.current.draft, l);
  };
  const debriefs = goal.debriefs ?? [];
  const retry = debriefPracticeQuestions(goal);
  // 말로 털어놓는 중이면 그 복기(적던 질문이 있으면 그 질문들과 함께)
  const [talk, setTalk] = useState<Debrief | null>(null);
  const j = useJourney();
  const repeats = repeatedSlips(j.goals);
  // 받은 질문을 처음 저장할 때 한 번만 "다른 지원자와 나눌까요?"를 묻는다 (기본 꺼짐). 켜 두었으면 조용히 나눈다
  const [askPeer, setAskPeer] = useState<Debrief | null>(null);
  const afterSave = (d: Debrief) => {
    const consent = peerConsent();
    if (consent === null) setAskPeer(d);
    else if (consent) void shareDebrief(goal, d);
  };

  const save = () => {
    if (!draft) return;
    update({ debriefs: [draft, ...debriefs.filter((d) => d.id !== draft.id)] });
    toast('복기를 저장했어요', '받은 질문은 내 기출에 남아요');
    afterSave(draft);
    setDraft(null);
    setLines('');
  };
  const setOutcome = (id: string, outcome: Debrief['outcome']) => {
    update({ debriefs: debriefs.map((d) => (d.id === id ? { ...d, outcome } : d)) });
    const d = debriefs.find((x) => x.id === id);
    if (d && peerConsent()) void shareDebrief(goal, { ...d, outcome });
  };

  const practiceRetry = () => {
    if (!goal.research) return;
    const id = uid();
    saveSession({
      id,
      createdAt: new Date().toISOString(),
      provider: settings.provider,
      target: { company: goal.company, role: goal.role, jobPostingText: goal.postingText, extraNotes: goal.extraNotes, interviewType: 'mixed', questionCount: retry.length },
      insight: goal.research,
      questions: retry,
      answers: [],
      status: 'in-progress',
      goalId: goal.id,
    });
    go(`interview/${id}`);
  };

  if (talk)
    return (
      <DebriefTalk
        goal={goal}
        base={talk}
        onCancel={() => setTalk(null)}
        onSave={(d) => {
          update({ debriefs: [d, ...debriefs.filter((x) => x.id !== d.id)] });
          toast('복기를 저장했어요', '아쉬웠던 질문은 다시 연습할 수 있게 모아 뒀어요');
          afterSave(d);
          setTalk(null);
          setDraft(null);
          setLines('');
        }}
      />
    );

  if (draft)
    return (
      <div className="debrief-form">
        <h3>받은 질문 적어 두기</h3>
        <p className="muted small">결과 나오기 전에 받은 질문만 적어 두면 돼요. 나머지는 안 써도 괜찮아요.</p>
        <button className="link-btn small talk-switch" onClick={() => setTalk(draft)}>
          적기 어려우면 말로 털어놓기
        </button>
        {DemoDebriefFill && (
          <DemoDebriefFill
            onFill={(text) => {
              setLines(text);
              setDraft({ ...draft, questions: text.split('\n').map((t) => ({ text: t, felt: 'good' as const })) });
            }}
          />
        )}
        <label className="small">
          받은 질문을 한 줄에 하나씩 적어 주세요
          <textarea
            ref={linesRef}
            rows={4}
            value={lines}
            placeholder={'자기소개 해 주세요\n왜 우리 회사인가요?'}
            onChange={(e) => {
              setLines(e.target.value);
              const texts = e.target.value.split('\n').map((t) => t.trim()).filter(Boolean);
              setDraft({ ...draft, questions: texts.map((text) => draft.questions.find((q) => q.text === text) ?? { text, felt: 'good' }) });
            }}
          />
        </label>
        <div className="grid2">
          <label className="small">
            어떤 전형이었나요?
            <select value={draft.round} onChange={(e) => setDraft({ ...draft, round: e.target.value as InterviewRound })}>
              {ROUNDS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label className="small">
            날짜
            <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
          </label>
        </div>
        {draft.questions.length > 0 && (
          <>
            <p className="small">아쉬웠던 질문이 있으면 눌러 두세요. 다시 연습할 수 있게 모아 둘게요.</p>
            <div className="chips">
              {draft.questions.map((q, i) => (
                <button
                  key={q.text}
                  className={`chip ${q.felt === 'meh' ? 'selected' : ''}`}
                  onClick={() => setDraft({ ...draft, questions: draft.questions.map((x, k) => (k === i ? { ...x, felt: x.felt === 'meh' ? 'good' : 'meh' } : x)) })}
                >
                  {q.felt === 'meh' ? '아쉬워요 ' : ''}
                  {q.text}
                </button>
              ))}
            </div>
          </>
        )}
        <label className="small">
          기억해 둘 것 (안 써도 돼요)
          <textarea rows={2} value={draft.note} placeholder="면접관 분위기, 다음에 바꾸고 싶은 점" onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
        </label>
        <div className="row">
          <button className="btn btn--primary btn--sm" disabled={!draft.questions.length} onClick={save}>
            {quick ? '질문 저장하기' : '복기 저장하기'}
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => setDraft(null)}>
            나중에 하기
          </button>
        </div>
      </div>
    );

  // 면접을 보고 왔는데 복기가 아직 없을 때만 "말로 털어놓기"가 주 버튼이다 (면접 전이나 복기 뒤에는 보조)
  const recentIv = recentInterviewFor(goal);
  const ivDays = [goal.interviewDate, ...(goal.schedule ?? []).filter((e) => e.kind.includes('면접')).map((e) => e.date)];
  const owed = ivDays.some((d) => d && d <= localDay()) && !(goal.debriefs ?? []).some((d) => d.date >= recentIv.date);
  return (
    <>
      <div className="row spread">
        <div>
          <h3>면접 보고 왔어요</h3>
          <p className="muted small">받은 질문을 적어 두면 내 기출이 되고, 아쉬운 질문은 바로 다시 연습할 수 있어요.</p>
        </div>
        <div className="debrief-ways">
          <button className={`btn btn--sm ${owed ? 'btn--primary' : ''}`} onClick={() => setTalk({ ...emptyDebrief(), ...recentInterviewFor(goal) })}>
            말로 털어놓기
          </button>
          <button className="btn btn--sm" onClick={() => setDraft({ ...emptyDebrief(), ...recentInterviewFor(goal) })}>
            글로 적기
          </button>
        </div>
      </div>
      {askPeer && (
        <PeerConsentAsk
          onDone={(on) => {
            if (on) void shareDebrief(goal, askPeer);
            setAskPeer(null);
          }}
        />
      )}
      <QueuedPractice goal={goal} />
      {repeats.length > 0 && (
        <p className="small told-repeat-line">
          지금까지 털어놓은 면접에서 되풀이된 것: {repeats.slice(0, 2).map((r) => `${r.label} (${r.times}번)`).join(', ')}
        </p>
      )}
      {debriefs.map((d, i) => (
        <div key={d.id} className="debrief">
          <div className="row spread">
            <strong>
              {d.round} <span className="muted small">{d.date}</span>
            </strong>
            <div className="seg" role="radiogroup" aria-label="결과">
              {(
                [
                  ['waiting', '기다려요'],
                  ['pass', '붙었어요'],
                  ['fail', '떨어졌어요'],
                ] as const
              ).map(([k, label]) => (
                <button key={k} role="radio" aria-checked={d.outcome === k} className={d.outcome === k ? 'on' : ''} onClick={() => setOutcome(d.id, k)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          {/* 가장 최근 탈락은 아래 AfterReject가 같은 수를 세어 보여 준다 */}
          {!(d.outcome === 'fail' && i === 0) && (
            <div className="small muted">
              질문 {d.questions.length}개, 아쉬웠던 질문 {d.questions.filter((q) => q.felt === 'meh').length}개
            </div>
          )}
          <PracticedMatch goal={goal} debrief={d} update={update} />
          {d.told ? (
            <details className="told-saved">
              <summary>털어놓은 복기 보기</summary>
              <ToldView told={d.told} repeats={[]} />
            </details>
          ) : (
            d.outcome === 'waiting' && (
              <button className="link-btn small" onClick={() => setTalk(d)}>
                내가 한 답도 말로 털어놓기
              </button>
            )
          )}
          {d.outcome === 'pass' && (
            <div className="cheer">
              <Coach pose="cheer" size={64} />
              <div>
                <p>
                  {isFinalPass(d) ? `최종 합격 축하해요! ${goal.company}까지 오는 길, 정말 멋졌어요.` : '축하해요! 다음 전형도 같은 방법으로 준비해 봐요. 다음 면접을 보고 오면 여기서 다시 복기할 수 있어요.'}
                </p>
                {i === 0 && !isFinalPass(d) && (!goal.interviewDate || goal.interviewDate <= d.date) && (
                  <button className="btn btn--primary btn--sm" onClick={() => focusDate(goal.id)}>
                    다음 전형 날짜 넣기
                  </button>
                )}
              </div>
            </div>
          )}
          {/* 가장 최근 탈락은 남은 것을 세어 다음으로 잇는 화면(AfterReject), 지난 탈락은 예전처럼 짧게 */}
          {d.outcome === 'fail' && (i === 0 ? <AfterReject goal={goal} debrief={d} /> : <Recovery goal={goal} hasRetry={retry.length > 0} onRetry={practiceRetry} />)}
          {d.outcome === 'fail' && i === 0 && <AskArchive goal={goal} update={update} />}
          <RetroCta goal={goal} debrief={d} update={update} quiet={d.outcome === 'fail' && i === 0} />
        </div>
      ))}
      {/* 막 떨어진 면접이면 위 정리 카드에 다시 답하기가 이미 있다 */}
      {retry.length > 0 && debriefs[0]?.outcome !== 'fail' && (
        <button className="btn btn--sm" disabled={!goal.research} onClick={practiceRetry}>
          아쉬웠던 질문 {retry.length}개 다시 연습하기
        </button>
      )}
    </>
  );
}

const REFLECT = [
  { key: 'story', label: '꺼낼 이야기가 부족했어요', action: '경험 카드 더 찾기', href: '#/me/discover' },
  { key: 'speak', label: '말이 잘 안 나왔어요', action: '말하기 연습하기', href: '' },
  { key: 'fit', label: '회사가 원하는 걸 잘 몰랐어요', action: '다음 목표 정하기', href: '#/goal/new' },
] as const;

/** 불합격 후: 탓하지 않고, 다음에 할 한 가지로 이어 준다. 상담처럼 보이지 않게 짧게 */
function Recovery({ goal, hasRetry, onRetry }: { goal: Goal; hasRetry: boolean; onRetry: () => void }) {
  const [pick, setPick] = useState<string | null>(null);
  const chosen = REFLECT.find((r) => r.key === pick);
  return (
    <div className="recovery">
      <div className="row">
        <Coach pose="note" size={56} />
        <p>
          수고 많았어요. {goal.company} 면접을 준비하면서 쌓은 경험 카드와 연습 기록은 그대로 남아 있어요. 다음엔 어떤 걸 더 챙겨 볼까요?
        </p>
      </div>
      <div className="chips">
        {REFLECT.map((r) => (
          <button key={r.key} className={`chip ${pick === r.key ? 'selected' : ''}`} onClick={() => setPick(r.key)}>
            {r.label}
          </button>
        ))}
      </div>
      {chosen &&
        (chosen.key === 'speak' ? (
          hasRetry ? (
            <button className="btn btn--primary btn--sm" onClick={onRetry}>
              아쉬웠던 질문으로 연습하기
            </button>
          ) : (
            <a className="btn btn--primary btn--sm" href="#/me/weakness">
              약점 지도 보기
            </a>
          )
        ) : (
          <a className="btn btn--primary btn--sm" href={chosen.href}>
            {chosen.action}
          </a>
        ))}
    </div>
  );
}

const WHERE: Record<string, string> = {
  research: '1단계 회사 알아보기와 2단계 나와 비교하기에서',
  answers: '4단계 면접 연습의 "내 답변 만들기"에서',
  deep: '4단계 면접 연습에서 "꼬리를 무는 면접관"으로',
  doc: '4단계 면접 연습의 "자소서에서 나올 질문"에서',
  eve: '아래 핵심 카드와 역질문에서',
  rehearsal: '',
  warmup: '',
};

/** 고른 면접 방식의 준비법. 길어서 화면에 펼치지 않고, 누르면 아래에서 올라오는 창으로 본다 */
function FormatStrategyToggle({ format }: { format: Parameters<typeof FormatStrategyCard>[0]['format'] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="link-btn small" onClick={() => setOpen(true)}>
        {format} 준비법 보기
      </button>
      {open && (
        <InfoSheet title={`${format} 준비법`} sub="면접 방식마다 보는 것이 달라요" onClose={() => setOpen(false)}>
          <FormatStrategyCard format={format} />
        </InfoSheet>
      )}
    </>
  );
}

/** 면접일을 거꾸로 센 일주일 계획과 당일 워밍업 */
function DdayView({ goal }: { goal: Goal }) {
  const j = useJourney();
  // 당일 아침 10분은 답을 기록으로 저장하지 않아서 이 기기에 남긴 끝낸 날을 넘긴다
  const plan = ddayPlan(goal, j.sessions, new Date(), { warmupDone: morningDoneDays(goal.id) });
  const [showDone, setShowDone] = useState(false);
  if (!plan) return <p className="muted small">면접 날짜를 넣으면 남은 날에 맞춰 할 일을 하나씩 알려 드려요.</p>;
  // 이미 지난 날의 끝낸 일은 한 줄로 접어 두고, 오늘과 남은 날만 펼친다
  const pastDone = plan.steps.filter((s) => s.done && s.offset > plan.daysLeft);
  const steps = showDone ? plan.steps : plan.steps.filter((s) => !pastDone.includes(s));
  return (
    <>
      <h3>{plan.daysLeft === 0 ? '오늘 할 일' : '면접 전 할 일'}</h3>
      {pastDone.length > 0 && (
        <button type="button" className="link-btn small dday-done-toggle" onClick={() => setShowDone((v) => !v)}>
          <Check size={14} strokeWidth={3} aria-hidden /> {showDone ? '끝낸 일 접기' : `지난 할 일 ${pastDone.length}개를 끝냈어요`}
        </button>
      )}
      <ol className="dday-plan">
        {steps.map((s) => {
          const isToday = plan.todayStep?.offset === s.offset;
          return (
            <li key={s.offset} className={`${s.done ? 'done' : ''} ${isToday ? 'today' : ''}`}>
              <span className="dday-badge">{s.offset === 0 ? 'D-Day' : `D-${s.offset}`}</span>
              <div>
                <strong>
                  {s.done && <Check size={15} strokeWidth={3} className="inline-ok" />}
                  {s.done ? ' ' : ''}
                  {s.title}
                </strong>
                <div className="small muted">
                  {s.detail} {WHERE[s.action] && !s.done ? `${WHERE[s.action]} 할 수 있어요.` : ''}
                </div>
                {s.action === 'rehearsal' && plan.daysLeft === 1 && !s.done && (
                  <a className="btn btn--primary btn--sm" href={`#/goal/${goal.id}/rehearsal`}>
                    30분 연습 시작하기
                  </a>
                )}
                {s.action === 'warmup' && plan.daysLeft === 0 && (
                  <a className={`btn btn--sm ${s.done ? '' : 'btn--primary'}`} href={morningHref(goal.id)}>
                    {s.done ? '한 번 더 하기' : '가는 길 10분 시작하기'}
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
