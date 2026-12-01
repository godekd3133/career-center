import { useEffect, useState } from 'react';
import { BatteryCharging, CalendarClock, ChevronRight, ClipboardList, Gauge, Mic, Puzzle, X, Zap } from 'lucide-react';
import { daysUntil, localDay } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { energyOf, interviewsLabel, isSubscribed, leftLabel, resetLabel, spendResetTicket, TIRED_EVENT, usePlan, type PlanInfo } from '../lib/plan.ts';
import { useGoals, useSettings } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { toast } from '../lib/celebrate.ts';
import { Character, DEFAULT_AVATAR } from './Character.tsx';
import { Dialog } from './Dialog.tsx';
import { PurchaseSheet } from './Purchase.tsx';

type Mood = 'full' | 'ok' | 'low' | 'tired';

function moodOf(energy: number): Mood {
  if (energy <= 0) return 'tired';
  if (energy < 20) return 'low';
  if (energy < 50) return 'ok';
  return 'full';
}

const MOOD_TEXT: Record<Mood, string> = {
  full: '햄스터가 힘이 넘쳐요',
  ok: '햄스터가 조금 지쳤어요',
  low: '햄스터가 힘들어요!',
  tired: '햄스터가 지쳐서 쉬고 있어요',
};

/** 햄스터 힘 게이지: 이번 주에 남은 커리어센터 AI 사용량 */
export function EnergyGauge({ plan, big = false }: { plan: PlanInfo; big?: boolean }) {
  const j = useJourney();
  const energy = energyOf(plan);
  const mood = moodOf(energy);
  // 처음 보일 때 0에서 차오르게 한다
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t = window.setTimeout(() => setShown(energy), 60);
    return () => window.clearTimeout(t);
  }, [energy]);
  return (
    <div className={`energy energy--${mood} ${big ? 'energy--big' : ''}`}>
      <div className="energy-char" aria-hidden>
        <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={big ? 132 : 84} still={mood === 'tired'} equip={j.equip} />
        {mood === 'tired' && <span className="energy-zzz">z z z</span>}
      </div>
      <div className="grow">
        <div className="energy-head">
          <strong>{MOOD_TEXT[mood]}</strong>
          <span className="energy-num">{energy}%</span>
        </div>
        <div className="energy-bar" role="meter" aria-label="이번 주 남은 햄스터 힘" aria-valuemin={0} aria-valuemax={100} aria-valuenow={energy}>
          <span style={{ width: `${shown}%` }} />
        </div>
        {mood !== 'tired' && leftLabel(plan) && <p className="energy-left">{leftLabel(plan)}</p>}
        <p className="muted small">
          {mood === 'tired'
            ? `${resetLabel(plan.resetAt)}에 다시 힘이 차요`
            : `${resetLabel(plan.resetAt)}에 다시 가득 차요`}
        </p>
      </div>
    </div>
  );
}

/** 위쪽 바에 붙는 작은 햄스터 힘 게이지. 구독 중일 때만 보이고, 누르면 구독 화면으로 간다 */
export function EnergyChip() {
  const { plan } = usePlan({ quiet: true });
  if (!plan || !isSubscribed(plan)) return null;
  const energy = energyOf(plan);
  const mood = moodOf(energy);
  return (
    <a className={`energy-chip energy--${mood}`} href="#/me/plan" aria-label={`햄스터 힘 ${energy}% 남았어요`}>
      <Zap size={15} strokeWidth={2.6} aria-hidden />
      <span className="energy-chip-bar" aria-hidden>
        <span style={{ width: `${energy}%` }} />
      </span>
      <span className="energy-chip-num" aria-hidden>{energy}%</span>
    </a>
  );
}

/** AI 요청이 주간 한도에 막히면 띄우는 창. App에 한 번만 둔다 */
export function TiredSheet() {
  const [open, setOpen] = useState<'tired' | 'need-plan' | null>(null);
  const { plan, reload } = usePlan();
  const [busy, setBusy] = useState(false);
  const [buying, setBuying] = useState(false);
  useEffect(() => {
    const on = (e: Event) => {
      setOpen((e as CustomEvent<'tired' | 'need-plan'>).detail);
      reload();
    };
    window.addEventListener(TIRED_EVENT, on);
    return () => window.removeEventListener(TIRED_EVENT, on);
  }, []);
  if (!open) return null;
  // 리셋권을 사는 동안에는 이 창 대신 구매 창을 보여 주고, 사면 바로 쓴다
  if (buying && plan)
    return (
      <PurchaseSheet
        plan={plan}
        product="reset"
        onClose={() => setBuying(false)}
        onBought={() => {
          void spendResetTicket()
            .then(() => {
              setOpen(null);
              toast('햄스터 힘이 가득 찼어요', '방금 하던 걸 다시 해 보세요');
            })
            .catch(() => toast('리셋권은 받았는데 쓰지 못했어요', '리셋권은 남아 있어요. 잠시 뒤 다시 눌러 주세요.'))
            .finally(() => setBuying(false));
        }}
      />
    );
  const close = () => setOpen(null);
  const toPlan = () => {
    close();
    go('me/plan');
  };
  const reset = async () => {
    setBusy(true);
    try {
      await spendResetTicket();
      toast('햄스터 힘이 가득 찼어요', '방금 하던 걸 다시 해 보세요');
      close();
    } catch {
      toast('리셋하지 못했어요', '인터넷 연결을 확인하고 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog backdrop="levelup-backdrop" className="levelup tired-sheet" label="햄스터가 힘들어요" onClose={close} closeOnBackdrop>
      {open === 'tired' ? (
        <>
          <h2>햄스터가 잠깐 쉬어요</h2>
          <p className="muted">
            이번 주 AI 연습을 다 썼어요. {plan ? `${resetLabel(plan.resetAt)}에` : '월요일 0시에'} 다시 차요. 하던 모의면접은 끝까지 마칠 수 있어요.
          </p>
        </>
      ) : (
        <>
          <h2>햄스터와 함께 달려요</h2>
          <p className="muted">커리어센터 구독을 시작하면 따로 로그인하지 않아도 AI 코치를 바로 쓸 수 있어요.</p>
        </>
      )}
      {plan && <EnergyGauge plan={plan} big />}
      {open === 'tired' && <NoAiList onGo={close} />}
      <div className="stack">
        {open === 'tired' && plan && plan.tickets > 0 ? (
          <button className="btn btn--primary btn--lg" onClick={reset} disabled={busy}>
            <BatteryCharging size={20} /> 리셋권 쓰고 바로 이어 하기
          </button>
        ) : open === 'tired' && plan && isSubscribed(plan) ? (
          <button className="btn btn--primary btn--lg" onClick={() => setBuying(true)}>
            <BatteryCharging size={20} /> 리셋권 사고 바로 이어 하기
          </button>
        ) : (
          <button className="btn btn--primary btn--lg" onClick={toPlan}>
            <Zap size={20} /> 플랜 보러 가기
          </button>
        )}
        <button className="btn btn--ghost" onClick={close}>
          다음에 할게요
        </button>
      </div>
    </Dialog>
  );
}

/** AI 없이 되는 연습. 말하기는 기기에서 재고, 인적성은 문제와 답이 앱에 들어 있다 */
const NO_AI = [
  { href: '#/start/warmup', icon: Mic, label: '1분 말하기 습관 재기' },
  { href: '#/practice/pace', icon: Gauge, label: '천천히 또박또박 말하기' },
  { href: '#/practice/aptitude', icon: Puzzle, label: '적성검사 연습' },
  { href: '#/practice/personality', icon: ClipboardList, label: '인성검사 연습' },
];

function NoAiList({ onGo }: { onGo: () => void }) {
  return (
    <div className="no-ai">
      <p className="no-ai-title">그동안 이건 그대로 할 수 있어요</p>
      <ul>
        {NO_AI.map((x) => (
          <li key={x.href}>
            <a href={x.href} onClick={onGo}>
              <x.icon size={18} aria-hidden />
              <span>{x.label}</span>
              <ChevronRight size={16} aria-hidden />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 커리어센터 AI를 쓰고 있고 무료 몫이 있으면, 이번 주에 몇 번 해 볼 수 있는지 알려 준다 (시작 흐름 끝) */
export function FreeTrialNote() {
  const [settings] = useSettings();
  const ours = settings.provider === 'anthropic-api';
  const { plan } = usePlan({ quiet: !ours });
  if (!ours || !plan || isSubscribed(plan) || plan.leftTokens <= 0 || plan.leftInterviews === undefined) return null;
  return (
    <p className="free-note">
      <Zap size={16} aria-hidden /> 이번 주는 {interviewsLabel(plan.leftInterviews)}을 무료로 해 볼 수 있어요
    </p>
  );
}

const EVE_KEY = 'cc.eveNotice.v1';

/**
 * 면접이 오늘이나 내일인데 이번 주 AI 연습이 모의면접 2번보다 적게 남았으면 미리 알려 준다.
 * 시작한 모의면접은 몫이 떨어져도 끝까지 하니, 면접 준비에 먼저 쓰라고 권하고 남은 몫을 채우는 방법을 보여 준다.
 * 하루에 한 번만 띄우고 닫으면 그날은 다시 보이지 않는다.
 */
export function EveNotice() {
  const [settings] = useSettings();
  const [goals] = useGoals();
  const ours = settings.provider === 'anthropic-api';
  const soon = goals
    .filter((g) => g.interviewDate && !g.archivedAt)
    .map((g) => ({ g, d: daysUntil(g.interviewDate) }))
    .filter((x) => x.d >= 0 && x.d <= 1)
    .sort((a, b) => a.d - b.d)[0];
  const { plan } = usePlan({ quiet: !ours || !soon });
  const today = localDay();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(EVE_KEY) === today;
    } catch {
      return false;
    }
  });
  if (!ours || !soon || !plan || hidden || plan.limitTokens === 0 || plan.leftInterviews === undefined || plan.leftInterviews >= 2) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(EVE_KEY, today);
    } catch {
      // 저장하지 못하면 이번 실행 동안만 숨긴다
    }
  };
  const when = soon.d === 0 ? '오늘' : '내일';
  const left = plan.leftTokens > 0;
  return (
    <section className="eve-note" role="status">
      <CalendarClock size={20} aria-hidden />
      <div className="grow">
        <strong>
          {when} {soon.g.company} 면접이에요
        </strong>
        <p className="small">
          {left
            ? `이번 주 AI 연습이 ${interviewsLabel(plan.leftInterviews)} 남았어요. 다른 AI 기능보다 모의면접에 먼저 써 두세요. 시작한 모의면접은 끝까지 할 수 있어요.`
            : `이번 주 AI 연습을 다 썼어요. ${resetLabel(plan.resetAt)}에 다시 차요. 그동안 말하기 연습으로 목을 풀어 두세요.`}
        </p>
        <a className="link-btn small" href={left ? `#/goal/${soon.g.id}` : isSubscribed(plan) ? '#/me/plan' : '#/start/warmup'}>
          {left ? '모의면접 하러 가기' : isSubscribed(plan) ? '리셋권 보기' : '말하기 연습 하기'}
        </a>
      </div>
      <button className="icon-only" onClick={hide} aria-label="오늘은 그만 보기">
        <X size={18} />
      </button>
    </section>
  );
}
