const mockGetCommandCenterSettings = jest.fn();
jest.mock('~/server/services/CommandCenter/settings', () => ({
  getCommandCenterSettings: (...args) => mockGetCommandCenterSettings(...args),
}));

const mockIsEnabled = jest.fn();
const mockSyncUserEntraGroupMemberships = jest.fn();
const mockSetAuthTokens = jest.fn();
const mockSetOpenIDAuthTokens = jest.fn();
const mockCheckBan = jest.fn();
const mockSaveCredential = jest.fn();
const mockConsumeCommandCenterReturn = jest.fn();
const mockTrackAuditEvent = jest.fn();
const mockLogger = { error: jest.fn() };

jest.mock('@librechat/data-schemas', () => ({
  logger: mockLogger,
}));

jest.mock('@librechat/api', () => ({
  isEnabled: (...args) => mockIsEnabled(...args),
}));

jest.mock('~/server/services/PermissionService', () => ({
  syncUserEntraGroupMemberships: (...args) => mockSyncUserEntraGroupMemberships(...args),
}));

jest.mock('~/server/services/AuthService', () => ({
  setAuthTokens: (...args) => mockSetAuthTokens(...args),
  setOpenIDAuthTokens: (...args) => mockSetOpenIDAuthTokens(...args),
}));

jest.mock('~/server/services/AuditService', () => ({
  trackAuditEvent: (...args) => mockTrackAuditEvent(...args),
}));

jest.mock('~/server/middleware', () => ({
  checkBan: (...args) => mockCheckBan(...args),
}));

jest.mock('~/server/services/CommandCenter/credential', () => ({
  saveCredential: (...args) => mockSaveCredential(...args),
}));

jest.mock('~/server/services/CommandCenter/oauthReturn', () => ({
  consumeCommandCenterReturn: (...args) => mockConsumeCommandCenterReturn(...args),
}));

const { createOAuthHandler } = require('./oauth');

const ORIGINAL_ENV = process.env;

function buildReq(overrides = {}) {
  return {
    user: {
      _id: 'user-123',
      email: 'user@example.com',
      provider: 'openid',
      tokenset: { refresh_token: 'openid-refresh-token', access_token: 'openid-access-token' },
      tenantId: 'tenant-123',
    },
    banned: false,
    ...overrides,
  };
}

function buildRes() {
  return {
    headersSent: false,
    redirect: jest.fn(),
  };
}

describe('createOAuthHandler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCommandCenterSettings.mockResolvedValue({ enabled: true });
    process.env = {
      ...ORIGINAL_ENV,
      DOMAIN_CLIENT: 'http://localhost:3080',
      DOMAIN_SERVER: 'http://localhost:3080',
      OPENID_REUSE_TOKENS: 'false',
    };
    mockIsEnabled.mockImplementation((value) => value === 'true' || value === true);
    mockCheckBan.mockResolvedValue(undefined);
    mockSaveCredential.mockResolvedValue(true);
    mockConsumeCommandCenterReturn.mockReturnValue(false);
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  it('sets OpenID auth tokens when token reuse is enabled', async () => {
    process.env.OPENID_REUSE_TOKENS = 'true';
    const handler = createOAuthHandler('http://localhost:3080/c/new');
    const req = buildReq();
    const res = buildRes();
    const next = jest.fn();

    await handler(req, res, next);

    expect(mockSyncUserEntraGroupMemberships).toHaveBeenCalledWith(req.user, 'openid-access-token');
    expect(mockSetOpenIDAuthTokens).toHaveBeenCalledWith(req.user.tokenset, req, res, {
      userId: 'user-123',
      tenantId: 'tenant-123',
    });
    expect(mockSaveCredential).not.toHaveBeenCalled();
    expect(mockSetAuthTokens).not.toHaveBeenCalled();
    expect(mockTrackAuditEvent).toHaveBeenCalledWith(
      req,
      expect.objectContaining({
        eventName: 'audit.auth.login_succeeded',
        outcome: 'success',
      }),
    );
    expect(res.redirect).toHaveBeenCalledWith('http://localhost:3080/c/new');
    expect(next).not.toHaveBeenCalled();
  });

  it('sets standard auth tokens for OpenID logins without token reuse', async () => {
    const handler = createOAuthHandler('http://localhost:3080/c/new');
    const req = buildReq();
    const res = buildRes();

    await handler(req, res, jest.fn());

    expect(mockSetAuthTokens).toHaveBeenCalledWith('user-123', res, null, req);
    expect(mockSetOpenIDAuthTokens).not.toHaveBeenCalled();
  });

  it('sets standard auth tokens for non-reuse OAuth logins', async () => {
    const handler = createOAuthHandler('http://localhost:3080/c/new');
    const req = buildReq({
      user: { _id: 'user-123', email: 'user@example.com', provider: 'google' },
    });
    const res = buildRes();
    const next = jest.fn();

    await handler(req, res, next);

    expect(mockSetAuthTokens).toHaveBeenCalledWith('user-123', res, null, req);
    expect(mockSetOpenIDAuthTokens).not.toHaveBeenCalled();
    expect(mockTrackAuditEvent).toHaveBeenCalledWith(
      req,
      expect.objectContaining({
        eventName: 'audit.auth.login_succeeded',
        outcome: 'success',
      }),
    );
    expect(res.redirect).toHaveBeenCalledWith('http://localhost:3080/c/new');
    expect(next).not.toHaveBeenCalled();
  });

  it('returns a Command Center reconnect to the originating page', async () => {
    mockConsumeCommandCenterReturn.mockReturnValue(true);
    process.env.OPENID_REUSE_TOKENS = 'true';
    const handler = createOAuthHandler('http://localhost:3080/c/new');
    const req = buildReq();
    const res = buildRes();

    await handler(req, res, jest.fn());

    expect(res.redirect).toHaveBeenCalledWith(
      expect.stringMatching(/\/command-center\?m365=connected$/),
    );
    expect(mockSaveCredential).toHaveBeenCalledWith({
      user: req.user,
      tokenset: req.user.tokenset,
    });
    expect(mockSyncUserEntraGroupMemberships).not.toHaveBeenCalled();
    expect(mockSetOpenIDAuthTokens).not.toHaveBeenCalled();
    expect(mockSetAuthTokens).not.toHaveBeenCalled();
  });
});

it('does not store delegated credentials when Command Center is disabled during consent', async () => {
  mockConsumeCommandCenterReturn.mockReturnValue(true);
  mockGetCommandCenterSettings.mockResolvedValue({ enabled: false });
  mockCheckBan.mockResolvedValue(undefined);
  const res = buildRes();
  await createOAuthHandler()(buildReq(), res, jest.fn());
  expect(mockSaveCredential).not.toHaveBeenCalled();
  expect(res.redirect).toHaveBeenCalledWith(expect.stringContaining('m365=disabled'));
});
