import { logger } from '@librechat/data-schemas';
import { response as expressResponse } from 'express';

import type { ModelPolicyPublished } from 'librechat-data-provider';
import type { IModelPolicy } from '@librechat/data-schemas';
import type { Model, Mongoose } from 'mongoose';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';

import { createModelPolicyLifecycleService } from './lifecycle';
import { createModelPolicyLifecycleHandlers } from './http';

jest.mock('@librechat/data-schemas', () => ({ logger: { error: jest.fn() } }));
jest.mock('./lifecycle', () => ({
  createModelPolicyLifecycleService: jest.fn(),
  ModelPolicyLifecycleError: class ModelPolicyLifecycleError extends Error {},
}));

const mockLogger = jest.mocked(logger);
const mockCreateModelPolicyLifecycleService = jest.mocked(createModelPolicyLifecycleService);
const mockService = {
  getState: jest.fn(),
  saveDraft: jest.fn(),
  discardDraft: jest.fn(),
  publish: jest.fn(),
  getHistory: jest.fn(),
  rollback: jest.fn(),
};

const timestamp = '2026-08-17T12:00:00.000Z';
const assignment = {
  modelId: 'azureOpenAI:gpt-5.6-terra',
  preset: {
    reasoningEffort: 'low' as const,
    verbosity: 'medium' as const,
    allowUserReasoningOverride: false,
    onUnavailable: 'fail_closed' as const,
  },
};
const policy: ModelPolicyPublished = {
  schemaVersion: 1,
  scope: { kind: 'global', key: 'global' },
  version: 3,
  status: 'published',
  catalogueVersion: 'a'.repeat(64),
  changeSummary: 'Publish updated model permissions',
  assignments: {
    chat_default: assignment,
    work_default: assignment,
    title_generation: assignment,
    memory_agent: assignment,
    protected_b_default_agent: assignment,
    protected_b_source_analysis: assignment,
    protected_b_knowledge_base: assignment,
    deep_research: assignment,
    agent_translation: assignment,
    agent_builder_describe: assignment,
    agent_builder_runtime: assignment,
  },
  billing: [],
  createdBy: { id: 'admin-1' },
  createdAt: timestamp,
  updatedBy: { id: 'admin-1' },
  updatedAt: timestamp,
  publishedBy: { id: 'admin-1' },
  publishedAt: timestamp,
};

const dependencies = {
  mongoose: {} as Mongoose,
  ModelPolicy: {} as Model<IModelPolicy>,
};

const createRequest = (body: object): ServerRequest =>
  ({
    body,
    config: { config: { modelPolicy: {} } },
    user: { id: 'admin-1', role: 'ADMIN' },
  }) as ServerRequest;

const createResponse = () => {
  const json = jest.fn();
  const response: Response = Object.assign(Object.create(expressResponse), {
    status: jest.fn().mockReturnThis(),
    json,
  });
  return { response, json };
};

describe('model policy lifecycle cache refresh', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreateModelPolicyLifecycleService.mockReturnValue(mockService);
  });

  it.each([
    ['publish', { expectedVersion: 3, expectedUpdatedAt: timestamp }, mockService.publish],
    [
      'rollback',
      {
        targetVersion: 1,
        expectedPublishedVersion: 2,
        changeSummary: 'Restore the approved model permissions',
      },
      mockService.rollback,
    ],
  ] as const)(
    'refreshes the shared cache after a successful %s',
    async (handler, body, operation) => {
      operation.mockResolvedValue({ policy });
      const onPublishedPolicyChanged = jest.fn().mockResolvedValue(undefined);
      const handlers = createModelPolicyLifecycleHandlers({
        ...dependencies,
        onPublishedPolicyChanged,
      });
      const { response, json } = createResponse();

      await handlers[handler](createRequest(body), response);

      expect(onPublishedPolicyChanged).toHaveBeenCalledWith(policy);
      expect(json).toHaveBeenCalledWith({ policy });
    },
  );

  it('keeps the committed publish successful when cache refresh fails', async () => {
    mockService.publish.mockResolvedValue({ policy });
    const error = new Error('Redis unavailable');
    const onPublishedPolicyChanged = jest.fn().mockRejectedValue(error);
    const handlers = createModelPolicyLifecycleHandlers({
      ...dependencies,
      onPublishedPolicyChanged,
    });
    const { response, json } = createResponse();

    await handlers.publish(
      createRequest({ expectedVersion: 3, expectedUpdatedAt: timestamp }),
      response,
    );

    expect(json).toHaveBeenCalledWith({ policy });
    expect(mockLogger.error).toHaveBeenCalledWith(
      '[modelPolicy] Failed to refresh the published policy cache',
      { error, policyVersion: 3 },
    );
  });

  it('does not refresh the cache when publication fails', async () => {
    mockService.publish.mockRejectedValue(new Error('publish failed'));
    const onPublishedPolicyChanged = jest.fn();
    const handlers = createModelPolicyLifecycleHandlers({
      ...dependencies,
      onPublishedPolicyChanged,
    });
    const { response } = createResponse();

    await handlers.publish(
      createRequest({ expectedVersion: 3, expectedUpdatedAt: timestamp }),
      response,
    );

    expect(onPublishedPolicyChanged).not.toHaveBeenCalled();
  });
});
