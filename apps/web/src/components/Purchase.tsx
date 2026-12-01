import { useEffect, useState } from 'react';
import { ArrowLeft, BatteryCharging, Check, CircleAlert, CreditCard, Landmark, ShieldCheck, Smartphone, Wallet, X, type LucideIcon } from 'lucide-react';
import { buy, energyOf, interviewsLabel, isSubscribed, roomLabel, won, type PlanInfo, type ProductId, type Tier } from '../lib/plan.ts';
import { lastMethod, methodLabel, PAY_METHODS, PAY_STAGES, rememberMethod, STORE_NAME, type PayMethod } from '../lib/payments.ts';
import { useJourney } from '../lib/journey.ts';
import { confetti } from '../lib/celebrate.ts';
import { Character, DEFAULT_AVATAR } from './Character.tsx';
import { Dialog, DialogCloseButton } from './Dialog.tsx';
import './checkout.css';

type Step = 'pick' | 'method' | 'confirm' | 'paying' | 'done' | 'error';

const dateLabel = (d: Date) => d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
const timeLabel = (d: Date) => d.toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

const METHOD_ICON: Record<PayMethod, LucideIcon> = { card: CreditCard, easy: Wallet, transfer: Landmark, phone: Smartphone };

/** 단계 표시: 고르기 → 결제 수단 → 확인 */
function Steps({ at, withPick }: { at: number; withPick: boolean }) {
  const names = withPick ? ['플랜', '결제 수단', '확인'] : ['결제 수단', '확인'];
  return (
    <ol className="co-steps" aria-label="결제 단계">
      {names.map((n, i) => (
        <li key={n} className={i < at ? 'done' : i === at ? 'on' : ''} aria-current={i === at ? 'step' : undefined}>
          <span className="co-step-dot">{i < at ? <Check size={12} strokeWidth={3.4} /> : i + 1}</span>
          {n}
        </li>
      ))}
    </ol>
  );
}

/** 가상 결제 안내. 모든 단계에 같은 자리로 붙는다 */
function VirtualNote() {
  return (
    <p className="co-virtual" role="note">
      <CircleAlert size={16} /> {STORE_NAME}라 실제로 돈이 나가지 않아요. 카드 번호나 개인 정보도 받지 않아요.
    </p>
  );
}

/**
 * 구매 창: 플랜 고르기 → 결제 수단 고르기 → 확인 → 결제 진행 → 끝.
 * 결제는 lib/payments.ts가 맡는다 (지금은 가상 결제).
 */
export function PurchaseSheet({ plan: given, product, onClose, onBought }: { plan: PlanInfo; product: ProductId; onClose: () => void; onBought?: (next: PlanInfo) => void }) {
  const j = useJourney();
  // 결제하면 구독 상태가 새로 읽히지만, 이 창은 연 순간의 상태로 문구를 정한다
  const [plan] = useState(given);
  const isReset = product === 'reset';
  const [tier, setTier] = useState<Tier>(isReset ? 'plus' : product);
  const [step, setStep] = useState<Step>(isReset ? 'method' : 'pick');
  const [method, setMethod] = useState<PayMethod>(lastMethod);
  const [agree, setAgree] = useState(false);
  const [stage, setStage] = useState(0);
  const [error, setError] = useState('');
  const [next, setNext] = useState<PlanInfo | null>(null);
  const [paidAt, setPaidAt] = useState<Date | null>(null);

  const chosen: ProductId = isReset ? 'reset' : tier;
  const item = isReset ? null : plan.products.plans.find((p) => p.id === tier)!;
  const title = isReset ? plan.products.reset.title : `${item!.title} 플랜`;
  const price = isReset ? plan.products.reset.price : item!.price;
  const current = isSubscribed(plan) ? plan.products.plans.find((p) => p.id === plan.plan) : undefined;
  const extend = !isReset && current?.id === tier;
  const nextBill = new Date(extend && plan.subUntil ? new Date(plan.subUntil).getTime() + 30 * 86_400_000 : Date.now() + 30 * 86_400_000);
  const MethodIcon = METHOD_ICON[method];

  const pay = async () => {
    setStep('paying');
    setStage(0);
    rememberMethod(method);
    try {
      const state = await buy(chosen, method, setStage);
      // 마지막 단계를 잠깐 보여 준 뒤 끝 화면으로 넘어간다
      await new Promise((r) => setTimeout(r, 500));
      setNext(state);
      setPaidAt(new Date());
      setStep('done');
      confetti(isReset ? 60 : 110);
      onBought?.(state);
    } catch (e) {
      setError((e as Error).message);
      setStep('error');
    }
  };

  const at = { pick: 0, method: isReset ? 0 : 1, confirm: isReset ? 1 : 2 } as Record<Step, number>;
  const back = step === 'method' && !isReset ? () => setStep('pick') : step === 'confirm' ? () => setStep('method') : null;

  return (
    <Dialog backdrop="sheet-wrap" className="sheet buy-sheet co-sheet" label={`${title} 구매`} onClose={step === 'paying' ? undefined : onClose} closeOnBackdrop={step !== 'paying'}>
      <span className="sheet-grip" aria-hidden />
      {back && (
        <button className="co-back" onClick={back} aria-label="이전 단계">
          <ArrowLeft size={20} />
        </button>
      )}
      {step !== 'paying' && (
        <DialogCloseButton className="sheet-x">
          <X size={20} />
        </DialogCloseButton>
      )}

      {(step === 'pick' || step === 'method' || step === 'confirm') && <Steps at={at[step]} withPick={!isReset} />}

      <div key={step} className={`co-pane co-pane--${step}`}>
        {step === 'pick' && (
          <>
            <div className="buy-title">
              <span className="eyebrow">{current ? '플랜 바꾸기' : '월 구독'}</span>
              <h2>어떤 플랜으로 할까요?</h2>
            </div>
            <div className="co-tiers" role="radiogroup" aria-label="플랜">
              {plan.products.plans.map((p) => (
                <button key={p.id} role="radio" aria-checked={tier === p.id} className={`co-tier co-tier--${p.id} ${tier === p.id ? 'on' : ''}`} onClick={() => setTier(p.id)}>
                  <span className="co-tier-body">
                    <strong>
                      {p.title}
                      {current?.id === p.id && <span className="plan-badge">쓰는 중</span>}
                      {current?.id !== p.id && p.id === 'plus' && <span className="plan-badge plan-badge--soft">추천</span>}
                    </strong>
                    <span className="muted small">한 주에 {roomLabel(p, plan.products.plans)}</span>
                  </span>
                  <span className="co-tier-price">월 {won(p.price)}</span>
                  <span className="co-radio" aria-hidden>{tier === p.id && <Check size={14} strokeWidth={3.4} />}</span>
                </button>
              ))}
            </div>
            <VirtualNote />
            <button className="btn btn--primary btn--lg" onClick={() => setStep('method')} disabled={!plan.purchaseOpen}>
              {item!.title} 플랜으로 할게요
            </button>
            {!plan.purchaseOpen && <p className="muted small center">결제는 곧 열려요. 조금만 기다려 주세요.</p>}
          </>
        )}

        {step === 'method' && (
          <>
            <div className="buy-title">
              <span className="eyebrow">{title}</span>
              <h2>무엇으로 결제할까요?</h2>
            </div>
            <div className="co-methods" role="radiogroup" aria-label="결제 수단">
              {PAY_METHODS.map((m) => {
                const Icon = METHOD_ICON[m.id];
                return (
                  <button key={m.id} role="radio" aria-checked={method === m.id} className={`co-method ${method === m.id ? 'on' : ''}`} onClick={() => setMethod(m.id)}>
                    <span className="co-method-icon" aria-hidden>
                      <Icon size={22} strokeWidth={2.2} />
                    </span>
                    <strong>{m.label}</strong>
                    <span className="muted small">{m.detail}</span>
                  </button>
                );
              })}
            </div>
            {method === 'card' && (
              <div className="co-card" aria-hidden>
                <span className="co-card-chip" />
                <span className="co-card-name">가상 카드</span>
                <span className="co-card-note">번호 없이 모양만 있어요</span>
              </div>
            )}
            <VirtualNote />
            <button className="btn btn--primary btn--lg" onClick={() => setStep('confirm')} disabled={!plan.purchaseOpen}>
              {methodLabel(method)}로 할게요
            </button>
          </>
        )}

        {step === 'confirm' && (
          <>
            <div className="buy-title">
              <span className="eyebrow">{isReset ? '한 번 쓰는 아이템' : extend ? '구독 늘리기' : current ? '플랜 바꾸기' : '월 구독'}</span>
              <h2>{title}</h2>
              <p className="buy-price">{isReset ? won(price) : <>월 {won(price)}</>}</p>
            </div>
            <ul className="buy-points">
              {isReset ? (
                <>
                  <li><BatteryCharging size={18} /> 쓰는 순간 이번 주 햄스터 힘이 가득 차요</li>
                  <li><Check size={18} /> 사 두고 필요할 때 꺼내 써도 돼요</li>
                  <li><Check size={18} /> 쓰기 전이면 7일 안에 결제를 취소할 수 있어요</li>
                </>
              ) : (
                <>
                  <li><Check size={18} /> 한 주에 {roomLabel(item!, plan.products.plans)}</li>
                  <li><Check size={18} /> 매주 월요일 0시에 햄스터 힘이 다시 가득 차요</li>
                  {current && !extend && <li><Check size={18} /> 지금 바로 {item!.title} 플랜으로 바뀌고, 오늘부터 한 달이에요</li>}
                  <li><Check size={18} /> 다음 결제일은 {dateLabel(nextBill)}이에요</li>
                  <li><Check size={18} /> 언제든 해지할 수 있고, 7일 안이면 결제를 취소할 수 있어요</li>
                </>
              )}
            </ul>
            <div className="co-summary">
              <div>
                <span className="muted">결제 수단</span>
                <span className="co-summary-method">
                  <MethodIcon size={16} /> {methodLabel(method)}
                </span>
              </div>
              <div className="co-summary-total">
                <span>결제 금액</span>
                <strong>{won(price)}</strong>
              </div>
            </div>
            <label className="co-agree">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span>가상 결제라 돈이 나가지 않는다는 걸 확인했어요</span>
            </label>
            <button className="btn btn--primary btn--lg" onClick={pay} disabled={!plan.purchaseOpen || !agree}>
              {won(price)} 결제하기
            </button>
            {!plan.purchaseOpen && <p className="muted small center">결제는 곧 열려요. 조금만 기다려 주세요.</p>}
          </>
        )}

        {step === 'paying' && (
          <>
            <div className="buy-hero buy-hero--paying" aria-hidden>
              <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={120} still equip={j.equip} />
              <span className="buy-spinner" />
            </div>
            <div className="buy-title" role="status" aria-live="polite">
              <h2>결제하고 있어요</h2>
              <p className="muted">창을 닫지 말고 잠깐만 기다려 주세요.</p>
            </div>
            <ol className="co-progress">
              {PAY_STAGES.map((s, i) => (
                <li key={s} className={i < stage ? 'done' : i === stage ? 'on' : ''}>
                  <span className="co-progress-dot">{i < stage ? <Check size={13} strokeWidth={3.4} /> : null}</span>
                  {s}
                </li>
              ))}
            </ol>
            <div className="co-bar" aria-hidden>
              <span style={{ width: `${Math.round(((stage + 0.6) / PAY_STAGES.length) * 100)}%` }} />
            </div>
          </>
        )}

        {step === 'done' && next && (
          <Done plan={plan} next={next} isReset={isReset} extend={extend} title={title} price={price} method={method} paidAt={paidAt!} onClose={onClose} />
        )}

        {step === 'error' && (
          <>
            <div className="buy-hero" aria-hidden>
              <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={120} still equip={j.equip} />
            </div>
            <div className="buy-title" role="alert">
              <h2>결제하지 못했어요</h2>
              <p className="muted">{error} 돈은 나가지 않았어요.</p>
            </div>
            <button className="btn btn--primary btn--lg" onClick={pay}>
              다시 결제하기
            </button>
            <button className="btn btn--ghost" onClick={() => setStep('method')}>
              결제 수단 바꾸기
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** 끝 화면: 체크가 그려지고, 이용권이 켜진 모습과 영수증을 보여 준다 */
function Done({ plan, next, isReset, extend, title, price, method, paidAt, onClose }: { plan: PlanInfo; next: PlanInfo; isReset: boolean; extend: boolean; title: string; price: number; method: PayMethod; paidAt: Date; onClose: () => void }) {
  const j = useJourney();
  const before = isSubscribed(plan) ? energyOf(plan) : 0;
  const after = energyOf(next);
  const [fill, setFill] = useState(isReset ? 0 : before);
  useEffect(() => {
    const t = window.setTimeout(() => setFill(after), 450);
    return () => window.clearTimeout(t);
  }, [after]);
  const nextTitle = plan.products.plans.find((p) => p.id === next.plan)?.title;
  const room = next.limitInterviews !== undefined ? interviewsLabel(next.limitInterviews) : null;
  const was = plan.limitInterviews !== undefined ? interviewsLabel(plan.limitInterviews) : null;

  return (
    <>
      <div className="co-done-hero" aria-hidden>
        <span className="co-ring" />
        <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={128} happy equip={j.equip} />
        <svg className="co-check" viewBox="0 0 52 52">
          <circle cx="26" cy="26" r="24" />
          <path d="M15 27l7 7 15-16" />
        </svg>
      </div>
      <div className="buy-title" role="status">
        <h2>{isReset ? '리셋권을 받았어요' : extend ? `${title}을 한 달 늘렸어요` : `${title}을 시작했어요`}</h2>
        <p className="muted">{isReset ? '햄스터가 지치면 꺼내 쓰세요.' : '이용권이 켜졌어요. 이제 AI 코치와 바로 연습할 수 있어요.'}</p>
      </div>

      {!isReset && nextTitle && (
        <div className="co-pass">
          <div className="co-pass-head">
            <ShieldCheck size={18} />
            <strong>{nextTitle} 이용권</strong>
            <span className="plan-badge">켜짐</span>
          </div>
          <div className="co-pass-bar" aria-hidden>
            <span style={{ width: `${fill}%` }} />
          </div>
          <p className="small">
            {room && was && was !== room && !isSubscribed(plan) ? (
              <>
                이번 주 몫이 <s>{was}</s>에서 <b>{room}</b>으로 늘었어요
              </>
            ) : room ? (
              <>
                이번 주에 <b>{room}</b> 할 수 있어요
              </>
            ) : (
              '이번 주 햄스터 힘이 가득 찼어요'
            )}
          </p>
          {next.subUntil && <p className="muted small">다음 결제일은 {dateLabel(new Date(next.subUntil))}이에요</p>}
        </div>
      )}
      {isReset && (
        <div className="co-pass">
          <div className="co-pass-head">
            <BatteryCharging size={18} />
            <strong>갖고 있는 리셋권</strong>
            <span className="plan-badge">{next.tickets}장</span>
          </div>
        </div>
      )}

      <dl className="co-receipt">
        <div>
          <dt>상품</dt>
          <dd>{title}</dd>
        </div>
        <div>
          <dt>결제 수단</dt>
          <dd>{methodLabel(method)} ({STORE_NAME})</dd>
        </div>
        <div>
          <dt>결제 시각</dt>
          <dd>{timeLabel(paidAt)}</dd>
        </div>
        <div className="co-receipt-total">
          <dt>결제 금액</dt>
          <dd>{won(price)}</dd>
        </div>
      </dl>
      <p className="co-virtual">
        <CircleAlert size={16} /> 실제로 나간 돈은 0원이에요. 결제 내역은 AI와 구독 화면에서 볼 수 있어요.
      </p>
      <button className="btn btn--primary btn--lg" onClick={onClose}>
        확인
      </button>
    </>
  );
}
