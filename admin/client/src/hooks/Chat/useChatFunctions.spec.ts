import { ClassificationMode, DataClassification, EModelEndpoint } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import {
  getNewConversationSubmissionPath,
  getSourceAnalysisConversation,
} from './useChatFunctions';

const protectedBAgentId = 'agent_NOVA_PROTECTED_B_v1_2026';

const buildConversation = (): TConversation => ({
  conversationId: 'new',
  title: 'New Chat',
  endpoint: EModelEndpoint.agents,
  endpointType: EModelEndpoint.agents,
  agent_id: protectedBAgentId,
  model: '',
  assistant_id: '',
  spec: null,
  iconURL: null,
  modelLabel: null,
  classificationMode: ClassificationMode.protected_b,
  classification: DataClassification.unclassified,
  dataClassification: DataClassification.unclassified,
  createdAt: '',
  updatedAt: '',
});

describe('getSourceAnalysisConversation', () => {
  it('commits pending Protected B state for Source Analysis submissions', () => {
    const conversation = buildConversation();

    const result = getSourceAnalysisConversation({
      conversation,
      sourceAnalysisEnabled: true,
    });

    expect(result).toEqual(
      expect.objectContaining({
        endpoint: EModelEndpoint.agents,
        agent_id: protectedBAgentId,
        classificationMode: ClassificationMode.protected_b,
        classification: DataClassification.protected_b,
        dataClassification: DataClassification.protected_b,
      }),
    );
  });

  it('leaves normal submissions unchanged', () => {
    const conversation = buildConversation();

    const result = getSourceAnalysisConversation({
      conversation,
      sourceAnalysisEnabled: false,
    });

    expect(result).toBe(conversation);
  });
});

describe('getNewConversationSubmissionPath', () => {
  it('preserves the selected agent on new-chat submissions', () => {
    expect(getNewConversationSubmissionPath(buildConversation())).toBe(
      `/c/new?agent_id=${protectedBAgentId}`,
    );
  });

  it('uses the plain new-chat path when no agent is selected', () => {
    expect(getNewConversationSubmissionPath({ ...buildConversation(), agent_id: '' })).toBe(
      '/c/new',
    );
  });
});
