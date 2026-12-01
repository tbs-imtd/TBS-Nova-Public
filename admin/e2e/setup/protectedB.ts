import path from 'path';
import { randomUUID } from 'node:crypto';
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { connectDb } from '@librechat/backend/db/connect';
import {
  deleteConvos,
  deleteMessages,
  findUser,
  recordMessage,
  saveConvo,
} from '@librechat/backend/models';

import { AGENT_IDS } from '../../client/src/constants/agents';
import localUser from '../config';

type ProtectedBSettings = {
  policies: ClassificationPolicies;
  updatedAt?: string | null;
  updatedBy?: string | null;
  updatedByName?: string | null;
  updatedByEmail?: string | null;
  availableModels?: Record<string, string[]>;
  availableTools?: string[];
};

type ClassificationKey = 'protected_b' | 'unclassified';

type ClassificationPolicy = {
  enabled: boolean;
  allowedModels: Record<string, string[]>;
  allowedTools: string[];
  allowActions: boolean;
  defaultAgentId?: string | null;
};

type ClassificationPolicies = Record<ClassificationKey, ClassificationPolicy>;

type SeededProtectedBPolicy = ClassificationPolicy & {
  defaultAgentId: string;
};

type SeedProtectedBOptions = {
  enabled?: boolean;
  allowedModels?: Record<string, string[]>;
  allowedTools?: string[];
  allowActions?: boolean;
  defaultAgentId?: string;
};

type AgentRecord = {
  provider?: string | null;
  model?: string | null;
};

/* eslint-disable @typescript-eslint/no-require-imports */
const moduleAlias = require('module-alias');
moduleAlias({ base: path.resolve(process.cwd(), 'api') });

const { getAgent } = require('../../api/models/Agent') as {
  getAgent: (searchParameter: { id: string }) => Promise<AgentRecord | null>;
};
/* eslint-enable @typescript-eslint/no-require-imports */

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3080';
const protectedBEndpoint = `${baseURL}/api/admin/security/protected-b`;
const loginEndpoint = `${baseURL}/api/auth/login`;
let authToken: string | null = null;

export const protectedBDocumentPdfPath = path.resolve(
  process.cwd(),
  'docs/TestsDocuments/Fake protected b document for testing.pdf',
);

const buildRequestError = async (response: APIResponse, action: string) => {
  const detail = await response.text();
  throw new Error(`Protected B ${action} failed: ${response.status} ${detail}`);
};

const getAdminAuthHeaders = async (request: APIRequestContext) => {
  if (!authToken) {
    const response = await request.post(loginEndpoint, {
      data: {
        email: localUser.email,
        password: localUser.password,
      },
    });

    if (!response.ok()) {
      await buildRequestError(response, 'login');
    }

    const body = (await response.json()) as { token?: string };
    if (!body.token) {
      throw new Error('Protected B login did not return an auth token.');
    }
    authToken = body.token;
  }

  return { Authorization: `Bearer ${authToken}` };
};

const ensureAllowedDefaultAgentModel = async ({
  allowedModels,
  defaultAgentId,
}: {
  allowedModels: Record<string, string[]>;
  defaultAgentId: string;
}) => {
  let db: Awaited<ReturnType<typeof connectDb>> | undefined;

  try {
    db = await connectDb();
    const agent = await getAgent({ id: defaultAgentId });
    if (!agent?.provider || !agent?.model) {
      throw new Error(
        `Protected B default agent "${defaultAgentId}" is missing a provider or model.`,
      );
    }

    const nextAllowedModels = { ...allowedModels };
    const providerModels = new Set(nextAllowedModels[agent.provider] ?? []);
    providerModels.add(agent.model);
    nextAllowedModels[agent.provider] = Array.from(providerModels);

    return nextAllowedModels;
  } finally {
    if (db?.connection) {
      await db.connection.close();
    }
  }
};

export const getProtectedBSettings = async (
  request: APIRequestContext,
): Promise<ProtectedBSettings> => {
  const response = await request.get(protectedBEndpoint, {
    headers: await getAdminAuthHeaders(request),
  });
  if (!response.ok()) {
    await buildRequestError(response, 'GET');
  }

  return (await response.json()) as ProtectedBSettings;
};

export const updateProtectedBSettings = async (
  request: APIRequestContext,
  policies: ClassificationPolicies,
): Promise<ProtectedBSettings> => {
  const response = await request.put(protectedBEndpoint, {
    data: { policies },
    headers: await getAdminAuthHeaders(request),
  });
  if (!response.ok()) {
    await buildRequestError(response, 'PUT');
  }

  return (await response.json()) as ProtectedBSettings;
};

const getProtectedBPolicy = (settings: ProtectedBSettings) => settings.policies.protected_b;

export const seedProtectedBConfig = async (
  request: APIRequestContext,
  options: SeedProtectedBOptions = {},
): Promise<SeededProtectedBPolicy> => {
  const current = await getProtectedBSettings(request);
  const currentPolicy = getProtectedBPolicy(current);
  const defaultAgentId =
    options.defaultAgentId ?? currentPolicy.defaultAgentId ?? AGENT_IDS.PROTECTED_B_DEFAULT;
  const allowedModels = await ensureAllowedDefaultAgentModel({
    allowedModels: options.allowedModels ?? currentPolicy.allowedModels ?? {},
    defaultAgentId,
  });
  const updated = await updateProtectedBSettings(request, {
    ...current.policies,
    protected_b: {
      ...currentPolicy,
      enabled: options.enabled ?? true,
      allowedModels,
      allowedTools: options.allowedTools ?? currentPolicy.allowedTools ?? [],
      allowActions: options.allowActions ?? currentPolicy.allowActions ?? false,
      defaultAgentId,
    },
  });

  return {
    ...getProtectedBPolicy(updated),
    defaultAgentId,
  };
};

export const restoreProtectedBConfig = async (
  request: APIRequestContext,
  settings: ProtectedBSettings,
) => updateProtectedBSettings(request, settings.policies);

export const clearTestUserConversations = async (email: string) => {
  let db: Awaited<ReturnType<typeof connectDb>> | undefined;

  try {
    db = await connectDb();
    const foundUser = await findUser({ email });
    if (!foundUser) {
      return;
    }

    try {
      await deleteConvos(foundUser._id, {});
    } catch (error) {
      if (
        !(error instanceof Error) ||
        error.message !== 'Conversation not found or already deleted.'
      ) {
        throw error;
      }
    }

    await deleteMessages({ user: foundUser._id });
  } finally {
    if (db?.connection) {
      await db.connection.close();
    }
  }
};

export const seedLockedProtectedBConversation = async ({
  email,
  defaultAgentId,
}: {
  email: string;
  defaultAgentId: string;
}) => {
  let db: Awaited<ReturnType<typeof connectDb>> | undefined;

  try {
    db = await connectDb();
    const foundUser = await findUser({ email });
    if (!foundUser) {
      throw new Error(`Could not find user "${email}" while seeding a Protected B conversation.`);
    }

    const conversationId = randomUUID();
    const userMessageId = randomUUID();
    const assistantMessageId = randomUUID();
    const req = {
      user: { id: String(foundUser._id) },
      body: {
        classification: 'protected_b',
        dataClassification: 'protected_b',
      },
    };

    await recordMessage({
      user: String(foundUser._id),
      endpoint: 'agents',
      messageId: userMessageId,
      conversationId,
      parentMessageId: null,
      sender: foundUser.name ?? 'Test User',
      text: 'Protected B seeded prompt',
      isCreatedByUser: true,
      metadata: { classification: 'protected_b' },
    });

    await recordMessage({
      user: String(foundUser._id),
      endpoint: 'agents',
      messageId: assistantMessageId,
      conversationId,
      parentMessageId: userMessageId,
      sender: 'TBS Nova Protected B',
      text: 'Protected B seeded response',
      isCreatedByUser: false,
      metadata: { classification: 'protected_b' },
    });

    await saveConvo(
      req,
      {
        conversationId,
        endpoint: 'agents',
        endpointType: 'agents',
        agent_id: defaultAgentId,
        title: 'Protected B seeded conversation',
        classification: 'protected_b',
        dataClassification: 'protected_b',
        classificationMode: 'protected_b',
      },
      { context: 'e2e/setup/protectedB.ts - seedLockedProtectedBConversation' },
    );

    return conversationId;
  } finally {
    if (db?.connection) {
      await db.connection.close();
    }
  }
};
