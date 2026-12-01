import type { TSubmission } from './shared-types';
import createPayload from './createPayload';
import { EModelEndpoint } from './schemas';
import { EndpointURLs } from './config';

const conversationId = 'conversation-1';

function createSubmission({
  endpointOption,
  isEdited = false,
}: {
  endpointOption: TSubmission['endpointOption'];
  isEdited?: boolean;
}): TSubmission {
  return {
    isEdited,
    isTemporary: false,
    messages: [],
    conversation: {
      conversationId,
      endpoint: endpointOption.endpoint,
    },
    userMessage: {
      messageId: 'message-1',
      conversationId,
      parentMessageId: null,
      text: 'Generate a report',
      sender: 'User',
      isCreatedByUser: true,
    },
    endpointOption,
  };
}

describe('createPayload', () => {
  it('routes Deep Research submissions through the research endpoint before Assistant endpoints', () => {
    const { payload, server } = createPayload(
      createSubmission({
        endpointOption: {
          endpoint: EModelEndpoint.assistants,
          endpointType: EModelEndpoint.assistants,
          model: 'gpt-5.4',
          deepResearch: {
            enabled: true,
          },
        },
      }),
    );

    expect(server).toBe(EndpointURLs.research);
    expect(payload.deepResearch?.enabled).toBe(true);
  });

  it('keeps normal Assistant edits on the Assistant modify endpoint', () => {
    const { server } = createPayload(
      createSubmission({
        isEdited: true,
        endpointOption: {
          endpoint: EModelEndpoint.assistants,
          endpointType: EModelEndpoint.assistants,
          model: 'gpt-5.4',
        },
      }),
    );

    expect(server).toBe(`${EndpointURLs[EModelEndpoint.assistants]}/modify`);
  });
});
