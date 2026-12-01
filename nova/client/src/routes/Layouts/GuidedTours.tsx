import { useContext } from 'react';
import { Outlet } from 'react-router-dom';

import { OnboardingTourProvider } from '~/components/Tour';
import AutomaticReleaseNotice from '~/components/Notifications/AutomaticReleaseNotice';
import { useGetStartupConfig, useUserTermsQuery } from '~/data-provider';
import { AuthContext } from '~/hooks';

export default function GuidedToursLayout() {
  const authContext = useContext(AuthContext);
  const isAuthenticated = authContext?.isAuthenticated === true;
  const startupConfigQuery = useGetStartupConfig();
  const termsAcceptanceRequired =
    startupConfigQuery.data?.interface?.termsOfService?.modalAcceptance === true;
  const termsQuery = useUserTermsQuery({
    enabled: isAuthenticated && termsAcceptanceRequired,
  });
  const isStartupReady =
    startupConfigQuery.isSuccess &&
    (!termsAcceptanceRequired || (termsQuery.isSuccess && termsQuery.data?.termsAccepted === true));

  return (
    <OnboardingTourProvider isAuthenticated={isAuthenticated} isStartupReady={isStartupReady}>
      <AutomaticReleaseNotice
        key={authContext?.user?.id ?? 'anonymous'}
        isStartupReady={isStartupReady}
      />
      <Outlet />
    </OnboardingTourProvider>
  );
}
