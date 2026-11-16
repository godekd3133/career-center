import { useState } from 'react';
import { BatteryCharging, Check, CircleAlert, X } from 'lucide-react';
import { buy, isSubscribed, roomLabel, won, type PlanInfo, type ProductId } from '../lib/plan.ts';
import { STORE_NAME } from '../lib/payments.ts';
import { useJourney } from '../lib/journey.ts';
import { confetti } from '../lib/celebrate.ts';
import { Character, DEFAULT_AVATAR } from './Character.tsx';
import { Dialog, DialogCloseButton } from './Dialog.tsx';

type Step = 'confirm' | 'paying' | 'done' | 'error';

const dateLabel = (d: Date) => d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });

/**
 * 구매 팝업: 무엇을 얼마에 사는지 확인 → 결제 → 끝.
 * 결제는 lib/payments.ts가 맡는다 (지금은 테스트 결제).
 */
export function PurchaseSheet({ plan: given, product, onClose, onBought }: { plan: PlanInfo; product: ProductId; onClose: () => void; onBought?: (next: PlanInfo) => void }) {
  const j = useJourney();
  // 결제하면 구독 상태가 새로 읽히지만, 이 창은 연 순간의 상태로 문구를 정한다
  const [plan] = useState(given);
  const [step, setStep] = useState<Step>('confirm');
  const [error, setError] = useState('');
  const isReset = product === 'reset';
  const item = isReset ? null : plan.products.plans.find((p) => p.id === product)!;
  const title = isReset ? plan.products.reset.title : `${item!.title} 플랜`;
  const price = isReset ? plan.products.reset.price : item!.price;
  const current = isSubscribed(plan) ? plan.products.plans.find((p) => p.id === plan.plan) : undefined;
  const extend = !isReset && current?.id === product;
  const nextBill = new Date(extend && plan.subUntil ? new Date(plan.subUntil).getTime() + 30 * 86_400_000 : Date.now() + 30 * 86_400_000);

  const pay = async () => {
    setStep('paying');
    try {
      const next = await buy(product);
      setStep('done');
      confetti(isReset ? 50 : 90);
      onBought?.(next);
    } catch (e) {
      setError((e as Error).message);
      setStep('error');
    }
  };

  return (
    <Dialog backdrop="sheet-wrap" className="sheet buy-sheet" label={`${title} 구매`} onClose={step === 'paying' ? undefined : onClose} closeOnBackdrop={step !== 'paying'}>
      <span className="sheet-grip" aria-hidden />
      {step !== 'paying' && (
        <DialogCloseButton className="sheet-x">
          <X size={20} />
        </DialogCloseButton>
      )}

      <div className={`buy-hero buy-hero--${step}`} aria-hidden>
        <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={120} happy={step === 'done'} still={step === 'paying'} equip={j.equip} />
        {step === 'paying' && <span className="buy-spinner" />}
      </div>

      {step === 'confirm' && (
        <>
          <div className="buy-title">
            <span className="eyebrow">{isReset ? '한 번 쓰는 아이템' : extend ? '구독 늘리기' : current ? '플랜 바꾸기' : '월 구독'}</span>
            <h2>{title}</h2>
            <p className="buy-price">
              {isReset ? won(price) : <>월 {won(price)}</>}
            </p>
          </div>
          <ul className="buy-points">
            {isReset ? (
              <>
                <li><BatteryCharging size={18} /> 쓰는 순간 이번 주 햄스터 힘이 가득 차요</li>
                <li><Check size={18} /> 사 두고 필요할 때 꺼내 써도 돼요</li>
                <li><Check size={18} /> 구독 중일 때 사고 쓸 수 있어요</li>
              </>
            ) : (
              <>
                <li><Check size={18} /> 한 주에 {roomLabel(item!, plan.products.plans)}</li>
                <li><Check size={18} /> 매주 월요일 0시에 햄스터 힘이 다시 가득 차요</li>
                {current && !extend && <li><Check size={18} /> 지금 바로 {item!.title} 플랜으로 바뀌고, 오늘부터 한 달이에요</li>}
                <li><Check size={18} /> 다음 결제일은 {dateLabel(nextBill)}이에요</li>
                <li><Check size={18} /> 언제든 해지할 수 있고, 해지해도 남은 기간은 써요</li>
              </>
            )}
          </ul>
          <div className="buy-total">
            <span>결제 금액</span>
            <strong>{won(price)}</strong>
          </div>
          <p className="buy-test">
            <CircleAlert size={16} /> 지금은 {STORE_NAME}예요. 실제로 돈이 나가지 않아요.
          </p>
          <button className="btn btn--primary btn--lg" onClick={pay} disabled={!plan.purchaseOpen}>
            {won(price)} 결제하기
          </button>
          {!plan.purchaseOpen && <p className="muted small center">결제는 곧 열려요. 조금만 기다려 주세요.</p>}
        </>
      )}

      {step === 'paying' && (
        <div className="buy-title" role="status">
          <h2>결제하고 있어요</h2>
          <p className="muted">창을 닫지 말고 잠깐만 기다려 주세요.</p>
        </div>
      )}

      {step === 'done' && (
        <>
          <div className="buy-title" role="status">
            <h2>{isReset ? '리셋권을 받았어요' : extend ? `${title}을 한 달 늘렸어요` : `${title}을 시작했어요`}</h2>
            <p className="muted">{isReset ? '햄스터가 지치면 꺼내 쓰세요.' : '햄스터가 힘이 넘쳐요. 이제 AI 코치와 바로 연습할 수 있어요.'}</p>
          </div>
          <button className="btn btn--primary btn--lg" onClick={onClose}>
            확인
          </button>
        </>
      )}

      {step === 'error' && (
        <>
          <div className="buy-title" role="alert">
            <h2>결제하지 못했어요</h2>
            <p className="muted">{error} 돈은 나가지 않았어요.</p>
          </div>
          <button className="btn btn--primary btn--lg" onClick={pay}>
            다시 결제하기
          </button>
        </>
      )}
    </Dialog>
  );
}
