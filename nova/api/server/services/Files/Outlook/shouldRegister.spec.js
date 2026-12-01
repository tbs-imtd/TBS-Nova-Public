const { EToolResources } = require('librechat-data-provider');
const { shouldRegisterMsgLeafWithAgent } = require('./process');

describe('shouldRegisterMsgLeafWithAgent', () => {
  it('returns false without agent_id or tool_resource', () => {
    expect(
      shouldRegisterMsgLeafWithAgent({
        messageAttachment: false,
        agent_id: 'a',
        tool_resource: undefined,
      }),
    ).toBe(false);
  });

  it('returns true for agent panel uploads', () => {
    expect(
      shouldRegisterMsgLeafWithAgent({
        messageAttachment: false,
        agent_id: 'agent-1',
        tool_resource: EToolResources.file_search,
      }),
    ).toBe(true);
  });

  it('returns false for chat message attachments with file_search', () => {
    expect(
      shouldRegisterMsgLeafWithAgent({
        messageAttachment: true,
        agent_id: 'agent-1',
        tool_resource: EToolResources.file_search,
      }),
    ).toBe(false);
  });

  it('returns false for chat message attachments without tool_resource', () => {
    expect(
      shouldRegisterMsgLeafWithAgent({
        messageAttachment: true,
        agent_id: 'agent-1',
        tool_resource: undefined,
      }),
    ).toBe(false);
  });
});
