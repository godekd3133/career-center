import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeBusinessMonths, type NpsSiteMonths } from '../src/company/sources.ts';

const site = (wkplNm: string, address: string, yms: string[], seq0: number): NpsSiteMonths => ({
  wkplNm,
  address,
  bzowrRgstNo: '220814****',
  wkplStylDvcd: '1',
  seq: seq0,
  dataCrtYm: yms[0],
  months: yms.map((ym, i) => ({ ym, seq: seq0 + i })),
});

test('같은 사업자 줄로 빠진 달을 채운다', () => {
  const found = site('(주)베이글코드', '서울 중구', ['202608', '202607', '202605'], 10);
  const full = site('(주)베이글코드', '서울 중구', ['202608', '202607', '202606', '202605'], 20);
  const merged = mergeBusinessMonths(found, [full]);
  assert.deepEqual(merged.months.map((m) => m.ym), ['202608', '202607', '202606', '202605']);
  assert.equal(merged.dataCrtYm, '202608');
});

test('자료가 끊긴 뒤에 시작한 사업장이 하나면 이름을 바꾼 같은 회사로 이어 붙인다', () => {
  const old = site('엔씨소프트(주)', '서울 강남구', ['202602', '202601'], 10);
  const renamed = site('주식회사 엔씨', '경기 성남시', ['202604', '202603'], 20);
  const merged = mergeBusinessMonths(old, [old, renamed]);
  assert.equal(merged.wkplNm, '주식회사 엔씨');
  assert.equal(merged.dataCrtYm, '202604');
  assert.equal(merged.seq, 20);
  assert.deepEqual(merged.months.map((m) => m.ym), ['202604', '202603', '202602', '202601']);
});

test('같은 때에 함께 있던 지점이나, 뒤에 시작한 곳이 여러 곳이면 잇지 않는다', () => {
  const head = site('(주)한빛', '서울', ['202608', '202607'], 10);
  const branch = site('(주)한빛 부산지점', '부산', ['202608', '202607'], 20);
  assert.equal(mergeBusinessMonths(head, [head, branch]).wkplNm, '(주)한빛');
  const old = site('(주)한빛', '서울', ['202602'], 10);
  const a = site('(주)한빛A', '서울', ['202604'], 30);
  const b = site('(주)한빛B', '부산', ['202605'], 40);
  assert.equal(mergeBusinessMonths(old, [old, a, b]).wkplNm, '(주)한빛');
});
