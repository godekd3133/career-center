import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Mic, MicOff, SlidersHorizontal } from 'lucide-react';
import type { InterviewSession, QuestionCategory } from '@cc/core';
import { Coach } from './Character.tsx';
import { AnswerModePick } from './AnswerModePick.tsx';
import { CameraToggle } from './CameraPractice.tsx';
import { micErrorMessage, unlockAudio } from '../lib/recorder.ts';
import '../interviewEntrance.css';

const STYLE_LABEL = { warm: '다정한 면접관', deep: '꼬리를 무는 면접관', poker: '무표정한 면접관', pressure: '압박 면접관' } as const;
/** 다정한 면접관만 손을 흔든다. 깐깐한 면접관은 인사 없이 서류를 넘겨 본다 */
const greetPose = (style?: string) => (style === 'poker' || style === 'pressure' ? 'note' : 'wave');
const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 질문 종류를 면접장 앞에서 보여 줄 짧은 이름으로. 자기소개와 마무리는 어느 면접에나 있어서 세지 않는다 */
const MIX_LABEL: Partial<Record<QuestionCategory, string>> = { experience: '내 경험', past: '기출', technical: '직무', culture: '인재상', situation: '상황' };

/** 이번 면접에 어떤 질문이 섞였는지. 한 가지뿐이면 보여 주지 않는다 */
function questionMix(session: InterviewSession): { label: string; n: number }[] {
  const counts = new Map<string, number>();
  for (const q of session.questions) {
    const label = MIX_LABEL[q.category as QuestionCategory];
    if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const mix = [...counts].map(([label, n]) => ({ label, n }));
  return mix.length > 1 ? mix : [];
}

type MicState = 'unknown' | 'granted' | 'denied' | 'prompt';

/** 마이크 권한을 미리 알 수 있는 브라우저면 알아 둔다 (사파리 16 이전처럼 모르면 들어갈 때 묻는다) */
function useMicPermission(): MicState {
  const [state, setState] = useState<MicState>('unknown');
  useEffect(() => {
    let status: PermissionStatus | null = null;
    const read = () => status && setState(status.state as MicState);
    void navigator.permissions
      ?.query({ name: 'microphone' as PermissionName })
      .then((s) => {
        status = s;
        read();
        s.addEventListener('change', read);
      })
      .catch(() => undefined);
    return () => status?.removeEventListener('change', read);
  }, []);
  return state;
}

/** 마이크를 한 번 켰다 바로 끈다. 권한 창은 면접장에 들어가기 전에 한 번만 뜨게 */
async function warmUpMic(): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    const e = new Error('NoMediaDevices');
    e.name = 'NoMediaDevices';
    throw e;
  }
  const asking = navigator.mediaDevices.getUserMedia({ audio: true });
  // 늦게라도 켜지면 바로 끈다 (기다리다 넘어간 뒤에 켜져도 마이크가 켜진 채 남지 않게)
  void asking.then((stream) => stream.getTracks().forEach((t) => t.stop())).catch(() => undefined);
  await Promise.race([
    asking,
    // 권한 창을 닫아 버리면 답이 오지 않는 브라우저가 있어서 오래 기다리지 않는다
    new Promise<never>((_, reject) => window.setTimeout(() => reject(Object.assign(new Error('timeout'), { name: 'Timeout' })), 20_000)),
  ]);
}

/**
 * 면접장 앞: 처음 한 번은 말로 할지 글로 할지 고르고, 다음부터는 고른 방법을 보여 주기만 한다.
 * "면접장 들어가기"를 누르면 화면이 어두워지고 면접관 햄스터가 들어온 뒤 3, 2, 1을 세고 첫 질문으로 간다.
 */
export function InterviewEntrance({
  session,
  typed,
  chosen,
  preset = false,
  onMode,
  onMicFallback,
  onEntered,
  options,
  drive,
  changeHref,
}: {
  session: InterviewSession;
  /** 진행 방식 (질문 읽어 주기, 답 시간, 꼬리질문 깊이). 면접 중에는 꺼내지 않고 여기서만 바꾼다 */
  options?: ReactNode;
  /** 운전하면서 하기. 들어가기 전에만 고른다 */
  drive?: ReactNode;
  /** 추천 말고 직접 고르기 (목표 연습 화면) */
  changeHref?: string;
  typed: boolean;
  /** 답하는 방법을 이미 골라 둔 사람이면 고르기 카드 대신 작은 전환 버튼만 */
  chosen: boolean;
  /** 서류 합격 직후 첫 연습처럼 이번 면접만 방법을 정해 두고 들어온 경우. 고르기 카드에 미리 골라 둔다 */
  preset?: boolean;
  onMode: (typed: boolean) => void;
  /** 말로 답하기를 골랐는데 마이크를 못 켰을 때: 이번 면접만 글로 */
  onMicFallback: () => void;
  onEntered: () => void;
}) {
  const [picked, setPicked] = useState<boolean | null>(chosen || preset ? typed : null);
  const [step, setStep] = useState<'lobby' | 'dim' | 'coach' | 3 | 2 | 1 | 'go'>('lobby');
  const [busy, setBusy] = useState(false);
  const [micNote, setMicNote] = useState('');
  const mic = useMicPermission();
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const t = session.target;
  const count = session.questions.length;
  const minutes = Math.max(3, Math.round(session.questions.reduce((n, q) => n + q.timeLimitSec, 0) / 60 + count * 0.5));
  const who = t.format === 'panel' ? '면접관 3명' : t.format === 'exec' ? '임원 면접관' : t.format === 'ai' ? '화면 속 AI' : STYLE_LABEL[t.interviewerStyle ?? 'warm'];
  const where = t.role === '기본기 연습' ? t.company : `${t.company} ${t.role}`;

  const choose = (v: boolean) => {
    setPicked(v);
    setMicNote('');
    onMode(v);
  };

  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    timers.current.forEach((x) => window.clearTimeout(x));
    timers.current = [];
    onEntered();
  };

  const play = () => {
    if (reduceMotion()) {
      setStep('go');
      timers.current.push(window.setTimeout(finish, 500));
      return;
    }
    // 어두워짐 → 면접관 등장 → 3, 2, 1 → 시작
    const seq: [typeof step, number][] = [
      ['dim', 0],
      ['coach', 450],
      [3, 1650],
      [2, 2350],
      [1, 3050],
      ['go', 3750],
    ];
    for (const [s, at] of seq) timers.current.push(window.setTimeout(() => setStep(s), at));
    timers.current.push(window.setTimeout(finish, 4350));
  };

  const enter = async () => {
    if (picked === null) return;
    // 질문 읽기는 눌러서 시작한 동작 안에서 소리를 한 번 풀어 둬야 막히지 않는다 (iOS, 사파리). await보다 먼저
    unlockAudio();
    if (!picked) {
      // 말로 답하기면 들어가기 전에 마이크 권한을 받아 둔다. 못 쓰면 글로 바꾸고 알려 준다
      setBusy(true);
      try {
        await warmUpMic();
      } catch (e) {
        setBusy(false);
        // 고른 방법(말로)은 그대로 두고 이번 면접만 글로 바꾼다. 권한을 켜면 다음 면접은 말로 시작한다
        setPicked(true);
        onMicFallback();
        const name = (e as { name?: string } | null)?.name;
        setMicNote(
          name === 'NotAllowedError' || name === 'SecurityError'
            ? '마이크 권한이 꺼져 있어서 이번에는 글로 답하도록 바꿨어요. 주소창 옆 설정에서 마이크를 허용하면 다음부터 말로 답할 수 있어요.'
            : `${micErrorMessage(e).replace(/ ?(다시 눌러 주세요|글로 답해 주세요)\.$/, '')} 이번에는 글로 답하도록 바꿨어요.`,
        );
        return;
      }
      setBusy(false);
    }
    play();
  };

  if (step !== 'lobby')
    return (
      <div className={`iv-curtain is-${step}`} role="status" aria-live="polite" onClick={finish}>
        <div className="iv-spot" aria-hidden />
        <div className="iv-curtain-coach">
          <Coach pose={greetPose(t.interviewerStyle)} size={220} />
        </div>
        <p className="iv-curtain-line">{step === 'dim' ? '' : step === 'go' ? '시작할게요' : `${who}이 자리에 앉았어요`}</p>
        <div className="iv-count" key={String(step)} aria-hidden={typeof step !== 'number'}>
          {typeof step === 'number' ? step : ''}
        </div>
        <button className="iv-skip" onClick={(e) => (e.stopPropagation(), finish())}>
          바로 시작하기
        </button>
      </div>
    );

  const mix = questionMix(session);
  const timed = t.format === 'ai';
  return (
    <div className="iv-lobby">
      <div className="iv-lobby-stage">
        <div className="iv-door" aria-hidden />
        <div className="iv-lobby-coach">
          <Coach pose={picked === null ? 'think' : greetPose(t.interviewerStyle)} size={170} />
        </div>
        <div className="iv-desk" aria-hidden />
        <span className="iv-plate">{who}</span>
      </div>
      <h1 className="iv-lobby-title">{where}</h1>
      <dl className="iv-facts">
        <div>
          <dt>질문</dt>
          <dd>{count}개</dd>
        </div>
        <div>
          <dt>걸리는 시간</dt>
          <dd>{minutes}분쯤</dd>
        </div>
        <div>
          <dt>{timed ? '준비 시간' : '꼬리질문'}</dt>
          <dd>{timed ? '30초' : '이어져요'}</dd>
        </div>
      </dl>
      {mix.length > 0 && (
        <p className="iv-mix">
          {mix.map((m) => (
            <span key={m.label}>
              {m.label} {m.n}
            </span>
          ))}
        </p>
      )}

      {!chosen ? (
        <section className="iv-pick" aria-label="답하는 방법 고르기">
          <h2>어떻게 답할까요?</h2>
          <div className="iv-pick-cards" role="radiogroup" aria-label="답하는 방법">
            <button role="radio" aria-checked={picked === false} className={`iv-pick-card ${picked === false ? 'on' : ''}`} onClick={() => choose(false)}>
              <span className="iv-pick-icon">
                <Mic size={28} strokeWidth={2.4} />
              </span>
              <strong>말로 답하기</strong>
              <span className="small">실제 면접처럼 소리 내어 답해요. 말속도와 말버릇까지 재 드려요.</span>
            </button>
            <button role="radio" aria-checked={picked === true} className={`iv-pick-card ${picked === true ? 'on' : ''}`} onClick={() => choose(true)}>
              <span className="iv-pick-icon">
                <Keyboard size={28} strokeWidth={2.4} />
              </span>
              <strong>글로 답하기</strong>
              <span className="small">소리 내기 어려운 곳이라면 글로 답해요. 내용 평가는 똑같이 받아요.</span>
            </button>
          </div>
          <p className="muted small iv-pick-note">한 번 고르면 다음부터 이 방법으로 시작해요.</p>
        </section>
      ) : (
        <AnswerModePick compact typed={typed} onChange={choose} />
      )}

      {picked === false && !micNote && (
        <p className={`iv-mic ${mic === 'denied' ? 'is-off' : mic === 'granted' ? 'is-on' : ''}`}>
          {mic === 'denied' ? <MicOff size={16} aria-hidden /> : <Mic size={16} aria-hidden />}
          {mic === 'granted'
            ? '마이크가 준비됐어요.'
            : mic === 'denied'
              ? '마이크 권한이 꺼져 있어요. 주소창 옆 설정에서 마이크를 허용해 주세요.'
              : '들어갈 때 마이크를 써도 되는지 물어봐요. 녹음은 다시 듣기용으로 이 기기에만 남아요.'}
        </p>
      )}
      {micNote && <div className="alert iv-mic-alert">{micNote}</div>}
      {/* 화상면접 연습: 말로 답할 때만 카메라도 켤 수 있다 */}
      {picked === false && !session.driving && <CameraToggle />}

      <button className="btn btn--primary btn--lg iv-enter" disabled={picked === null || busy} onClick={() => void enter()}>
        {busy ? '마이크를 켜는 중이에요' : picked === null ? '답하는 방법을 골라 주세요' : '면접장 들어가기'}
      </button>

      {(options || drive || changeHref) && (
        <details className="iv-more">
          <summary>
            <SlidersHorizontal size={16} aria-hidden /> 진행 방식
          </summary>
          <div className="iv-more-body">
            {options}
            {drive}
            {changeHref && (
              <a className="link-btn small iv-change" href={changeHref}>
                면접관과 질문 직접 고르기
              </a>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
