import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ImagePlus, LayoutTemplate, RotateCcw, X } from 'lucide-react';
import {
  isDesignRole,
  SCREEN_INSIGHT,
  SCREEN_KIND_LABEL,
  SCREEN_MAX,
  screenContext,
  screenGaps,
  screenSessionQuestions,
  type InterviewSession,
  type ScreenGap,
  type ScreenQuestions,
} from '@cc/core';
import { api } from '../lib/api.ts';
import { readShots, saveShots, shrinkShot } from '../lib/screenShots.ts';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { useBusy } from '../lib/useBusy.ts';
import { go } from '../lib/router.ts';
import { Coach } from '../components/Character.tsx';
import { InlineWaiting } from '../components/Waiting.tsx';
import '../screenAsk.css';

type Shot = { send: string; thumb: string; caption: string };

/**
 * 내 화면으로 포트폴리오 면접: 포트폴리오 화면을 올리면 면접관이 "사용자가 먼저 할 일은요? 왜 이거예요? 확인했어요?
 * 개발자한테 어떻게 넘겼어요?"를 묻는다. 시작하면 모의면접으로 이어져 꼬리질문과 보고서가 붙고,
 * 끝난 면접은 화면마다 답하지 못한 곳을 보여 준다 (core screenAsk.ts)
 */
export function ScreenAskPage() {
  const j = useJourney();
  const [settings] = useSettings();
  const [shots, setShots] = useState<Shot[]>([]);
  const [project, setProject] = useState('');
  const [out, setOut] = useState<ScreenQuestions | null>(null);
  const [fileErr, setFileErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const { busy, error, run, cancel } = useBusy();
  const role = j.profile.desiredRoles.find(isDesignRole) ?? j.goals.find((g) => !g.archivedAt && isDesignRole(g.role))?.role ?? j.profile.desiredRoles[0] ?? '프로덕트 디자이너';
  const past = useMemo(() => j.sessions.filter((s) => s.drill === 'screens' && s.answers.length > 0).slice(0, 3), [j.sessions]);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setFileErr('');
    try {
      const picked = [...files].filter((f) => f.type.startsWith('image/')).slice(0, SCREEN_MAX - shots.length);
      const made = await Promise.all(picked.map(async (f) => ({ send: await shrinkShot(f, 1400), thumb: await shrinkShot(f, 720, 0.75), caption: '' })));
      setShots([...shots, ...made]);
      setOut(null);
    } catch {
      setFileErr('그림을 읽지 못했어요. PNG나 JPG로 다시 올려 주세요.');
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const make = () =>
    run(async (signal) => {
      const r = await api.screenQuestions({ provider: settings.provider, role, company: '', project, images: shots.map((s) => s.send), captions: shots.map((s) => s.caption) }, signal);
      if (signal.aborted) return;
      setOut(r);
    });

  const start = () => {
    if (!out?.questions.length) return;
    const qs = screenSessionQuestions(out.questions);
    const id = uid();
    const seen = (n: number) => out.screens.find((s) => s.screen === n)?.seen ?? '';
    saveShots(id, shots.map((s) => s.thumb));
    saveSession({
      id,
      createdAt: new Date().toISOString(),
      provider: settings.provider,
      target: {
        company: project.trim() ? project.trim().slice(0, 40) : '내 포트폴리오',
        role,
        jobPostingText: '',
        extraNotes: '',
        interviewType: 'technical',
        questionCount: qs.length,
        screenContext: screenContext(
          shots.map((s, i) => ({ caption: s.caption, seen: seen(i + 1) })),
          project,
        ),
      },
      insight: SCREEN_INSIGHT,
      questions: qs,
      answers: [],
      status: 'in-progress',
      kind: 'drill',
      drill: 'screens',
    });
    go(`interview/${id}`);
  };

  return (
    <div className="page narrow screen-ask">
      <a href="#/practice" className="back small">
        <ArrowLeft size={16} /> 연습
      </a>
      <div className="screen-hero">
        <Coach pose="note" size={110} />
        <div>
          <h1>내 화면으로 포트폴리오 면접</h1>
          <p className="lead">포트폴리오 리뷰에서는 화면을 띄워 놓고 "왜 이거예요? 다른 안은요?"를 물어요. 화면을 올리면 면접관처럼 그 화면을 보고 물어볼게요.</p>
        </div>
      </div>

      {!out && (
        <section className="screen-step">
          {shots.length > 0 && (
            <ol className="screen-shots">
              {shots.map((s, i) => (
                <li key={i} className="card">
                  <div className="screen-shot-img">
                    <img src={s.thumb} alt={`${i + 1}번 화면`} />
                    <button
                      className="icon-btn screen-shot-x"
                      aria-label={`${i + 1}번 화면 빼기`}
                      onClick={() => {
                        setShots(shots.filter((_, k) => k !== i));
                        setOut(null);
                      }}
                    >
                      <X size={16} />
                    </button>
                  </div>
                  <label className="screen-caption">
                    <span className="small">{i + 1}번 화면은 무슨 화면이에요?</span>
                    <input value={s.caption} maxLength={200} placeholder="예: 홈 화면, 내 대출 상태를 보는 곳" onChange={(e) => setShots(shots.map((x, k) => (k === i ? { ...x, caption: e.target.value } : x)))} />
                  </label>
                </li>
              ))}
            </ol>
          )}
          {shots.length < SCREEN_MAX && (
            <button className="card screen-add" onClick={() => fileRef.current?.click()}>
              <ImagePlus size={24} aria-hidden />
              <span>
                <strong>{shots.length ? '화면 더 올리기' : '화면 올리기'}</strong>
                <span className="small muted">
                  Figma에서 내보낸 화면이나 캡처, {SCREEN_MAX}장까지
                </span>
              </span>
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => void add(e.target.files)} />
          {fileErr && <p className="small alert">{fileErr}</p>}
          {shots.length > 0 && (
            <>
              <label className="screen-caption">
                <span className="small">어떤 프로젝트예요? (안 써도 돼요)</span>
                <input value={project} maxLength={300} placeholder="예: 부트캠프 팀 프로젝트, 핀테크 신규 서비스" onChange={(e) => setProject(e.target.value)} />
              </label>
              {busy ? (
                <InlineWaiting text="화면을 보고 면접관 질문을 고르는 중이에요." onCancel={() => cancel('기다리지 않고 멈췄어요.')} />
              ) : (
                <button className="btn btn--primary btn--lg" onClick={() => void make()}>
                  질문 만들기
                </button>
              )}
              {error && !busy && <div className="alert">{error}</div>}
            </>
          )}
          <p className="small muted screen-privacy">올린 화면은 질문을 만들 때만 쓰고 커리어센터 서버에 남기지 않아요. 면접 중에 보여 줄 작은 그림만 이 기기에 둬요. 회사 과제처럼 밖에 보여 주면 안 되는 결과물은 올리지 마세요.</p>
        </section>
      )}

      {out && (
        <section className="screen-step">
          {out.questions.length === 0 ? (
            <div className="card">
              <p className="small">이 화면들에서 물을 곳을 고르지 못했어요. 글자와 버튼이 보이는 화면으로 다시 올려 주세요.</p>
            </div>
          ) : (
            <>
              <h2>면접관이 물을 질문</h2>
              <ol className="screen-questions">
                {out.questions.map((q, i) => (
                  <li key={i} className="card">
                    {shots[q.screen - 1] && <img className="screen-q-thumb" src={shots[q.screen - 1].thumb} alt={`${q.screen}번 화면`} />}
                    <div>
                      <span className="screen-kind">{SCREEN_KIND_LABEL[q.kind]}</span>
                      <strong>{q.question}</strong>
                      <span className="small muted">
                        {q.screen}번 화면의 {q.element}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="small muted screen-note">답하면 면접관이 내 말을 집어 "그건 확인해 보셨어요?"처럼 한 번 더 물어요. 디자인이 좋은지는 따지지 않고, 내 결정을 내 말로 설명했는지를 봐요.</p>
              <button className="btn btn--primary btn--lg" onClick={start}>
                면접 시작하기
              </button>
            </>
          )}
          <button className="btn btn--ghost btn--sm" onClick={() => setOut(null)}>
            <RotateCcw size={14} /> 화면 바꿔서 다시 만들기
          </button>
        </section>
      )}

      {past.length > 0 && !out && (
        <section className="screen-past">
          <h2>지난 연습에서 답하지 못한 곳</h2>
          {past.map((s) => (
            <ScreenGapsCard key={s.id} session={s} />
          ))}
        </section>
      )}
    </div>
  );
}

const MISSING: Record<string, string> = {
  [SCREEN_KIND_LABEL.first]: '목적 설명 없음',
  [SCREEN_KIND_LABEL.choice]: '이유 없음',
  [SCREEN_KIND_LABEL.check]: '확인한 것 설명 없음',
  [SCREEN_KIND_LABEL.handoff]: '넘긴 방법 없음',
};

/** 화면마다 답한 곳과 답하지 못한 곳 ("홈 상단 카드 목록: 이유 없음"). 보고서와 화면 면접 페이지에서 쓴다 */
export function ScreenGapsCard({ session }: { session: Pick<InterviewSession, 'id' | 'questions' | 'answers' | 'target' | 'createdAt'> }) {
  const gaps = screenGaps(session);
  const shots = readShots(session.id);
  const screens = Object.keys(gaps)
    .map(Number)
    .sort((a, b) => a - b);
  if (!screens.length) return null;
  const row = (g: ScreenGap, i: number) => (
    <li key={i} className={g.answered ? 'ok' : 'miss'}>
      {g.answered ? <Check size={14} aria-hidden /> : <X size={14} aria-hidden />}
      <span>
        {g.element}: {g.answered ? '답했어요' : (MISSING[g.kind] ?? '답하지 못했어요')}
      </span>
    </li>
  );
  return (
    <div className="card screen-gaps">
      <a className="small muted screen-gaps-head" href={`#/report/${session.id}`}>
        <LayoutTemplate size={14} aria-hidden /> {session.target.company} {session.createdAt.slice(0, 10)}
      </a>
      {screens.map((n) => (
        <div key={n} className="screen-gap">
          {shots[n - 1] ? <img src={shots[n - 1]} alt={`${n}번 화면`} /> : <span className="screen-gap-n">{n}번</span>}
          <ul>{gaps[n].map(row)}</ul>
        </div>
      ))}
    </div>
  );
}

/** 면접 중 질문 위에 그 질문이 짚는 화면을 작게 보여 준다 (이 기기에 그림이 있을 때만) */
export function ScreenPeek({ sessionId, screen }: { sessionId: string; screen: number | null }) {
  const shots = useMemo(() => readShots(sessionId), [sessionId]);
  const src = screen ? shots[screen - 1] : undefined;
  if (!src) return null;
  return <img className="screen-peek" src={src} alt={`${screen}번 화면`} />;
}

/** 연습 탭에서 여는 입구. 디자인 직무를 준비할 때만 보인다 */
export function ScreenAskEntry() {
  return (
    <a className="card card--link screen-entry" href="#/practice/screens">
      <LayoutTemplate size={22} aria-hidden />
      <span className="task-body">
        <strong>내 화면으로 포트폴리오 면접</strong>
        <span className="muted small">포트폴리오 화면을 올리면 면접관이 "카드를 고른 이유가 있어요? 그건 확인해 보셨어요?"처럼 화면을 보고 물어요.</span>
      </span>
    </a>
  );
}
