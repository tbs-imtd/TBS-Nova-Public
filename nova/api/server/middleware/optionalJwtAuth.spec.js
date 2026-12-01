const mockAuthenticate = jest.fn();
const mockRequireJwtAuth = jest.fn();
const mockTenantContextMiddleware = jest.fn((_req, _res, next) => next());

jest.mock('passport', () => ({
  authenticate: (...args) => mockAuthenticate(...args),
  _strategy: jest.fn(),
}));

jest.mock('@librechat/api', () => ({
  isEnabled: jest.fn(() => false),
  tenantContextMiddleware: (...args) => mockTenantContextMiddleware(...args),
}));

jest.mock(
  './requireJwtAuth',
  () =>
    (...args) =>
      mockRequireJwtAuth(...args),
);

const optionalJwtAuth = require('./optionalJwtAuth');
const { optionalJwtAuthWithCredentialValidation } = optionalJwtAuth;

const createResponse = () => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn().mockReturnThis(),
});

describe('optionalJwtAuthWithCredentialValidation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthenticate.mockImplementation(
      (_strategy, _options, callback) => (req, res, next) =>
        callback(null, false, { message: 'Unauthorized' }, 401, req, res, next),
    );
  });

  it('keeps requests without credentials anonymous', () => {
    const req = { headers: {} };
    const res = createResponse();
    const next = jest.fn();

    optionalJwtAuthWithCredentialValidation(req, res, next);

    expect(mockRequireJwtAuth).not.toHaveBeenCalled();
    expect(mockAuthenticate).toHaveBeenCalledWith('jwt', { session: false }, expect.any(Function));
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('uses required authentication when an authorization credential is present', () => {
    const req = { headers: { authorization: 'Bearer expired-token' } };
    const res = createResponse();
    const next = jest.fn();

    optionalJwtAuthWithCredentialValidation(req, res, next);

    expect(mockRequireJwtAuth).toHaveBeenCalledWith(req, res, next);
    expect(mockAuthenticate).not.toHaveBeenCalled();
  });

  it('treats malformed non-empty authorization credentials as authentication attempts', () => {
    const req = { headers: { authorization: 'invalid-credential' } };
    const res = createResponse();
    const next = jest.fn();

    optionalJwtAuthWithCredentialValidation(req, res, next);

    expect(mockRequireJwtAuth).toHaveBeenCalledWith(req, res, next);
    expect(mockAuthenticate).not.toHaveBeenCalled();
  });
});
