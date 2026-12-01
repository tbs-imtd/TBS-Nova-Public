const { assertRequiredEnvVars, getMissingEnvVars } = require('../requiredEnv');

describe('requiredEnv', () => {
  it('returns missing names for undefined and blank values', () => {
    expect(
      getMissingEnvVars(['JWT_SECRET', 'JWT_REFRESH_SECRET', 'CREDS_KEY'], {
        JWT_SECRET: 'secret',
        JWT_REFRESH_SECRET: '   ',
      }),
    ).toEqual(['JWT_REFRESH_SECRET', 'CREDS_KEY']);
  });

  it('throws a clear error for missing required variables', () => {
    expect(() => assertRequiredEnvVars(['JWT_SECRET'], {})).toThrow(
      'Missing required environment variable(s): JWT_SECRET',
    );
  });

  it('does not throw when all required variables are set', () => {
    expect(() =>
      assertRequiredEnvVars(['JWT_SECRET', 'JWT_REFRESH_SECRET'], {
        JWT_SECRET: 'secret',
        JWT_REFRESH_SECRET: 'refresh-secret',
      }),
    ).not.toThrow();
  });
});
