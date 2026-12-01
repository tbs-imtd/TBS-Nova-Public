const { createAgentBuilderAccessMiddleware } = require('./agentBuilderAccess');

describe('createAgentBuilderAccessMiddleware', () => {
  it('does not require CREATE permission for ordinary agent chat', () => {
    const checkAgentCreate = jest.fn();
    const next = jest.fn();
    const middleware = createAgentBuilderAccessMiddleware(checkAgentCreate);

    middleware({ body: {} }, {}, next);

    expect(checkAgentCreate).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('enforces CREATE permission when builder mode is client-selected', () => {
    const checkAgentCreate = jest.fn((_req, res) => res.status(403).json({ error: 'Forbidden' }));
    const next = jest.fn();
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    const middleware = createAgentBuilderAccessMiddleware(checkAgentCreate);
    const req = { body: { builder: true } };

    middleware(req, res, next);

    expect(checkAgentCreate).toHaveBeenCalledWith(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});
