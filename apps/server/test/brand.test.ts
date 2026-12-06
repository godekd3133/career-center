import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brandPalette, contrast, parseHex, usableBrand } from '@cc/core';
import { icoImage, themeColorOf } from '../src/brand.ts';

test('회사 색: 흰색, 검정, 회색은 포인트색으로 쓰지 않는다', () => {
  assert.equal(usableBrand('#ffffff'), false);
  assert.equal(usableBrand('#111111'), false);
  assert.equal(usableBrand('#888888'), false);
  assert.equal(usableBrand('#fee500'), true);
});

test('회사 색: 노랑처럼 밝은 색도 글자색은 흰 바탕에서 읽히게 어둡게, 바탕 글자는 남색', () => {
  const p = brandPalette('#fee500')!;
  assert.ok(contrast(parseHex(p.text)!, [255, 255, 255]) >= 4.5);
  assert.equal(p.onBrand, '#1d1b2c');
  assert.equal(brandPalette('#367ef7')!.onBrand, '#ffffff');
});

test('홈페이지 theme-color는 쓸 만한 색만', () => {
  assert.equal(themeColorOf('<meta name="theme-color" content="#FFF">'), null);
  assert.equal(themeColorOf('<meta content="#3c8" name="theme-color">'), '#33cc88');
});

test('ICO: 32비트 BMP 그림을 RGBA로 푼다', () => {
  const w = 2, h = 2;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(w, 4);
  header.writeInt32LE(h * 2, 8);
  header.writeUInt16LE(32, 14);
  // 아래 줄부터: (0,1)=파랑 (1,1)=파랑, (0,0)=빨강 (1,0)=빨강 (BGRA)
  const px = Buffer.from([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255]);
  const mask = Buffer.alloc(8);
  const img = Buffer.concat([header, px, mask]);
  const dir = Buffer.alloc(22);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(1, 4);
  dir[6] = w;
  dir[7] = h;
  dir.writeUInt32LE(img.length, 14);
  dir.writeUInt32LE(22, 18);
  const out = icoImage(Buffer.concat([dir, img]));
  assert.ok(out && 'raw' in out);
  assert.deepEqual([...out.raw.subarray(0, 4)], [255, 0, 0, 255]);
  assert.deepEqual([...out.raw.subarray(8, 12)], [0, 0, 255, 255]);
});
