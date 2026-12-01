/**
 * 말로 답할지 글로 답할지. 지하철이나 벽이 얇은 방처럼 소리 내기 어려운 곳에서 고른 것을 다음 면접에도 이어 간다.
 * 이 기기에만 두는 편의 설정이라 못 읽으면 말로 답하기로 둔다.
 */
const KEY = 'cc.answerTyped';
/** 처음 모의면접에 들어갈 때 한 번 고르게 한다. 한 번 고르면 다음부터는 묻지 않고 그 방법으로 시작한다 */
const CHOSEN_KEY = 'cc.answerModeChosen';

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
    localStorage.setItem(CHOSEN_KEY, '1');
  } catch {
    // 저장하지 못해도 이번 면접에는 그대로 쓴다
  }
}

/** 답하는 방법을 한 번이라도 직접 골랐는지. 예전에 글로 답하기를 골라 둔 사람도 고른 것으로 본다 */
export function answerModeChosen(): boolean {
  try {
    return localStorage.getItem(CHOSEN_KEY) === '1' || localStorage.getItem(KEY) === '1';
  } catch {
    // 저장소를 못 쓰는 기기에서 매번 묻지 않게
    return true;
  }
}
