import { z } from 'zod';
import { JobInterest } from '@cc/core';
import { getVault, putVault, VaultBody, VaultId } from '../sync.ts';
import { peerRouter } from '../peerQuestions.ts';
import { ApnsTokenSchema, DeviceId, NotifyPrefsSchema, publicKey, PushSubscriptionSchema, Reminder, sendTest, setInterest, setReminders, subscribe, subscribeApns, unsubscribe } from '../push.ts';
import type { Express } from 'express';

/** 다른 지원자와 나누기, 기기 간 동기화, 앱 밖 알림 */
export function deviceRoutes(app: Express) {
  // ───────── 다른 지원자와 나누기 (동의한 기기의 익명 기출, 준비한 양. peerQuestions.ts) ─────────
  app.use('/api/peer', peerRouter);

  // ───────── 기기 간 동기화 (기기에서 암호화한 덩어리만 보관) ─────────
  app.get('/api/sync/:id', async (req, res, next) => {
    try {
      const v = await getVault(VaultId.parse(req.params.id));
      if (!v) return res.status(404).json({ error: '아직 동기화한 내용이 없어요.' });
      res.json(v);
    } catch (err) {
      next(err);
    }
  });
  app.put('/api/sync/:id', async (req, res, next) => {
    try {
      await putVault(VaultId.parse(req.params.id), VaultBody.parse(req.body), req.ip);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ───────── 앱 밖 알림 (웹 푸시) ─────────
  app.get('/api/push/key', async (_req, res, next) => {
    try {
      res.json({ publicKey: await publicKey() });
    } catch (err) {
      next(err);
    }
  });
  app.post('/api/push/subscribe', async (req, res, next) => {
    try {
      const b = z.object({ deviceId: DeviceId, subscription: PushSubscriptionSchema }).parse(req.body);
      await subscribe(b.deviceId, b.subscription);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
  // iOS 앱: APNs 기기 토큰으로 등록한다. 서버에 APNs 키가 없으면 503
  app.post('/api/push/apns', async (req, res, next) => {
    try {
      const b = z.object({ deviceId: DeviceId, token: ApnsTokenSchema }).parse(req.body);
      await subscribeApns(b.deviceId, b.token);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
  app.post('/api/push/unsubscribe', async (req, res, next) => {
    try {
      await unsubscribe(z.object({ deviceId: DeviceId }).parse(req.body).deviceId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
  app.post('/api/push/reminders', async (req, res, next) => {
    try {
      const b = z.object({ deviceId: DeviceId, reminders: z.array(Reminder).max(120), prefs: NotifyPrefsSchema.optional() }).parse(req.body);
      res.json({ ok: await setReminders(b.deviceId, b.reminders, b.prefs) });
    } catch (err) {
      next(err);
    }
  });
  // 새 공고 알림: 관심 직무와 기술을 맞춰 두면 서버가 한 시간마다 새 공고를 확인한다. null이면 끈다
  app.post('/api/push/interest', async (req, res, next) => {
    try {
      const b = z.object({ deviceId: DeviceId, interest: JobInterest.nullable(), prefs: NotifyPrefsSchema.optional() }).parse(req.body);
      res.json({ ok: await setInterest(b.deviceId, b.interest, b.prefs) });
    } catch (err) {
      next(err);
    }
  });
  app.post('/api/push/test', async (req, res, next) => {
    try {
      res.json({ ok: await sendTest(z.object({ deviceId: DeviceId }).parse(req.body).deviceId) });
    } catch (err) {
      next(err);
    }
  });
}
