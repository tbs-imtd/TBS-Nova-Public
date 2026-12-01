import { EModelEndpoint, ClassificationMode, DataClassification } from 'librechat-data-provider';
import type { TStartupConfig } from 'librechat-data-provider';

import { buildConversationUpdate } from '../useEventHandlers';

type TestStartupConfig = Pick<Partial<TStartupConfig>, 'classificationPolicies' | 'protectedB'>;

const buildStartupConfig = (): TestStartupConfig => ({
  classificationPolicies: {
    protected_b: {
      enabled: true,
      allowedModels: {},
      allowedTools: [],
      allowActions: false,
      defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
    },
    unclassified: {
      enabled: true,
      allowedModels: {},
      allowedTools: [],
      allowActions: false,
      defaultAgentId: null,
    },
  },
  protectedB: {
    enabled: true,
    allowedModels: {},
    allowedTools: [],
    allowActions: false,
    defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
  },
});

describe('buildConversationUpdate', () => {
  it('commits Protected B classification when a pending Protected B chat gets a real conversation id', () => {
    const update = buildConversationUpdate({
      startupConfig: buildStartupConfig(),
      prevState: {
        conversationId: 'new',
        endpoint: EModelEndpoint.agents,
        agent_id: 'agent_NOVA_PROTECTED_B_v1_2026',
        title: 'New Chat',
        classificationMode: ClassificationMode.protected_b,
        classification: DataClassification.unclassified,
        dataClassification: DataClassification.unclassified,
      },
      conversation: {
        conversationId: 'protected-convo-1',
      },
      fallbackConversation: {
        conversationId: 'new',
        endpoint: EModelEndpoint.agents,
        agent_id: 'agent_NOVA_PROTECTED_B_v1_2026',
        classificationMode: ClassificationMode.protected_b,
        classification: DataClassification.unclassified,
        dataClassification: DataClassification.unclassified,
      },
      conversationId: 'protected-convo-1',
      title: 'Protected B chat',
    });

    expect(update).toMatchObject({
      conversationId: 'protected-convo-1',
      title: 'Protected B chat',
      classificationMode: 'protected_b',
      classification: 'protected_b',
      dataClassification: 'protected_b',
      agent_id: 'agent_NOVA_PROTECTED_B_v1_2026',
    });
  });

  it('keeps unclassified chats unclassified when the pending selection is not Protected B', () => {
    const update = buildConversationUpdate({
      startupConfig: buildStartupConfig(),
      prevState: {
        conversationId: 'new',
        endpoint: EModelEndpoint.agents,
        agent_id: 'agent_NOVA_v1_2026',
        title: 'New Chat',
        classificationMode: ClassificationMode.unclassified,
        classification: DataClassification.unclassified,
        dataClassification: DataClassification.unclassified,
      },
      conversation: {
        conversationId: 'unclassified-convo-1',
      },
      fallbackConversation: {
        conversationId: 'new',
        endpoint: EModelEndpoint.agents,
        agent_id: 'agent_NOVA_v1_2026',
        classificationMode: ClassificationMode.unclassified,
        classification: DataClassification.unclassified,
        dataClassification: DataClassification.unclassified,
      },
      conversationId: 'unclassified-convo-1',
      title: 'Unclassified chat',
    });

    expect(update).toMatchObject({
      conversationId: 'unclassified-convo-1',
      title: 'Unclassified chat',
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
      agent_id: 'agent_NOVA_v1_2026',
    });
  });
});
