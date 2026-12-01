import type { TStartupConfig } from 'librechat-data-provider';

type AdminCenterEnv = {
  DEV?: boolean;
  VITE_NOVA_ADMIN_URL?: string;
};

type AdminCenterStartupConfig = Pick<Partial<TStartupConfig>, 'adminCenterUrl'>;

function normalizeAdminCenterUrl(url: string | null | undefined): string {
  const configuredUrl = (url ?? '').trim();

  if (configuredUrl) {
    return configuredUrl.replace(/\/$/, '');
  }

  return '';
}

export function getAdminCenterUrl(
  startupConfig?: AdminCenterStartupConfig | null,
  env: AdminCenterEnv = import.meta.env,
): string {
  const runtimeUrl = normalizeAdminCenterUrl(startupConfig?.adminCenterUrl);
  if (runtimeUrl) {
    return runtimeUrl;
  }

  const buildUrl = normalizeAdminCenterUrl(env.VITE_NOVA_ADMIN_URL);
  if (buildUrl) {
    return buildUrl;
  }

  return env.DEV === true ? 'http://localhost:3091' : '';
}
