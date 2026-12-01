import type { ProductId } from './plan.ts';

/**
 * 인앱결제 자리.
 * 지금은 가상 결제다: 결제사 결제창 대신 몇 단계를 천천히 보여 준 뒤 가상 영수증을 만든다. 실제로 돈이 나가지 않는다.
 * 결제 수단은 종류(카드, 간편결제 등)만 고르고, 카드 번호나 개인 정보는 받지도 저장하지도 않는다.
 * 나중에 App Store(StoreKit)와 Google Play 결제를 붙일 때 이 파일만 바꾸고,
 * 서버 /api/plan/buy가 그 스토어의 영수증을 확인하게 한다. 구매 복원도 그때 함께 만든다.
 */

export type PayMethod = 'card' | 'easy' | 'transfer' | 'phone';

export interface StoreReceipt {
  store: 'test';
  receipt: string;
  method: PayMethod;
}

export const STORE_NAME = '가상 결제';

export const PAY_METHODS: { id: PayMethod; label: string; detail: string }[] = [
  { id: 'card', label: '카드', detail: '가상 카드로 결제해요' },
  { id: 'easy', label: '간편결제', detail: '앱에서 한 번에 승인하는 모양이에요' },
  { id: 'transfer', label: '계좌이체', detail: '가상 계좌에서 바로 보내요' },
  { id: 'phone', label: '휴대폰 결제', detail: '이번 달 휴대폰 요금에 붙는 모양이에요' },
];

export const methodLabel = (m: PayMethod) => PAY_METHODS.find((x) => x.id === m)?.label ?? '카드';

const METHOD_KEY = 'cc.paymethod.v1';
/** 지난번에 고른 결제 수단 종류 (종류 이름만 남긴다) */
export function lastMethod(): PayMethod {
  try {
    const v = localStorage.getItem(METHOD_KEY);
    if (PAY_METHODS.some((m) => m.id === v)) return v as PayMethod;
  } catch {
    // 읽지 못하면 카드로 둔다
  }
  return 'card';
}
export function rememberMethod(m: PayMethod) {
  try {
    localStorage.setItem(METHOD_KEY, m);
  } catch {
    // 저장하지 못해도 결제에는 지장 없다
  }
}

/** 결제 진행 단계. 마지막 단계는 서버가 이용권을 켜는 동안 보인다 */
export const PAY_STAGES = ['결제 수단을 확인하고 있어요', '가상 승인을 받고 있어요', '이용권을 켜고 있어요'] as const;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 가상 결제. 단계가 바뀔 때마다 onStage를 부르고, 마지막 단계 직전에 영수증을 돌려준다 */
export async function payInStore(product: ProductId, method: PayMethod, onStage?: (i: number) => void): Promise<StoreReceipt> {
  void product;
  onStage?.(0);
  await wait(900);
  onStage?.(1);
  await wait(1100);
  onStage?.(2);
  return { store: 'test', receipt: `test-${crypto.randomUUID()}`, method };
}

/**
 * 구독 해지를 스토어가 맡는지. 가상 결제는 서버(/api/plan/cancel)가 해지를 받는다.
 * App Store나 Google Play 구독을 붙이면 앱 안에서 해지할 수 없으므로 true로 바꾸고,
 * 구독 화면의 해지 버튼이 스토어 구독 관리(iOS: https://apps.apple.com/account/subscriptions)로 보내게 한다.
 */
export const STORE_MANAGES_SUBSCRIPTION = false;
