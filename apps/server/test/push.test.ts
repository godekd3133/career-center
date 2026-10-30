import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPushEndpoint, PushSubscriptionSchema } from '../src/push.ts';

test('알려진 푸시 서비스의 https 주소만 받는다', () => {
  for (const ok of [
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://web.push.apple.com/QGx',
    'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://wns2-by3p.notify.windows.com/w/?token=x',
  ])
    assert.ok(isPushEndpoint(ok), ok);
  for (const bad of [
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://169.254.169.254/latest',
    'https://127.0.0.1/',
    'https://evil.com/fcm.googleapis.com',
    'https://fcm.googleapis.com.evil.com/',
    'https://evilpush.apple.com/',
    'https://fcm.googleapis.com:8443/x',
    'https://user@fcm.googleapis.com/x',
    'not a url',
  ])
    assert.ok(!isPushEndpoint(bad), bad);
  assert.ok(!PushSubscriptionSchema.safeParse({ endpoint: 'http://localhost:4411/api', keys: { p256dh: 'a', auth: 'b' } }).success);
  assert.ok(PushSubscriptionSchema.safeParse({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'a', auth: 'b' } }).success);
});
