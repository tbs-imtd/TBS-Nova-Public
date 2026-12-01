import { getAdminCenterUrl } from './adminCenterUrl';

describe('getAdminCenterUrl', () => {
  it('uses the runtime admin URL without a trailing slash', () => {
    expect(
      getAdminCenterUrl(
        {
          adminCenterUrl: 'https://runtime-admin.example.test/',
        },
        {
          DEV: true,
          VITE_NOVA_ADMIN_URL: 'https://build-admin.example.test/',
        },
      ),
    ).toBe('https://runtime-admin.example.test');
  });

  it('uses the build-time admin URL without a trailing slash when runtime is not configured', () => {
    expect(
      getAdminCenterUrl(null, {
        DEV: true,
        VITE_NOVA_ADMIN_URL: 'https://build-admin.example.test/',
      }),
    ).toBe('https://build-admin.example.test');
  });

  it('uses the local admin app URL during development when no URL is configured', () => {
    expect(getAdminCenterUrl(null, { DEV: true })).toBe('http://localhost:3091');
  });

  it('hides the link in production when no URL is configured', () => {
    expect(getAdminCenterUrl(null, { DEV: false })).toBe('');
  });

  it('treats blank configured URLs as unset', () => {
    expect(
      getAdminCenterUrl(
        { adminCenterUrl: '   ' },
        { DEV: false, VITE_NOVA_ADMIN_URL: 'https://admin.example.test/' },
      ),
    ).toBe('https://admin.example.test');
  });
});
