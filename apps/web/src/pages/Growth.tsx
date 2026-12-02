import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Plus, X } from 'lucide-react';
import { commonTermLine, josa, fitTrend, fitTrendLine, hiredGoal, nextDocFitRow, workLogDue, GROWTH_WATCH_MAX, type CommonTerm, type Experience, type FitPoint, type ImportedCardDraft, type Quest } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { api } from '../lib/api.ts';
import { uid, useSettings } from '../lib/store.ts';
import { useBusy } from '../lib/useBusy.ts';
import { toast } from '../lib/celebrate.ts';
import {
  addWatch,
  compareWatch,
  dropWeekQuest,
  finishWeekQuest,
  fitTargets,
  growthGoal,
  hireIntroGoal,
  isWorking,
  markCareerAsked,
  recordFits,
  removeWatch,
  saveWorkLog,
  takeWeekQuest,
  useCommonGaps,
  useGrowth,
  weekQuestOf,
  type FitTarget,
} from '../lib/growth.ts';
import { Character, DEFAULT_AVATAR } from '../components/Character.tsx';
import { JobBrowser, JobSheet, type AnyJob } from '../components/Jobs.tsx';
import { CompleteQuest } from './goal/CompleteQuest.tsx';
import { InlineWaiting } from '../components/Waiting.tsx';
import { SpokenAnswerBox } from '../components/SpokenAnswerBox.tsx';
import { AiPrivacyNote } from '../components/AiPrivacyNote.tsx';
import { RecallChip } from '../components/RecallChip.tsx';
import { HireLogIntro } from '../components/GrowthCard.tsx';
import '../growth.css';
import { SlideDeck } from '../components/unfold/SlideDeck.tsx';

type Primary = 'log' | 'quest' | 'take' | 'watch' | null;

/**
 * 나의 성장 (#/me/growth): 공고에 나를 맞춰 계속 키우는 곳.
 * 1. 이번 주에 한 일 (일하는 중일 때만, 한 주에 한 번)
 * 2. 이번 주 하나 (자주 나오는 빈칸 하나를 과제로)
 * 3. 공고에 얼마나 맞춰졌나 (키울 공고와 진행 중인 목표의 점수 기록)
 * 4. 자주 나오는 요건 중 내가 빈 것
 * 주 버튼은 하나: 지금 할 차례인 것 하나만 보라색으로 둔다.
 */
export function GrowthPage() {
  const j = useJourney();
  const s = useGrowth();
  const working = isWorking(s);
  const hired = hiredGoal(j.goals);
  const hireIntro = hireIntroGoal(s, j.goals);
  const targets = useMemo(() => fitTargets(j.goals, s, j.cards), [j.goals, s, j.cards]);
  const common = useCommonGaps(j.profile, j.goals, s);
  const weekQuest = weekQuestOf(s, j.quests);
  const logDue = workLogDue(working, s.logs);
  const [adding, setAdding] = useState(false);

  // 화면을 열 때 지금 점수를 남긴다 (입력이 바뀌었을 때만, 하루 한 번까지)
  useEffect(() => recordFits(j.goals, j.cards), [j.goals, j.cards, s.watch]);

  const primary: Primary = logDue ? 'log' : weekQuest?.status === 'accepted' ? 'quest' : !weekQuest && common.gaps.length ? 'take' : !s.watch.length ? 'watch' : null;
  const line = logDue
    ? '이번 주에 한 일을 1분만 남겨 봐요. 경험 카드로 바꿔 드릴게요.'
    : weekQuest?.status === 'done'
      ? '이번 주 하나를 끝냈어요. 다음 주에 또 하나 골라 봐요.'
      : weekQuest
        ? `이번 주는 ${weekQuest.target} 하나만 채우면 돼요.`
        : common.gaps[0]
          ? `${josa(common.gaps[0].term, '이', '가')} 여러 공고에 자주 나와요. 이번 주에 하나만 채워 봐요.`
          : '가고 싶은 공고를 담으면 거기까지 얼마나 왔는지 보여 드릴게요.';

  return (
    <div className="page growth">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <section className="growth-hero">
        <div className="growth-hamster">
          <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={132} equip={j.equip} />
        </div>
        <div className="grow">
          <h1>나의 성장</h1>
          <p className="growth-say">{line}</p>
        </div>
      </section>
      {/* 몇 주 전 점수와 그때 한 말 */}
      <RecallChip screen="growth" className="recall--growth" ctx={{ screen: 'growth' }} />

      {/* 최종 합격을 적었는데 아직 일한 기록을 켜지 않았으면 한 번 소개한다 (합격 뒤 매주 권하기는 켠 사람만) */}
      {hireIntro && <HireLogIntro goal={hireIntro} />}
      {working && <WorkLogCard due={logDue} primary={primary === 'log'} cards={j.cards} />}
      {hired && !s.careerAsked && s.watch.length > 0 && <CareerNudge company={hired.company} onLook={() => setAdding(true)} />}

      <WeekOne quest={weekQuest} targets={targets} before={s.week?.before ?? {}} primary={primary === 'quest'} role={common.role} />

      <section className="growth-sec">
        <div className="section-head">
          <h2>공고에 얼마나 맞춰졌나</h2>
          {s.watch.length < GROWTH_WATCH_MAX && !adding && (
            <button className={`btn btn--sm ${primary === 'watch' ? 'btn--primary' : 'btn--ghost'}`} onClick={() => setAdding(true)}>
              <Plus size={16} aria-hidden /> 키울 공고 담기
            </button>
          )}
        </div>
        <p className="muted small">서류가 공고 요건을 얼마나 채웠는지 점수예요. 경험 카드가 늘거나 과제를 끝내면 다시 재요.</p>
        {adding && <WatchPicker role={common.role} onClose={() => setAdding(false)} />}
        {targets.length === 0 && !adding && <p className="growth-empty">지금 지원하지 않아도 언젠가 가고 싶은 공고를 세 개까지 담을 수 있어요. 경력 2~3년 차 공고도 괜찮아요.</p>}
        {/* 공고마다 한 장. 위 칩에서 회사를 고르거나 옆으로 넘겨 본다 */}
        <SlideDeck
          label="공고마다 맞춘 점수"
          chips
          className="growth-fits growth-deck"
          slides={targets.map((t) => ({
            key: t.id,
            label: (
              <>
                {t.company}
                {t.fit && <span className="rq-chip-score"> {t.fit.score}</span>}
              </>
            ),
            body: <FitCard t={t} defaultOpen fixed />,
          }))}
        />
      </section>

      <CommonGaps common={common} hasWeek={!!weekQuest} primary={primary === 'take'} targets={targets} />
    </div>
  );
}

// ───────── 이번 주에 한 일 ─────────

type DraftRow = ImportedCardDraft & { key: string; on: boolean };

function WorkLogCard({ due, primary, cards }: { due: boolean; primary: boolean; cards: Experience[] }) {
  const j = useJourney();
  const [settings] = useSettings();
  const { busy, error, run, cancel } = useBusy();
  const [text, setText] = useState('');
  const [rows, setRows] = useState<DraftRow[] | null>(null);
  const [short, setShort] = useState(false);
  if (!due && !rows)
    return (
      <section className="growth-sec growth-done">
        <Check size={18} aria-hidden /> <span>이번 주에 한 일을 남겼어요. 다음 주에 또 여기서 남겨요.</span>
      </section>
    );

  const send = (t: string) => {
    const said = t.trim();
    if (said.length < 50) return setShort(true);
    setShort(false);
    setText(said);
    void run(async (signal) => {
      const r = await api.letterImport({ provider: settings.provider, text: said, cards: cards.map((c) => ({ title: c.title, detail: [c.situation, c.action, c.result].filter(Boolean).join(' / ').slice(0, 600) })) }, signal);
      setRows(r.cards.map((c) => ({ ...c, key: uid(), on: !c.sameAs })));
    });
  };

  const save = () => {
    const picked = (rows ?? []).filter((r) => r.on);
    const now = new Date().toISOString();
    const made: Experience[] = picked.map((r) => ({ id: uid(), title: r.title, org: r.org, period: r.period, situation: r.situation, action: r.action, result: r.result, skills: r.skills, origin: 'discovery', createdAt: now }));
    if (made.length) j.setProfile({ ...j.profile, experiences: [...j.profile.experiences, ...made], updatedAt: now });
    saveWorkLog(text, made.map((c) => c.id));
    setRows(null);
    toast(made.length ? `경험 카드 ${made.length}장이 생겼어요` : '이번 주 기록을 남겼어요', made.length ? '햄스터도 함께 자라요' : undefined);
  };

  return (
    <section className="growth-sec growth-log">
      <h2>이번 주에 한 일 1분 남기기</h2>
      {!rows ? (
        <>
          <p className="muted small">맡은 일, 내가 한 것, 달라진 것을 말이나 글로 남겨요. 적은 내용만 경험 카드 초안으로 바꿔요.</p>
          {busy ? (
            <InlineWaiting text="경험 카드 초안으로 바꾸고 있어요. 30초쯤 걸려요." onCancel={() => cancel()} />
          ) : (
            <SpokenAnswerBox className={primary ? 'growth-primary' : ''} placeholder="이번 주에는 어떤 일을 했나요? 결과가 있었다면 숫자도 함께요." onAnswer={(t) => send(t)} rows={4} />
          )}
          {short && <p className="muted small">조금 더 적어 주세요. 한 일과 결과를 두세 문장이면 돼요.</p>}
          {error && <div className="alert">{error}</div>}
          <AiPrivacyNote spoken />
        </>
      ) : rows.length === 0 ? (
        <>
          <p className="small">경험 카드로 바꿀 만한 일을 찾지 못했어요. 기록만 남겨 둘게요.</p>
          <button className="btn btn--primary btn--sm" onClick={save}>
            기록 남기기
          </button>
        </>
      ) : (
        <>
          <p className="muted small">저장할 카드만 골라 주세요.</p>
          <div className="growth-drafts">
            {rows.map((r) => (
              <label key={r.key} className={`growth-draft ${r.on ? 'on' : ''}`}>
                <input type="checkbox" checked={r.on} onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, on: e.target.checked } : x)))} />
                <span>
                  <strong>{r.title}</strong>
                  <span className="small">{[r.action, r.result].filter(Boolean).join(' ')}</span>
                  {r.sameAs && <span className="muted small">이미 있는 "{r.sameAs}" 카드와 같은 일이에요</span>}
                </span>
              </label>
            ))}
          </div>
          <button className="btn btn--primary btn--sm" onClick={save}>
            {rows.some((r) => r.on) ? `고른 ${rows.filter((r) => r.on).length}장 저장하기` : '기록만 남기기'}
          </button>
        </>
      )}
    </section>
  );
}

function CareerNudge({ company, onLook }: { company: string; onLook: () => void }) {
  return (
    <section className="growth-sec growth-nudge">
      <strong>{company}에 붙었어요. 키울 공고도 다음 단계로 바꿔 볼까요?</strong>
      <p className="muted small">일하면서 쌓은 경험으로 경력 공고에 얼마나 다가가는지 보여 드릴게요.</p>
      <div className="row">
        <button
          className="btn btn--ghost btn--sm"
          onClick={() => {
            markCareerAsked();
            onLook();
          }}
        >
          경력 공고 찾아보기
        </button>
        <button className="link-btn small" onClick={markCareerAsked}>
          지금은 그대로 둘게요
        </button>
      </div>
    </section>
  );
}

// ───────── 이번 주 하나 ─────────

function WeekOne({ quest, targets, before, primary, role }: { quest: Quest | null; targets: FitTarget[]; before: Record<string, number>; primary: boolean; role: string }) {
  if (!quest) return null;
  // 담을 때보다 점수가 가장 많이 오른 곳 하나
  const rises = targets.filter((t) => t.fit && before[t.id] !== undefined).map((t) => ({ t, from: before[t.id], to: t.fit!.score }));
  const best = rises.sort((a, b) => b.to - b.from - (a.to - a.from))[0];
  return (
    <section className="growth-sec growth-week">
      <span className="growth-tag">이번 주 하나</span>
      <h2>{quest.title}</h2>
      <p className="small">{quest.why}</p>
      {quest.status === 'done' ? (
        best && best.to > best.from ? (
          <p className="growth-rise">
            {best.t.company} 서류 점수 <b>{best.from}점</b>에서 <b>{best.to}점</b>으로 올랐어요
          </p>
        ) : (
          <p className="small muted">경험 카드가 생겼어요. {josa(quest.target, '이', '가')} 적힌 공고와 견주면 점수에 들어가요.</p>
        )
      ) : (
        <>
          <p className="muted small">{quest.doneWhen}</p>
          <div className={primary ? 'growth-primary' : ''}>
            <CompleteQuest goal={growthGoal(role)} q={quest} onDone={(patch) => finishWeekQuest(quest, patch)} />
          </div>
          <button className="link-btn small" onClick={() => dropWeekQuest(quest)}>
            이번 주는 쉬어 갈게요
          </button>
        </>
      )}
    </section>
  );
}

// ───────── 적합도 ─────────

function FitCard({ t, defaultOpen, fixed = false }: { t: FitTarget; defaultOpen: boolean; fixed?: boolean }) {
  const { busy, error, run, cancel } = useBusy();
  const [open, setOpen] = useState(defaultOpen);
  const trend = fitTrend(t.log);
  const next = t.fit ? nextDocFitRow(t.fit) : null;
  return (
    <article className="growth-fit">
      <header className="growth-fit-head">
        <span className="grow">
          <span className="growth-kind">{t.kind === 'watch' ? '키울 공고' : '지원 중'}</span>
          <strong>{t.company}</strong>
          <span className="muted small"> {t.role}</span>
        </span>
        {t.fit && <span className="growth-score">{t.fit.score}점</span>}
        {t.kind === 'watch' && (
          <button
            className="growth-x"
            aria-label={`${t.company} 키울 공고에서 빼기`}
            onClick={() => {
              if (confirm(`${t.company} 공고를 키울 공고에서 뺄까요? 점수 기록도 함께 지워져요.`)) removeWatch(t.id);
            }}
          >
            <X size={16} />
          </button>
        )}
      </header>
      {t.fit ? (
        <>
          <p className="small growth-trend">{fitTrendLine(trend)}</p>
          {open && t.log.length > 1 && <FitChart log={t.log} />}
          {open && next && <p className="muted small">다음에 채울 곳: {next.target}</p>}
          {!fixed && (t.log.length > 1 || next) && (
            <button className="link-btn small growth-fit-more" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? '접기' : '점수 흐름과 다음에 채울 곳 보기'}
            </button>
          )}
        </>
      ) : t.kind === 'goal' ? (
        <a className="link-btn small" href={`#/goal/${t.id}/compare`}>
          나와 비교하기를 하면 점수가 생겨요
        </a>
      ) : busy ? (
        <InlineWaiting text="공고 요건과 내 경험을 견주고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />
      ) : (
        <>
          <p className="muted small">공고 요건과 내 경험 카드를 견주면 점수가 생겨요.</p>
          <button className="btn btn--ghost btn--sm" onClick={() => void run((signal) => compareWatch(t.id, signal))}>
            내 경험과 견주기
          </button>
          {error && <div className="alert">{error}</div>}
        </>
      )}
    </article>
  );
}

const shortDay = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;

/** 날짜별 점수 선. 실제로 남긴 점수만 잇는다 */
function FitChart({ log }: { log: FitPoint[] }) {
  const pts = log.slice(-12);
  const W = 600;
  const H = 120;
  const pad = 12;
  const x = (i: number) => pad + (pts.length === 1 ? 0 : (i * (W - pad * 2)) / (pts.length - 1));
  const y = (v: number) => H - pad - (v / 100) * (H - pad * 2);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.score).toFixed(1)}`).join(' ');
  const first = pts[0];
  const last = pts[pts.length - 1];
  return (
    <figure className="growth-chart" aria-label={`${shortDay(first.day)} ${first.score}점에서 ${shortDay(last.day)} ${last.score}점`}>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden>
        <line x1={pad} x2={W - pad} y1={y(50)} y2={y(50)} className="growth-chart-mid" />
        <path d={d} className="growth-chart-line" pathLength={1} />
        {pts.map((p, i) => (
          <circle key={p.day} cx={x(i)} cy={y(p.score)} r={i === pts.length - 1 ? 8 : 6} className={i === pts.length - 1 ? 'growth-chart-dot now' : 'growth-chart-dot'} />
        ))}
      </svg>
      <figcaption className="growth-chart-axis muted small">
        <span>
          {shortDay(first.day)} {first.score}점
        </span>
        <span>
          {shortDay(last.day)} {last.score}점
        </span>
      </figcaption>
    </figure>
  );
}

function WatchPicker({ role, onClose }: { role: string; onClose: () => void }) {
  const [open, setOpen] = useState<AnyJob | null>(null);
  const take = (job: AnyJob) => {
    const r = addWatch(job);
    if (r === 'added') {
      toast('키울 공고로 담았어요', `${job.company} ${job.role}`);
      setOpen(null);
      onClose();
    } else if (r === 'goal') toast('이미 목표로 준비하고 있는 공고예요', '아래 지원 중 점수에서 볼 수 있어요');
    else if (r === 'dup') toast('이미 담은 공고예요');
    else toast('키울 공고는 세 개까지예요', '하나를 빼고 다시 담아 주세요');
  };
  return (
    <div className="growth-picker">
      <div className="section-head">
        <strong>언젠가 가고 싶은 공고를 골라요</strong>
        <button className="link-btn small" onClick={onClose}>
          닫기
        </button>
      </div>
      <JobBrowser onOpen={setOpen} initialQuery={role} initialTab="search" />
      {open && <JobSheet job={open} onClose={() => setOpen(null)} action={{ label: '키울 공고로 담기', run: take }} />}
    </div>
  );
}

// ───────── 자주 나오는 요건 중 내가 빈 것 ─────────

function CommonGaps({ common, hasWeek, primary, targets }: { common: ReturnType<typeof useCommonGaps>; hasWeek: boolean; primary: boolean; targets: FitTarget[] }) {
  if (common.loading && !common.gaps.length)
    return (
      <section className="growth-sec">
        <h2>여러 공고에 자주 나오는데 나에게 없는 것</h2>
        <p className="muted small">내 관심 공고를 읽고 있어요.</p>
      </section>
    );
  if (!common.gaps.length) return null;
  const take = (g: CommonTerm) => {
    const before = Object.fromEntries(targets.filter((t) => t.fit).map((t) => [t.id, t.fit!.score]));
    takeWeekQuest(g, common.role, before);
    toast('이번 주 과제로 담았어요', `${g.term} 하나만 채워 봐요`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return (
    <section className="growth-sec">
      <h2>여러 공고에 자주 나오는데 나에게 없는 것</h2>
      <p className="muted small">자격요건과 우대사항에 나온 말을 세고, 내 이력서와 경험 카드에 없는 것만 골랐어요.</p>
      <ol className="growth-gaps">
        {common.gaps.map((g, i) => (
          <li key={g.term} className="growth-gap">
            <div className="growth-gap-bar" aria-hidden>
              <span style={{ width: `${Math.round((g.count / g.total) * 100)}%` }} />
            </div>
            <strong>{g.term}</strong>
            <span className="small">{commonTermLine(g, common.role)}</span>
            {!hasWeek && (
              <button className={`btn btn--sm ${primary && i === 0 ? 'btn--primary' : 'btn--ghost'}`} onClick={() => take(g)}>
                이번 주 과제로 담기
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
