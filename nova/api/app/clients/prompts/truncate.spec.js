const { ContentTypes } = require('librechat-data-provider');
const { truncateToolCallOutputs } = require('./truncate');

jest.mock('./createContextHandlers', () => jest.fn());

const prompts = require('./index');

describe('truncateToolCallOutputs', () => {
  const getTokenCountForMessage = (message) => JSON.stringify(message).length;

  it('is exported from prompts index', () => {
    expect(prompts.truncateToolCallOutputs).toBe(truncateToolCallOutputs);
  });

  it('leaves messages unchanged when they fit the context budget', () => {
    const messages = [
      {
        role: 'assistant',
        content: [
          {
            type: ContentTypes.TOOL_CALL,
            tool_call: {
              id: 'call_1',
              name: 'search',
              output: 'short result',
            },
          },
        ],
      },
    ];

    const result = truncateToolCallOutputs(messages, 1000, getTokenCountForMessage);

    expect(result.dbMessages).toBe(messages);
    expect(result.editedIndices).toEqual([]);
  });

  it('truncates oversized tool outputs when messages exceed the context budget', () => {
    const largeOutput = 'result '.repeat(1000);
    const messages = [
      {
        role: 'assistant',
        content: [
          {
            type: ContentTypes.TOOL_CALL,
            tool_call: {
              id: 'call_1',
              name: 'search',
              output: largeOutput,
            },
          },
        ],
      },
    ];

    const result = truncateToolCallOutputs(messages, 500, getTokenCountForMessage);
    const [message] = result.dbMessages;
    const [part] = message.content;

    expect(result.editedIndices).toEqual([0]);
    expect(part.tool_call.output.length).toBeLessThan(largeOutput.length);
    expect(messages[0].content[0].tool_call.output).toBe(largeOutput);
  });
});
