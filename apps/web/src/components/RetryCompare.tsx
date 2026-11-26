import { useEffect, useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { answerDiff, diffWorthShowing, retryScene, spokenSentences, type AnswerRecord, type RetryLine, type RetryStat } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { confetti } from '../lib/celebrate.ts';
import { Character, DEFAULT_AVATAR } from './Character.tsx';
import { CountUp } from './CountUp.tsx';
import '../answer-diff.css';
import '../retryCompare.css';

/**
 * 같은 질문에 다시 답한 장면. 첫 답과 다시 한 답을 나란히 두고, 잰 값의 변화를 숫자와 막대로 보여 준다.
 * 가장 좋아진 하나를 제일 크게, 내 답의 문장을 한 줄씩 짚는다.
 * 햄스터는 좋아졌으면 기뻐하고(꽃가루는 실제로 오른 항목이 있을 때만), 비슷하면 응원하고, 나빠졌으면 다독인다.
 * 결과 화면 맨 위 다시 답하기와, 다른 날 같은 질문에 답한 문항 카드(지난번 답과 견주기)에서 쓴다.
 */
export function RetryCompare({
  before,
  after,
  labels = ['첫 시도', '다시 답'],
  caption,
  celebrate = true,
}: {
  before: AnswerRecord;
  after: AnswerRecord;
  labels?: [string, string];
  caption?: string;
  /** 꽃가루를 뿌려도 되는 때인지 (방금 다시 답했을 때). 같은 비교에는 한 번만 뿌린다 */
  celebrate?: boolean;
}) {
  const scene = useMemo(() => retryScene(before, after), [before, after]);
  const diff = useMemo(() => (before.transcript && after.transcript ? answerDiff(before.transcript, after.transcript) : null), [before.transcript, after.transcript]);
  const j = useJourney();
  const { best, mood, stats } = scene;
  const rest = stats.filter((s) => s !== best);
  // 막대가 0에서 차오르게, 그려진 다음에 길이를 준다
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setGrown(true), 120);
    return () => window.clearTimeout(t);
  }, []);
  // 실제로 오른 항목이 있을 때만, 같은 비교에는 한 번만 꽃가루 (움직임 줄이기면 confetti가 알아서 건너뛴다)
  useEffect(() => {
    if (!celebrate || mood !== 'up' || !best) return;
    const key = `cc-retry-cheer:${hash(`${before.questionId}|${before.transcript}|${after.transcript}`)}`;
    if (seen(key)) return;
    // 기록은 실제로 뿌릴 때 남긴다 (개발 모드에서 효과가 두 번 돌아도 한 번은 뿌리게)
    const t = window.setTimeout(() => {
      remember(key);
      // 한 화면에 비교가 여럿이어도 꽃가루는 한 번만
      if (Date.now() - lastCheer < 4000) return;
      lastCheer = Date.now();
      confetti(60);
    }, 450);
    return () => window.clearTimeout(t);
  }, [celebrate, mood, best, before.questionId, before.transcript, after.transcript]);

  if (!stats.length && !(diff && diffWorthShowing(diff))) return null;
  const say = !stats.length ? '다시 답했어요. 무엇을 바꿨는지 볼까요?' : mood === 'up' ? '확실히 좋아졌어요!' : mood === 'down' ? '이번엔 조금 흔들렸어요. 괜찮아요, 한 번 더 하면 돌아와요' : best ? '좋아진 것도 있어요. 한 번 더 하면 더 나아질 거예요' : '거의 비슷해요. 바꾼 말을 보고 한 번 더 해 봐요';

  return (
    <section className={`rc rc--${mood}`} aria-label="다시 답한 결과">
      {caption && <p className="small muted rc-caption">{caption}</p>}
      <div className="rc-hero">
        <span className={`rc-hamster rc-hamster--${mood} rs-screen-only`}>
          <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={148} happy={mood === 'up'} equip={j.equip} />
        </span>
        <div className="rc-bubble">
          <p className="rc-say">{say}</p>
          {best && <BestStat stat={best} grown={grown} />}
        </div>
      </div>

      {rest.length > 0 && (
        <ul className="rc-stats">
          {rest.map((s) => (
            <StatRow key={s.key} stat={s} grown={grown} />
          ))}
        </ul>
      )}

      <div className="rc-pair">
        <AnswerColumn tag={labels[0]} kind="before" lines={scene.weakLines} fallback={before.transcript} />
        <span className="rc-pair-arrow" aria-hidden>
          <ArrowRight size={20} />
        </span>
        <AnswerColumn tag={labels[1]} kind="after" lines={scene.changedLines} fallback={after.transcript} />
      </div>

      {diff && diffWorthShowing(diff) && (
        <details className="answer-diff rc-diff">
          <summary>
            답 전체에서 바뀐 말 보기 <span className="muted small">새로 넣은 말 {diff.added}개, 뺀 말 {diff.removed}개</span>
          </summary>
          <p className="answer-diff-text">
            {diff.parts.map((p, i) => (p.kind === 'added' ? <ins key={i}>{p.text}</ins> : p.kind === 'removed' ? <del key={i}>{p.text}</del> : <span key={i}>{p.text}</span>))}
          </p>
        </details>
      )}
    </section>
  );
}

const valueText = (s: RetryStat, v: number) => (s.unit ? `${v}${s.unit}` : v ? '있어요' : '없어요');

function changeText(s: RetryStat) {
  if (s.better === null) return '그대로예요';
  if (!s.unit) return s.better ? '생겼어요' : '빠졌어요';
  const d = Math.abs(s.after - s.before);
  if (s.key === 'time') return s.better ? '시간 안에 끝냈어요' : '시간을 넘겼어요';
  if (s.unit === '점') return `${d}점 ${s.after > s.before ? '올랐어요' : '내려갔어요'}`;
  return `${d}번 ${s.after < s.before ? '줄었어요' : '늘었어요'}`;
}

/** 가장 좋아진 하나: 큰 숫자와 두 막대 */
function BestStat({ stat, grown }: { stat: RetryStat; grown: boolean }) {
  return (
    <div className="rc-best">
      <span className="rc-best-label">{stat.label}</span>
      <span className="rc-best-num">
        {stat.unit ? (
          <>
            <span className="rc-best-before">
              {stat.before}
              <small>{stat.unit}</small>
            </span>
            <ArrowRight className="rc-best-arrow" size={26} aria-hidden />
            <span className="rc-best-after">
              <CountUp value={stat.after} ms={900} />
              <small>{stat.unit}</small>
            </span>
          </>
        ) : (
          <span className="rc-best-after">{valueText(stat, stat.after)}</span>
        )}
      </span>
      {stat.unit && <Bars stat={stat} grown={grown} big />}
      <span className="rc-best-text">{stat.text}</span>
    </div>
  );
}

function StatRow({ stat, grown }: { stat: RetryStat; grown: boolean }) {
  const tone = stat.better === null ? 'same' : stat.better ? 'up' : 'down';
  return (
    <li className={`rc-stat rc-stat--${tone}`}>
      <div className="rc-stat-head">
        <span className="rc-stat-label">{stat.label}</span>
        <span className="rc-stat-vals">
          {valueText(stat, stat.before)} <ArrowRight size={13} aria-hidden /> <strong>{valueText(stat, stat.after)}</strong>
        </span>
        <span className="rc-stat-chip">{changeText(stat)}</span>
      </div>
      {stat.unit && <Bars stat={stat} grown={grown} />}
    </li>
  );
}

/** 앞 막대는 첫 답, 뒤 막대는 다시 답. 0이어도 아주 짧게 보이게 한다 */
function Bars({ stat, grown, big = false }: { stat: RetryStat; grown: boolean; big?: boolean }) {
  const w = (v: number) => (grown ? `${Math.max(3, Math.min(100, (v / stat.max) * 100))}%` : '0%');
  return (
    <span className={`rc-bars${big ? ' rc-bars--big' : ''}`} aria-hidden>
      <span className="rc-bar rc-bar--before">
        <i style={{ width: w(stat.before) }} />
      </span>
      <span className={`rc-bar rc-bar--after rc-bar--${stat.better === null ? 'same' : stat.better ? 'up' : 'down'}`}>
        <i style={{ width: w(stat.after) }} />
      </span>
    </span>
  );
}

/** 한쪽 답. 짚을 문장이 있으면 그 문장을 칠해 보여 주고, 없으면 답의 앞 두 문장을 그대로 */
function AnswerColumn({ tag, kind, lines, fallback }: { tag: string; kind: 'before' | 'after'; lines: RetryLine[]; fallback: string }) {
  const plain = lines.length ? [] : spokenSentences(fallback).slice(0, 2).map((s) => s.text);
  return (
    <div className={`rc-col rc-col--${kind}`}>
      <span className="rc-col-tag">{tag}</span>
      {lines.length > 0 && <span className="rc-col-hint">{kind === 'before' ? '아쉬웠던 말' : '바꾼 말'}</span>}
      <ul className="rc-lines">
        {lines.map((l, i) => (
          <li key={i}>
            <p className="rc-line">
              {l.parts.map((p, k) => (p.mark ? kind === 'before' ? <mark key={k}>{p.text}</mark> : <ins key={k}>{p.text}</ins> : <span key={k}>{p.text}</span>))}
            </p>
            {l.note && <span className="rc-line-note">{l.note}</span>}
          </li>
        ))}
        {plain.map((t, i) => (
          <li key={`p${i}`}>
            <p className="rc-line">{t}</p>
          </li>
        ))}
        {!lines.length && !plain.length && (
          <li>
            <p className="rc-line muted">받아 적은 말이 없어요</p>
          </li>
        )}
      </ul>
    </div>
  );
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

let lastCheer = 0;
const CHEERED = 'cc-retry-cheered';
function seen(key: string) {
  try {
    return (JSON.parse(localStorage.getItem(CHEERED) ?? '[]') as string[]).includes(key);
  } catch {
    return false;
  }
}
function remember(key: string) {
  try {
    const list = (JSON.parse(localStorage.getItem(CHEERED) ?? '[]') as string[]).filter((k) => k !== key);
    localStorage.setItem(CHEERED, JSON.stringify([...list, key].slice(-40)));
  } catch {
    /* 저장할 수 없으면 다음에 한 번 더 뿌려도 괜찮다 */
  }
}
