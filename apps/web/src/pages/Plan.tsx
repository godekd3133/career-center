import { useEffect, useState } from 'react';
import { ArrowLeft, BatteryCharging, Check, CreditCard, KeyRound, Landmark, PowerOff, Smartphone, Wallet, Zap, type LucideIcon } from 'lucide-react';
import type { ProviderId } from '@cc/core';
import { EnergyGauge } from '../components/Energy.tsx';
import { PurchaseSheet } from '../components/Purchase.tsx';
import { useProviders } from '../components/ProviderPicker.tsx';
import { Dialog } from '../components/Dialog.tsx';
import { cancelPlan, fetchOrders, isSubscribed, PLAN_EVENT, refundOrder, resumePlan, roomLabel, spendResetTicket, usePlan, won, type Order, type PlanInfo, type ProductId, type Tier } from '../lib/plan.ts';
import { methodLabel, STORE_MANAGES_SUBSCRIPTION, STORE_NAME, type PayMethod } from '../lib/payments.ts';
import '../components/checkout.css';
import { useSettings } from '../lib/store.ts';
import { toast } from '../lib/celebrate.ts';
import { SlideDeck } from '../components/unfold/SlideDeck.tsx';
import { InfoSheet } from '../components/unfold/InfoSheet.tsx';
import { MenuList } from '../components/MenuList.tsx';

const PLAN_NOTE: Record<Tier, string> = {
  lite: '면접이 잡힌 한 달, 가볍게 준비할 때',
  plus: '면접 준비하는 한 달, 매일 연습하고 싶을 때',
  pro: '여러 회사 면접을 한 달에 몰아서 준비할 때',
};

const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });

const OPTION_ICON: Record<ProviderId, LucideIcon> = {
  'anthropic-api': Zap,
  'claude-subscription': KeyRound,
  'chatgpt-subscription': KeyRound,
  demo: PowerOff,
};

const METHOD_ICON: Record<PayMethod, LucideIcon> = { card: CreditCard, easy: Wallet, transfer: Landmark, phone: Smartphone };
const whenLabel = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** 결제 내역과 결제 취소(가상 환불). 가장 최근 결제만 7일 안에 취소할 수 있다 */
function OrderHistory() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () =>
    fetchOrders()
      .then((o) => {
        setOrders(o);
        setError('');
      })
      .catch((e: Error) => setError(e.message));
  useEffect(() => {
    void load();
    const on = () => void load();
    window.addEventListener(PLAN_EVENT, on);
    return () => window.removeEventListener(PLAN_EVENT, on);
  }, []);

  const refund = async () => {
    if (!asking) return;
    setBusy(true);
    try {
      const next = await refundOrder(asking.id);
      setAsking(null);
      toast('결제를 취소했어요', asking.product === 'reset' ? '리셋권 한 장을 돌려놨어요' : next.plan === 'free' ? '결제 전처럼 무료로 돌아갔어요' : '결제 전 플랜으로 돌아갔어요');
    } catch (e) {
      toast('결제를 취소하지 못했어요', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (error) return <div className="alert">{error} <button className="btn btn--sm" onClick={() => void load()}>다시 확인</button></div>;
  if (!orders) return null;
  return (
    <section className="card">
      <div className="section-head">
        <h3>결제 내역</h3>
        <span className="muted small">{STORE_NAME}</span>
      </div>
      {orders.length === 0 ? (
        <p className="muted small">아직 결제한 적이 없어요.</p>
      ) : (
        <div className="orders">
          {orders.map((o, i) => {
            const Icon = METHOD_ICON[o.method] ?? CreditCard;
            return (
              <div key={o.id} className={`order ${o.refundedAt ? 'order--refunded' : ''}`} style={{ animationDelay: `${i * 40}ms` }}>
                <span className="order-icon" aria-hidden>
                  <Icon size={18} />
                </span>
                <div className="order-body">
                  <strong>{o.title}</strong>
                  <span className="muted small">
                    {whenLabel(o.at)}, {methodLabel(o.method)}
                  </span>
                </div>
                <div className="order-side">
                  <span className="order-price">{won(o.price)}</span>
                  {o.refundedAt ? (
                    <span className="order-tag">취소했어요</span>
                  ) : o.refundable ? (
                    <button className="link-btn small" onClick={() => setAsking(o)}>
                      결제 취소
                    </button>
                  ) : (
                    <span className="order-tag">결제 완료</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="muted small">가장 최근 결제는 7일 안에 취소할 수 있어요. 리셋권은 쓰기 전에만 취소돼요.</p>
      {asking && (
        <Dialog backdrop="sheet-wrap" className="sheet buy-sheet" label="결제 취소" onClose={busy ? undefined : () => setAsking(null)} closeOnBackdrop={!busy}>
          <span className="sheet-grip" aria-hidden />
          <div className="buy-title">
            <h2>결제를 취소할까요?</h2>
            <p className="muted">
              {asking.title} 결제를 되돌려요. {asking.product === 'reset' ? '리셋권 한 장이 빠져요.' : '이용권은 결제하기 전 상태로 돌아가요.'}
            </p>
          </div>
          <p className="co-virtual">가상 결제라 돌려받을 돈은 없고, 이용권만 되돌아가요.</p>
          <button className="btn btn--primary btn--lg" onClick={refund} disabled={busy}>
            {busy ? '취소하고 있어요' : '결제 취소하기'}
          </button>
          <button className="btn btn--ghost" onClick={() => setAsking(null)} disabled={busy}>
            닫기
          </button>
        </Dialog>
      )}
    </section>
  );
}

/**
 * AI와 구독: 어떤 AI로 연습할지 고르고, 커리어센터 AI를 고르면 햄스터 힘과 플랜, 리셋권까지 한 화면에서 본다.
 * 예전 설정의 "AI 고르기"와 "커리어센터 구독" 화면을 합쳤다.
 */
export function PlanPage() {
  const { plan, error, reload } = usePlan();
  const providers = useProviders();
  const [settings, setSettings] = useSettings();
  const [buying, setBuying] = useState<ProductId | null>(null);
  const [busy, setBusy] = useState(false);
  const [askCancel, setAskCancel] = useState(false);
  const [sheet, setSheet] = useState<'reset' | 'orders' | null>(null);
  const choose = (provider: ProviderId) => setSettings({ ...settings, provider, providerChosen: true });
  const ours = settings.provider === 'anthropic-api';

  // 구독을 시작하면 커리어센터 AI로 바꿔 둔다
  const onBought = (next: PlanInfo) => {
    if (isSubscribed(next) && !ours) choose('anthropic-api');
  };
  const applyTicket = async () => {
    setBusy(true);
    try {
      await spendResetTicket();
      toast('햄스터 힘이 가득 찼어요', '이번 주 남은 연습도 힘내요');
    } catch (e) {
      toast('리셋하지 못했어요', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // 해지는 확인 한 번으로 끝낸다. 해지해도 만료일까지 쓰고, 만료 전이면 결제 없이 다시 켠다
  const cancel = async () => {
    setBusy(true);
    try {
      const next = await cancelPlan();
      setAskCancel(false);
      toast('구독을 해지했어요', next.subUntil ? `${dayLabel(next.subUntil)}까지는 그대로 쓸 수 있어요` : '');
    } catch (e) {
      toast('해지하지 못했어요', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const resume = async () => {
    setBusy(true);
    try {
      const next = await resumePlan();
      toast('구독을 다시 이어 가요', next.subUntil ? `${dayLabel(next.subUntil)}에 다음 결제가 있어요` : '');
    } catch (e) {
      toast('다시 켜지 못했어요', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const mySub = plan && isSubscribed(plan) ? plan.products.plans.find((p) => p.id === plan.plan) : undefined;
  const renews = plan?.renews !== false;

  // 커리어센터 AI를 맨 위에 둔다
  const options = (providers.list ?? []).filter((p) => p.available || p.id !== 'anthropic-api').sort((a, b) => Number(b.id === 'anthropic-api') - Number(a.id === 'anthropic-api'));
  const current = options.find((p) => p.id === settings.provider);

  return (
    <div className="page narrow ai-plan">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <h1>AI와 구독</h1>

      <section className={`card ai-now ${ours ? 'ai-now--ours' : ''}`}>
        <span className="eyebrow">지금 쓰는 AI</span>
        <strong className="ai-now-name">{settings.provider === 'demo' ? 'AI 없이 쓰는 중' : current?.label ?? '확인하고 있어요'}</strong>
        {ours && plan && plan.limitTokens > 0 && <EnergyGauge plan={plan} big />}
        {ours && plan && (
          <p className="muted small">
            {isSubscribed(plan)
              ? `${mySub?.title} 플랜을 쓰고 있어요.${plan.subUntil ? (renews ? ` ${dayLabel(plan.subUntil)}에 다음 결제가 있어요.` : ` ${dayLabel(plan.subUntil)}까지 쓸 수 있어요.`) : ''}`
              : plan.welcome
                ? '처음 일주일은 넉넉하게 무료로 써 보세요. 그 뒤로는 매주 조금씩 무료로 채워져요.'
                : '구독하지 않아도 매주 조금씩 무료로 채워져요.'}
          </p>
        )}
        {!ours && settings.provider !== 'demo' && <p className="muted small">내 구독으로 쓰고 있어서 햄스터 힘이 줄지 않아요.</p>}
        {settings.provider === 'demo' && <p className="muted small">아래에서 AI를 고르면 질문 만들기와 답변 봐 주기를 다시 써요.</p>}
      </section>

      {plan && mySub && (
        <section className="card plan-card my-sub">
          <div className="section-head">
            <div>
              <span className="eyebrow">내 구독</span>
              <h3>{mySub.title} 플랜</h3>
            </div>
            <p className="plan-price">
              <small>월</small> {won(mySub.price)}
            </p>
          </div>
          <p className="muted small">
            {plan.subUntil && (renews ? `${dayLabel(plan.subUntil)}에 다음 결제가 있어요. 면접이 끝나면 언제든 해지할 수 있어요.` : `해지했어요. ${dayLabel(plan.subUntil)}까지는 그대로 쓰고, 그 뒤로는 결제하지 않아요.`)}
          </p>
          {STORE_MANAGES_SUBSCRIPTION ? (
            <>
              <a className="btn" href="https://apps.apple.com/account/subscriptions" target="_blank" rel="noreferrer">
                구독 해지하기
              </a>
              <p className="muted small">앱스토어 구독 관리에서 해지하고, 다시 켤 수 있어요.</p>
            </>
          ) : renews ? (
            <button className="btn" onClick={() => setAskCancel(true)} disabled={busy}>
              구독 해지하기
            </button>
          ) : (
            <button className="btn btn--primary" onClick={resume} disabled={busy}>
              다시 구독하기
            </button>
          )}
          {!renews && <p className="muted small">만료일 전에 다시 켜면 결제 없이 그대로 이어져요.</p>}
        </section>
      )}
      {askCancel && plan?.subUntil && (
        <Dialog backdrop="sheet-wrap" className="sheet buy-sheet" label="구독 해지" onClose={busy ? undefined : () => setAskCancel(false)} closeOnBackdrop={!busy}>
          <span className="sheet-grip" aria-hidden />
          <div className="buy-title">
            <h2>구독을 해지할까요?</h2>
            <p className="muted">남은 기간인 {dayLabel(plan.subUntil)}까지는 그대로 쓸 수 있어요. 그 뒤로는 결제하지 않아요.</p>
          </div>
          <button className="btn btn--primary btn--lg" onClick={cancel} disabled={busy}>
            해지하기
          </button>
          <button className="btn btn--ghost" onClick={() => setAskCancel(false)} disabled={busy}>
            닫기
          </button>
        </Dialog>
      )}

      <h2>어떤 AI로 연습할까요?</h2>
      {providers.error ? (
        <div className="alert">
          {providers.error} <button className="btn btn--sm" onClick={providers.reload}>다시 확인</button>
        </div>
      ) : !providers.list ? (
        <p className="muted">쓸 수 있는 AI를 확인하고 있어요</p>
      ) : (
        <div className="ai-options" role="radiogroup" aria-label="쓸 AI">
          {[...options, { id: 'demo' as const, label: 'AI 없이 쓰기', detail: '연습 문제만 풀고 기록을 남겨요', available: true, webResearch: false }].map((p) => {
            const Icon = OPTION_ICON[p.id] ?? KeyRound;
            const on = settings.provider === p.id;
            return (
              <button key={p.id} role="radio" aria-checked={on} disabled={!p.available} className={`ai-option ai-option--${p.id} ${on ? 'on' : ''}`} onClick={() => choose(p.id)}>
                <span className="ai-option-icon" aria-hidden>
                  <Icon size={20} strokeWidth={2.4} />
                </span>
                <span className="ai-option-body">
                  <strong>
                    {p.label}
                    {p.id === 'anthropic-api' && <span className="plan-badge plan-badge--soft">추천</span>}
                  </strong>
                  <span className="muted small">{p.detail}</span>
                  {p.available && p.id !== 'demo' && <span className="small">{p.webResearch ? '회사 채용 페이지까지 찾아봐요' : '웹 검색은 하지 않아요'}</span>}
                </span>
                <span className="ai-option-check" aria-hidden>
                  {on && <Check size={16} strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <div className="alert">
          {error} <button className="btn btn--sm" onClick={reload}>다시 확인</button>
        </div>
      )}
      {plan && options.some((p) => p.id === 'anthropic-api') && (
        <div className={`ai-plans ${ours ? '' : 'ai-plans--dim'}`}>
          <h2>커리어센터 AI 플랜</h2>
          <p className="muted small">면접이 잡힌 달에만 구독하고, 끝나면 바로 해지해도 돼요. 해지해도 남은 기간은 그대로 써요.</p>
          <p className="muted small">구독하지 않아도 매주 조금씩 무료로 써요.</p>
          {/* 플랜 셋을 세로로 쌓지 않고 한 장씩 넘겨 본다. 쓰는 중인 플랜, 없으면 추천(플러스)부터 */}
          <SlideDeck
            label="커리어센터 AI 플랜"
            chips
            className="plan-deck"
            start={Math.max(0, plan.products.plans.findIndex((p) => (isSubscribed(plan) ? plan.plan === p.id : p.id === 'plus')))}
            slides={plan.products.plans.map((p) => {
              const mine = plan.plan === p.id;
              return {
                key: p.id,
                label: p.title,
                body: (
            <section className={`card plan-card plan-card--${p.id} ${mine ? 'plan-card--on' : ''}`}>
              <div className="section-head">
                <div>
                  <h3>
                    {p.title}
                    {mine && <span className="plan-badge">쓰는 중</span>}
                    {!mine && p.id === 'plus' && <span className="plan-badge plan-badge--soft">추천</span>}
                  </h3>
                  <p className="muted small">{PLAN_NOTE[p.id]}</p>
                </div>
                <p className="plan-price">
                  <small>월</small> {won(p.price)}
                </p>
              </div>
              <div className="plan-meter" aria-hidden>
                <span style={{ width: `${Math.max(8, Math.round((p.weeklyTokens / Math.max(...plan.products.plans.map((x) => x.weeklyTokens))) * 100))}%` }} />
              </div>
              <p className="small">
                <Check size={15} className="plan-check" /> 한 주에 <b>{roomLabel(p, plan.products.plans)}</b>
              </p>
              <button className={`btn ${mine ? '' : 'btn--primary'}`} onClick={() => setBuying(p.id)}>
                {mine ? '한 달 더 늘리기' : isSubscribed(plan) ? `${p.title}로 바꾸기` : `${p.title} 시작하기`}
              </button>
            </section>
                ),
              };
            })}
          />

          <p className="muted small">{plan.purchaseOpen ? '지금은 가상 결제예요. 실제로 돈이 나가지 않아요.' : '결제는 곧 열려요.'}</p>
          {/* 리셋권과 결제 내역은 늘 볼 일이 아니라 한 줄씩만 두고, 누르면 아래 창에서 본다 */}
          <MenuList
            rows={[
              { key: 'reset', title: plan.products.reset.title, sub: '구독 중에 햄스터가 지쳤을 때 이번 주 힘을 바로 채워요', value: `${plan.tickets}장`, icon: <BatteryCharging size={18} />, onClick: () => setSheet('reset') },
              { key: 'orders', title: '결제 내역', sub: '가장 최근 결제는 7일 안에 취소할 수 있어요', onClick: () => setSheet('orders') },
            ]}
          />
          {sheet === 'reset' && (
            <InfoSheet title={plan.products.reset.title} sub={won(plan.products.reset.price)} onClose={() => setSheet(null)}>
            <p className="muted">구독 중에 햄스터가 지쳤을 때 쓰면 이번 주 힘이 바로 가득 차요. 면접 바로 전 주에 든든해요.</p>
            <p className="small">갖고 있는 리셋권 {plan.tickets}장</p>
            <div className="row">
              <button className="btn btn--primary" onClick={() => setBuying('reset')} disabled={!isSubscribed(plan)}>
                리셋권 사기
              </button>
              <button className="btn" onClick={applyTicket} disabled={busy || plan.tickets === 0 || !isSubscribed(plan) || plan.usedTokens === 0}>
                지금 쓰기
              </button>
            </div>
            {!isSubscribed(plan) && <p className="muted small">리셋권은 구독 중에 사고 쓸 수 있어요.</p>}
            </InfoSheet>
          )}
          {sheet === 'orders' && (
            <InfoSheet title="결제 내역" onClose={() => setSheet(null)}>
              <div className="orders-in-sheet">
                <OrderHistory />
              </div>
            </InfoSheet>
          )}
          {buying && <PurchaseSheet plan={plan} product={buying} onClose={() => setBuying(null)} onBought={onBought} />}
        </div>
      )}
    </div>
  );
}
