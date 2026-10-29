import { Brain, ChevronRight, Grid3x3, Repeat2, Smile, Gift, Target } from 'lucide-react';
import { APTITUDE_LABEL, EXAM_FORMATS, GAMES, aptitudeDrillHref, examForCompany, kindOfWeakness, topWeaknesses, type AptitudeKind, type GameId, type Goal, type WeaknessMap } from '@cc/core';
import '../exam.css';

const GAME_ICON: Record<GameId, typeof Brain> = { memory: Grid3x3, switch: Repeat2, emotion: Smile, reward: Gift };

/** 목표 회사 중 인적성 형식이 맞는 첫 목표 */
export function goalExam(goals: Goal[]) {
  for (const g of goals) {
    const f = examForCompany(g.company, `${g.postingText ?? ''}\n${g.extraNotes ?? ''}`);
    if (f) return { goal: g, format: f };
  }
  return null;
}

/** 약점 지도에서 가장 자주 틀리는 적성 유형 */
export function weakAptitudeKinds(weakness: WeaknessMap): AptitudeKind[] {
  return topWeaknesses(Object.fromEntries(Object.entries(weakness).filter(([, w]) => w.kind === 'aptitude')), 3)
    .map((w) => kindOfWeakness(w.key))
    .filter((k): k is AptitudeKind => !!k);
}

/** 연습 탭의 기업별 인적성과 AI 역량검사 게임 */
export function TestPrepSection({ goals, weakness }: { goals: Goal[]; weakness: WeaknessMap }) {
  const match = goalExam(goals);
  const weak = weakAptitudeKinds(weakness);
  return (
    <>
      {(match || weak.length > 0) && (
        <div className="stack prep-picks">
          {match && (
            <a className="card card--link prep-goal" href={`#/practice/aptitude/exam/${match.format.id}`}>
              <Target size={22} />
              <span className="task-body">
                <span className="prep-for">{match.goal.company} 목표</span>
                <strong>이 회사 인적성 연습: {match.format.name}</strong>
                <span className="muted small">{match.format.sections.map((s) => s.title).join(', ')} 순서로 시간을 재며 풀어요.</span>
              </span>
              <ChevronRight size={20} />
            </a>
          )}
          {weak.length > 0 && (
            <a className="card card--link prep-weak" href={aptitudeDrillHref(weak)}>
              <Brain size={22} className="prep-weak-icon" />
              <span className="task-body">
                <strong>자주 틀리는 유형 다시 풀기</strong>
                <span className="muted small">{weak.map((k) => APTITUDE_LABEL[k]).join(', ')} 새 문제로 풀어요. 맞히면 약점 지도에서 줄어들어요.</span>
              </span>
              <ChevronRight size={20} />
            </a>
          )}
        </div>
      )}

      <h2>기업별 인적성 모의검사</h2>
      <p className="muted small prep-note">영역 구성과 시간을 흉내 낸 연습용 세트예요. 문제는 모두 이 앱이 새로 만들어요.</p>
      <div className="prep-scroll">
        {EXAM_FORMATS.map((f) => (
          <a key={f.id} className={`prep-exam ${match?.format.id === f.id ? 'mine' : ''}`} href={`#/practice/aptitude/exam/${f.id}`}>
            <span className="prep-group">{f.group ?? '그림 문제'}</span>
            <strong>{f.name}</strong>
            <span className="small">
              {f.sections.reduce((s, x) => s + x.count, 0)}문항, {f.sections.reduce((s, x) => s + x.minutes, 0)}분
            </span>
          </a>
        ))}
      </div>

      <h2>AI 역량검사 게임</h2>
      <p className="muted small prep-note">기억, 전환, 감정 읽기, 보상 판단을 짧은 게임으로 연습해요.</p>
      <div className="prep-games">
        {GAMES.map((g) => {
          const Icon = GAME_ICON[g.id];
          return (
            <a key={g.id} className="prep-game" href={`#/practice/aptitude/game/${g.id}`}>
              <span className="prep-game-icon">
                <Icon size={24} strokeWidth={2.4} />
              </span>
              <strong>{g.title}</strong>
              <span className="small">
                {g.skill}, {g.minutes}분
              </span>
            </a>
          );
        })}
      </div>
    </>
  );
}
