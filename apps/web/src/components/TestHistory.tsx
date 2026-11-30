import { useState } from 'react';
import { withJosa, type PersonalityResult } from '@cc/core';
import { useTests, type TestRecord } from '../lib/store.ts';

const SHOW = 8;
const day = (iso: string) => new Date(iso).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });

/** 점수 옆에 붙이는 한 줄: 인성검사는 가장 높게 나온 성향, 적성검사는 맞힌 문항 수 */
function note(t: TestRecord): string {
  const d = t.detail as Partial<PersonalityResult> & { correct?: number; total?: number };
  if (t.kind === 'personality') {
    const top = [...(d?.scores ?? [])].sort((a, b) => b.score - a.score)[0];
    return top ? `${withJosa(top.label, '이', '가')} 가장 높았어요` : '';
  }
  return typeof d?.correct === 'number' && typeof d?.total === 'number' ? `${d.total}문항 중 ${d.correct}문항 맞혔어요` : '';
}

/**
 * 지난 검사 결과. 최근 것부터 날짜와 점수를 보여 준다.
 * match로 고른 기록만 보여 주고, 하나도 없으면 그리지 않는다
 */
export function TestHistory({ match, scoreLabel = '점' }: { match: (t: TestRecord) => boolean; scoreLabel?: string }) {
  const [tests] = useTests();
  const [all, setAll] = useState(false);
  const list = tests.filter(match).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, SHOW);
  return (
    <section className="card test-history">
      <h2>지난 결과</h2>
      <p className="muted small">지금까지 {list.length}번 했어요.</p>
      {shown.map((t) => {
        const line = note(t);
        return (
          <div key={t.id} className="test-history-row">
            <div className="bar-row">
              <span>{day(t.createdAt)}</span>
              <div className="bar">
                <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(100, t.score))}%` }} />
              </div>
              <span className="num">
                {t.score}
                {scoreLabel}
              </span>
            </div>
            {line && <p className="muted small test-history-note">{line}</p>}
          </div>
        );
      })}
      {list.length > SHOW && (
        <button className="btn btn--ghost btn--sm" onClick={() => setAll((v) => !v)}>
          {all ? '접기' : `${list.length - SHOW}개 더 보기`}
        </button>
      )}
    </section>
  );
}
