import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Mic, Presentation, RotateCcw, Square, Timer, Users } from 'lucide-react';
import { dailyDoneToday, dailyQuestions, dailyStreak, inTargetPace, paceStatusOf, retryDue, retryHref, weaknessHref, PRACTICE_GOAL_ID, spokenSyllables, GENERIC_INSIGHT, PACE_SENTENCES, TARGET_SPM, UNKNOWN_QUESTIONS, updateWeaknessFromPace, type InterviewQuestion, type InterviewSession } from '@cc/core';
import { readWeakness, saveSession, uid, usePaceLog, useSettings, writeWeakness } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { AnswerRecorder } from '../lib/recorder.ts';
import { transcribeAnswer } from '../lib/voice.ts';
import { assetImg, itemSrc } from '../components/Character.tsx';
import { TestPrepSection } from '../components/TestPrep.tsx';
import { ToughQuestionsCard } from '../components/ToughQuestions.tsx';
import { NumberDrillEntry } from '../components/NumberDrillEntry.tsx';
import { SalaryTalkEntry } from '../components/SalaryTalkEntry.tsx';
import { RoleplayCard } from '../components/RoleplayCard.tsx';
import { CodeAskEntry } from './CodeAsk.tsx';
import { ScreenAskEntry } from './ScreenAsk.tsx';
import { ForeignAskEntry } from './ForeignAsk.tsx';
import { StoryDigEntry } from './StoryDig.tsx';
import { GroupInterviewEntry } from './GroupInterview.tsx';
import { isPublicOrg } from '@cc/core';
import { MockHero } from '../components/MockHero.tsx';
import { MenuList, SubHead, type MenuRow } from '../components/MenuList.tsx';
import { useFirstWeek, type FirstWeek } from '../lib/firstWeek.ts';
import { CareerLoopBar } from '../components/CareerLoopBar.tsx';
import '../todayFocus.css';

/**
 * 연습 탭에서 하는 면접을 만들어 바로 시작한다.
 * 목표와 떼어 두어서 목표 단계나 지원 기록에는 들어가지 않고, 약점 지도와 말하기 성장에만 들어간다
 */
export function useStartPractice() {
  const [settings] = useSettings();
  return (questions: InterviewQuestion[], label: string, drill: NonNullable<InterviewSession['drill']>) => {
    const id = uid();
    saveSession({
      id,
      createdAt: new Date().toISOString(),
      provider: settings.provider,
      target: { company: label, role: '기본기 연습', jobPostingText: '', extraNotes: '', interviewType: 'mixed', questionCount: questions.length },
      insight: GENERIC_INSIGHT,
      questions,
      answers: [],
      status: 'in-progress',
      kind: 'drill',
      drill,
    });
    go(`interview/${id}`);
  };
}

/** 연습 탭: 회사와 상관없이 면접 말하기를 다지는 곳. 인적성은 그 아래에 둔다 */
/** 연습 탭 하위 화면: 말하기 습관, 직무와 상황별, 인적성 (#/practice/<key>) */
type PracticeSection = 'speaking' | 'situations' | 'tests';

export function PracticeHub({ section }: { section?: string } = {}) {
  const j = useJourney();
  // 보통 한 문제. 면접이 3일 안이고 다시 물을 질문이 여럿이면 최대 세 문제
  const dailySet = dailyQuestions(j.sessions, j.weakness, new Date(), j.goals);
  const daily = { question: dailySet.questions[0], reason: dailySet.reason };
  const doneToday = dailyDoneToday(j.sessions);
  const streak = dailyStreak(j.sessions);
  const start = useStartPractice();
  // 첫 일주일에는 핵심 고리만 보여 주고, 나머지는 쓸 때가 되면 꺼낸다 (lib/firstWeek.ts)
  const week = useFirstWeek();
  const { focus, needs } = week;
  // 직무 판단: 영업이면 영업 롤플레이, 개발이면 내 코드로 기술면접, 디자인이면 포트폴리오 면접, 생산직이면 1분 답과 조별 면접을 위로
  const { sales, dev, design, production } = needs;
  // 공기업, 공공기관 목표가 있으면 인적성 목록에 NCS 안내를 한 줄 둔다
  const publicGoal = j.goals.find((g) => !g.archivedAt && isPublicOrg(g.company));

  // 최근 면접에서 아쉬웠던 질문. 처음 답한 결과 화면에서 다시 답해야 첫 시도와 비교된다
  const due = retryDue(j.sessions);
  const dueSame = !!due && due.first.question.text.replace(/\s+/g, '') === daily.question.text.replace(/\s+/g, '');

  const unknownSet = (): InterviewQuestion[] => {
    const seed = Math.floor(Date.now() / 86400000);
    return [0, 1].map((k) => ({
      id: `u${k + 1}`,
      text: UNKNOWN_QUESTIONS[(seed + k * 3) % UNKNOWN_QUESTIONS.length],
      category: 'situation',
      intent: '모르는 질문에 당황하지 않고 답하기: 모르는 건 솔직히 인정하고, 아는 것과 연결하고, 어떻게 알아볼지 말하기',
      traitsProbed: ['침착함', '학습 태도'],
      timeLimitSec: 60,
      fromPastQuestion: false,
      basis: '모르는 질문을 받았을 때 침착하게 답하는 연습이에요',
      askedBy: null,
    }));
  };

  const retryCard = (
    <>
      {due && (
        <a className="daily card retry-due" href={retryHref(due.session.id)}>
          <span className="daily-tag">
            <RotateCcw size={16} /> {due.when} 아쉬웠던 질문
          </span>
          <strong className="daily-q">{due.first.question.text}</strong>
          {/* 내가 한 말과 잰 값을 그대로 짚는다 */}
          {(due.quote || due.reason) && <span className="small">{[due.quote && `"${due.quote}"라고 답했어요`, due.reason].filter(Boolean).join('. ')}.</span>}
          <span className="muted small">{due.first.typed ? '글로 답했던 질문이에요. 이번엔 소리 내어 답하면 첫 시도와 나란히 비교해 드려요.' : '같은 질문에 다시 답하면 첫 시도와 나란히 비교해 드려요.'}</span>
          <span className="btn btn--primary btn--sm daily-go">
            <Mic size={15} /> 다시 답하기
          </span>
        </a>
      )}
    </>
  );
  const dailyCard = (
    <>
      {dueSame ? null : doneToday ? (
        <div className="daily card daily--done">
          <span className="daily-tag">
            <Timer size={16} /> 오늘의 3분 면접
          </span>
          <strong className="daily-q">오늘 몫은 끝났어요</strong>
          <span className="muted small">{streak > 1 ? `${streak}일째 이어 가고 있어요. 내일도 한 문제만 해요.` : '내일도 한 문제만 해요. 이어 하면 며칠째인지 세어 드려요.'}</span>
          <button className="btn btn--ghost btn--sm daily-go" onClick={() => start(dailySet.questions, '오늘의 3분 면접', 'daily')}>
            <Mic size={15} /> 다른 질문 하나 더
          </button>
        </div>
      ) : (
        <button className="daily card" onClick={() => start(dailySet.questions, '오늘의 3분 면접', 'daily')}>
          <span className="daily-tag">
            <Timer size={16} /> 오늘의 3분 면접
            {streak > 0 && <span className="daily-streak">{streak}일째 이어 가는 중</span>}
          </span>
          <strong className="daily-q">{daily.question.text}</strong>
          <span className="muted small">{daily.reason}</span>
          {dailySet.questions.length > 1 && <span className="muted small">이 질문 말고 {dailySet.questions.length - 1}개가 더 이어져요.</span>}
          {/* 다시 답할 질문이 위에 있으면 주 버튼은 그쪽 하나만 */}
          <span className={`btn ${due || focus ? 'btn--ghost' : 'btn--primary'} btn--sm daily-go`}>
            <Mic size={15} /> 답해 보기
          </span>
        </button>
      )}
    </>
  );
  const speakingDrills = (
    <>
      <div className="grid2">
        <a className="card card--link drill" href="#/me/weakness">
          <img className="sticker" {...assetImg(itemSrc('scarf'), 40)} alt="" aria-hidden loading="lazy" decoding="async" />
          <span className="task-body">
            <strong>내 약점 질문으로 연습하기</strong>
            <span className="muted small">약점 지도에서 자주 나오는 것을 골라 3분 면접으로 고쳐 봐요.</span>
          </span>
          <ChevronRight size={20} />
        </a>
        <button className="card card--link drill" onClick={() => start(unknownSet(), '모르는 질문 받아치기', 'unknown')}>
          <img className="sticker" {...assetImg(itemSrc('roundglasses'), 40)} alt="" aria-hidden loading="lazy" decoding="async" />
          <span className="task-body">
            <strong>모르는 질문 받아치기</strong>
            <span className="muted small">모르는 건 인정하고, 아는 것과 연결하고, 어떻게 알아볼지 말하는 연습이에요.</span>
          </span>
          <ChevronRight size={20} />
        </button>
        <a className="card card--link drill" href="#/start/warmup">
          <img className="sticker" {...assetImg(itemSrc('headset'), 40)} alt="" aria-hidden loading="lazy" decoding="async" />
          <span className="task-body">
            <strong>1분 말하기 습관 재 보기</strong>
            <span className="muted small">1분 자기소개를 하면 말속도와 멈춘 곳을 바로 알려 드려요. 녹음은 저장하지 않아요.</span>
          </span>
          <ChevronRight size={20} />
        </a>
        <a className="card card--link drill" href="#/practice/pace">
          <img className="sticker" {...assetImg(itemSrc('mic'), 40)} alt="" aria-hidden loading="lazy" decoding="async" />
          <span className="task-body">
            <strong>천천히 또박또박 말하기</strong>
            <span className="muted small">긴장하면 말이 빨라져요. 문장을 읽으며 편한 속도를 몸에 익혀요.</span>
          </span>
          <ChevronRight size={20} />
        </a>
      </div>
    </>
  );
  const aptitude = (
    <section className="aptitude-block">
      {publicGoal && (
        <p className="small prep-note public-note">
          NCS 문제는 여기 없어요. 공기업 필기는 따로 준비하고, 여기서는 인성검사와{' '}
          <a href={`#/goal/${publicGoal.id}`}>{publicGoal.company} 2차 인성면접</a>을 연습해요.
        </p>
      )}
      <div className="grid2">
        <a className="card card--link drill" href="#/practice/personality">
          <img className="sticker" {...assetImg(itemSrc('ribbon'), 40)} alt="" aria-hidden loading="lazy" decoding="async" />
          <span className="task-body">
            <strong>인성검사</strong>
            <span className="muted small">40문항, 4분이면 돼요. 한결같이 솔직하게 답하는지 봐요.</span>
          </span>
          <ChevronRight size={20} />
        </a>
        <a className="card card--link drill" href="#/practice/aptitude">
          <img className="sticker" {...assetImg(itemSrc('certframe'), 40)} alt="" aria-hidden loading="lazy" decoding="async" />
          <span className="task-body">
            <strong>적성검사</strong>
            <span className="muted small">수열, 응용 수리, 자료 해석, 언어 추리를 12분 동안 풀어요.</span>
          </span>
          <ChevronRight size={20} />
        </a>
      </div>
      <TestPrepSection goals={j.goals} weakness={j.weakness} />
    </section>
  );

  // 직무에 맞는 연습을 먼저, 나머지는 그 뒤에
  const situations = (
    <div className="other-practice-list">
      {production && <StoryDigEntry highlight />}
      {production && <GroupInterviewEntry />}
      {sales && <RoleplayCard goals={j.goals} />}
      {dev && <CodeAskEntry />}
      {design && <ScreenAskEntry />}
      <ToughQuestionsCard />
      <NumberDrillEntry />
      <SalaryTalkEntry />
      {!production && <StoryDigEntry />}
      {!production && <GroupInterviewEntry />}
      {!sales && <RoleplayCard goals={j.goals} />}
      {/* 국적 정보가 없어서 늘 보여 준다 */}
      <ForeignAskEntry />
    </div>
  );

  const sec = section === 'speaking' || section === 'situations' || section === 'tests' ? (section as PracticeSection) : null;
  if (sec)
    return (
      <div className="page">
        {sec === 'speaking' && (
          <>
            <SubHead back="#/practice" backLabel="연습" title="말하기 습관 훈련" lead="짧게 끝나는 연습으로 말버릇을 다져요." />
            {speakingDrills}
          </>
        )}
        {sec === 'situations' && (
          <>
            <SubHead back="#/practice" backLabel="연습" title="직무와 상황별 연습" lead="곤란한 질문, 숫자 말하기, 연봉 이야기, 직무별 면접을 따로 연습해요." />
            {situations}
          </>
        )}
        {sec === 'tests' && (
          <>
            <SubHead back="#/practice" backLabel="연습" title="인적성 검사 준비" lead="대기업이나 공공기관에 지원한다면 면접 전에 미리 풀어 봐요." />
            {aptitude}
          </>
        )}
      </div>
    );

  // 무엇이 내 직무에 맞는지 한 줄로 짚는다
  const jobFit = production ? '내 경험을 1분 말로, 조별 면접' : sales ? '영업 롤플레이' : dev ? '내 코드로 기술면접' : design ? '내 화면으로 포트폴리오 면접' : '';
  const moreRows: MenuRow[] = [
    { key: 'speaking', title: '말하기 습관 훈련', sub: '약점 질문, 모르는 질문 받아치기, 말속도', sticker: itemSrc('mic'), href: '#/practice/speaking' },
    { key: 'situations', title: '직무와 상황별 연습', sub: jobFit ? `${jobFit}부터 보여 드려요` : '곤란한 질문, 숫자 말하기, 연봉 이야기', sticker: itemSrc('laptop'), href: '#/practice/situations' },
    { key: 'tests', title: '인적성 검사 준비', sub: publicGoal ? '인성검사와 적성검사. NCS는 따로 준비해요' : '인성검사 4분, 적성검사 12분', sticker: itemSrc('certframe'), href: '#/practice/tests' },
  ];

  // 연습 탭은 큰 고리의 두 번째 단계(모의면접)다. 모의면접과 돌아보기를 앞에 두고,
  // 곁가지 연습은 전형과 직무로 쓸 때가 된 것만 꺼내고 나머지는 "다른 연습" 묶음에 접어 둔다 (lib/firstWeek.ts practiceNeeds)
  return (
    <div className="page">
      <h1>면접 연습</h1>
      <p className="lead">{focus ? '처음 일주일은 한 회사로 한 바퀴만 돌아 봐요. 서류로 면접을 보고, 아쉬운 답은 경험부터 채워요.' : '내 서류로 모의면접을 보고, 아쉬운 답은 경험부터 채워요. 짧은 연습은 그 사이에 해요.'}</p>
      <CareerLoopBar here="interview" />
      <MockHero place="practice" />
      {retryCard}
      <SoloQuests />
      <NeededNow week={week} />
      {!focus && dailyCard}
      {/* 지금 쓸 일이 없는 연습은 묶음 줄로만 두고, 눌러서 들어가 본다 */}
      <MenuList
        title="다른 연습"
        rows={[
          ...(focus && !(doneToday || dueSame) ? [{ key: 'daily', title: '오늘의 3분 면접', sub: daily.question.text, icon: <Timer size={19} />, onClick: () => start(dailySet.questions, '오늘의 3분 면접', 'daily') }] : []),
          ...moreRows.filter((r) => !(r.key === 'tests' && needs.aptitude)),
        ]}
      />
    </div>
  );
}

/** 연습 면접 결과에서 담아 둔 연습 과제. 다음 면접에서 그 약점이 나오지 않으면 끝난다 (report/NextStep.tsx) */
function SoloQuests() {
  const j = useJourney();
  const list = j.quests.filter((q) => q.goalId === PRACTICE_GOAL_ID && q.status === 'accepted' && q.weaknessKey);
  if (!list.length) return null;
  return (
    <MenuList
      title="담아 둔 연습 과제"
      rows={list.map((q) => ({ key: q.id, title: q.title, sub: `약점: ${q.target}`, sticker: itemSrc('scarf'), href: weaknessHref(q.weaknessKey!) }))}
      note="다음 모의면접에서 이 약점이 나오지 않으면 끝나요."
    />
  );
}

/** 쓸 때가 된 연습만 꺼내 둔다: 전형에 토론이나 PT가 있을 때, 인적성 일정이 있을 때, 경력직일 때, 직무에 맞을 때 */
function NeededNow({ week }: { week: FirstWeek }) {
  const j = useJourney();
  const n = week.needs;
  const any = n.debate || n.pt || n.salary || n.dev || n.design || n.sales || n.production;
  if (!any && !n.aptitude) return null;
  return (
    <>
      {any && (
        <section>
          <h2>지금 필요한 연습</h2>
          <div className="now-needed">
            {n.debate && (
              <a className="card card--link drill" href={`#/debate/${n.debate.id}`}>
                <Users size={22} aria-hidden />
                <span className="task-body">
                  <strong>토론 면접 연습하기</strong>
                  <span className="muted small">{n.debate.company} 전형에 토론 면접이 있어요. AI 지원자 세 명과 한 주제로 토론해요.</span>
                </span>
                <ChevronRight size={20} />
              </a>
            )}
            {n.pt && (
              <a className="card card--link drill" href={`#/goal/${n.pt.id}/practice`}>
                <Presentation size={22} aria-hidden />
                <span className="task-body">
                  <strong>PT 면접 연습하기</strong>
                  <span className="muted small">{n.pt.company} 전형에 PT 면접이 있어요. 주제를 받고 준비한 뒤 발표해요.</span>
                </span>
                <ChevronRight size={20} />
              </a>
            )}
            {n.production && <StoryDigEntry highlight />}
            {n.production && <GroupInterviewEntry />}
            {n.sales && <RoleplayCard goals={j.goals} />}
            {n.dev && <CodeAskEntry />}
            {n.design && <ScreenAskEntry />}
            {n.salary && <SalaryTalkEntry />}
          </div>
        </section>
      )}
      {/* 전형 일정에 인적성이 있으면 검사 준비를 맨 위 묶음으로 꺼내 둔다 */}
      {n.aptitude && <MenuList title="곧 볼 인적성 검사" rows={[{ key: 'tests', title: '인적성 검사 준비', sub: '전형 일정에 인적성 검사가 있어요', sticker: itemSrc('certframe'), href: '#/practice/tests', accent: true }]} />}
    </>
  );
}

// 듣기 편한 속도 칸. 느림, 빠름 판정은 모의면접과 같은 paceStatusOf로 한다
const PACE_MIN = TARGET_SPM.low;
const PACE_MAX = TARGET_SPM.high;

export function PacePage() {
  const [i, setI] = useState(0);
  const [state, setState] = useState<'idle' | 'rec' | 'done'>('idle');
  const [results, setResults] = useState<number[]>([]);
  const [error, setError] = useState('');
  const [micBlocked, setMicBlocked] = useState(false);
  const rec = useRef<AnswerRecorder | null>(null);
  const sentence = PACE_SENTENCES[i];
  const j = useJourney();
  const [log, setLog] = usePaceLog();
  const startPractice = useStartPractice();
  // 화면을 떠나면 마이크와 음성 인식을 끈다
  useEffect(() => () => rec.current?.cancel(), []);

  const startRec = async () => {
    setError('');
    setMicBlocked(false);
    const r = new AnswerRecorder(() => undefined, setError);
    rec.current = r;
    try {
      await r.start();
      setState('rec');
    } catch {
      rec.current = null;
      setError('');
      setMicBlocked(true);
    }
  };
  const stopRec = async () => {
    if (!rec.current) return;
    const r = await rec.current.stop();
    rec.current = null;
    const server = await transcribeAnswer(r.audio);
    // 목소리가 들리지 않았으면 결과를 내지 않는다 (아무것도 읽지 않아도 숫자가 나오지 않게)
    const heard = (server?.text || r.transcript).trim();
    if (r.speechStartMs < 0 || (!heard && !server)) {
      setState('idle');
      setError('목소리가 잘 들리지 않았어요. 마이크 가까이에서 다시 읽어 주세요.');
      return;
    }
    setError('');
    // 말하기 시작부터 마지막 소리까지만 잰다 (다 읽고 멈춤 버튼을 누르기까지의 시간은 빼고)
    const startMs = server?.segments[0]?.startMs ?? r.speechStartMs;
    const endMs = server?.segments.at(-1)?.endMs ?? r.speechEndMs;
    const speakingMs = Math.max(800, endMs - startMs);
    // 숫자는 읽는 소리로 센다 ("30%"는 "삼십 퍼센트" 다섯 음절)
    const spm = Math.round(spokenSyllables(sentence) / (speakingMs / 60000));
    setResults([...results, spm]);
    // 잰 속도는 약점 지도에 쌓는다. 편한 속도로 읽으면 "말이 너무 빠르거나 느림"이 줄어든다
    writeWeakness(updateWeaknessFromPace(readWeakness(), spm));
    setLog((list) => [{ at: new Date().toISOString(), spm }, ...list].slice(0, 30));
    setState('done');
  };
  const last = results.at(-1);
  // 이 화면에 오기 전 마지막으로 잰 속도
  const before = log[results.length];
  const status = last === undefined ? 'ok' : paceStatusOf(last);
  const verdict =
    last === undefined
      ? ''
      : status === 'fast'
        ? '조금 빨라요. 쉼표에서 한 박자 쉬어 보세요.'
        : status === 'slow'
          ? '조금 느려요. 한 문장을 한 호흡에 말해 보세요.'
          : inTargetPace(last)
            ? '딱 듣기 좋은 속도예요!'
            : last > PACE_MAX
              ? '괜찮아요. 조금만 늦추면 더 듣기 편해요.'
              : '괜찮아요. 조금만 빠르게 말하면 더 힘 있게 들려요.';

  return (
    <div className="page narrow center">
      <a href="#/practice" className="back small" style={{ alignSelf: 'flex-start' }}>
        <ArrowLeft size={16} /> 연습
      </a>
      <h1>천천히 또박또박 말하기</h1>
      <p className="lead">면접관에게 말하듯 소리 내어 읽어 주세요. 듣기 편한 속도는 1분에 {PACE_MIN}~{PACE_MAX}음절이에요.</p>
      <div className="card pace-card">
        <div className="muted small">
          {i + 1} / {PACE_SENTENCES.length}
        </div>
        <p className="pace-sentence">{sentence}</p>
        {last !== undefined && state === 'done' && (
          <div className={`pace-result ${status}`}>
            <strong>1분에 {last}음절</strong>
            <span>{verdict}</span>
            {before && results.length === 1 && <span className="muted small">지난번에는 1분에 {before.spm}음절이었어요. 결과는 약점 지도에 남겨 둘게요.</span>}
          </div>
        )}
      </div>
      {error && <div className="alert">{error}</div>}
      {micBlocked && (
        <div className="card mic-blocked">
          <strong>마이크를 켜지 못했어요</strong>
          <p className="muted small">주소창 왼쪽의 자물쇠 아이콘을 눌러 마이크를 허용한 뒤 다시 눌러 주세요. 지금 소리를 내기 어렵다면 글로 답하는 연습부터 해 봐도 좋아요.</p>
          <div className="row center">
            <button className="btn btn--sm" onClick={startRec}>
              다시 시도하기
            </button>
            <button className="btn btn--primary btn--sm" onClick={() => startPractice(dailyQuestions(j.sessions, j.weakness, new Date(), j.goals).questions, '오늘의 3분 면접', 'daily')}>
              글로 3분 면접 보기
            </button>
          </div>
        </div>
      )}
      {state === 'rec' ? (
        <button className="mic mic--on" onClick={stopRec} aria-label="다 읽었어요">
          <Square size={30} fill="currentColor" />
        </button>
      ) : (
        <button className="mic" onClick={startRec} aria-label="읽기 시작">
          <Mic size={42} strokeWidth={2.4} />
        </button>
      )}
      {state === 'done' && (
        <div className="row center">
          <button className="btn btn--ghost btn--sm" onClick={startRec}>
            한 번 더 읽기
          </button>
          {i < PACE_SENTENCES.length - 1 && (
            <button
              className="btn btn--primary btn--sm"
              onClick={() => {
                setI(i + 1);
                setState('idle');
              }}
            >
              다음 문장
            </button>
          )}
        </div>
      )}
    </div>
  );
}
