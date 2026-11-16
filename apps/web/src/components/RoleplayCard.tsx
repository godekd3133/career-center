import { Handshake, Mic } from 'lucide-react';
import { formatElapsed, isSalesRole, type Goal } from '@cc/core';
import '../roleplay.css';

/**
 * 영업 롤플레이로 들어가는 카드.
 * - goal이 있으면 목표 면접 연습 단계 (그 회사 제품으로)
 * - 없으면 연습 탭 (영업 쪽 목표가 있으면 그 회사 제품으로, 아니면 볼펜 같은 기본 상황)
 */
export function RoleplayCard({ goal, goals = [] }: { goal?: Goal; goals?: Goal[] }) {
  const picks = goal ? [goal] : goals.filter((g) => !g.archivedAt && g.research && isSalesRole(g.role)).slice(0, 3);
  const sales = goal ? isSalesRole(goal.role) : picks.length > 0;
  const last = (goal ?? picks[0])?.roleplays?.[0];
  return (
    <section className="card rp-card">
      <div className="rp-card-head">
        <span className="rp-card-icon" aria-hidden>
          <Handshake size={22} />
        </span>
        <div>
          <strong className="rp-card-title">
            영업 롤플레이
            {sales && <span className="rp-card-tag">영업 면접에 자주 나와요</span>}
          </strong>
          <p className="small muted">까다로운 점주나 구매 담당자에게 물건을 팔아 봐요. "저 그거 많은데요"처럼 실제로 반박하고, 끝나면 질문을 몇 번 했는지 알려 드려요.</p>
        </div>
      </div>
      {last && (
        <p className="small muted">
          지난번엔 질문 {last.questions}번, 숨은 사정은 {last.needFound ? '찾았어요' : '못 찾았어요'}. {formatElapsed(last.elapsedMs)} 걸렸어요.
        </p>
      )}
      <div className="row">
        {picks.map((g, i) => (
          <a key={g.id} className={`btn btn--sm ${i === 0 ? 'btn--primary' : ''}`} href={`#/roleplay/${g.id}`}>
            <Mic size={15} /> {g.company} 제품으로 해 보기
          </a>
        ))}
        {!goal && (
          <a className={`btn btn--sm ${picks.length ? 'btn--ghost' : 'btn--primary'}`} href="#/roleplay">
            {picks.length ? '볼펜 팔기로 해 보기' : <><Mic size={15} /> 볼펜 팔기로 해 보기</>}
          </a>
        )}
      </div>
    </section>
  );
}
