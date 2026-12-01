const express = require('express');
const { z, ZodError } = require('zod');
const { logger } = require('@librechat/data-schemas');
const { requireJwtAuth } = require('~/server/middleware');
const service = require('~/server/services/CommandCenter/service');

const requireCommandCenterEnabled = require('~/server/middleware/requireCommandCenterEnabled');

const router = express.Router();
router.use(requireJwtAuth, requireCommandCenterEnabled);

function asyncRoute(handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      const status = error instanceof ZodError ? 400 : error.status || 500;
      if (status >= 500) {
        logger.error('[CommandCenter] Request failed', { error: error.name });
      }
      res.status(status).json({
        code: error.code || (status === 400 ? 'INVALID_REQUEST' : 'COMMAND_CENTER_ERROR'),
      });
    }
  };
}

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const dashboard = await service.getDashboard(req, req.query.date);
    res.json(dashboard);
  }),
);

router.put(
  '/preferences',
  asyncRoute(async (req, res) => res.json(await service.updatePreferences(req, req.body))),
);

router.post(
  '/preferences/reset',
  asyncRoute(async (req, res) => res.json(await service.resetPreferences(req))),
);

router.post(
  '/actions',
  asyncRoute(async (req, res) => res.status(201).json(await service.createAction(req, req.body))),
);

router.patch(
  '/actions/:id',
  asyncRoute(async (req, res) =>
    res.json(await service.updateAction(req, req.params.id, req.body)),
  ),
);

router.post(
  '/daily/refresh',
  asyncRoute(async (req, res) => {
    const job = await service.enqueueDailyRefresh(req, req.body.date);
    res.status(202).json({ id: job._id.toString(), status: job.status });
  }),
);

router.post(
  '/calendar/refresh',
  asyncRoute(async (req, res) => {
    res.json(await service.refreshCalendar(req, req.body.date));
  }),
);

router.get(
  '/calendar/sources',
  asyncRoute(async (req, res) => res.json(await service.getCalendarSources(req, req.query.date))),
);

router.get(
  '/jobs/:id',
  asyncRoute(async (req, res) => res.json(await service.getJob(req, req.params.id))),
);

router.post(
  '/brief',
  asyncRoute(async (req, res) => {
    const input = z
      .object({ date: z.string().date(), language: z.enum(['en', 'fr']) })
      .strict()
      .parse(req.body);
    const dashboard = await service.getDashboard(req, input.date);
    res.json(service.createBrief(dashboard, input.language));
  }),
);

router.delete(
  '/m365-connection',
  asyncRoute(async (req, res) => {
    await service.disconnectM365(req);
    res.status(204).end();
  }),
);

module.exports = router;
