import type { NumberCheck } from '@cc/core';
import { kv } from './kv.ts';

/** 회사에서 확인할 숫자. 회사 일과 얽힌 숫자라 이 기기에만 둔다 (동기화와 백업에 넣지 않는다) */
const CHECKS_KEY = 'cc.numbers.v1';
export function readChecks(): NumberCheck[] {
  try {
    const v = JSON.parse(kv.getItem(CHECKS_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export function writeChecks(list: NumberCheck[]) {
  try {
    kv.setItem(CHECKS_KEY, JSON.stringify(list.slice(-60)));
  } catch {
    // 저장하지 못해도 이번 화면에서는 그대로 보여 준다
  }
}
