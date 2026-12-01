import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { buildLoginRedirectUrl } from 'librechat-data-provider';
import { useAuthContext } from '~/hooks';

const AUTH_REDIRECT_DELAY_MS = 300;
const AUTH_REDIRECT_LOADING_TIMEOUT_MS = 2500;

export default function useAuthRedirect() {
  const { user, roles, isAuthenticated, isLoading = false } = useAuthContext();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const timeout = setTimeout(() => {
      if (isAuthenticated || isLoading) {
        return;
      }

      navigate(buildLoginRedirectUrl(location.pathname, location.search, location.hash), {
        replace: true,
      });
    }, AUTH_REDIRECT_DELAY_MS);

    const loadingTimeout = setTimeout(() => {
      if (isAuthenticated || !isLoading) {
        return;
      }

      navigate(buildLoginRedirectUrl(location.pathname, location.search, location.hash), {
        replace: true,
      });
    }, AUTH_REDIRECT_LOADING_TIMEOUT_MS);

    return () => {
      clearTimeout(timeout);
      clearTimeout(loadingTimeout);
    };
  }, [isAuthenticated, isLoading, navigate, location]);

  return {
    user,
    roles,
    isAuthenticated,
    isLoading,
  };
}
