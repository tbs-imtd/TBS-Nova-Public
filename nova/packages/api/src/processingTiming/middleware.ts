import { createProcessingTimingCollector } from './collector';
import { runWithProcessingTiming } from './scope';
import type { NextFunction, Response } from 'express';
import type { ServerRequest } from '~/types/http';

/**
 * Starts the response processing clock. Mount after authentication, authorization, and
 * classification resolution, and before the input guardrail, so measured time covers the
 * guarded chat turn but never unauthenticated work. Timing sent by clients is not trusted:
 * the collector is created here and lives only on the server request.
 */
export function startProcessingTiming(req: ServerRequest, _res: Response, next: NextFunction) {
  const body = req.body as
    | { isContinued?: unknown; editedContent?: unknown; processingTiming?: unknown }
    | undefined;
  // Routes build user messages by spreading the request body; drop client-authored timing
  // before any handler can persist it beside or instead of the server measurement.
  if (body != null && typeof body === 'object') {
    delete body.processingTiming;
  }
  // Continue and edited-response submissions extend an existing response; label them so the
  // new measurement is never read as the duration of the whole response.
  const continuation = body?.isContinued === true || body?.editedContent != null;
  const collector = createProcessingTimingCollector({
    mode: continuation ? 'continuation' : 'response',
  });
  req.processingTiming = collector;
  runWithProcessingTiming(collector, () => next());
}
