import { profileCompleteness, type InterviewSession } from '@cc/core';
import { useProfile, useSessions, useTests } from '../lib/store.ts';
import { go } from '../lib/router.ts';

function sessionStats(s: InterviewSession) {
  const firstAttempts = s.answers.filter((a, i, arr) => arr.findIndex((b) => b.questionId === a.questionId) === i);
  const n = Math.max(1, firstAttempts.length);
  return {
    delivery: Math.round(firstAttempts.reduce((x, a) => x + a.metrics.deliveryScore, 0) / n),
    fillerPerMin: Math.round((firstAttempts.reduce((x, a) => x + a.metrics.fillerPerMin, 0) / n) * 10) / 10,
    over: firstAttempts.filter((a) => a.metrics.timeStatus === 'over').length,
    overall: s.summary?.overallScore,
  };
}

export function HomePage() {
  const [profile] = useProfile();
  const [sessions] = useSessions();
  const [tests] = useTests();
  const comp = profileCompleteness(profile);
  const done = sessions.filter((s) => s.answers.length > 0);
  const trend = done.slice(0, 8).reverse().map((s) => ({ s, ...sessionStats(s) }));

  return (
    <div className="page">
      <section className="hero">
        <div>
          <div className="eyebrow">AI 모의면접 · 음성 분석</div>
          <h1>
            {profile.name ? `${profile.name}님, ` : ''}오늘은 어떤 면접을
            <br />
            준비할까요?
          </h1>
          <p className="lead">회사와 직무를 고르면 인재상과 기출을 조사해 질문을 만들고, 말버릇·시간·인재상 적합도까지 짚은 보고서를 드려요.</p>
          <div className="row">
            <button className="btn btn--primary btn--lg" onClick={() => go('setup')}>
              모의면접 시작
            </button>
            <button className="btn btn--ghost btn--lg" onClick={() => go('tests')}>
              인적성 연습
            </button>
          </div>
        </div>
        <div className="card hero-card">
          <div className="eyebrow">내 정보 정리</div>
          <div className="meter">
            <div className="meter-fill" style={{ width: `${comp.percent}%` }} />
          </div>
          <p>
            <strong>{comp.percent}%</strong> 완료
            {comp.missing.length > 0 && <span className="muted"> · 남은 항목: {comp.missing.slice(0, 3).join(', ')}</span>}
          </p>
          <p className="muted small">이력서가 없어도 면접은 가능해요. 정리해 두면 내 경험을 짚는 질문과 서류-답변 일관성 검사가 정확해집니다.</p>
          <button className="btn" onClick={() => go('profile')}>
            {comp.percent === 0 ? '객관식으로 3분 만에 정리하기' : '이어서 정리하기'}
          </button>
        </div>
      </section>

      {trend.length > 0 && (
        <section className="card">
          <div className="section-head">
            <h2>나아지고 있나요?</h2>
            <span className="muted small">최근 {trend.length}회 · 첫 답변 기준</span>
          </div>
          <div className="trend">
            {trend.map(({ s, delivery, fillerPerMin, over, overall }) => (
              <a key={s.id} className="trend-col" href={`#/report/${s.id}`} title={`${s.target.company} ${s.target.role}`}>
                <div className="trend-bar" style={{ height: `${Math.max(6, delivery)}%` }}>
                  <span>{delivery}</span>
                </div>
                <div className="trend-label">
                  <strong>{s.target.company}</strong>
                  <span>필러 {fillerPerMin}/분</span>
                  {over > 0 && <span className="warn">초과 {over}</span>}
                  {overall !== undefined && <span>종합 {overall}</span>}
                </div>
              </a>
            ))}
          </div>
          <p className="muted small">막대는 전달력 점수(필러워드·끊김·시간·속도 자동 측정)입니다.</p>
        </section>
      )}

      <section className="grid2">
        <div className="card">
          <div className="section-head">
            <h2>최근 모의면접</h2>
          </div>
          {sessions.length === 0 && <p className="muted">아직 기록이 없어요. 첫 모의면접을 시작해 보세요.</p>}
          <ul className="list">
            {sessions.slice(0, 6).map((s) => (
              <li key={s.id}>
                <a href={s.status === 'completed' ? `#/report/${s.id}` : `#/interview/${s.id}`}>
                  <strong>{s.target.company}</strong> · {s.target.role}
                  <span className="muted small">
                    {' '}
                    {new Date(s.createdAt).toLocaleDateString('ko-KR')} · {s.status === 'completed' ? `완료${s.summary ? ` ${s.summary.overallScore}점` : ''}` : `진행 중 ${s.answers.length}/${s.questions.length}`}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <div className="section-head">
            <h2>인적성 기록</h2>
          </div>
          {tests.length === 0 && <p className="muted">인성검사·적성검사 연습 결과가 여기에 쌓입니다.</p>}
          <ul className="list">
            {tests.slice(0, 6).map((t) => (
              <li key={t.id}>
                <strong>{t.kind === 'personality' ? '인성검사' : '적성검사'}</strong>
                <span className="muted small">
                  {' '}
                  {new Date(t.createdAt).toLocaleDateString('ko-KR')} · {t.kind === 'personality' ? `일관성 ${t.score}` : `정답률 ${t.score}%`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
