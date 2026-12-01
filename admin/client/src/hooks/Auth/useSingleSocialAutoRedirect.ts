import { useEffect, useRef } from 'react';
import type { TStartupConfig } from 'librechat-data-provider';

const isProviderEnabled = (provider: string, startupConfig: TStartupConfig) => {
  switch (provider) {
    case 'discord':
      return !!startupConfig.discordLoginEnabled;
    case 'facebook':
      return !!startupConfig.facebookLoginEnabled;
    case 'github':
      return !!startupConfig.githubLoginEnabled;
    case 'google':
      return !!startupConfig.googleLoginEnabled;
    case 'apple':
      return !!startupConfig.appleLoginEnabled;
    case 'openid':
      return !!startupConfig.openidLoginEnabled;
    case 'saml':
      return !!startupConfig.samlLoginEnabled;
    default:
      return false;
  }
};

export function useSingleSocialAutoRedirect({
  startupConfig,
  autoRedirectDisabled,
  skip,
}: {
  startupConfig: TStartupConfig | null | undefined;
  autoRedirectDisabled: boolean;
  skip?: boolean;
}) {
  const hasAutoRedirectedRef = useRef(false);

  useEffect(() => {
    if (skip || autoRedirectDisabled || hasAutoRedirectedRef.current || !startupConfig) {
      return;
    }

    if (!startupConfig.socialLoginEnabled || startupConfig.emailLoginEnabled || !startupConfig.serverDomain) {
      return;
    }

    const enabledProviders = (startupConfig.socialLogins ?? []).filter((provider) =>
      isProviderEnabled(provider, startupConfig),
    );

    if (enabledProviders.length !== 1) {
      return;
    }

    hasAutoRedirectedRef.current = true;
    window.location.href = `${startupConfig.serverDomain}/oauth/${enabledProviders[0]}`;
  }, [autoRedirectDisabled, skip, startupConfig]);
}
