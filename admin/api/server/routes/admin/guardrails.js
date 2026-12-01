const express = require('express');
const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const {
  getGuardrailMonitoring,
  getGuardrailMonitoringEvents,
  GuardrailMonitoringQueryError,
} = require('@librechat/api');
const {
  guardrailMonitoringQuerySchema,
  guardrailEventsQuerySchema,
  guardrailMonitoringResponseSchema,
  guardrailEventsResponseSchema,
} = require('librechat-data-provider');

const router = express.Router();
const failure = {
  en: 'Guardrail monitoring is unavailable.',
  fr: 'La surveillance des garde-fous est indisponible.',
};
const invalid = {
  en: 'Choose a valid date and time range of up to 366 days, guardrail type, sort order, search and pagination.',
  fr: 'Choisissez une période valide (dates et heures) d’au plus 366 jours, ainsi qu’un type de garde-fou, un tri, une recherche et une pagination valides.',
};

function handler(events) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const schema = events ? guardrailEventsQuerySchema : guardrailMonitoringQuerySchema;
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ message: invalid });
    // Identity comes from authenticated server state, never query parameters or headers.
    const tenantId = req.user.tenantId ?? process.env.GUARDRAILS_TENANT_ID;
    if (!tenantId || tenantId === '__SYSTEM__' || !mongoose.connection.db) {
      return res.status(503).json({ message: failure });
    }
    try {
      const data = events
        ? await getGuardrailMonitoringEvents(mongoose.connection.db, tenantId, parsed.data)
        : await getGuardrailMonitoring(
            mongoose.connection.db,
            tenantId,
            parsed.data,
            !req.user.tenantId,
          );
      const contract = events ? guardrailEventsResponseSchema : guardrailMonitoringResponseSchema;
      return res.json(contract.parse(data));
    } catch (error) {
      if (error instanceof GuardrailMonitoringQueryError) {
        return res.status(400).json({ message: invalid });
      }
      logger.warn('guardrails.monitoring.read_failed');
      return res.status(503).json({ message: failure });
    }
  };
}

router.get('/', handler(false));
router.get('/events', handler(true));
module.exports = router;
