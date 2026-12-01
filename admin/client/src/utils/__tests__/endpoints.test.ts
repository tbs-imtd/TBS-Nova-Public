import { Constants, EModelEndpoint } from 'librechat-data-provider';
import { ensureAgentsEndpointAgentId, getLocalizedAgentDescriptionForLanding } from '../endpoints';

describe('endpoints utilities', () => {
  describe('ensureAgentsEndpointAgentId', () => {
    it('adds an ephemeral agent id for agents conversations without one', () => {
      expect(
        ensureAgentsEndpointAgentId({
          endpoint: EModelEndpoint.agents,
          agent_id: '',
          model: 'gpt-5',
        }),
      ).toEqual({
        endpoint: EModelEndpoint.agents,
        agent_id: Constants.EPHEMERAL_AGENT_ID,
        model: 'gpt-5',
      });
    });

    it('leaves non-agent conversations unchanged', () => {
      const conversation = {
        endpoint: EModelEndpoint.openAI,
        agent_id: '',
        model: 'gpt-5',
      };

      expect(ensureAgentsEndpointAgentId(conversation)).toBe(conversation);
    });
  });

  describe('getLocalizedAgentDescriptionForLanding', () => {
    it('uses the localized Nova fallback instead of English legacy copy in French', () => {
      expect(
        getLocalizedAgentDescriptionForLanding({
          agent: {
            description: 'Legacy English description',
            description_en: 'English description',
          },
          lang: 'fr-CA',
          isDefaultNovaAgent: true,
          fallbackDescription: 'Description Nova francaise',
        }),
      ).toBe('Description Nova francaise');
    });

    it('keeps the localized saved description when it exists', () => {
      expect(
        getLocalizedAgentDescriptionForLanding({
          agent: {
            description_en: 'English description',
            description_fr: 'Description francaise',
          },
          lang: 'fr-CA',
          isDefaultNovaAgent: true,
          fallbackDescription: 'Description Nova francaise',
        }),
      ).toBe('Description francaise');
    });
  });
});
