import { ArrowLeft, Check, RotateCcw } from 'lucide-react';
import { retroTimeline, type Goal, type InterviewQuestion, type Retro, type TimelineKind } from '@cc/core';
import { useJourney } from '../../lib/journey.ts';
import { go } from '../../lib/router.ts';
import { Coach } from '../../components/Character.tsx';
import { ReportSection, ReportSheet } from '../../components/report-sheet';
import { useStartPractice } from '../Practice.tsx';

const KIND_LABEL: Record<TimelineKind, string> = {
  posting: '공고',
  research: '회사 분석',
  compare: '나와 비교',
  quest: '준비 과제',
  document: '서류',
  apply: '지원',
  practice: '모의면접',
  debate: '토론 연습',
  round: '전형 결과',
};

const shortDate = (d: string) => {
  const [, m, day] = d.split('-').map(Number);
  return m && day ? `${m}월 ${day}일` : d;
};

/** 돌아보기 리포트: 준비해 온 길(앱 기록) → 연습과 실제 → 가져갈 세 가지 → 바로 연습할 질문 */
export function RetroReportView({ goal, retro, onRedo }: { goal: Goal; retro: Retro; onRedo?: () => void }) {
  const j = useJourney();
  const startPractice = useStartPractice();
  const timeline = retroTimeline(goal, j.sessions, j.quests);
  const { report } = retro;
  const pass = retro.outcome === 'pass';
  const lastRound = (goal.debriefs ?? []).find((d) => d.id === retro.debriefId)?.round;

  const practice = (qs: string[]) => {
    const questions: InterviewQuestion[] = qs.map((text, i) => ({
      id: `r${i + 1}`,
      text,
      category: 'experience',
      intent: `${goal.company} 지원을 돌아보고 고른 질문`,
      traitsProbed: [],
      timeLimitSec: 90,
      fromPastQuestion: false,
      basis: null,
      askedBy: null,
    }));
    startPractice(questions, '돌아보기 질문 연습', 'weakness');
  };

  return (
    <div className="page narrow retro-page">
      <a href={`#/goal/${goal.id}/interview`} className="back small rs-screen-only">
        <ArrowLeft size={16} /> {goal.company}
      </a>
      <ReportSheet
        kicker="이번 지원 돌아보기"
        title={`${goal.company} ${goal.role}`}
        subtitle={pass ? '최종 합격까지 걸어온 길' : `${lastRound ?? '마지막 전형'}까지 걸어온 길`}
        date={retro.createdAt}
        hamsterHappy={pass}
        cover={<p className="retro-headline">{report.headline}</p>}
        share={{ fileName: `${goal.company}-돌아보기`, text: `${goal.company} 지원을 돌아봤어요. ${report.headline}` }}
      >
        <ReportSection eyebrow="준비해 온 길" title="앱에 남은 기록이에요">
          <ol className="retro-timeline">
            {timeline.map((t, i) => (
              <li key={i} className={`rt-${t.kind}`}>
                <span className="rt-dot" aria-hidden />
                <div>
                  <div className="rt-meta">
                    <span className="rt-kind">{KIND_LABEL[t.kind]}</span>
                    {t.date && <span className="muted small">{shortDate(t.date)}</span>}
                  </div>
                  <strong>{t.title}</strong>
                  {t.detail && <p className="small muted">{t.detail}</p>}
                </div>
              </li>
            ))}
          </ol>
        </ReportSection>

        {(report.gaps.length > 0 || report.worked.length > 0) && (
          <ReportSection eyebrow="연습과 실제" title={report.gaps.length ? '연습과 실제는 이렇게 달랐어요' : '연습이 이렇게 통했어요'} tone="bare">
            {report.gaps.map((g, i) => (
              <div key={i} className="card retro-gap">
                <div className="retro-gap-cols">
                  <div>
                    <div className="eyebrow">연습에서는</div>
                    <p>{g.practiced}</p>
                  </div>
                  <div>
                    <div className="eyebrow">실제로는</div>
                    <p>{g.real}</p>
                  </div>
                </div>
                <p className="retro-lesson">{g.lesson}</p>
              </div>
            ))}
            {report.worked.length > 0 && (
              <div className="card retro-worked">
                <div className="eyebrow">연습이 통한 부분</div>
                <ul>
                  {report.worked.map((w) => (
                    <li key={w}>
                      <Check size={16} strokeWidth={3} className="inline-ok" /> {w}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </ReportSection>
        )}

        <ReportSection eyebrow="다음 지원에 가져갈 것" title={pass ? '이렇게 하면 또 통해요' : '다음엔 이것만 바꿔 봐요'} tone="sun">
          <ol className="retro-takeaways">
            {report.takeaways.map((t, i) => (
              <li key={i}>
                <span className="retro-num">{i + 1}</span>
                <div>
                  <strong>{t.title}</strong>
                  <p className="small">{t.how}</p>
                </div>
              </li>
            ))}
          </ol>
        </ReportSection>

        {report.nextQuestions.length > 0 && (
          <ReportSection eyebrow="바로 연습하기" title="다음 공고에서 나올 만한 질문이에요">
            <ul className="retro-next">
              {report.nextQuestions.map((q) => (
                <li key={q.question}>
                  <strong>{q.question}</strong>
                  <p className="small muted">{q.why}</p>
                  <button className="btn btn--sm" onClick={() => practice([q.question])}>
                    이 질문 연습하기
                  </button>
                </li>
              ))}
            </ul>
            <button className="btn btn--primary" onClick={() => practice(report.nextQuestions.map((q) => q.question))}>
              {report.nextQuestions.length}개 모두 이어서 연습하기
            </button>
          </ReportSection>
        )}

        <ReportSection tone="bare">
          <div className="retro-closing">
            <Coach pose={pass ? 'cheer' : 'wave'} size={88} />
            <p>{report.closing}</p>
          </div>
        </ReportSection>
      </ReportSheet>
      <div className="row retro-foot rs-screen-only">
        <button className="btn btn--primary" onClick={() => go(pass ? 'goals' : 'jobs')}>
          {pass ? '목표 목록 보기' : '다음 공고 찾아보기'}
        </button>
        {onRedo && (
          <button className="btn btn--ghost" onClick={onRedo}>
            <RotateCcw size={16} /> 다시 돌아보기
          </button>
        )}
      </div>
    </div>
  );
}
