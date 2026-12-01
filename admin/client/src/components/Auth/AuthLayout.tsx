import { TStartupConfig } from 'librechat-data-provider';
import { TranslationKeys, useLocalize, useLogoPaths } from '~/hooks';
import SocialLoginRender from './SocialLoginRender';
import { BlinkAnimation } from './BlinkAnimation';
import { Banner } from '../Banners';
import Footer from './Footer';

const ErrorRender = ({ children }: { children: React.ReactNode }) => (
  <div className="mt-8 flex justify-center px-4">
    <div
      role="alert"
      aria-live="assertive"
      className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/50 dark:bg-red-900/20 dark:text-red-300"
    >
      {children}
    </div>
  </div>
);

function AuthLayout({
  children,
  header,
  isFetching,
  startupConfig,
  startupConfigError,
  pathname,
  error,
}: {
  children: React.ReactNode;
  header: React.ReactNode;
  isFetching: boolean;
  startupConfig: TStartupConfig | null | undefined;
  startupConfigError: unknown | null | undefined;
  pathname: string;
  error: TranslationKeys | null;
}) {
  const localize = useLocalize();
  // Use language-aware logos so auth branding follows the selected locale.
  const { logoNavy, logoWhite } = useLogoPaths();

  const hasStartupConfigError = startupConfigError !== null && startupConfigError !== undefined;
  const DisplayError = () => {
    if (hasStartupConfigError) {
      return <ErrorRender>{localize('com_auth_error_login_server')}</ErrorRender>;
    } else if (error === 'com_auth_error_invalid_reset_token') {
      return (
        <ErrorRender>
          {localize('com_auth_error_invalid_reset_token')}{' '}
          <a
            className="font-semibold text-gc-navy hover:underline dark:text-gc-navy-light"
            href="/forgot-password"
          >
            {localize('com_auth_click_here')}
          </a>{' '}
          {localize('com_auth_to_try_again')}
        </ErrorRender>
      );
    } else if (error != null && error) {
      return <ErrorRender>{localize(error)}</ErrorRender>;
    }
    return null;
  };

  return (
    <div className="relative flex min-h-screen flex-col bg-gradient-to-br from-gray-50 via-white to-gray-100 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 30% 20%, rgba(51, 80, 117, 0.04), transparent 50%)',
        }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0 hidden dark:block"
        style={{
          background:
            'radial-gradient(circle at 30% 20%, rgba(51, 80, 117, 0.12), transparent 50%)',
        }}
        aria-hidden="true"
      />
      <Banner />
      <BlinkAnimation active={isFetching}>
        <div className="relative z-10 mt-10 flex w-full justify-center sm:mt-12">
          <img
            src={logoNavy}
            className="h-12 w-auto dark:hidden sm:h-14"
            alt={localize('com_ui_brand_name')}
          />
          <img
            src={logoWhite}
            className="hidden h-12 w-auto brightness-0 invert dark:block sm:h-14"
            alt={localize('com_ui_brand_name')}
          />
        </div>
      </BlinkAnimation>
      <DisplayError />

      <main className="relative z-10 flex flex-grow items-center justify-center px-4 py-8">
        <div className="w-full max-w-md overflow-hidden rounded-2xl border border-gray-200/60 bg-white/90 px-6 py-8 shadow-xl backdrop-blur-sm dark:border-gray-700/50 dark:bg-gray-800/90 sm:px-8">
          {!hasStartupConfigError && !isFetching && header && (
            <h1
              className="mb-6 text-center text-2xl font-semibold text-gray-900 dark:text-white sm:text-3xl"
              style={{ userSelect: 'none' }}
            >
              {header}
            </h1>
          )}
          {children}
          {!pathname.includes('2fa') &&
            (pathname.includes('login') || pathname.includes('register')) && (
              <SocialLoginRender startupConfig={startupConfig} />
            )}
        </div>
      </main>
      <Footer startupConfig={startupConfig} />
    </div>
  );
}

export default AuthLayout;
