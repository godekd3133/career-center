import { ArrowLeft, Mic, TrendingDown, TrendingUp } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { endingsLine, fmtNum, HABIT_READY, habitHeadline, latencyLine, linkingLine, markHabits, openerLabel, openerTip, trendLabel, unheardLine, weaknessQuestion, type HabitEndings, type HabitLatency, type HabitLinking, type HabitOpener, type HabitStumbles, type HabitTrend, type HabitWord } from '@cc/core';
import { useHabitBook } from '../lib/habits.ts';
import { Character, Coach, DEFAULT_AVATAR } from '../components/Character.tsx';
import { useStartPractice } from './Practice.tsx';
import { SlideDeck, type Slide } from '../components/unfold/SlideDeck.tsx';
import '../habits.css';

/** 화면에 들어오면 in을 붙인다. 막대가 그때 0에서 제 길이로 자란다 (움직임 줄이기면 CSS가 처음부터 제 길이로 둔다) */
function useInView<T extends Element>() {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return setInView(true);
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setInView(true);
        io.disconnect();
      }
    }, { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return { ref, inView };
}

function Trend({ t, what }: { t?: HabitTrend; what?: string }) {
  const label = trendLabel(t);
  if (!label) return null;
  const Icon = t === 'down' ? TrendingDown : TrendingUp;
  return (
    <span className={`habit-trend ${t}`}>
      <Icon size={14} aria-hidden /> {what ? `${what} ${label}` : label}
    </span>
  );
}

/** 원문에서 고른 말버릇이나 흐린 말끝을 칠한 인용 */
function Quote({ text, words, hedges }: { text: string; words?: string[]; hedges?: boolean }) {
  return (
    <blockquote className="habit-quote">
      {markHabits(text, { words, hedges }).map((s, i) => (s.kind ? <mark key={i} className={s.kind === 'hedge' ? 'hedge' : undefined}>{s.text}</mark> : <span key={i}>{s.text}</span>))}
    </blockquote>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card habit-card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Words({ words }: { words: HabitWord[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const { ref, inView } = useInView<HTMLUListElement>();
  const top = words[0].count;
  return (
    <Section title="자주 쓰는 말">
      <ul ref={ref} className={`habit-words ${inView ? 'in' : ''}`}>
        {words.map((w, i) => (
          <li key={w.word}>
            <button
              className="habit-word"
              aria-expanded={open === w.word}
              aria-controls={`habit-ex-${i}`}
              aria-label={`'${w.word}' ${w.count}번, 답변 ${w.of}개 중 ${w.answers}개에서${trendLabel(w.trend) ? `, ${trendLabel(w.trend)}` : ''}. 내 답에서 든 문장 보기`}
              onClick={() => setOpen(open === w.word ? null : w.word)}
            >
              <span className="habit-word-name">{w.word}</span>
              <span className="habit-bar" aria-hidden>
                <span className="habit-fill" style={{ width: `${(w.count / top) * 100}%`, ['--i' as string]: i }} />
              </span>
              <span className="habit-num">{w.count}번</span>
              <span className="habit-sub small muted">
                답변 {w.of}개 중 {w.answers}개에서 <Trend t={w.trend} />
              </span>
            </button>
            <div id={`habit-ex-${i}`}>{open === w.word && <Quote text={w.example} words={[w.word]} />}</div>
          </li>
        ))}
      </ul>
      <p className="small muted">말을 누르면 내 답에서 그 말이 든 문장을 보여 드려요.</p>
    </Section>
  );
}

function Opener({ o }: { o: HabitOpener }) {
  return (
    <Section title="답을 시작하는 말">
      <p className="habit-big">
        {openerLabel(o)} <strong>{o.answers}개</strong> / {o.of}개
      </p>
      <div className="habit-dots" role="img" aria-label={`${openerLabel(o)} ${o.answers}개, 전체 ${o.of}개`}>
        {o.dots.map((on, i) => (
          <span key={i} className={on ? 'on' : ''} />
        ))}
      </div>
      <p className="small">{openerTip(o)}</p>
    </Section>
  );
}

function Stumbles({ s }: { s: HabitStumbles }) {
  return (
    <Section title="말이 막힌 곳">
      <p className="habit-big">
        답변 {s.of}개에서 <strong>{s.count}번</strong> 다시 말했어요
      </p>
      {s.top[0] && <p className="small">'{s.top[0].word}' 앞에서 가장 자주 막혀요 ({s.top[0].count}번).</p>}
      <Quote text={s.example} />
      <p className="small muted">
        막히면 되풀이하지 말고 한 박자 쉬어 보세요. <Trend t={s.trend} what="막힌 곳이" />
      </p>
    </Section>
  );
}

function Endings({ e }: { e: HabitEndings }) {
  return (
    <Section title="글로 쓸 때와 말할 때">
      <div className="habit-pair">
        <div className="habit-side">
          <span className="eyebrow">자소서에 쓴 말</span>
          <blockquote className="habit-quote">{e.writtenExample.text}</blockquote>
          <span className="small muted">{e.writtenExample.label}</span>
        </div>
        <div className="habit-side">
          <span className="eyebrow">답할 때 한 말</span>
          <Quote text={e.spokenExample} hedges />
        </div>
      </div>
      <p>{endingsLine(e)}</p>
    </Section>
  );
}

function Latency({ l }: { l: HabitLatency }) {
  const { ref, inView } = useInView<HTMLUListElement>();
  const max = l.byCategory[l.byCategory.length - 1].avgSec;
  return (
    <Section title="질문마다 시작하기까지">
      <ul ref={ref} className={`habit-latency ${inView ? 'in' : ''}`}>
        {l.byCategory.map((c, i) => (
          <li key={c.category} className={c.category === l.slowest ? 'slow' : undefined}>
            <span className="habit-word-name">{c.label} 질문</span>
            <span className="habit-bar" aria-hidden>
              <span className="habit-fill" style={{ width: `${(c.avgSec / max) * 100}%`, ['--i' as string]: i }} />
            </span>
            <span className="habit-num">{fmtNum(c.avgSec)}초</span>
          </li>
        ))}
      </ul>
      <p>{latencyLine(l)}</p>
    </Section>
  );
}

function Linking({ l }: { l: HabitLinking }) {
  return (
    <Section title="문장을 이어 붙이는 말">
      {l.top.length > 0 && <p className="habit-big">{linkingLine(l)}</p>}
      {l.longPerAnswer !== null && l.longPerAnswer > 0 && <p className="small">끝맺지 않고 길게 이어 간 문장이 답마다 {fmtNum(l.longPerAnswer)}개예요.</p>}
      <p className="small muted">
        한 문장에 한 가지만 말하고 끝맺어 보세요. <Trend t={l.trend} what="이어 붙이는 말이" />
      </p>
    </Section>
  );
}

function Empty({ spoken, days }: { spoken: number; days: number }) {
  const filled = Math.min(spoken, HABIT_READY.spoken);
  return (
    <div className="empty card habit-empty">
      <Coach pose="think" size={100} />
      <p>{spoken >= HABIT_READY.spoken && days < HABIT_READY.days ? '다른 날 한 번 더 말로 답하면 내 말버릇이 보여요.' : '말로 답한 답변이 5개 쌓이면 내 말버릇이 보여요.'}</p>
      <div className="habit-dots" role="img" aria-label={`말로 답한 답변 ${filled}개`}>
        {Array.from({ length: HABIT_READY.spoken }, (_, i) => (
          <span key={i} className={i < filled ? 'on' : ''} />
        ))}
      </div>
      <a className="btn btn--primary" href="#/practice">
        3분 면접 하러 가기
      </a>
    </div>
  );
}

/** 내 말버릇 (#/me/habits): 몇 주 동안 말로 한 답을 모아 반복하는 말과 말하는 습관을 보여 준다 */
export function HabitsPage() {
  const { book, journey: j } = useHabitBook();
  const start = useStartPractice();
  const headline = habitHeadline(book);
  const focus = book.focus ?? { key: 'speech:filler', label: '"음", "어" 같은 말버릇' };
  return (
    <div className="page narrow habits">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <h1>내 말버릇</h1>
      {unheardLine(book) && <p className="small muted habit-unheard">{unheardLine(book)}</p>}
      {!book.ready ? (
        <Empty spoken={book.counts.spoken} days={book.counts.days} />
      ) : (
        <>
          <section className="habit-head">
            <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={124} equip={j.equip} />
            <p className="habit-bubble">{headline ?? '말하는 습관을 모아 봤어요. 눈에 띄는 버릇은 아직 없어요.'}</p>
          </section>
          <p className="small muted habit-range">
            최근 {book.range.weeks}주, 말로 답한 답변 {book.counts.spoken}개
          </p>
          {book.counts.verbatim === 0 && <p className="small muted">'음', '어' 같은 말은 꼼꼼한 받아쓰기를 켜면 셀 수 있어요.</p>}
          {/* 습관마다 한 장. 책처럼 옆으로 넘겨 본다 */}
          <SlideDeck
            label="내 말버릇"
            chips
            className="habit-deck"
            slides={([
              book.words.length > 0 && { key: 'words', label: '자주 쓰는 말', body: <Words words={book.words} /> },
              book.opener && { key: 'opener', label: '시작하는 말', body: <Opener o={book.opener} /> },
              book.stumbles && { key: 'stumbles', label: '막힌 곳', body: <Stumbles s={book.stumbles} /> },
              book.endings && { key: 'endings', label: '글과 말', body: <Endings e={book.endings} /> },
              book.latency && { key: 'latency', label: '시작까지', body: <Latency l={book.latency} /> },
              book.linking && { key: 'linking', label: '잇는 말', body: <Linking l={book.linking} /> },
            ] as (Slide | false | null | undefined)[]).filter((x): x is Slide => !!x)}
          />
          <button className="btn btn--primary habit-go" onClick={() => start([{ ...weaknessQuestion(focus, j.sessions), basis: `내 말버릇에서 고른 질문이에요: ${focus.label}` }], '말버릇 3분 면접', 'weakness')}>
            <Mic size={16} /> 이 습관 고치러 3분 면접 보기
          </button>
        </>
      )}
    </div>
  );
}
