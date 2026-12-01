import { useEffect, useRef } from 'react';
import { ErrorTypes } from 'librechat-data-provider';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { TAdminOAuthLogin } from '~/common';
import { useAuthContext, useLocalize } from '~/hooks';

type AdminOAuthExchangeError = {
  error?: string;
  error_code?: string;
};

function isAdminOAuthLogin(value: unknown): value is TAdminOAuthLogin {
  if (value == null || typeof value !== 'object') {
    return false;
  }

  const result = value as Partial<TAdminOAuthLogin>;
  return typeof result.token === 'string' && result.user != null;
}

export default function AdminOAuthCallback() {
  const localize = useLocalize();
  const navigate = useNavigate();
  const hasExchangedRef = useRef(false);
  const [searchParams] = useSearchParams();
  const { completeAdminOAuthLogin, isAuthenticated, setError } = useAuthContext();

  useEffect(() => {
    if (isAuthenticated && !searchParams.get('code')) {
      navigate('/d/admin/overview', { replace: true });
    }
  }, [isAuthenticated, navigate, searchParams]);

  useEffect(() => {
    if (hasExchangedRef.current) {
      return;
    }
    hasExchangedRef.current = true;

    const exchangeCode = searchParams.get('code');
    const oauthError = searchParams.get('error');
    if (oauthError) {
      setError(oauthError);
      navigate(`/login?error=${ErrorTypes.AUTH_FAILED}&redirect=false`, { replace: true });
      return;
    }

    if (!exchangeCode) {
      return;
    }

    const exchangeCodeForToken = async () => {
      const response = await fetch('/api/admin/oauth/exchange', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: exchangeCode }),
      });

      const data = (await response.json()) as TAdminOAuthLogin | AdminOAuthExchangeError;
      if (!response.ok || !isAdminOAuthLogin(data)) {
        const error =
          'error_code' in data && data.error_code ? data.error_code : ErrorTypes.AUTH_FAILED;
        setError(error);
        navigate(`/login?error=${ErrorTypes.AUTH_FAILED}&redirect=false`, { replace: true });
        return;
      }

      completeAdminOAuthLogin(data);
    };

    exchangeCodeForToken().catch(() => {
      setError(ErrorTypes.AUTH_FAILED);
      navigate(`/login?error=${ErrorTypes.AUTH_FAILED}&redirect=false`, { replace: true });
    });
  }, [completeAdminOAuthLogin, navigate, searchParams, setError]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-secondary p-8 text-center">
      <p className="text-base font-semibold text-text-primary">
        {localize('com_ui_loading')}
      </p>
    </div>
  );
}
