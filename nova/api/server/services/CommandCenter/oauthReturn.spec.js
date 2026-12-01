const { markCommandCenterReturn, consumeCommandCenterReturn } = require('./oauthReturn');

describe('Command Center OAuth return marker', () => {
  it('uses a short-lived HttpOnly cookie and consumes it once', () => {
    const marked = { cookie: jest.fn() };
    markCommandCenterReturn(marked);

    expect(marked.cookie).toHaveBeenCalledWith(
      'command_center_oauth_return',
      '1',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', maxAge: 600000 }),
    );

    const consumed = { clearCookie: jest.fn() };
    expect(
      consumeCommandCenterReturn(
        { headers: { cookie: 'command_center_oauth_return=1' } },
        consumed,
      ),
    ).toBe(true);
    expect(consumed.clearCookie).toHaveBeenCalledWith(
      'command_center_oauth_return',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax' }),
    );
  });

  it('ignores requests without the fixed return marker', () => {
    expect(consumeCommandCenterReturn({ headers: {} }, { clearCookie: jest.fn() })).toBe(false);
  });
});
