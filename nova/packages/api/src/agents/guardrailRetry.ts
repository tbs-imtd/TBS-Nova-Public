import { logger } from '@librechat/data-schemas';
import { guardrailSkillRetrySchema } from 'librechat-data-provider';
import type { Response, NextFunction } from 'express';
import type { ServerRequest } from '~/types/http';

/** Content-free code returned when a guardrail skill retry request is malformed. */
export const INVALID_GUARDRAIL_RETRY = 'invalid_guardrail_retry';

type GuardrailRetryBody = {
  guardrailRetry?: unknown;
  isContinued?: unknown;
  editedContent?: unknown;
};

/**
 * Returns the skill id a guardrail retry omits, `undefined` when the request is not a retry,
 * or `null` when the retry field is present but malformed or combined with a continuation or
 * content edit. Those flows replay earlier assistant output, including tool calls, which an
 * omission retry must never do.
 */
export function parseGuardrailSkillRetry(
  body: GuardrailRetryBody | undefined,
): string | null | undefined {
  if (body?.guardrailRetry == null) {
    return undefined;
  }
  const parsed = guardrailSkillRetrySchema.safeParse(body.guardrailRetry);
  if (!parsed.success || body.isContinued === true || body.editedContent != null) {
    return null;
  }
  return parsed.data.skillId;
}

/**
 * Removes the retried turn's omitted skill from an already ACL-resolved id list. It only ever
 * narrows the list, so every downstream skill path (catalog, manual, always-apply, model-spec,
 * model-invoked tool, skill files, sticky re-priming and handoff agents) loses that one skill
 * for this request while all other access and screening stays as computed.
 */
export function omitGuardrailRetrySkill<T extends { toString(): string }>(
  ids: T[],
  skillId: string | undefined,
): T[] {
  if (!skillId) {
    return ids;
  }
  return ids.filter((id) => id.toString() !== skillId);
}

/**
 * Validates the client's retry field once and moves it to a server-owned request property, so
 * later code never reads the client-writable body. A malformed retry is refused before any
 * screening or generation; omitting a skill never grants access, so no further proof is needed:
 * users can already deactivate any skill through their skill preferences.
 */
export function validateGuardrailSkillRetry(
  req: ServerRequest,
  res: Response,
  next: NextFunction,
): void {
  const body = req.body as (ServerRequest['body'] & GuardrailRetryBody) | undefined;
  const skillId = parseGuardrailSkillRetry(body);
  if (skillId === null) {
    logger.warn('[guardrailRetry] Rejected a malformed guardrail skill retry request');
    res.status(400).json({ error: INVALID_GUARDRAIL_RETRY, code: INVALID_GUARDRAIL_RETRY });
    return;
  }
  if (body) {
    delete body.guardrailRetry;
  }
  req.guardrailSkillRetry = skillId;
  next();
}
