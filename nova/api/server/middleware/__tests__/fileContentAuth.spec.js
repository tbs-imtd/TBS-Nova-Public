const jwt = require('jsonwebtoken');

const mockGetUserById = jest.fn();
const mockFindSession = jest.fn();
const mockRunAsSystem = jest.fn((fn) => fn());
const mockRequireJwtAuth = jest.fn((_req, _res, next) => next());

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  runAsSystem: (...args) => mockRunAsSystem(...args),
}));

jest.mock('~/models', () => ({
  getUserById: (...args) => mockGetUserById(...args),
  findSession: (...args) => mockFindSession(...args),
}));

jest.mock(
  '../requireJwtAuth',
  () =>
    (...args) =>
      mockRequireJwtAuth(...args),
);

const fileContentAuth = require('../fileContentAuth');

const userId = '65cfb246f7ecadb8b1e8036b';
const jwtSecret = 'test-refresh-secret';

const signCookieToken = (payload = {}) =>
  jwt.sign(
    { id: userId, exp: Math.floor(Date.now() / 1000) + 3600, ...payload },
    process.env.JWT_REFRESH_SECRET,
  );

const mockReq = ({ method = 'GET', path = `/${userId}/content`, headers = {}, session } = {}) => ({
  method,
  path,
  headers,
  session,
  user: undefined,
});

const mockRes = () => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn().mockReturnThis(),
  headersSent: false,
});

/** Runs the middleware to completion and returns its `next` spy. */
const run = async (req, res) => {
  const next = jest.fn();
  await fileContentAuth(req, res, next);
  return next;
};

describe('fileContentAuth', () => {
  const originalSecret = process.env.JWT_REFRESH_SECRET;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_REFRESH_SECRET = jwtSecret;
    process.env.OPENID_REUSE_TOKENS = 'false';
    mockFindSession.mockResolvedValue({ _id: 'active-session' });
    mockGetUserById.mockResolvedValue({
      _id: { toString: () => userId },
      role: 'USER',
      tenantId: 'tenant-abc',
    });
  });

  afterAll(() => {
    process.env.JWT_REFRESH_SECRET = originalSecret;
  });

  describe('cookie-authenticated content requests', () => {
    it('authenticates a content GET from the refreshToken cookie', async () => {
      const req = mockReq({ headers: { cookie: `refreshToken=${signCookieToken()}` } });
      const res = mockRes();

      const next = await run(req, res);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
      expect(mockRequireJwtAuth).not.toHaveBeenCalled();
      expect(req.user.id).toBe(userId);
      expect(req.authStrategy).toBe('authCookie');
      expect(mockFindSession).toHaveBeenCalledWith({
        userId,
        refreshToken: expect.any(String),
      });
      expect(mockRunAsSystem).toHaveBeenCalledTimes(2);
    });

    it('authenticates presentation preview content GETs', async () => {
      const req = mockReq({
        path: `/${userId}/presentation-preview/content`,
        headers: { cookie: `refreshToken=${signCookieToken()}` },
      });
      const res = mockRes();

      const next = await run(req, res);

      expect(next).toHaveBeenCalled();
      expect(mockRequireJwtAuth).not.toHaveBeenCalled();
    });

    it('rejects a content GET without cookies', async () => {
      const req = mockReq();
      const res = mockRes();

      const next = await run(req, res);

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
      expect(mockGetUserById).not.toHaveBeenCalled();
    });

    it('rejects an expired refreshToken cookie', async () => {
      const expired = signCookieToken({ exp: Math.floor(Date.now() / 1000) - 3600 });
      const req = mockReq({ headers: { cookie: `refreshToken=${expired}` } });
      const res = mockRes();

      const next = await run(req, res);

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
      expect(mockGetUserById).not.toHaveBeenCalled();
    });

    it('rejects a valid refreshToken cookie after its session is revoked', async () => {
      mockFindSession.mockResolvedValue(null);
      const req = mockReq({ headers: { cookie: `refreshToken=${signCookieToken()}` } });
      const res = mockRes();

      const next = await run(req, res);

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
      expect(mockGetUserById).not.toHaveBeenCalled();
    });

    it('rejects a cookie signed with the wrong secret', async () => {
      const forged = jwt.sign(
        { id: userId, exp: Math.floor(Date.now() / 1000) + 3600 },
        'attacker',
      );
      const req = mockReq({ headers: { cookie: `refreshToken=${forged}` } });
      const res = mockRes();

      const next = await run(req, res);

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
    });

    it('requires a matching active session for OpenID reuse cookies', async () => {
      process.env.OPENID_REUSE_TOKENS = 'true';
      const req = mockReq({
        headers: {
          cookie: `token_provider=openid; refreshToken=oidc-refresh; openid_user_id=${signCookieToken()}`,
        },
        session: { openidTokens: { refreshToken: 'oidc-refresh' } },
      });
      const res = mockRes();

      const next = await run(req, res);

      expect(next).toHaveBeenCalled();
      expect(mockFindSession).not.toHaveBeenCalled();
      expect(mockRunAsSystem).toHaveBeenCalledTimes(1);
    });

    it('rejects OpenID reuse cookies after their session is gone', async () => {
      process.env.OPENID_REUSE_TOKENS = 'true';
      const req = mockReq({
        headers: {
          cookie: `token_provider=openid; refreshToken=stale; openid_user_id=${signCookieToken()}`,
        },
        session: { openidTokens: { refreshToken: 'current' } },
      });
      const res = mockRes();

      const next = await run(req, res);

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
      expect(mockGetUserById).not.toHaveBeenCalled();
    });

    it('rejects a cookie for a user that no longer exists', async () => {
      mockGetUserById.mockResolvedValue(null);
      const req = mockReq({ headers: { cookie: `refreshToken=${signCookieToken()}` } });
      const res = mockRes();

      const next = await run(req, res);

      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
    });
  });

  describe('delegation to JWT authentication', () => {
    it('delegates content GETs that carry an Authorization header', async () => {
      const req = mockReq({
        headers: { authorization: 'Bearer token', cookie: `refreshToken=${signCookieToken()}` },
      });
      const res = mockRes();

      await run(req, res);

      expect(mockRequireJwtAuth).toHaveBeenCalled();
      expect(mockGetUserById).not.toHaveBeenCalled();
    });

    it('does not accept cookies for non-content file routes', async () => {
      const req = mockReq({
        path: `/download/${userId}/file-1`,
        headers: { cookie: `refreshToken=${signCookieToken()}` },
      });
      const res = mockRes();

      await run(req, res);

      expect(mockRequireJwtAuth).toHaveBeenCalled();
      expect(mockGetUserById).not.toHaveBeenCalled();
    });

    it('does not accept cookies for non-GET methods on content paths', async () => {
      const req = mockReq({
        method: 'DELETE',
        headers: { cookie: `refreshToken=${signCookieToken()}` },
      });
      const res = mockRes();

      await run(req, res);

      expect(mockRequireJwtAuth).toHaveBeenCalled();
      expect(mockGetUserById).not.toHaveBeenCalled();
    });
  });
});
