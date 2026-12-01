const AgentClient = require('../client');

describe('AgentClient conversation metadata', () => {
  it('preserves the validated interaction mode in save options', () => {
    const client = new AgentClient({
      req: { body: { endpointOption: { interactionMode: 'work' } } },
      res: {},
      agent: { id: 'agent-1', model_parameters: {} },
      endpoint: 'agents',
    });

    expect(client.getSaveOptions()).toEqual(expect.objectContaining({ interactionMode: 'work' }));
  });
});
