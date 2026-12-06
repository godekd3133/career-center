import { useEffect, useMemo, useRef } from 'react';
import { Check } from 'lucide-react';
import { mainAnswered, type InterviewSession } from '@cc/core';
import { Coach } from './Character.tsx';
import { CountUp } from './CountUp.tsx';
import { confetti } from '../lib/celebrate.ts';
import { finaleStats } from '../lib/finaleStats.ts';
import { InterviewPeerLineView, useInterviewPeerLine } from './InterviewPeerLine.tsx';
import '../interviewFinale.css';

export type FinaleStep = 'evals' | 'summary' | 'done';

/**
 * 면접을 마친 순간의 연출. 끝까지 마쳤으면 햄스터 면접관이 박수를 치며 "수고 많았어요!"를 건네고,
 * 깐깐한 면접관은 박수 없이 서류를 덮고, 중간에 그만뒀으면 답한 만큼만 차분하게 짚는다.
 * 이번 면접에서 한 것(답한 질문, 버텨 낸 꼬리질문, 걸린 시간)을 세어 보여 준 뒤 보고서로 넘어간다.
 * 마지막 답 평가를 기다리는 시간과 전체 정리를 기다리는 시간을 이 화면이 채운다.
 * - evals: 마지막 답 평가를 기다리는 중
 * - summary: 답을 모아 고칠 점을 정리하는 중 (운전 중, 전날 연습처럼 정리를 기다리는 면접만)
 * - done: 다 됐다. 잠깐 보여 주고 보고서로 간다 (누르면 바로)
 */
export function InterviewFinale({ session, step, onSkip, onOpen }: { session: InterviewSession; step: FinaleStep; onSkip: () => void; onOpen: () => void }) {
  const single = !!session.single;
  const stats = useMemo(() => finaleStats(session), [session]);
  const cheered = useRef(false);
  // 마지막 답 평가까지 모인 뒤 다른 지원자와 견준다
  const peer = useInterviewPeerLine(session, step !== 'evals');
  const told = mainAnswered(session);
  const early = !single && told.answered < told.total;
  const strict = session.target.interviewerStyle === 'poker' || session.target.interviewerStyle === 'pressure';
  // 박수와 꽃가루는 다정한 면접관 앞에서 끝까지 마쳤을 때만
  const tone: 'cheer' | 'strict' | 'early' = early ? 'early' : strict ? 'strict' : 'cheer';

  useEffect(() => {
    if (cheered.current || single || tone !== 'cheer') return;
    cheered.current = true;
    const t = window.setTimeout(() => confetti(36), 650);
    return () => window.clearTimeout(t);
  }, [single, tone]);

  const steps: { key: string; label: string; state: 'done' | 'now' | 'next' }[] = [
    { key: 'evals', label: '마지막 답 평가 받기', state: step === 'evals' ? 'now' : 'done' },
    ...(step === 'summary' || session.rehearsal || session.driving ? [{ key: 'summary', label: '답을 모아 고칠 점 정리하기', state: step === 'summary' ? ('now' as const) : step === 'done' ? ('done' as const) : ('next' as const) }] : []),
    { key: 'report', label: '보고서 만들기', state: step === 'done' ? 'done' : 'next' },
  ];

  return (
    <div className={`finale finale--${tone}`} role="status" aria-live="polite">
      <span className="finale-glow" aria-hidden />
      <div className="finale-coach">
        <span className="finale-ring" aria-hidden />
        <Coach pose={tone === 'cheer' || single ? 'cheer' : 'note'} size={196} />
      </div>
      <h2 className="finale-title">{single ? '답했어요' : tone === 'early' ? '여기까지 들었어요' : tone === 'strict' ? '수고하셨습니다' : '수고 많았어요!'}</h2>
      <p className="finale-sub">
        {single
          ? '답을 살펴보고 바로 결과를 보여 드릴게요.'
          : tone === 'early'
            ? `질문 ${told.total}개 중 ${told.answered}개에 답했어요. 답한 만큼 정리해 드릴게요.`
            : tone === 'strict'
              ? `면접관이 ${session.target.company} 면접 서류를 덮었어요. 평가를 적고 있어요.`
              : `${session.target.company} 면접을 끝까지 마쳤어요.`}
      </p>

      {!single && (
        <ul className="finale-stats">
          <li style={{ animationDelay: '0.55s' }}>
            <strong>
              <CountUp value={stats.answered} ms={800} />
              <small>개</small>
            </strong>
            <span>답한 질문</span>
          </li>
          {stats.follows > 0 && (
            <li style={{ animationDelay: '0.7s' }}>
              <strong>
                <CountUp value={stats.follows} ms={800} />
                <small>개</small>
              </strong>
              <span>버텨 낸 꼬리질문</span>
            </li>
          )}
          <li style={{ animationDelay: stats.follows > 0 ? '0.85s' : '0.7s' }}>
            <strong>
              <CountUp value={stats.minutes} ms={800} />
              <small>분</small>
            </strong>
            <span>면접 시간</span>
          </li>
        </ul>
      )}
      {stats.best && <p className="finale-best">{stats.best}번 질문 답이 이번 면접에서 가장 좋았어요</p>}
      {peer && <InterviewPeerLineView line={peer} className="finale-peer" />}

      <ol className="finale-steps">
        {steps.map((s) => (
          <li key={s.key} className={`finale-step is-${s.state}`}>
            <span className="finale-step-mark" aria-hidden>
              {s.state === 'done' ? <Check size={14} strokeWidth={3} /> : s.state === 'now' ? <i /> : null}
            </span>
            {s.label}
          </li>
        ))}
      </ol>

      {step === 'done' ? (
        <button className="btn btn--primary btn--lg finale-go" onClick={onOpen}>
          보고서 보기
        </button>
      ) : (
        <button className="btn btn--ghost btn--sm finale-skip" onClick={onSkip}>
          기다리지 않고 보고서 보기
        </button>
      )}
    </div>
  );
}
