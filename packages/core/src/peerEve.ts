import { withJosa } from './jobs.ts';
import { pickReqEdges, type PeerReqRow, type PeerReqShare } from './peerPosting.ts';
import { pickStrengths, STRENGTH_COPY, strengthRankLine, type StrengthBasis, type StrengthKey, type StrengthResult, type StrengthValues } from './peerStrength.ts';

/**
 * 면접 전날 한 줄: 다른 지원자와 견줘 내일 꺼낼 것 하나를 짚는다.
 * - 강점 줄: 나누기를 켠 지원자와 견줘 앞선 답하는 습관 하나 → "같은 직군 지원자보다 결론부터 말하기가 강해요. 내일 첫 답에서 보여 주세요."
 * - 차별점 줄: 이 공고를 준비한 사람 대부분이 서류에 채우지 못한 요건인데 나는 채운 것 하나
 * 순위가 없으면(나누기를 끄거나 사람이 모자라면) 아무것도 돌려주지 않는다. 합격 가능성은 말하지 않고, 늘 누구와 견줬는지 함께 말한다.
 */

export interface PeerEveLine {
  kind: 'strength' | 'req';
  /** 굵게 보여 줄 한 줄 */
  text: string;
  /** 내 기록과 누구와 견줬는지 */
  detail: string;
}

export interface PeerEveInput {
  values: StrengthValues;
  basis: StrengthBasis;
  strength: StrengthResult | null;
  familyLabel: string | null;
  /** 이 공고 요건 줄과 다른 사람 채움 비율. 목표를 모르면 null */
  reqs?: { mine: PeerReqRow[]; shares: PeerReqShare[] } | null;
  /** 언제 보는 줄인지: 전날 연습(tomorrow), 당일 아침(today), 날짜를 모르는 면접 보기 화면(interview). 없으면 tomorrow */
  when?: PeerEveWhen;
}

export type PeerEveWhen = 'tomorrow' | 'today' | 'interview';
/** 문장 앞에 붙일 때 ("내일 첫 답에서", "면접 첫 답에서") */
const AT: Record<PeerEveWhen, string> = { tomorrow: '내일', today: '오늘', interview: '면접' };
/** "~도", "~에서" 꼴로 붙일 때 */
const IN: Record<PeerEveWhen, string> = { tomorrow: '내일', today: '오늘', interview: '면접에서' };
/** 묶음 제목 */
export const PEER_EVE_TITLE: Record<PeerEveWhen, string> = { tomorrow: '내일 보여 줄 것', today: '오늘 보여 줄 것', interview: '면접에서 보여 줄 것' };

/** 내일 면접장에서 보여 줄 수 없는 항목 (모아 둔 카드 수는 습관이 아니다) */
const NOT_SHOWN: ReadonlySet<StrengthKey> = new Set<StrengthKey>(['cards']);

/** 항목마다 내일 해 볼 말. 없으면 첫 답에서 보여 달라고 한다 */
const EVE_ACTION: Partial<Record<StrengthKey, (w: PeerEveWhen) => string>> = {
  cardNumbers: (w) => `${IN[w]} 경험을 말할 때 숫자까지 꺼내 보세요.`,
  timeOk: (w) => `${IN[w]}도 지금처럼 끊어 말해 보세요.`,
};

/** 강점 줄 하나 (가장 앞선 것). 순위가 없으면 null */
export function peerEveStrengthLine(x: Pick<PeerEveInput, 'values' | 'basis' | 'strength' | 'familyLabel' | 'when'>): PeerEveLine | null {
  const w = x.when ?? 'tomorrow';
  if (!x.strength) return null;
  const pick = pickStrengths(x.values, x.strength.ranks).strengths.find((p) => !NOT_SHOWN.has(p.key));
  if (!pick) return null;
  const c = STRENGTH_COPY[pick.key];
  const who = x.strength.scope === 'family' && x.familyLabel ? '같은 직군 지원자' : '나누기를 켠 다른 지원자';
  return {
    kind: 'strength',
    text: `${who}보다 ${withJosa(c.label, '이', '가')} 강해요. ${EVE_ACTION[pick.key]?.(w) ?? `${AT[w]} 첫 답에서 보여 주세요.`}`,
    detail: `${c.mine(pick.mine, x.basis)}. ${strengthRankLine(x.strength.scope, x.familyLabel, pick.rank)}예요.`,
  };
}

/** 차별점 줄 하나 (다른 사람이 가장 적게 채운 것). 없으면 null */
export function peerEveReqLine(reqs: PeerEveInput['reqs'], when: PeerEveWhen = 'tomorrow'): PeerEveLine | null {
  if (!reqs) return null;
  const edge = pickReqEdges(reqs.mine, reqs.shares).edges[0];
  if (!edge) return null;
  const text = edge.row.text;
  const particle = withJosa(text, '을', '를').slice(-1);
  return {
    kind: 'req',
    text: `이 공고 지원자 대부분이 비워 둔 '${text}'${particle} 나는 채웠어요. ${IN[when]} 꼭 꺼내 보세요.`,
    detail: `이 공고를 준비한 ${edge.share.people}명 중 ${edge.share.filled}%만 서류에 채운 요건이에요.`,
  };
}

/** 면접 전날 보여 줄 줄들. 강점 줄을 먼저, 차별점 줄을 그다음에 둔다. 순위가 없으면 빈 배열 */
export function peerEveLines(x: PeerEveInput): PeerEveLine[] {
  return [peerEveStrengthLine(x), peerEveReqLine(x.reqs, x.when)].filter((l): l is PeerEveLine => l !== null);
}
