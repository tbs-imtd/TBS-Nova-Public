const mockResolveBuildInfo = jest.fn();

jest.mock('@librechat/api', () => ({
  resolveBuildInfo: (...args) => mockResolveBuildInfo(...args),
}));

const { version } = require('../../../package.json');
const { getReleaseInfo, injectReleaseId } = require('../release');

describe('release utilities', () => {
  beforeEach(() => {
    mockResolveBuildInfo.mockReturnValue({
      commit: 'abcdef1234567890',
      buildDate: '2026-09-08T12:00:00Z',
    });
  });

  it('uses the immutable commit as the release identifier', () => {
    expect(getReleaseInfo()).toEqual({
      id: 'abcdef1234567890',
      version,
      commit: 'abcdef1234567890',
      buildDate: '2026-09-08T12:00:00Z',
    });
  });

  it('falls back to the application version without build metadata', () => {
    mockResolveBuildInfo.mockReturnValue({ commit: null, buildDate: null });

    expect(getReleaseInfo().id).toBe(version);
  });

  it('injects the active release identifier into the application shell', () => {
    const indexHTML = '<meta name="nova-release-id" content="__NOVA_RELEASE_ID__" />';

    expect(injectReleaseId(indexHTML)).toContain('content="abcdef1234567890"');
  });
});
