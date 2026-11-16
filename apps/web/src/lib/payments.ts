import type { ProductId } from './plan.ts';

/**
 * 인앱결제 자리.
 * 지금은 테스트 결제다: 스토어 결제창 대신 잠깐 기다린 뒤 테스트 영수증을 만든다. 실제로 돈이 나가지 않는다.
 * 나중에 App Store(StoreKit)와 Google Play 결제를 붙일 때 이 파일만 바꾸고,
 * 서버 /api/plan/buy가 그 스토어의 영수증을 확인하게 한다. 구매 복원도 그때 함께 만든다.
 */

export interface StoreReceipt {
  store: 'test';
  receipt: string;
}

export const STORE_NAME = '테스트 결제';

/**
 * 구독 해지를 스토어가 맡는지. 테스트 결제는 서버(/api/plan/cancel)가 해지를 받는다.
 * App Store나 Google Play 구독을 붙이면 앱 안에서 해지할 수 없으므로 true로 바꾸고,
 * 구독 화면의 해지 버튼이 스토어 구독 관리(iOS: https://apps.apple.com/account/subscriptions)로 보내게 한다.
 */
export const STORE_MANAGES_SUBSCRIPTION = false;

export async function payInStore(product: ProductId): Promise<StoreReceipt> {
  void product;
  await new Promise((r) => setTimeout(r, 1400));
  return { store: 'test', receipt: `test-${crypto.randomUUID()}` };
}
