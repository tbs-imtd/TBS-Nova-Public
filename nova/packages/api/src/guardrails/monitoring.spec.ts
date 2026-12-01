import { randomUUID } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import { GuardrailError } from './errors';
import {
  configureGuardrailMonitoring,
  initializeGuardrailMonitoring,
  recordGuardrailBlock,
} from './monitoring';

const context = {
  actor_id: 'user',
  tenant_id: 'tenant',
  conversation_id: 'private-conversation',
  correlation_id: 'private-correlation',
  classification: 'unclassified' as const,
  language: 'en' as const,
  source_ip: 'private-ip',
  forwarded_ip: '',
};
afterEach(() => {
  configureGuardrailMonitoring(undefined);
  jest.restoreAllMocks();
});

it('continues startup without writes or database diagnostics when monitoring indexes fail', async () => {
  const warning = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
  const save = jest.fn(async () => undefined);
  const blocked = new GuardrailError('guardrail_blocked', {
    errorId: randomUUID(),
    ruleIds: ['jailbreak'],
    evaluationMs: null,
  });
  configureGuardrailMonitoring(save);
  await expect(
    initializeGuardrailMonitoring(async () => {
      throw new Error('private createIndex privilege/connection failure');
    }, save),
  ).resolves.toBeUndefined();
  await recordGuardrailBlock(context, blocked);
  expect(save).not.toHaveBeenCalled();
  expect(warning).toHaveBeenCalledWith('guardrails.monitoring.write_failed reason=indexes');
  expect(JSON.stringify(warning.mock.calls)).not.toContain('private');

  await initializeGuardrailMonitoring(async () => undefined, save);
  await recordGuardrailBlock(context, blocked);
  expect(save).toHaveBeenCalledTimes(1);
});

it('records only a content-free projection, with unique guardrail names and the original time', async () => {
  const save = jest.fn(async () => undefined);
  configureGuardrailMonitoring(save);
  const errorId = randomUUID();
  const occurredAt = '2026-11-13T12:00:00.000Z';
  await recordGuardrailBlock(
    context,
    new GuardrailError('guardrail_blocked', {
      errorId,
      occurredAt,
      ruleIds: ['jailbreak', 'jailbreak', 'violence'],
      evaluationMs: 123,
    }),
  );
  expect(save).toHaveBeenCalledWith({
    tenantId: 'tenant',
    userId: 'user',
    eventId: errorId,
    occurredAt: new Date(occurredAt),
    rules: ['jailbreak', 'violence'],
  });
  expect(JSON.stringify(save.mock.calls)).not.toMatch(/private|evaluationMs|classification/);
});

it('excludes technical failures and records Azure evaluator filter blocks without inventing a policy', async () => {
  const save = jest.fn(async () => undefined);
  configureGuardrailMonitoring(save);
  await recordGuardrailBlock(context, new GuardrailError('guardrail_unavailable'));
  await recordGuardrailBlock(context, new GuardrailError('guardrail_evaluation_failed'));
  expect(save).not.toHaveBeenCalled();
  await recordGuardrailBlock(
    context,
    new GuardrailError('guardrail_blocked', {
      errorId: randomUUID(),
      ruleIds: [],
      evaluationMs: null,
      reason: 'azure_content_filter',
    }),
  );
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ rules: ['azure_content_filter'] }));
});

it('preserves the refusal and redacts storage exceptions when recording fails', async () => {
  const warning = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
  configureGuardrailMonitoring(async () => {
    throw new Error('private-database-credentials');
  });
  await expect(
    recordGuardrailBlock(
      context,
      new GuardrailError('guardrail_harm', {
        errorId: randomUUID(),
        ruleIds: ['self_harm'],
        evaluationMs: null,
      }),
    ),
  ).resolves.toBeUndefined();
  expect(warning).toHaveBeenCalledWith('guardrails.monitoring.write_failed reason=storage');
  expect(JSON.stringify(warning.mock.calls)).not.toContain('credentials');
  warning.mockImplementation(() => {
    throw new Error('logging transport unavailable');
  });
  await expect(
    recordGuardrailBlock(
      context,
      new GuardrailError('guardrail_harm', {
        errorId: randomUUID(),
        ruleIds: ['self_harm'],
        evaluationMs: null,
      }),
    ),
  ).resolves.toBeUndefined();
});
