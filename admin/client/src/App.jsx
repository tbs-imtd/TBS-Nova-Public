import { useEffect, useMemo } from 'react';
import { RecoilRoot } from 'recoil';
import { DndProvider } from 'react-dnd';
import { RouterProvider } from 'react-router-dom';
import * as RadixToast from '@radix-ui/react-toast';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { Toast, ThemeProvider, ToastProvider } from '@librechat/client';
import { QueryClient, QueryClientProvider, QueryCache } from '@tanstack/react-query';
import { ScreenshotProvider, useApiErrorBoundary } from './hooks';
import WakeLockManager from '~/components/System/WakeLockManager';
import { getThemeFromEnv } from './utils/getThemeFromEnv';
import { initializeFontSize } from '~/store/fontSize';
import { LiveAnnouncer } from '~/a11y';
import { router } from './routes';
import OnboardingTour from './components/Tour/OnboardingTour';
import { GlobalMemoryWizard } from './components/Memories/OnboardingWizard';

const App = () => {
  const { setError } = useApiErrorBoundary();

  const queryClient = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Always attempt network requests, even when navigator.onLine is false
            // This is needed because localhost is reachable without WiFi
            networkMode: 'always',
          },
          mutations: {
            networkMode: 'always',
          },
        },
        queryCache: new QueryCache({
          onError: (error) => {
            if (error?.response?.status === 401) {
              setError(error);
            }
          },
        }),
      }),
    [setError],
  );

  useEffect(() => {
    initializeFontSize();
  }, []);

  // Load theme from environment variables if available
  const envTheme = getThemeFromEnv();

  return (
    <QueryClientProvider client={queryClient}>
      <RecoilRoot>
        <LiveAnnouncer>
          <ThemeProvider initialTheme="system" {...(envTheme && { themeRGB: envTheme })}>
            {/* Default to system theme while still supporting env-based color overrides. */}
            <RadixToast.Provider>
              <ToastProvider>
                <DndProvider backend={HTML5Backend}>
                  <RouterProvider router={router} future={{ v7_startTransition: true }} />
                  <WakeLockManager />
                  {/* Tour component mounted once for global availability. */}
                  <OnboardingTour />
                  {/* Memory wizard mounted globally so it can be triggered from tour or other places. */}
                  <GlobalMemoryWizard />
                  <ReactQueryDevtools initialIsOpen={false} position="top-right" />
                  <Toast />
                  <RadixToast.Viewport className="pointer-events-none fixed inset-0 z-[1000] mx-auto my-2 flex max-w-[560px] flex-col items-stretch justify-start md:pb-5" />
                </DndProvider>
              </ToastProvider>
            </RadixToast.Provider>
          </ThemeProvider>
        </LiveAnnouncer>
      </RecoilRoot>
    </QueryClientProvider>
  );
};

export default () => (
  <ScreenshotProvider>
    <App />
  </ScreenshotProvider>
);
