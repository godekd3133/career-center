import { RANK_CHANGE_MIN_STEP, type RankChange } from './peerPosting.ts';
import { STRENGTH_KEYS, type StrengthKey } from './peerStrength.ts';

/**
 * 햄스터 칭호와 올라온 항목 (다른 지원자와 견준 내 강점에서).
 * - 칭호: 나누기를 켠 지원자 사이에서 상위 10% 안에 든 항목마다 하나. 가장 앞선 것을 나 탭 햄스터 옆에 단다
 * - 올라온 항목: 7일 넘게 지난 기록보다 5% 넘게 앞으로 온 항목. 뒤로 간 항목은 고르지 않는다 (꾸짖는 말을 하지 않으려고)
 * 순위가 어디서 왔는지(서버 응답이든 기기에 남긴 기록이든) 상관없이 상위 몇 %만 받는다.
 */

/** 상위 몇 % 안이면 칭호를 준다 */
export const TITLE_TOP_AT = 10;

/** 항목마다 붙는 칭호 */
export const STRENGTH_TITLES: Record<StrengthKey, string> = {
  answered: '묻는 말에 바로 답하는 햄스터',
  myPart: '내 몫을 또렷하게 말하는 햄스터',
  result: '달라진 것을 보여 주는 햄스터',
  reasoning: '이유를 차근차근 말하는 햄스터',
  order: '결론부터 말하는 햄스터',
  timeOk: '시간을 지키는 햄스터',
  fillers: '말끔하게 말하는 햄스터',
  startFast: '머뭇거리지 않는 햄스터',
  cardNumbers: '성과를 숫자로 적는 햄스터',
  cards: '꺼낼 이야기가 많은 햄스터',
};

export interface StrengthTitle {
  key: StrengthKey;
  title: string;
  /** 상위 몇 % */
  top: number;
}

/** 칭호를 받은 항목들 (앞선 순, 같으면 STRENGTH_KEYS 순) */
export function strengthTitles(ranks: Partial<Record<StrengthKey, { top: number }>>): StrengthTitle[] {
  return STRENGTH_KEYS.flatMap((key) => {
    const top = ranks[key]?.top;
    return typeof top === 'number' && Number.isFinite(top) && top <= TITLE_TOP_AT ? [{ key, title: STRENGTH_TITLES[key], top }] : [];
  }).sort((a, b) => a.top - b.top || STRENGTH_KEYS.indexOf(a.key) - STRENGTH_KEYS.indexOf(b.key));
}

/** 가장 앞선 칭호 하나. 없으면 null */
export function bestStrengthTitle(ranks: Partial<Record<StrengthKey, { top: number }>>): StrengthTitle | null {
  return strengthTitles(ranks)[0] ?? null;
}

/** 칭호를 설명하는 짧은 말 (누구와 견줬는지 함께) */
export function strengthTitleNote(t: StrengthTitle): string {
  return `나누기를 켠 다른 지원자 사이에서 상위 ${t.top}% 안에 들어 받은 칭호예요`;
}

/** 지난 기록보다 RANK_CHANGE_MIN_STEP% 넘게 앞으로 온 항목 (많이 오른 순). 뒤로 갔거나 조금만 움직인 항목은 뺀다 */
export function risenStrengths(changes: Partial<Record<StrengthKey, RankChange>>): { key: StrengthKey; change: RankChange }[] {
  return STRENGTH_KEYS.flatMap((key) => {
    const change = changes[key];
    return change && change.up >= RANK_CHANGE_MIN_STEP ? [{ key, change }] : [];
  }).sort((a, b) => b.change.up - a.change.up);
}
