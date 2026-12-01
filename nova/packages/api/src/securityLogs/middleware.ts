import type { RequestHandler, ErrorRequestHandler } from 'express';
import { emitSecurityEvent } from './context';
import type { SecurityRequest } from './context';

/** Final access denials only; authentication strategies report their own semantic failures. */
export const securityOutcomeMiddleware: RequestHandler = (req, res, next) => {
  res.once('finish', () => {
    const context: SecurityRequest = req;
    const denialRecorded =
      res.locals.securityDenialRecorded ||
      context.securityEvents?.has('audit.access.denied') ||
      context.securityEvents?.has('audit.security.msip_upload_blocked');
    if (res.statusCode === 403 && !denialRecorded) {
      void emitSecurityEvent(
        { eventName: 'audit.access.denied', outcome: 'rejected', reasonCode: 'ACCESS_DENIED' },
        req,
      );
      return;
    }
    const resourceType =
      /^\/api\/(convos|messages|agents|assistants|files|skills|prompts|share|admin|knowledgebases|connections)(?:\/|$)/.exec(
        req.originalUrl,
      )?.[1];
    if (
      ['admin', 'connections'].includes(resourceType ?? '') &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
      res.statusCode < 400 &&
      req.user &&
      !context.securityEvents?.size
    ) {
      void emitSecurityEvent(
        {
          eventName: 'audit.admin.changed',
          outcome: 'success',
          resourceType,
          reasonCode: 'ADMIN_OPERATION_COMPLETED',
        },
        req,
      );
    }
    if (resourceType && req.method === 'GET' && res.statusCode < 400 && req.user) {
      void emitSecurityEvent(
        {
          eventName: 'audit.transaction',
          outcome: 'success',
          resourceType,
          reasonCode: 'RESOURCE_READ',
        },
        req,
      );
    }
  });
  next();
};

export const securityValidationErrorMiddleware: ErrorRequestHandler = async (
  error,
  req,
  res,
  next,
) => {
  if (
    error instanceof Error &&
    ['ValidationError', 'ZodError', 'SyntaxError'].includes(error.name) &&
    !res.locals.securityValidationRecorded
  ) {
    res.locals.securityValidationRecorded = true;
    await emitSecurityEvent(
      { eventName: 'audit.validation.failed', outcome: 'rejected', reasonCode: 'INVALID_INPUT' },
      req,
    );
  }
  next(error);
};
