import { type Express, type Request } from 'express';
import { z } from 'zod';
import { isPublic, LIMITS, rateLimit } from '../security.ts';
import { ProviderError } from '../providers/types.ts';
import { grant, issuePass, planState, PRODUCT_IDS, products, setCanceled, testPurchaseOpen, useTicket, verifyPass } from '../plan.ts';

/** 커리어센터 구독 (주간 사용량, 한도 리셋권) */
export function planRoutes(app: Express) {
  // ───────── 커리어센터 구독 (주간 사용량, 한도 리셋권) ─────────
  app.use('/api/plan', rateLimit('plan', LIMITS.push));
  const passOf = async (req: Request) => {
    const id = await verifyPass(req.get('x-cc-pass'));
    if (!id) throw new ProviderError('이용권을 다시 받아 주세요.', 401);
    return id;
  };
  app.post('/api/plan/pass', async (_req, res, next) => {
    try {
      res.json({ pass: await issuePass() });
    } catch (err) {
      next(err);
    }
  });
  app.get('/api/plan', async (req, res, next) => {
    try {
      res.json({ ...(await planState(await passOf(req))), products: products(), purchaseOpen: testPurchaseOpen(isPublic()) });
    } catch (err) {
      next(err);
    }
  });
  // 결제 확인. 인앱결제를 붙이기 전이라 테스트 결제만 받는다 (공개 서버에서는 CC_TEST_PURCHASE=1일 때만)
  app.post('/api/plan/buy', async (req, res, next) => {
    try {
      const id = await passOf(req);
      const b = z.object({ product: z.enum(PRODUCT_IDS), store: z.enum(['test']), receipt: z.string().regex(/^test-[A-Za-z0-9-]{8,64}$/) }).parse(req.body);
      if (!testPurchaseOpen(isPublic())) throw new ProviderError('결제는 곧 열려요. 조금만 기다려 주세요.', 501);
      const state = await grant(id, b.product, `${b.store}:${b.receipt}`);
      if (state === 'no-plan') throw new ProviderError('리셋권은 구독 중에 살 수 있어요.', 409);
      res.json(state);
    } catch (err) {
      next(err);
    }
  });
  // 구독 해지(다음 결제 끄기)와 다시 켜기. 해지해도 만료일까지는 그대로 쓴다
  for (const [path, cancel] of [['/api/plan/cancel', true], ['/api/plan/resume', false]] as const) {
    app.post(path, async (req, res, next) => {
      try {
        const state = await setCanceled(await passOf(req), cancel);
        if (state === 'no-plan') throw new ProviderError(cancel ? '지금 쓰고 있는 구독이 없어요.' : '구독 기간이 끝났어요. 플랜을 새로 시작해 주세요.', 409);
        res.json(state);
      } catch (err) {
        next(err);
      }
    });
  }
  app.post('/api/plan/reset', async (req, res, next) => {
    try {
      const state = await useTicket(await passOf(req));
      if (state === 'no-ticket') throw new ProviderError('리셋권이 없어요. 리셋권을 먼저 사 주세요.', 409);
      if (state === 'no-plan') throw new ProviderError('리셋권은 구독 중에 쓸 수 있어요.', 409);
      res.json(state);
    } catch (err) {
      next(err);
    }
  });
}
