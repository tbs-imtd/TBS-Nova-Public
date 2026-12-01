import { useEffect, useState } from 'react';
import { ErrorTypes, registerPage } from 'librechat-data-provider';
import { OpenIDIcon, useToastContext } from '@librechat/client';
import { useOutletContext, useSearchParams, useLocation } from 'react-router-dom';
import type { TLoginLayoutContext } from '~/common';
import { getLoginError, persistRedirectToSession } from '~/utils';
import { ErrorMessage } from '~/components/Auth/ErrorMessage';
import SocialButton from '~/components/Auth/SocialButton';
import { useAuthContext } from '~/hooks/AuthContext';
import { useSingleSocialAutoRedirect } from '~/hooks/Auth/useSingleSocialAutoRedirect';
import { useLocalize } from '~/hooks';
import LoginForm from './LoginForm';

interface LoginLocationState {
  redirect_to?: string;
}

function Login() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { error, setError, login } = useAuthContext();
  const { startupConfig } = useOutletContext<TLoginLayoutContext>();

  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const disableAutoRedirect = searchParams.get('redirect') === 'false';

  const [isAutoRedirectDisabled, setIsAutoRedirectDisabled] = useState(disableAutoRedirect);

  useEffect(() => {
    const redirectTo = searchParams.get('redirect_to');
    if (redirectTo) {
      persistRedirectToSession(redirectTo);
    } else {
      const state = location.state as LoginLocationState | null;
      if (state?.redirect_to) {
        persistRedirectToSession(state.redirect_to);
      }
    }

    const oauthError = searchParams?.get('error');
    if (oauthError && oauthError === ErrorTypes.AUTH_FAILED) {
      showToast({
        message: localize('com_auth_error_oauth_failed'),
        status: 'error',
      });
      const newParams = new URLSearchParams(searchParams);
      newParams.delete('error');
      setSearchParams(newParams, { replace: true });
    }
  }, [searchParams, setSearchParams, showToast, localize, location.state]);

  useEffect(() => {
    if (disableAutoRedirect) {
      setIsAutoRedirectDisabled(true);
      const newParams = new URLSearchParams(searchParams);
      newParams.delete('redirect');
      setSearchParams(newParams, { replace: true });
    }
  }, [disableAutoRedirect, searchParams, setSearchParams]);

  const shouldOpenIdAutoRedirect = Boolean(
    startupConfig?.openidLoginEnabled &&
      startupConfig?.openidAutoRedirect &&
      startupConfig?.serverDomain &&
      !isAutoRedirectDisabled,
  );
  const openIdAutoRedirectConfig = shouldOpenIdAutoRedirect ? startupConfig : null;

  useSingleSocialAutoRedirect({
    startupConfig,
    autoRedirectDisabled: isAutoRedirectDisabled,
    skip: shouldOpenIdAutoRedirect,
  });

  useEffect(() => {
    if (openIdAutoRedirectConfig?.serverDomain) {
      console.log('Auto-redirecting to OpenID provider...');
      window.location.href = `${openIdAutoRedirectConfig.serverDomain}/oauth/openid`;
    }
  }, [openIdAutoRedirectConfig?.serverDomain]);

  if (openIdAutoRedirectConfig) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-6 text-center">
        <p className="text-base font-semibold text-gray-900 dark:text-white">
          {localize('com_ui_redirecting_to_provider', {
            0: openIdAutoRedirectConfig.openidLabel,
          })}
        </p>
        <SocialButton
          key="openid"
          enabled={openIdAutoRedirectConfig.openidLoginEnabled}
          serverDomain={openIdAutoRedirectConfig.serverDomain}
          oauthPath="openid"
          Icon={() =>
            openIdAutoRedirectConfig.openidImageUrl ? (
              <img
                src={openIdAutoRedirectConfig.openidImageUrl}
                alt={localize('com_auth_openid_logo')}
                className="h-5 w-5"
              />
            ) : (
              <OpenIDIcon />
            )
          }
          label={openIdAutoRedirectConfig.openidLabel}
          id="openid"
        />
      </div>
    );
  }

  return (
    <>
      {error != null && <ErrorMessage>{localize(getLoginError(error))}</ErrorMessage>}
      {startupConfig?.emailLoginEnabled === true && (
        <LoginForm
          onSubmit={login}
          startupConfig={startupConfig}
          error={error}
          setError={setError}
        />
      )}
      {startupConfig?.registrationEnabled === true && (
        <p className="my-4 text-center text-sm font-light text-gray-700 dark:text-gray-300">
          {' '}
          {localize('com_auth_no_account')}{' '}
          <a
            href={registerPage()}
            className="inline-flex rounded-md p-1 text-sm font-medium text-gc-navy transition-colors hover:text-gc-navy-dark focus:outline-none focus:ring-2 focus:ring-gc-navy-light focus:ring-offset-2 dark:text-gc-navy-light dark:hover:text-white"
          >
            {localize('com_auth_sign_up')}
          </a>
        </p>
      )}
    </>
  );
}

export default Login;
