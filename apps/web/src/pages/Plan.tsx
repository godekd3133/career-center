import { useState } from 'react';
import { ArrowLeft, BatteryCharging, Check } from 'lucide-react';
import { EnergyGauge } from '../components/Energy.tsx';
import { PurchaseSheet } from '../components/Purchase.tsx';
import { formatTokens, isSubscribed, spendResetTicket, usePlan, won, type PlanInfo, type ProductId, type Tier } from '../lib/plan.ts';
import { useSettings } from '../lib/store.ts';
import { toast } from '../lib/celebrate.ts';

const PLAN_NOTE: Record<Tier, string> = {
  lite: '가끔 면접 질문을 받아 보고 싶을 때',
  plus: '한 회사를 꾸준히 준비할 때',
  pro: '여러 회사를 한꺼번에 준비할 때',
};

/** 커리어센터 구독: 햄스터 힘 게이지, 라이트, 플러스, 프로 플랜, 주간 한도 리셋권 */
export function PlanPage() {
  const { plan, error, reload } = usePlan();
  const [settings, setSettings] = useSettings();
  const [buying, setBuying] = useState<ProductId | null>(null);
  const [busy, setBusy] = useState(false);

  // 구독을 시작하면 커리어센터 AI로 바꿔 둔다
  const onBought = (next: PlanInfo) => {
    if (isSubscribed(next) && settings.provider !== 'anthropic-api') setSettings({ ...settings, provider: 'anthropic-api', providerChosen: true });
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

  return (
    <div className="page narrow">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <h1>커리어센터 구독</h1>
      <p className="lead">구독하지 않아도 AI 코치를 조금씩 무료로 써요. 구독하면 더 많이 써요. 햄스터 힘은 한 주 동안 쓸 수 있는 AI 양이에요.</p>
      {error && (
        <div className="alert">
          {error} <button className="btn btn--sm" onClick={reload}>다시 확인</button>
        </div>
      )}
      {!plan && !error && <p className="muted">구독 상태를 확인하고 있어요</p>}
      {plan && (
        <>
          {!isSubscribed(plan) && plan.limitTokens > 0 && (
            <section className="card">
              <EnergyGauge plan={plan} big />
              <p className="muted small center">
                {plan.welcome ? '처음 일주일은 넉넉하게 무료로 써 보세요. 그 뒤로는 매주 조금씩 무료로 채워져요.' : '구독하지 않아도 매주 조금씩 무료로 채워져요. 더 많이 쓰려면 플랜을 골라 주세요.'}
              </p>
            </section>
          )}
          {isSubscribed(plan) && (
            <section className="card">
              <EnergyGauge plan={plan} big />
              <p className="muted small center">
                {plan.products.plans.find((p) => p.id === plan.plan)?.title} 플랜을 쓰고 있어요.
                {plan.subUntil && ` ${new Date(plan.subUntil).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}에 다음 결제가 있어요.`}
              </p>
            </section>
          )}

          <h2>플랜 고르기</h2>
          <div className="plan-list">
            {plan.products.plans.map((p) => {
              const mine = plan.plan === p.id;
              return (
                <section key={p.id} className={`card plan-card plan-card--${p.id} ${mine ? 'plan-card--on' : ''}`}>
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
                    <Check size={15} className="plan-check" /> 한 주에 <b>{formatTokens(p.weeklyTokens)} 토큰</b>
                  </p>
                  <button className={`btn ${mine ? '' : 'btn--primary'}`} onClick={() => setBuying(p.id)}>
                    {mine ? '한 달 더 늘리기' : isSubscribed(plan) ? `${p.title}로 바꾸기` : `${p.title} 시작하기`}
                  </button>
                </section>
              );
            })}
          </div>

          <section className="card plan-card">
            <div className="section-head">
              <h3>
                <BatteryCharging size={20} /> {plan.products.reset.title}
              </h3>
              <p className="plan-price">{won(plan.products.reset.price)}</p>
            </div>
            <p className="muted">햄스터가 지쳤을 때 쓰면 이번 주 힘이 바로 가득 차요. 면접 직전 주에 든든해요.</p>
            <p className="small">갖고 있는 리셋권 {plan.tickets}장</p>
            <div className="row">
              <button className="btn btn--primary" onClick={() => setBuying('reset')}>
                리셋권 사기
              </button>
              <button className="btn" onClick={applyTicket} disabled={busy || plan.tickets === 0 || !isSubscribed(plan) || plan.usedTokens === 0}>
                지금 쓰기
              </button>
            </div>
            {!isSubscribed(plan) && <p className="muted small">리셋권은 구독 중에 쓸 수 있어요.</p>}
          </section>

          <p className="muted small">
            {plan.purchaseOpen ? '지금은 테스트 결제예요. 실제로 돈이 나가지 않아요.' : '결제는 곧 열려요.'} 쓰고 있는 Claude나 ChatGPT 구독이 있으면 <a href="#/me/settings">설정</a>에서 골라 쓸 수도 있어요.
          </p>
          {buying && <PurchaseSheet plan={plan} product={buying} onClose={() => setBuying(null)} onBought={onBought} />}
        </>
      )}
    </div>
  );
}
