import { useEffect, useState } from 'react';
import { payInStore, type PayMethod } from './payments.ts';

/**
 * 커리어센터 구독: 커리어센터 AI의 주간 사용량(햄스터 힘)과 한도 리셋권.
 * 이 기기의 이용권은 서버가 서명해 준 값이고, 이 기기에만 저장한다.
 */

const PASS_KEY = 'cc.pass.v1';
/** 사용량이 바뀌었을 수 있을 때 (AI를 쓴 뒤, 구매 뒤) */
export const PLAN_EVENT = 'cc:plan';
/** 주간 한도를 다 써서 AI 요청이 막혔을 때 */
export const TIRED_EVENT = 'cc:tired';

export type Tier = 'lite' | 'plus' | 'pro';
export type ProductId = Tier | 'reset';

export interface PlanProduct {
  id: Tier;
  title: string;
  price: number;
  weeklyTokens: number;
  /** 한 주 몫으로 모의면접 몇 번을 하는지 (예전 서버에는 없다) */
  weeklyInterviews?: number;
}

export interface PlanInfo {
  plan: 'free' | Tier;
  /** 구독하지 않은 기기의 첫 주라 무료로 쓸 수 있는 양이 넉넉한지 */
  welcome: boolean;
  subUntil: string | null;
  /** 만료일에 다음 결제가 이어지는지. 해지했으면 false (예전 서버에는 없다) */
  renews?: boolean;
  limitTokens: number;
  usedTokens: number;
  leftTokens: number;
  /** 남은 몫으로 모의면접 몇 번을 하는지 (예전 서버에는 없다) */
  leftInterviews?: number;
  limitInterviews?: number;
  resetAt: string;
  tickets: number;
  products: { plans: PlanProduct[]; reset: { id: 'reset'; title: string; price: number } };
  purchaseOpen: boolean;
}

export function storedPass(): string | null {
  try {
    return localStorage.getItem(PASS_KEY);
  } catch {
    return null;
  }
}

let issuing: Promise<string> | null = null;
/** 이 기기의 이용권. 없으면 서버에서 새로 받는다 (구독하지 않아도 무료 몫을 쓰려면 필요하다) */
export async function ensurePass(): Promise<string> {
  const have = storedPass();
  if (have) return have;
  issuing ??= fetch('/api/plan/pass', { method: 'POST' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('서버에 연결하지 못했어요. 잠시 후 다시 해 주세요.'))))
    .then(({ pass }: { pass: string }) => {
      try {
        localStorage.setItem(PASS_KEY, pass);
      } catch {
        // 저장하지 못하면 이번 실행 동안만 쓴다
      }
      return pass;
    })
    .finally(() => (issuing = null));
  return issuing;
}

async function call<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const pass = await ensurePass();
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers: { ...(init.headers ?? {}), 'content-type': 'application/json', 'x-cc-pass': pass } });
  } catch {
    throw new Error('서버에 연결하지 못했어요. 잠시 후 다시 해 주세요.');
  }
  const data = await res.json().catch(() => ({}));
  // 서버 비밀값이 바뀌어 이용권이 맞지 않으면 새로 받는다
  if (res.status === 401 && retry) {
    try {
      localStorage.removeItem(PASS_KEY);
    } catch {
      // 지우지 못하면 그대로 둔다
    }
    return call(path, init, false);
  }
  if (!res.ok) throw new Error((data as { error?: string }).error || '요청을 처리하지 못했어요. 다시 한 번 해 주세요.');
  return data as T;
}

export const fetchPlan = () => call<PlanInfo>('/api/plan');

/** 스토어에서 결제하고(지금은 가상 결제), 서버가 영수증을 확인하면 상품을 받는다 */
export async function buy(product: ProductId, method: PayMethod = 'card', onStage?: (i: number) => void): Promise<PlanInfo> {
  const paid = await payInStore(product, method, onStage);
  const state = await call<PlanInfo>('/api/plan/buy', { method: 'POST', body: JSON.stringify({ product, ...paid }) });
  window.dispatchEvent(new Event(PLAN_EVENT));
  return state;
}

/** 구독 해지(다음 결제 끄기). 해지해도 만료일까지는 그대로 쓴다 */
export async function cancelPlan(): Promise<PlanInfo> {
  const state = await call<PlanInfo>('/api/plan/cancel', { method: 'POST', body: '{}' });
  window.dispatchEvent(new Event(PLAN_EVENT));
  return state;
}

/** 해지한 구독을 만료 전에 다시 켠다 (결제하지 않는다) */
export async function resumePlan(): Promise<PlanInfo> {
  const state = await call<PlanInfo>('/api/plan/resume', { method: 'POST', body: '{}' });
  window.dispatchEvent(new Event(PLAN_EVENT));
  return state;
}

export interface Order {
  id: string;
  product: ProductId;
  title: string;
  price: number;
  method: PayMethod;
  at: string;
  refundedAt: string | null;
  refundable: boolean;
}

/** 결제 내역 (새 것이 앞) */
export const fetchOrders = () => call<{ orders: Order[] }>('/api/plan/history').then((r) => r.orders);

/** 결제 취소(가상 환불). 가장 최근 결제만 7일 안에 되돌린다 */
export async function refundOrder(orderId: string): Promise<PlanInfo> {
  const state = await call<PlanInfo>('/api/plan/refund', { method: 'POST', body: JSON.stringify({ orderId }) });
  window.dispatchEvent(new Event(PLAN_EVENT));
  return state;
}

export async function spendResetTicket(): Promise<void> {
  await call('/api/plan/reset', { method: 'POST', body: '{}' });
  window.dispatchEvent(new Event(PLAN_EVENT));
}

/**
 * 지금 구독 상태. AI를 쓰거나 구매하면 다시 읽는다.
 * quiet면 이용권이 아직 없는 기기에서는 서버에 묻지 않는다 (모든 화면에 붙는 작은 게이지용)
 */
export function usePlan({ quiet = false } = {}): { plan: PlanInfo | null; error: string; reload: () => void } {
  const [plan, setPlan] = useState<PlanInfo | null>(null);
  const [error, setError] = useState('');
  const reload = () => {
    if (quiet && !storedPass()) return;
    fetchPlan()
      .then((p) => {
        setPlan(p);
        setError('');
      })
      .catch((e: Error) => setError(e.message));
  };
  useEffect(() => {
    reload();
    window.addEventListener(PLAN_EVENT, reload);
    return () => window.removeEventListener(PLAN_EVENT, reload);
  }, []);
  return { plan, error, reload };
}

/** 남은 힘 0~100 */
export function energyOf(p: Pick<PlanInfo, 'limitTokens' | 'leftTokens'>): number {
  if (!p.limitTokens) return 0;
  return Math.max(0, Math.min(100, Math.round((p.leftTokens / p.limitTokens) * 100)));
}

/** 모의면접 횟수를 쉬운 말로: "모의면접 약 9번" */
export function interviewsLabel(n: number): string {
  return n >= 1 ? `모의면접 약 ${Math.floor(n)}번` : '모의면접 1번';
}

/**
 * 이번 주 남은 몫을 모의면접 횟수로: "모의면접 약 9번 더 할 수 있어요".
 * 조금이라도 남았으면 1번은 끝까지 할 수 있다 (시작한 면접은 몫이 떨어져도 서버가 마치게 해 준다)
 */
export function leftLabel(p: Pick<PlanInfo, 'leftTokens' | 'leftInterviews'>): string | null {
  if (p.leftTokens <= 0) return '이번 주 AI 연습을 다 썼어요';
  if (p.leftInterviews === undefined) return null;
  return `${interviewsLabel(p.leftInterviews)} 더 할 수 있어요`;
}

/** 플랜이 쓸 수 있는 양을 모의면접 횟수로 말한다: "모의면접 약 11번". 예전 서버면 가장 작은 플랜에 견준다: "라이트의 3배" */
export function roomLabel(p: PlanProduct, plans: PlanProduct[]): string {
  if (p.weeklyInterviews !== undefined) return interviewsLabel(p.weeklyInterviews);
  const base = plans.reduce((a, b) => (b.weeklyTokens < a.weeklyTokens ? b : a), p);
  if (base.id === p.id) return '가볍게 연습할 만큼';
  const x = Math.round((p.weeklyTokens / base.weeklyTokens) * 10) / 10;
  return `${base.title}의 ${String(x).replace(/\.0$/, '')}배`;
}

/** "월요일 0시" 같은 다음 리셋 시각 */
export function resetLabel(iso: string): string {
  const d = new Date(iso);
  const days = Math.ceil((d.getTime() - Date.now()) / 86_400_000);
  const when = d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
  return days <= 1 ? `내일 0시` : `${when} 0시`;
}

export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

export const isSubscribed = (p: PlanInfo): p is PlanInfo & { plan: Tier } => p.plan !== 'free';
