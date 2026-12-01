const {
  assertNovaApiBaseUrlForDeployment,
  getNovaApiBaseUrl,
  isLocalNovaApiBaseUrl,
} = require('../novaApiBaseUrl');

describe('novaApiBaseUrl', () => {
  it('defaults to localhost for non-production local development', () => {
    expect(getNovaApiBaseUrl({})).toBe('http://localhost:3080');
  });

  it('returns a trimmed configured Nova base URL', () => {
    expect(getNovaApiBaseUrl({ NOVA_API_BASE_URL: ' http://api:3080/ ' })).toBe('http://api:3080');
  });

  it('rejects credentials embedded in NOVA_API_BASE_URL', () => {
    expect(() => getNovaApiBaseUrl({ NOVA_API_BASE_URL: 'http://user:pass@api:3080' })).toThrow(
      'NOVA_API_BASE_URL must be an HTTP(S) URL without embedded credentials',
    );
  });

  it('detects localhost Nova targets', () => {
    expect(isLocalNovaApiBaseUrl('http://localhost:3080')).toBe(true);
    expect(isLocalNovaApiBaseUrl('http://127.0.0.1:3080')).toBe(true);
    expect(isLocalNovaApiBaseUrl('http://[::1]:3080')).toBe(true);
    expect(isLocalNovaApiBaseUrl('http://api:3080')).toBe(false);
  });

  it('allows missing NOVA_API_BASE_URL outside production', () => {
    expect(() => assertNovaApiBaseUrlForDeployment({ NODE_ENV: 'development' })).not.toThrow();
  });

  it('requires NOVA_API_BASE_URL in production', () => {
    expect(() => assertNovaApiBaseUrlForDeployment({ NODE_ENV: 'production' })).toThrow(
      /NOVA_API_BASE_URL is required when NODE_ENV=production/,
    );
  });

  it.each(['http://localhost:3080', 'http://[::1]:3080'])(
    'rejects local NOVA_API_BASE_URL %s in production',
    (novaApiBaseUrl) => {
      expect(() =>
        assertNovaApiBaseUrlForDeployment({
          NODE_ENV: 'production',
          NOVA_API_BASE_URL: novaApiBaseUrl,
        }),
      ).toThrow(/must not point to localhost in production/);
    },
  );

  it.each(['http://api:3080', 'http://host.docker.internal:3080'])(
    'accepts the reachable Docker Nova address %s in production',
    (novaApiBaseUrl) => {
      expect(() =>
        assertNovaApiBaseUrlForDeployment({
          NODE_ENV: 'production',
          NOVA_API_BASE_URL: novaApiBaseUrl,
        }),
      ).not.toThrow();
    },
  );
});
