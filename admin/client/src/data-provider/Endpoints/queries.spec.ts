import { QueryClient } from '@tanstack/react-query';

import { QueryKeys } from 'librechat-data-provider';
import type t from 'librechat-data-provider';

import { getStartupConfigQueryData, startupConfigKey } from './queries';

const buildStartupConfig = (appTitle: string) =>
  ({
    appTitle,
  }) as t.TStartupConfig;

describe('startup config cache helpers', () => {
  it('reads authenticated startup config from the auth-aware cache key', () => {
    const queryClient = new QueryClient();
    const publicConfig = buildStartupConfig('Public Nova');
    const authenticatedConfig = buildStartupConfig('Authenticated Nova');

    queryClient.setQueryData(startupConfigKey(false), publicConfig);
    queryClient.setQueryData(startupConfigKey(true), authenticatedConfig);

    expect(getStartupConfigQueryData(queryClient)).toBe(authenticatedConfig);
  });

  it('falls back to matching startup config prefix entries', () => {
    const queryClient = new QueryClient();
    const authenticatedConfig = buildStartupConfig('Authenticated Nova');

    queryClient.setQueryData([QueryKeys.startupConfig, true, 'default'], authenticatedConfig);

    expect(getStartupConfigQueryData(queryClient)).toBe(authenticatedConfig);
  });
});
