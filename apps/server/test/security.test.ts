import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedHost, hit, hostName, limitKeyOf, resetRateLimits } from '../src/security.ts';

test('속도 제한 열쇠: IPv4는 그대로, IPv4를 담은 IPv6는 IPv4로 본다', () => {
  assert.equal(limitKeyOf('203.0.113.7'), '203.0.113.7');
  assert.equal(limitKeyOf('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(limitKeyOf('::FFFF:203.0.113.7'), '203.0.113.7');
  assert.equal(limitKeyOf('0:0:0:0:0:ffff:203.0.113.7'), '203.0.113.7');
  // 같은 주소를 16진수로 적은 모양 (203.0.113.7 = cb00:7107)
  assert.equal(limitKeyOf('::ffff:cb00:7107'), '203.0.113.7');
  assert.equal(limitKeyOf('unknown'), 'unknown');
});

test('속도 제한 열쇠: IPv6는 앞 64비트가 같으면 같은 곳으로 묶는다', () => {
  const a = limitKeyOf('2001:db8:12:34:aaaa:bbbb:cccc:1');
  assert.equal(a, '2001:db8:12:34::/64');
  // 주소 끝만 바꿔도, 줄여 적어도, 0을 채워 적어도 같은 열쇠
  assert.equal(limitKeyOf('2001:db8:12:34::ffff'), a);
  assert.equal(limitKeyOf('2001:0db8:0012:0034:0:0:0:9'), a);
  assert.equal(limitKeyOf('[2001:DB8:12:34::1]'), a);
  assert.equal(limitKeyOf('2001:db8:12:34::1%eth0'), a);
  // 앞 64비트가 다르면 다른 곳
  assert.notEqual(limitKeyOf('2001:db8:12:35::1'), a);
  // "::"가 앞 네 묶음 안에 있어도 펴서 본다
  assert.equal(limitKeyOf('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(limitKeyOf('2001:db8::abcd:1'), '2001:db8:0:0::/64');
  assert.equal(limitKeyOf('::1'), '0:0:0:0::/64');
});

test('한도: 창 안에서 max번까지만 받고, 창이 지나면 다시 받는다', () => {
  resetRateLimits();
  const now = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(hit('k', 3, 60_000, now + i), true);
  assert.equal(hit('k', 3, 60_000, now + 10), false);
  assert.equal(hit('other', 3, 60_000, now + 10), true, '열쇠가 다르면 따로 센다');
  assert.equal(hit('k', 3, 60_000, now + 60_001), true);
});

test('Host 머리말에서 포트를 떼고 허용한 이름인지 본다', () => {
  assert.equal(hostName('Example.com:8080'), 'example.com');
  assert.equal(hostName('[::1]:4411'), '[::1]');
  assert.equal(allowedHost('127.0.0.1:4411'), true);
  assert.equal(allowedHost('evil.example'), false);
  assert.equal(allowedHost(undefined), false);
});
