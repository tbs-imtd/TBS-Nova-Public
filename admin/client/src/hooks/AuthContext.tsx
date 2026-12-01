import {
  useRef,
  useMemo,
  useState,
  useEffect,
  useContext,
  useCallback,
  createContext,
} from 'react';
import { debounce } from 'lodash';
import { useRecoilState, useSetRecoilState } from 'recoil';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  request,
  QueryKeys,
  apiBaseUrl,
  dataService,
  SystemRoles,
  setTokenHeader,
  normalizeSystemRole,
  buildLoginRedirectUrl,
} from 'librechat-data-provider';
import type * as t from 'librechat-data-provider';
import type { ReactNode } from 'react';
import {
  useGetRole,
  useGetUserQuery,
  useLoginUserMutation,
  useLogoutUserMutation,
  useRefreshTokenMutation,
} from '~/data-provider';
import type {
  TResError,
  TAuthConfig,
  TUserContext,
  TAuthContext,
  TAdminOAuthLogin,
} from '~/common';
import {
  SESSION_KEY,
  clearAllConversationStorage,
  isSafeRedirect,
  getPostLoginRedirect,
} from '~/utils';
import useTimeout from './useTimeout';
import store from '~/store';

const AuthContext = createContext<TAuthContext | undefined>(undefined);
const USER_REFRESH_DELAY_MS = 3000;

const normalizeUserRole = (user?: t.TUser | null): t.TUser | undefined => {
  if (user == null) {
    return undefined;
  }

  const normalizedRole = normalizeSystemRole(user.role);
  if (normalizedRole == null || normalizedRole === user.role) {
    return user;
  }

  return {
    ...user,
    role: normalizedRole,
  };
};

const AuthContextProvider = ({
  authConfig,
  children,
}: {
  authConfig?: TAuthConfig;
  children: ReactNode;
}) => {
  const isExternalRedirectRef = useRef(false);
  const [user, setUser] = useRecoilState(store.user);
  const setQueriesEnabled = useSetRecoilState<boolean>(store.queriesEnabled);
  const queryClient = useQueryClient();
  const logoutRedirectRef = useRef<string | undefined>(undefined);
  const refreshHydratedUserRef = useRef(false);
  const refreshInFlightRef = useRef(false);
  const silentRefreshAttemptedRef = useRef(false);
  const [token, setToken] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const normalizedUserRole = normalizeSystemRole(user?.role);
  const isCustomRole =
    normalizedUserRole != null &&
    normalizedUserRole !== SystemRoles.USER &&
    normalizedUserRole !== SystemRoles.ADMIN;

  const { data: userRole = null } = useGetRole(SystemRoles.USER, {
    enabled: !!(isAuthenticated && normalizedUserRole),
  });
  const { data: adminRole = null } = useGetRole(SystemRoles.ADMIN, {
    enabled: !!(isAuthenticated && normalizedUserRole === SystemRoles.ADMIN),
  });
  const { data: customRole = null } = useGetRole(isCustomRole ? normalizedUserRole : '_', {
    enabled: !!(isAuthenticated && isCustomRole),
  });

  const navigate = useNavigate();
  const clearConversationDraftState = useCallback(() => {
    clearAllConversationStorage();
  }, []);

  const setUserContext = useMemo(
    () =>
      debounce((userContext: TUserContext) => {
        const { token, isAuthenticated, user: incomingUser, redirect } = userContext;
        const normalizedUser = normalizeUserRole(incomingUser);
        setUser(normalizedUser);
        setToken(token);
        setTokenHeader(token);
        if (isAuthenticated) {
          setQueriesEnabled(true);
        }
        setIsAuthenticated(isAuthenticated);
        refreshInFlightRef.current = false;
        setIsLoading(false);

        const searchParams = new URLSearchParams(window.location.search);
        const postLoginRedirect = getPostLoginRedirect(searchParams);

        const logoutRedirect = logoutRedirectRef.current;
        logoutRedirectRef.current = undefined;

        const finalRedirect =
          logoutRedirect ??
          postLoginRedirect ??
          (redirect && isSafeRedirect(redirect) ? redirect : null);

        const currentPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (finalRedirect == null || finalRedirect === currentPath) {
          return;
        }

        navigate(finalRedirect, { replace: true });
      }, 50),
    [navigate, setQueriesEnabled, setUser],
  );
  const doSetError = useTimeout({ callback: (error) => setError(error as string | undefined) });

  const loginUser = useLoginUserMutation({
    onSuccess: (data: t.TLoginResponse) => {
      const { user, token, twoFAPending, tempToken } = data;
      if (twoFAPending) {
        setIsLoading(false);
        navigate(`/login/2fa?tempToken=${tempToken}`, { replace: true });
        return;
      }
      request.clearAdminOAuthRefreshContext();
      setError(undefined);
      setUserContext({ token, isAuthenticated: true, user, redirect: '/d/admin/overview' });
    },
    onError: (error: TResError | unknown) => {
      const resError = error as TResError;
      setIsLoading(false);
      doSetError(resError.message);
      // Preserve a valid redirect_to across login failures so the deep link survives retries.
      // Cannot use buildLoginRedirectUrl() here — it reads the current pathname (already /login)
      // and would return plain /login, dropping the redirect_to destination.
      const redirectTo = new URLSearchParams(window.location.search).get('redirect_to');
      const loginPath =
        redirectTo && isSafeRedirect(redirectTo)
          ? `/login?redirect_to=${encodeURIComponent(redirectTo)}`
          : '/login';
      navigate(loginPath, { replace: true });
    },
  });
  const logoutUser = useLogoutUserMutation({
    onSuccess: (data) => {
      if (data.redirect) {
        /** data.redirect is the IdP's end_session_endpoint URL — an absolute URL generated
         * server-side from trusted IdP metadata (not user input), so isSafeRedirect is bypassed.
         * setUserContext is debounced (50ms) and won't fire before page unload, so clear the
         * axios Authorization header synchronously to prevent in-flight requests. */
        isExternalRedirectRef.current = true;
        request.clearAdminOAuthRefreshContext();
        setTokenHeader(undefined);
        window.location.replace(data.redirect);
        return;
      }
      clearConversationDraftState();
      request.clearAdminOAuthRefreshContext();
      silentRefreshAttemptedRef.current = true;
      setUserContext({
        token: undefined,
        isAuthenticated: false,
        user: undefined,
        redirect: '/login',
      });
    },
    onError: (error) => {
      doSetError((error as Error).message);
      clearConversationDraftState();
      request.clearAdminOAuthRefreshContext();
      silentRefreshAttemptedRef.current = true;
      setUserContext({
        token: undefined,
        isAuthenticated: false,
        user: undefined,
        redirect: '/login',
      });
    },
  });
  const refreshToken = useRefreshTokenMutation();

  const completeAdminOAuthLogin = useCallback(
    (data: TAdminOAuthLogin) => {
      if (data.refreshToken) {
        request.setAdminOAuthRefreshContext({
          refreshToken: data.refreshToken,
          userId: data.user.id,
        });
      } else {
        request.clearAdminOAuthRefreshContext();
      }
      setError(undefined);
      setUserContext({
        token: data.token,
        isAuthenticated: true,
        user: data.user,
        redirect: '/d/admin/overview',
      });
    },
    [setUserContext],
  );

  const logout = useCallback(
    (redirect?: string) => {
      if (redirect) {
        logoutRedirectRef.current = redirect;
      }
      logoutUser.mutate(undefined);
    },
    [logoutUser],
  );

  const userQuery = useGetUserQuery({
    enabled: !!(token ?? '') && !refreshHydratedUserRef.current,
  });

  const login = useCallback(
    (data: t.TLoginUser) => {
      silentRefreshAttemptedRef.current = false;
      setIsLoading(true);
      loginUser.mutate(data);
    },
    [loginUser],
  );

  const silentRefresh = useCallback(() => {
    if (authConfig?.test === true) {
      console.log('Test mode. Skipping silent refresh.');
      return;
    }
    if (
      isExternalRedirectRef.current ||
      refreshInFlightRef.current ||
      silentRefreshAttemptedRef.current
    ) {
      return;
    }
    silentRefreshAttemptedRef.current = true;
    refreshInFlightRef.current = true;
    setIsLoading(true);
    refreshToken.mutate(undefined, {
      onSuccess: (data: t.TRefreshTokenResponse | undefined) => {
        if (isExternalRedirectRef.current) {
          refreshInFlightRef.current = false;
          return;
        }
        const { user, token = '' } = data ?? {};
        if (token) {
          const normalizedUser = normalizeUserRole(user);
          const storedRedirect = sessionStorage.getItem(SESSION_KEY);
          sessionStorage.removeItem(SESSION_KEY);
          const baseUrl = apiBaseUrl();
          const rawPath = window.location.pathname;
          const strippedPath =
            baseUrl && (rawPath === baseUrl || rawPath.startsWith(baseUrl + '/'))
              ? rawPath.slice(baseUrl.length) || '/'
              : rawPath;
          const currentUrl = `${strippedPath}${window.location.search}`;
          const fallbackRedirect = isSafeRedirect(currentUrl) ? currentUrl : '/d/admin/overview';
          const redirect =
            storedRedirect && isSafeRedirect(storedRedirect) ? storedRedirect : fallbackRedirect;
          if (normalizedUser != null) {
            refreshHydratedUserRef.current = true;
            queryClient.setQueryData([QueryKeys.user], normalizedUser);
            window.setTimeout(() => {
              void queryClient.prefetchQuery([QueryKeys.user], () => dataService.getUser(), {
                staleTime: 30 * 1000,
              });
            }, USER_REFRESH_DELAY_MS);
          }
          setUserContext({ user: normalizedUser, token, isAuthenticated: true, redirect });
          return;
        }
        console.log('Token is not present. User is not authenticated.');
        refreshInFlightRef.current = false;
        setIsLoading(false);
        if (authConfig?.test === true) {
          return;
        }
        clearConversationDraftState();
        navigate(buildLoginRedirectUrl());
      },
      onError: (error) => {
        if (isExternalRedirectRef.current) {
          refreshInFlightRef.current = false;
          return;
        }
        console.log('refreshToken mutation error:', error);
        refreshInFlightRef.current = false;
        setIsLoading(false);
        if (authConfig?.test === true) {
          return;
        }
        clearConversationDraftState();
        navigate(buildLoginRedirectUrl());
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps are stable at mount; adding refreshToken causes infinite re-fire
  }, [queryClient]);

  useEffect(() => {
    if (isExternalRedirectRef.current) {
      return;
    }
    if (userQuery.data) {
      setUser(normalizeUserRole(userQuery.data));
    } else if (userQuery.isError) {
      doSetError((userQuery.error as Error).message);
      clearConversationDraftState();
      navigate(buildLoginRedirectUrl(), { replace: true });
    }
    if (error != null && error && isAuthenticated) {
      doSetError(undefined);
    }
    if (!isLoading && (token == null || !token || !isAuthenticated)) {
      silentRefresh();
    }
  }, [
    token,
    isAuthenticated,
    isLoading,
    userQuery.data,
    userQuery.isError,
    userQuery.error,
    error,
    doSetError,
    setUser,
    navigate,
    silentRefresh,
    clearConversationDraftState,
    setUserContext,
  ]);

  useEffect(() => {
    const handleTokenUpdate = (event: CustomEvent<string>) => {
      setUserContext({
        token: event.detail,
        isAuthenticated: true,
        user: user,
      });
    };

    window.addEventListener('tokenUpdated', handleTokenUpdate as EventListener);

    return () => {
      window.removeEventListener('tokenUpdated', handleTokenUpdate as EventListener);
    };
  }, [setUserContext, user]);

  const memoedValue = useMemo(() => {
    const roles: Record<string, t.TRole | null | undefined> = {
      [SystemRoles.USER]: userRole,
      [SystemRoles.ADMIN]: adminRole,
    };

    if (isCustomRole && normalizedUserRole != null) {
      roles[normalizedUserRole] = customRole;
    }

    return {
      user,
      token,
      error,
      login,
      completeAdminOAuthLogin,
      logout,
      setError,
      roles,
      isAuthenticated,
      isLoading,
    };
  }, [
    user,
    error,
    isAuthenticated,
    isLoading,
    token,
    userRole,
    adminRole,
    customRole,
    isCustomRole,
    normalizedUserRole,
    login,
    completeAdminOAuthLogin,
    logout,
  ]);

  return <AuthContext.Provider value={memoedValue}>{children}</AuthContext.Provider>;
};

const useAuthContext = () => {
  const context = useContext(AuthContext);

  if (context === undefined) {
    throw new Error('useAuthContext should be used inside AuthProvider');
  }

  return context;
};

export { AuthContextProvider, useAuthContext, AuthContext };
