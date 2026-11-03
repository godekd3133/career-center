import { useEffect, useState } from 'react';
import { BatteryCharging, Zap } from 'lucide-react';
import { useJourney } from '../lib/journey.ts';
import { energyOf, formatTokens, isSubscribed, resetLabel, spendResetTicket, TIRED_EVENT, usePlan, type PlanInfo } from '../lib/plan.ts';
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
        <p className="muted small">
          {mood === 'tired'
            ? `${resetLabel(plan.resetAt)}에 다시 힘이 차요`
            : `${formatTokens(plan.leftTokens)} 토큰 남았어요. ${resetLabel(plan.resetAt)}에 다시 가득 차요`}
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
            .catch((e: Error) => toast('리셋권은 받았는데 쓰지 못했어요', e.message))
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
    } catch (e) {
      toast('리셋하지 못했어요', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog backdrop="levelup-backdrop" className="levelup tired-sheet" label="햄스터가 힘들어요" onClose={close} closeOnBackdrop>
      {open === 'tired' ? (
        <>
          <h2>햄스터가 힘들어요!</h2>
          <p className="muted">이번 주에 너무 열심히 달렸어요. {plan ? `${resetLabel(plan.resetAt)}에` : '월요일 0시에'} 다시 힘이 차요.</p>
        </>
      ) : (
        <>
          <h2>햄스터와 함께 달려요</h2>
          <p className="muted">커리어센터 구독을 시작하면 따로 로그인하지 않아도 AI 코치를 바로 쓸 수 있어요.</p>
        </>
      )}
      {plan && <EnergyGauge plan={plan} big />}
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
