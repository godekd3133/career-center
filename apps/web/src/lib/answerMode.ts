/**
 * 말로 답할지 글로 답할지. 지하철이나 벽이 얇은 방처럼 소리 내기 어려운 곳에서 고른 것을 다음 면접에도 이어 간다.
 * 이 기기에만 두는 편의 설정이라 못 읽으면 말로 답하기로 둔다.
 */
const KEY = 'cc.answerTyped';

export function prefersTyped(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setPrefersTyped(typed: boolean): void {
  try {
    if (typed) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    // 저장하지 못해도 이번 면접에는 그대로 쓴다
  }
}
