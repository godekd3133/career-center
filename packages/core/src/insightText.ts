/**
 * 회사 알아보기 결과를 화면에 띄울 때 쓰는 다듬기. 서버 후처리와 화면(예전에 저장한 조사)에서 함께 쓴다.
 */

// 조사의 한계를 사용자에게 말하는 문장 ("자료가 없어 포함하지 않았습니다" 같은 것). 화면에는 내부 사정을 띄우지 않는다
const INTERNAL_NOTE = /자료(가|를)?\s*(없|못\s*찾|찾지\s*못|부족)|포함하지\s*않|확인(하지|되지|할\s*수)\s*(못|없|않)|추정|알\s*수\s*없|정보(가|를)?\s*(없|부족|찾지)|이번\s*조사/;

/** 회사 요약에서 조사 한계를 말하는 문장만 뺀다. 다 빠지면 빈 문자열(화면은 요약 줄을 숨긴다) */
export function cleanCompanySummary(summary: string): string {
  return (summary.match(/[^.!?。]+[.!?。]*/g) ?? [])
    .map((s) => s.trim())
    .filter((s) => s && !INTERNAL_NOTE.test(s))
    .join(' ');
}
