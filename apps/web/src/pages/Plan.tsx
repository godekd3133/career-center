import { useState } from 'react';
import { ArrowLeft, BatteryCharging, Check, KeyRound, PowerOff, Zap, type LucideIcon } from 'lucide-react';
import type { ProviderId } from '@cc/core';
import { EnergyGauge } from '../components/Energy.tsx';
import { PurchaseSheet } from '../components/Purchase.tsx';
import { useProviders } from '../components/ProviderPicker.tsx';
import { isSubscribed, roomLabel, spendResetTicket, usePlan, won, type PlanInfo, type ProductId, type Tier } from '../lib/plan.ts';
import { useSettings } from '../lib/store.ts';
import { toast } from '../lib/celebrate.ts';

const PLAN_NOTE: Record<Tier, string> = {
  lite: '가끔 면접 질문을 받아 보고 싶을 때',
  plus: '한 회사를 꾸준히 준비할 때',
  pro: '여러 회사를 한꺼번에 준비할 때',
};

const OPTION_ICON: Record<ProviderId, LucideIcon> = {
  'anthropic-api': Zap,
  'claude-subscription': KeyRound,
  'chatgpt-subscription': KeyRound,
  demo: PowerOff,
};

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
              ? `${plan.products.plans.find((p) => p.id === plan.plan)?.title} 플랜을 쓰고 있어요.${plan.subUntil ? ` ${new Date(plan.subUntil).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}에 다음 결제가 있어요.` : ''}`
              : plan.welcome
                ? '처음 일주일은 넉넉하게 무료로 써 보세요. 그 뒤로는 매주 조금씩 무료로 채워져요.'
                : '구독하지 않아도 매주 조금씩 무료로 채워져요.'}
          </p>
        )}
        {!ours && settings.provider !== 'demo' && <p className="muted small">내 구독으로 쓰고 있어서 햄스터 힘이 줄지 않아요.</p>}
        {settings.provider === 'demo' && <p className="muted small">아래에서 AI를 고르면 질문 만들기와 답변 봐 주기를 다시 써요.</p>}
      </section>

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
          <p className="muted small">구독하지 않아도 조금씩 무료로 써요. 구독하면 한 주 햄스터 힘이 더 넉넉해져요.</p>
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
                    <Check size={15} className="plan-check" /> 한 주 햄스터 힘 <b>{roomLabel(p, plan.products.plans)}</b>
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

          <p className="muted small">{plan.purchaseOpen ? '지금은 테스트 결제예요. 실제로 돈이 나가지 않아요.' : '결제는 곧 열려요.'}</p>
          {buying && <PurchaseSheet plan={plan} product={buying} onClose={() => setBuying(null)} onBought={onBought} />}
        </div>
      )}
    </div>
  );
}
