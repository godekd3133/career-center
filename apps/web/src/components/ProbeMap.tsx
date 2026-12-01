import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, Mic, PenLine, RotateCcw, Sparkles } from 'lucide-react';
import {
  cardProbeText,
  GENERIC_INSIGHT,
  letterSentences,
  mergeProbes,
  PROBE_KIND_TEXT,
  probeLetters,
  probeMaterial,
  probeRequirements,
  probeSessionQuestions,
  probeSources,
  recallFromMaterial,
  probesFixed,
  ruleProbes,
  sourceLabel,
  sourceMismatches,
  withBaseline,
  type Experience,
  type Goal,
  type Probe,
  type ProbeLetter,
  type ProbeLetterState,
  type ProbeSource,
  type ProviderId,
} from '@cc/core';
import { api } from '../lib/api.ts';
import { saveSession, uid, useProfile, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { targetOf } from '../lib/goalPrep.ts';
import { go } from '../lib/router.ts';
import { useBusy } from '../lib/useBusy.ts';
import { InlineWaiting } from './Waiting.tsx';
import { Coach } from './Character.tsx';
import { RecallChip } from './RecallChip.tsx';
import { StatTiles } from './StatTiles.tsx';
import '../probeMap.css';

/** 경험 카드를 AI에 넘길 글로. 카드에 적힌 것만 넘긴다 */
const cardLine = (c: Experience) => ({ title: c.title, detail: [c.org && `${c.org}${c.period ? `, ${c.period}` : ''}`, cardProbeText(c)].filter(Boolean).join(' / ').slice(0, 2000) });

/**
 * 면접관이 찌를 곳 지도 (#/goal/<id>/probe/<자소서 key>).
 * 서류를 고치는 단계의 도구: 이 회사에 쓴 자소서를 문장마다 보여 주고, 면접관이 파고들 문장에 밑줄과 짧은 이유를 단다.
 * - 밑줄을 누르면 면접관이 물을 질문, 그 빈곳을 채울 내 경험 카드나 표준 이력서 한 줄, 이 질문으로 연습하기
 * - 규칙으로 잡는 곳은 AI 없이 바로 보이고, AI는 어긋남과 꼬리질문을 더한다
 * - 처음 센 찌를 곳 수를 남겨 두고, 글을 고친 뒤 몇 곳 줄었는지 보여 준다
 * - 고친 문장은 써 주지 않는다
 */
export function ProbeMapPage({ goalId, letterKey }: { goalId: string; letterKey?: string }) {
  const j = useJourney();
  const goal = j.goals.find((g) => g.id === goalId);
  if (!goal)
    return (
      <div className="page narrow">
        <p>목표를 찾을 수 없어요.</p>
        <a href="#/goals">목표 목록으로</a>
      </div>
    );
  const letters = probeLetters(goal);
  // 고친 글을 양식 답으로 넣었으면 같은 글이 양식 답 쪽으로 묶여 있다. 글이 같은 쪽을 연다
  const tailored = letterKey?.startsWith('tailor-') ? goal.tailored?.find((t) => `tailor-${t.id}` === letterKey)?.text.trim() : undefined;
  const letter = letters.find((l) => l.key === letterKey) ?? (tailored ? letters.find((l) => l.text === tailored) : undefined) ?? letters[0];
  return (
    <div className="page narrow probe">
      <a href={`#/goal/${goal.id}`} className="back small">
        <ArrowLeft size={16} /> {goal.company}
      </a>
      <div className="probe-head">
        <Coach pose="note" size={84} />
        <div>
          <h1>면접관이 찌를 곳</h1>
          <p className="muted">내기 전에 한 번 읽어 봐요. 면접관이 파고들 문장에 밑줄을 쳤어요. 밑줄을 누르면 나올 질문과 채울 재료를 볼 수 있어요.</p>
        </div>
      </div>
      {!letter ? (
        <>
          <div className="card probe-empty">
            <p>{goal.company}에 낼 자소서를 쓰면 문장마다 면접관이 파고들 곳을 짚어 드려요.</p>
            <div className="row">
              <a className="btn btn--primary" href={`#/goal/${goal.id}/form`}>
                <PenLine size={16} /> 자소서 쓰기
              </a>
              <a className="btn btn--ghost" href={`#/goal/${goal.id}/tailor`}>
                쓴 글 고치기
              </a>
            </div>
          </div>
          <SourceMismatches goal={goal} />
        </>
      ) : (
        <>
          {letters.length > 1 && (
            <div className="probe-letters" role="tablist" aria-label="자소서">
              {letters.map((l) => (
                <a key={l.key} role="tab" aria-selected={l.key === letter.key} className={`chip ${l.key === letter.key ? 'selected' : ''}`} href={`#/goal/${goal.id}/probe/${l.key}`}>
                  {l.question ? l.question.slice(0, 18) : '문항 없는 글'}
                </a>
              ))}
            </div>
          )}
          <LetterMap key={letter.key} goal={goal} letter={letter} others={letters.filter((l) => l.key !== letter.key)} />
        </>
      )}
    </div>
  );
}

function LetterMap({ goal, letter, others }: { goal: Goal; letter: ProbeLetter; others: ProbeLetter[] }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  const [open, setOpen] = useState<number | null>(null);
  const state: ProbeLetterState | undefined = goal.probeMap?.letters[letter.key];

  // 채울 재료는 경험 카드와 표준 이력서에서, 숫자 어긋남은 같은 회사에 쓴 다른 자소서까지 견준다
  const sources: ProbeSource[] = useMemo(() => probeSources(j.cards, j.profile.resumeText), [j.cards, j.profile.resumeText]);
  const othersKey = others.map((o) => `${o.question}\n${o.text}`).join('\n\n');
  const compared: ProbeSource[] = useMemo(() => [...sources, ...others.map((o) => ({ kind: 'letter' as const, title: o.question, text: o.text }))], [sources, othersKey]);
  const requirements = useMemo(() => probeRequirements(goal), [goal.roadmap, goal.posting]);
  const rule = useMemo(() => ruleProbes(letter.text, { requirements, sources: compared }), [letter.text, requirements, compared]);
  const probes = useMemo(() => mergeProbes(letter.text, rule, state?.ai ?? []), [letter.text, rule, state?.ai]);
  const sentences = useMemo(() => letterSentences(letter.text), [letter.text]);

  const save = (next: ProbeLetterState) => {
    j.setGoals((list) =>
      list.map((g) => (g.id === goal.id ? { ...g, probeMap: { letters: { ...(g.probeMap?.letters ?? {}), [letter.key]: next } } } : g)),
    );
  };
  // 처음 본 수를 남겨 둔다. 고친 뒤 다시 열면 이 수와 견준다
  useEffect(() => {
    if (!state?.baseline) save(withBaseline(state, probes.length, !!state?.aiAt));
  }, [letter.key]);

  const check = () =>
    run(async (signal) => {
      const r = await api.probeMap(
        {
          provider: settings.provider,
          company: goal.company,
          role: goal.role,
          postingText: goal.postingText,
          requirements,
          question: letter.question,
          text: letter.text,
          otherLetters: others.map((o) => o.text),
          cards: j.cards.map(cardLine),
          resume: j.profile.resumeText,
          rules: rule.map((p) => ({ quote: p.quote, kind: p.kind })),
        },
        signal,
      );
      if (signal.aborted) return;
      const merged = mergeProbes(letter.text, rule, r.probes);
      save(withBaseline({ ...(state ?? { ai: [] }), ai: r.probes, aiAt: new Date().toISOString() }, merged.length, true));
    });

  const practice = (list: Probe[]) => practiceProbes(goal, list, settings.provider);

  const fixed = probesFixed(state, probes.length);
  const bySentence = (i: number) => probes.filter((p) => p.quote === sentences[i].text);
  const counts = Object.entries(
    probes.reduce<Record<string, number>>((m, p) => ({ ...m, [PROBE_KIND_TEXT[p.kind]]: (m[PROBE_KIND_TEXT[p.kind]] ?? 0) + 1 }), {}),
  );
  const noAi = settings.provider === 'demo';

  return (
    <>
      {letter.question && <strong className="probe-q">{letter.question}</strong>}

      <div className="probe-score card">
        <div className="probe-score-num">
          <strong>{probes.length}</strong>
          <span className="small muted">곳</span>
        </div>
        <div className="probe-score-text">
          {probes.length === 0 ? (
            <p>지금 글에서는 면접관이 파고들 곳이 보이지 않아요.</p>
          ) : (
            <p>
              면접관이 파고들 곳이 {probes.length}곳 있어요.
            </p>
          )}
          {fixed > 0 && state?.baseline && (
            <p className="probe-fixed small">
              처음 {state.baseline.count}곳에서 {fixed}곳을 메웠어요
              <span className="probe-bar" aria-hidden>
                <span style={{ width: `${Math.round((fixed / state.baseline.count) * 100)}%` }} />
              </span>
            </p>
          )}
        </div>
        {/* 어떤 곳을 찌르는지 갈래별 개수. 칸 수에 맞춰 줄을 나눈다 */}
        {counts.length > 1 && <StatTiles className="probe-kinds" size="sm" items={counts.map(([k, n]) => ({ value: n, label: k }))} />}
      </div>

      <ol className="probe-text" aria-label="자소서 문장">
        {sentences.map((s, i) => {
          const here = bySentence(i);
          const gap = i > 0 && /\n/.test(letter.text.slice(sentences[i - 1].end, s.start));
          if (!here.length)
            return (
              <li key={s.start} className={`probe-s ${gap ? 'probe-s--para' : ''}`}>
                {s.text}
              </li>
            );
          const on = open === i;
          return (
            <li key={s.start} className={`probe-s probe-s--hit ${gap ? 'probe-s--para' : ''} ${on ? 'on' : ''}`}>
              <button className="probe-s-btn" aria-expanded={on} onClick={() => setOpen(on ? null : i)}>
                <Marked text={s.text} marks={here.map((p) => p.mark).filter(Boolean)} />
                <span className="probe-tags">
                  {here.map((p) => (
                    <span key={p.kind} className={`probe-tag probe-tag--${p.kind}`}>
                      {PROBE_KIND_TEXT[p.kind]}
                    </span>
                  ))}
                </span>
              </button>
              {on && (
                <div className="probe-detail">
                  {here.map((p) => (
                    <ProbeCard key={p.kind} probe={p} material={p.kind === 'mismatch' ? null : probeMaterial(p, sources, letter.text)} onPractice={() => practice([p])} />
                  ))}
                  <a className="btn btn--ghost btn--sm" href={letter.editHref}>
                    <PenLine size={14} /> 이 문장 고치러 가기
                  </a>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {error && <div className="alert">{error}</div>}
      {busy ? (
        <InlineWaiting text="자소서를 이력서와 경험 카드와 맞대어 읽고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />
      ) : noAi ? (
        <p className="small muted">
          AI를 쓰면 다른 서류와 어긋나는 곳과 면접관 꼬리질문까지 찾아요. <a href="#/me/plan">AI 연결하기</a>
        </p>
      ) : (
        <button className="btn btn--ghost btn--sm probe-ai" onClick={check}>
          {state?.aiAt ? <RotateCcw size={15} /> : <Sparkles size={15} />} {state?.aiAt ? '고친 글로 다시 읽기' : '어긋나는 곳과 꼬리질문까지 찾기'}
        </button>
      )}

      <div className="probe-foot">
        {probes.length > 0 ? (
          <button className="btn btn--primary" onClick={() => practice(probes)}>
            <Mic size={16} /> 찌를 곳 질문으로 연습하기
          </button>
        ) : (
          <a className="btn btn--primary" href={`#/goal/${goal.id}/practice/doc`}>
            <Mic size={16} /> 이 서류로 면접 연습하기
          </a>
        )}
        <a className="btn btn--ghost" href={letter.editHref}>
          <PenLine size={16} /> 글 고치러 가기
        </a>
      </div>
    </>
  );
}

/** 찌를 곳 질문으로 모의면접을 연다 */
function practiceProbes(goal: Goal, list: Probe[], provider: ProviderId) {
  const questions = probeSessionQuestions(list);
  if (!questions.length) return;
  const id = uid();
  saveSession({ id, createdAt: new Date().toISOString(), provider, target: targetOf(goal, { questionCount: questions.length }), insight: goal.research ?? GENERIC_INSIGHT, questions, answers: [], status: 'in-progress', goalId: goal.id, kind: 'goal' });
  go(`interview/${id}`);
}

/**
 * 자소서가 없을 때: 경험 카드와 표준 이력서끼리 숫자가 다른 곳 (core sourceMismatches).
 * 면접관은 이력서와 내 경험 이야기를 함께 들으니, 자소서를 쓰기 전에도 맞춰 둘 곳이다. 없으면 아무것도 보이지 않는다
 */
function SourceMismatches({ goal }: { goal: Goal }) {
  const [settings] = useSettings();
  const j = useJourney();
  const found = useMemo(() => sourceMismatches(probeSources(j.cards, j.profile.resumeText)), [j.cards, j.profile.resumeText]);
  if (!found.length) return null;
  return (
    <section className="probe-cross">
      <strong className="probe-q">경험 카드와 이력서에서 숫자가 다른 곳 {found.length}곳</strong>
      <p className="small muted">면접관이 둘을 함께 보면 어느 쪽이 맞는지 물어요. 맞는 숫자로 한쪽을 고쳐 두세요.</p>
      {found.map((p) => (
        <div key={`${p.source.title}|${p.quote}`} className="card probe-cross-item">
          <span className="small muted">{sourceLabel(p.source)}</span>
          <p>
            <Marked text={p.quote} marks={[p.mark]} />
          </p>
          <ProbeCard probe={p} material={null} onPractice={() => practiceProbes(goal, [p], settings.provider)} />
          <a className="btn btn--ghost btn--sm" href="#/me/cards">
            <PenLine size={14} /> 경험 카드 고치기
          </a>
        </div>
      ))}
    </section>
  );
}

/** 문장 안 밑줄 칠 말. 밑줄 칠 말이 없으면 문장 전체에 친다 */
function Marked({ text, marks }: { text: string; marks: string[] }) {
  const ranges = marks
    .map((m) => ({ start: text.indexOf(m), len: m.length }))
    .filter((r) => r.start >= 0)
    .sort((a, b) => a.start - b.start);
  if (!ranges.length) return <span className="probe-u">{text}</span>;
  const out: ReactNode[] = [];
  let at = 0;
  for (const r of ranges) {
    if (r.start < at) continue;
    if (r.start > at) out.push(text.slice(at, r.start));
    out.push(
      <span key={r.start} className="probe-u">
        {text.slice(r.start, r.start + r.len)}
      </span>,
    );
    at = r.start + r.len;
  }
  out.push(text.slice(at));
  return <span className="probe-u-line">{out}</span>;
}

function ProbeCard({ probe, material, onPractice }: { probe: Probe; material: ReturnType<typeof probeMaterial>; onPractice: () => void }) {
  const [{ experiences: cards }] = useProfile();
  return (
    <div className={`probe-card probe-card--${probe.kind}`}>
      <p className="probe-reason small">{probe.reason}</p>
      <p className="probe-ask small muted">면접관이 이렇게 물을 거예요</p>
      <ul className="probe-qs">
        {probe.questions.map((q) => (
          <li key={q}>{q}</li>
        ))}
      </ul>
      {material && <p className="probe-material small">채울 재료가 내 기록에 있어요.</p>}
      {material && <RecallChip screen="probe" recall={recallFromMaterial(material, cards)} />}
      <button className="btn btn--sm" onClick={onPractice}>
        <Mic size={14} /> 이 질문으로 연습하기
      </button>
    </div>
  );
}
