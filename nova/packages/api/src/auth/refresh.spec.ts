import { buildOpenIDRefreshParams } from './refresh';

const ORIGINAL_OPENID_SCOPE = process.env.OPENID_SCOPE;
const ORIGINAL_OPENID_REFRESH_AUDIENCE = process.env.OPENID_REFRESH_AUDIENCE;

describe('buildOpenIDRefreshParams', () => {
  beforeEach(() => {
    delete process.env.OPENID_SCOPE;
    delete process.env.OPENID_REFRESH_AUDIENCE;
  });

  afterAll(() => {
    if (ORIGINAL_OPENID_SCOPE === undefined) {
      delete process.env.OPENID_SCOPE;
    } else {
      process.env.OPENID_SCOPE = ORIGINAL_OPENID_SCOPE;
    }

    if (ORIGINAL_OPENID_REFRESH_AUDIENCE === undefined) {
      delete process.env.OPENID_REFRESH_AUDIENCE;
    } else {
      process.env.OPENID_REFRESH_AUDIENCE = ORIGINAL_OPENID_REFRESH_AUDIENCE;
    }
  });

  it('returns an empty object when no refresh options are configured', () => {
    expect(buildOpenIDRefreshParams()).toEqual({});
  });

  it('includes configured scope and audience', () => {
    process.env.OPENID_SCOPE = 'openid profile email offline_access';
    process.env.OPENID_REFRESH_AUDIENCE = 'api://nova';

    expect(buildOpenIDRefreshParams()).toEqual({
      scope: 'openid profile email offline_access',
      audience: 'api://nova',
    });
  });
});
