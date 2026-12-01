import { z } from 'zod';
import { Router } from 'express';

import type { createAutomaticReleaseService } from './automatic';
import type { ServerRequest } from '~/types/http';

import { sendNotificationMediaError } from './mediaRoutes';
import { NotificationMediaError } from './media';

export function createAutomaticReleaseRouter(
  service: ReturnType<typeof createAutomaticReleaseService>,
) {
  const router = Router();
  router.use((req, res, next) => {
    if (!(req as ServerRequest).user?.id) {
      res.sendStatus(401);
      return;
    }
    next();
  });
  const id = z.string().regex(/^[a-f0-9]{24}$/i);
  router.get('/', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ notification: await service.candidate((req as ServerRequest).user?.id ?? '') });
    } catch {
      sendNotificationMediaError(res, new NotificationMediaError(503, 'RELEASE_UNAVAILABLE'));
    }
  });
  router.post('/claim', async (req, res) => {
    const payload = z.object({ notificationId: id }).strict().safeParse(req.body);
    if (!payload.success) {
      sendNotificationMediaError(res, new NotificationMediaError(400, 'INVALID_RELEASE'));
      return;
    }
    try {
      res.json({
        claim: await service.claim(
          (req as ServerRequest).user?.id ?? '',
          payload.data.notificationId,
        ),
      });
    } catch {
      sendNotificationMediaError(res, new NotificationMediaError(503, 'RELEASE_UNAVAILABLE'));
    }
  });
  router.put('/claim', async (req, res) => {
    const payload = z.object({ leaseToken: z.string().uuid() }).strict().safeParse(req.body);
    if (!payload.success) {
      res.sendStatus(400);
      return;
    }
    try {
      res.json({
        renewed: await service.renew(
          (req as ServerRequest).user?.id ?? '',
          payload.data.leaseToken,
        ),
      });
    } catch {
      sendNotificationMediaError(res, new NotificationMediaError(503, 'RELEASE_UNAVAILABLE'));
    }
  });
  router.delete('/claim/:leaseToken', async (req, res) => {
    const token = z.string().uuid().safeParse(req.params.leaseToken);
    if (!token.success) {
      res.sendStatus(400);
      return;
    }
    try {
      await service.release((req as ServerRequest).user?.id ?? '', token.data);
      res.json({ released: true });
    } catch {
      sendNotificationMediaError(res, new NotificationMediaError(503, 'RELEASE_UNAVAILABLE'));
    }
  });
  router.post('/:notificationId/acknowledge', async (req, res) => {
    const parsed = id.safeParse(req.params.notificationId);
    if (!parsed.success) {
      res.sendStatus(400);
      return;
    }
    try {
      const acknowledged = await service.acknowledge(
        (req as ServerRequest).user?.id ?? '',
        parsed.data,
      );
      res.status(acknowledged ? 200 : 404).json({ acknowledged });
    } catch {
      sendNotificationMediaError(res, new NotificationMediaError(503, 'RELEASE_UNAVAILABLE'));
    }
  });
  return router;
}
