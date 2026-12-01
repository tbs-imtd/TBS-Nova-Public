import { Constants } from 'librechat-data-provider';
import { getNewConversationRouteSearch } from '../useNewConvo';

const NEW_CONVO_ID = Constants.NEW_CONVO as string;
const EPHEMERAL_AGENT_ID = Constants.EPHEMERAL_AGENT_ID as string;

describe('getNewConversationRouteSearch', () => {
  it('replaces a stale route agent id for a new conversation launch', () => {
    expect(
      getNewConversationRouteSearch({
        conversationId: NEW_CONVO_ID,
        currentSearch: '?agent_id=agent_NOVA_PROTECTED_B_v1_2026&prompt=hello',
        routeAgentId: 'agent_NOVA_v1_2026',
      }),
    ).toBe('?prompt=hello&agent_id=agent_NOVA_v1_2026');
  });

  it('removes a stale route agent id when a new conversation launch has no agent', () => {
    expect(
      getNewConversationRouteSearch({
        conversationId: NEW_CONVO_ID,
        currentSearch: '?agent_id=agent_NOVA_PROTECTED_B_v1_2026&prompt=hello',
        routeAgentId: null,
      }),
    ).toBe('?prompt=hello');
  });

  it('does not persist ephemeral agent ids in the new conversation route', () => {
    expect(
      getNewConversationRouteSearch({
        conversationId: NEW_CONVO_ID,
        currentSearch: '?agent_id=agent_NOVA_PROTECTED_B_v1_2026',
        routeAgentId: EPHEMERAL_AGENT_ID,
      }),
    ).toBe('');
  });

  it('preserves the current search params for existing conversations', () => {
    expect(
      getNewConversationRouteSearch({
        conversationId: 'conversation-1',
        currentSearch: '?agent_id=agent_NOVA_PROTECTED_B_v1_2026',
        routeAgentId: 'agent_NOVA_v1_2026',
      }),
    ).toBe('?agent_id=agent_NOVA_PROTECTED_B_v1_2026');
  });

  it('strips stale conversation settings when a route agent owns a new conversation launch', () => {
    expect(
      getNewConversationRouteSearch({
        conversationId: NEW_CONVO_ID,
        currentSearch:
          '?endpoint=azureOpenAI&model=gpt-5.4&classificationMode=unclassified&classification=unclassified&dataClassification=unclassified&assistant_id=0&q=hello&submit=true&agent_id=agent_NOVA_v1_2026',
        routeAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
      }),
    ).toBe('?q=hello&submit=true&agent_id=agent_NOVA_PROTECTED_B_v1_2026');
  });
});
