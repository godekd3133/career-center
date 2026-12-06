import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import { EXPERIENCE_GAP_LINE, experienceLoopPick, type ExperienceGap, type InterviewSession } from '@cc/core';
import { useJourney } from '../../lib/journey.ts';
import '../../experienceLoop.css';

type Answer = InterviewSession['answers'][number];
type SlotKey = 'situation' | ExperienceGap;

/** 경험 카드 그림의 네 칸. 비었던 칸(gap)만 강조한다. story는 칸이 아니라 칸 사이 흐름이 끊긴 것 */
const SLOTS: { key: Exclude<SlotKey, 'story'>; label: string }[] = [
  { key: 'situation', label: '상황' },
  { key: 'myPart', label: '한 일' },
  { key: 'result', label: '결과' },
  { key: 'reasoning', label: '판단 이유' },
];

/** 칸마다 채점표 0~3. 상황은 채점표에 없어 구조 판정으로 본다 */
function slotLevel(a: Answer | undefined, key: Exclude<SlotKey, 'story'>): number {
  const f = a?.feedback;
  if (!f) return 0;
  if (key === 'situation') return f.structure.hasSituation ? 3 : 1;
  const r = f.contentRubric;
  if (r) return r[key];
  if (key === 'myPart') return f.structure.hasAction ? 2 : 0;
  if (key === 'result') return f.structure.hasResult ? 2 : 0;
  return 1;
}

/** 경험 카드 미니 그림. filled면 비었던 칸이 채워진 모습 */
function CardSketch({ title, answer, gap, filled }: { title: string | null; answer: Answer | undefined; gap: ExperienceGap; filled: boolean }) {
  return (
    <div className={`xl-sketch${gap === 'story' && !filled ? ' xl-sketch--broken' : ''}`} aria-hidden>
      <span className="xl-sketch-title">{title ?? '새 경험'}</span>
      <ol className="xl-slots">
        {SLOTS.map((s, i) => {
          const isGap = s.key === gap;
          const level = filled && isGap ? 3 : title ? slotLevel(answer, s.key) : 0;
          return (
            <li key={s.key} className={`xl-slot${isGap ? (filled ? ' is-filled' : ' is-gap') : ''}`} style={{ ['--i' as string]: i }}>
              <span className="xl-slot-label">{s.label}</span>
              <span className="xl-meter">
                {[0, 1, 2].map((k) => (
                  <i key={k} className={k < level ? 'on' : ''} />
                ))}
              </span>
              {isGap && <span className="xl-slot-tag">{filled ? <Check size={12} strokeWidth={3} /> : '빈 칸'}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** 펼치면 그 질문과 내 답 앞부분, 내용 점수 */
function AnswerPeek({ n, answer, open }: { n: number; answer: Answer | undefined; open: boolean }) {
  if (!answer) return null;
  const said = answer.transcript.trim();
  const score = answer.feedback?.contentScore;
  return (
    <div className={`xl-peek${open ? ' is-open' : ''}`} id={`xl-peek-${answer.questionId}`}>
      <div className="xl-peek-inner">
        <p className="xl-peek-q">
          <span className="xl-peek-n">Q{n}</span>
          {answer.question.text}
        </p>
        <blockquote className="xl-peek-a">{said.length > 140 ? `${said.slice(0, 140)}…` : said}</blockquote>
        {typeof score === 'number' && (
          <div className="xl-score">
            <span className="small muted">내용 점수</span>
            <span className="xl-score-bar">
              <span style={{ width: open ? `${Math.max(4, Math.min(100, score))}%` : 0 }} />
            </span>
            <strong>{Math.round(score)}</strong>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 돌아보기에서 경험으로 돌아가는 입구. 약했던 답이 어느 경험 카드 이야기였는지 카드 그림으로 짚고,
 * 그 경험에서 빈 칸을 대화로 채우러 간다. 채운 카드는 다음 서류와 면접에 그대로 쓰인다.
 * 채우고 돌아오면 그 질문에 다시 답하자고 하고(맨 위 다시 답하기가 처음 답과 비교), 다시 답했거나 넘겼으면 숨긴다
 */
export function ExperienceLoop({ session, onUpdate, onRetry }: { session: InterviewSession; onUpdate: (s: InterviewSession) => void; onRetry?: () => void }) {
  const j = useJourney();
  const [open, setOpen] = useState(false);
  const pick = experienceLoopPick(session, j.cards);
  if (!pick || pick.retried || session.loopReview?.skippedAt) return null;
  const answer = session.answers.find((a) => a.questionId === pick.questionId);
  const filled = !!session.loopReview?.filledAt;
  const title = pick.card?.title ?? null;
  const skip = () => onUpdate({ ...session, loopReview: { ...session.loopReview, skippedAt: new Date().toISOString() } });

  return (
    <section className={`xl${filled ? ' xl--filled' : ''}`}>
      <div className="xl-top">
        <span className="xl-badge">{pick.n}번 답</span>
        <strong className="xl-line">{filled ? '빈 칸을 채웠어요' : title ? EXPERIENCE_GAP_LINE[pick.gap] : '이 답에 쓸 경험 카드가 없어요'}</strong>
      </div>
      <CardSketch title={title} answer={answer} gap={pick.gap} filled={filled} />
      {answer && (
        <button className="xl-toggle" aria-expanded={open} aria-controls={`xl-peek-${answer.questionId}`} onClick={() => setOpen((v) => !v)}>
          {open ? '접기' : `${pick.n}번 질문과 내 답`}
          <ChevronDown size={16} aria-hidden />
        </button>
      )}
      <AnswerPeek n={pick.n} answer={answer} open={open} />
      <div className="xl-actions">
        {filled ? (
          onRetry && (
            <button className="xl-go" onClick={onRetry}>
              <RotateCcw size={16} aria-hidden /> 다시 답하기
            </button>
          )
        ) : (
          <>
            <a className="xl-go" href={`#/me/discover/from/${session.id}`}>
              {pick.card ? '경험 더 꺼내기' : '경험 찾기'} <ChevronRight size={16} aria-hidden />
            </a>
            <button className="xl-skip" onClick={skip}>
              넘어가기
            </button>
          </>
        )}
      </div>
      <p className="xl-note small muted">{filled ? '처음 답과 나란히 비교해 드려요' : '채운 카드는 서류와 다음 면접에 같이 쓰여요'}</p>
    </section>
  );
}
