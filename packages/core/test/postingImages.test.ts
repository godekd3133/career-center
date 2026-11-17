import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imageSizeOf, isDecorImage, isDecorName, isDecorSize, pickPostingImages } from '../src/index.ts';

// 넷마블 사람인 공고에 실제로 들어 있던 그림과 크기
const top = 'https://www.saraminimage.co.kr/recruit/os_hk_25/07_netmarble_top_250909.png';
const chick = 'https://www.saraminimage.co.kr/recruit/os_hk_25/07_netmarble_img_250909_01.png';
const pig = 'https://www.saraminimage.co.kr/recruit/bbs_recruit7/35_btem_bbne_230229_05.png';
const okay = 'https://www.saraminimage.co.kr/recruit/bbs_recruit7/35_btem_bbne_230229_03.png';
const mark = 'https://www.saraminimage.co.kr/recruit/bbs_recruit7/watermark_match_basic.png';
const sizes = {
  [top]: { width: 770, height: 236 },
  [chick]: { width: 20, height: 22 },
  [pig]: { width: 146, height: 140 },
  [okay]: { width: 139, height: 139 },
  [mark]: { width: 115, height: 51 },
};

test('넷마블 공고: 배너만 남고 작은 캐릭터, 일러스트, 워터마크는 빠진다', () => {
  assert.deepEqual(pickPostingImages([top, chick, pig, okay, mark, top], sizes), [top]);
});

test('크기를 모르는 그림은 이름으로만 거르고 남긴다', () => {
  assert.deepEqual(pickPostingImages([top, chick, mark]), [top, chick]);
});

test('그림으로만 올린 공고의 큰 그림은 남는다', () => {
  assert.equal(isDecorSize({ width: 860, height: 4200 }), false);
  assert.equal(isDecorSize({ width: 1720, height: 760 }), false);
  assert.equal(isDecorSize({ width: 700, height: 120 }), false);
});

test('작은 그림, 구분선은 장식', () => {
  assert.equal(isDecorSize({ width: 180, height: 900 }), true);
  assert.equal(isDecorSize({ width: 280, height: 280 }), true);
  assert.equal(isDecorSize({ width: 900, height: 60 }), true);
  assert.equal(isDecorSize({ width: 1600, height: 120 }), true);
});

test('파일 이름 신호', () => {
  assert.equal(isDecorName('https://a.com/img/ico_check.png'), true);
  assert.equal(isDecorName('https://a.com/img/company_logo.png?v=2'), true);
  assert.equal(isDecorName('https://a.com/img/line_01.png'), true);
  assert.equal(isDecorName('https://a.com/img/online_recruit.jpg'), false);
  assert.equal(isDecorName('https://a.com/upload/recruit_2026.jpg'), false);
  assert.equal(isDecorImage('https://a.com/upload/recruit_2026.jpg'), false);
});

test('그림 앞부분에서 크기를 읽는다', () => {
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  png.set([0, 0, 3, 2], 16); // 770
  png.set([0, 0, 0, 236], 20);
  assert.deepEqual(imageSizeOf(png), { width: 770, height: 236 });

  const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 146, 0, 140, 0]);
  assert.deepEqual(imageSizeOf(gif), { width: 146, height: 140 });

  // JPEG: SOI, APP0(길이 16), SOF0
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...new Array(14).fill(0), 0xff, 0xc0, 0, 17, 8, 0, 236, 3, 2, 3]);
  assert.deepEqual(imageSizeOf(jpg), { width: 770, height: 236 });

  // WebP VP8X: 가로 1720, 세로 760 (각각 1을 뺀 값을 24비트로)
  const webp = new Uint8Array(30);
  webp.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
  webp.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8);
  webp.set([1719 & 0xff, 1719 >> 8, 0, 759 & 0xff, 759 >> 8, 0], 24);
  assert.deepEqual(imageSizeOf(webp), { width: 1720, height: 760 });

  assert.equal(imageSizeOf(new Uint8Array([1, 2, 3])), null);
});
