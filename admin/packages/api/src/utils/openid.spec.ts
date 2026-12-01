import { logHeaders, safeStringify, sanitizeUrlForLogging } from './openid';

describe('openid logging helpers', () => {
  it('masks sensitive URLSearchParams values', () => {
    const params = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: 'refresh-token-value',
      client_secret: 'super-secret-client-secret',
    });

    expect(safeStringify(params)).toBe(
      '{"grant_type":"refresh_token","refresh_token":"[REDACTED]","client_secret":"[REDACTED]"}',
    );
  });

  it('masks sensitive query parameters in URLs', () => {
    expect(
      sanitizeUrlForLogging(
        'https://idp.example.com/logout?id_token_hint=jwt-token&post_logout_redirect_uri=https://app.example.com/login',
      ),
    ).toBe(
      'https://idp.example.com/logout?id_token_hint=%5BREDACTED%5D&post_logout_redirect_uri=https%3A%2F%2Fapp.example.com%2Flogin',
    );
  });

  it('masks authorization and cookie headers', () => {
    const headers = new Headers({
      Authorization: 'Bearer secret-token',
      Cookie: 'openid_id_token=jwt-token',
      'X-Trace-Id': 'trace-123',
    });

    expect(logHeaders(headers)).toBe(
      '{"authorization":"[REDACTED]","cookie":"[REDACTED]","x-trace-id":"trace-123"}',
    );
  });
});
