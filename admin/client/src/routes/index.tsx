import { createBrowserRouter, Navigate, Outlet } from 'react-router-dom';
import {
  Login,
  ResetPassword,
  AdminOAuthCallback,
  ApiErrorWatcher,
  TwoFactorScreen,
  RequestPasswordReset,
} from '~/components/Auth';
import { AuthContextProvider } from '~/hooks/AuthContext';
import RouteErrorBoundary from './RouteErrorBoundary';
import LoginLayout from './Layouts/Login';
import dashboardRoutes from './Dashboard';

const AuthLayout = () => (
  <AuthContextProvider>
    <Outlet />
    <ApiErrorWatcher />
  </AuthContextProvider>
);

const baseEl = document.querySelector('base');
const baseHref = baseEl?.getAttribute('href') || '/';

export const router = createBrowserRouter(
  [
    {
      element: <AuthLayout />,
      errorElement: <RouteErrorBoundary />,
      children: [
        {
          path: 'auth/:provider/callback',
          element: <AdminOAuthCallback />,
        },
        {
          path: '/',
          element: <LoginLayout />,
          children: [
            {
              path: 'login',
              element: <Login />,
            },
            {
              path: 'login/2fa',
              element: <TwoFactorScreen />,
            },
            {
              path: 'forgot-password',
              element: <RequestPasswordReset />,
            },
            {
              path: 'reset-password',
              element: <ResetPassword />,
            },
          ],
        },
        dashboardRoutes,
        {
          index: true,
          element: <Navigate to="/d/admin/overview" replace={true} />,
        },
      ],
    },
  ],
  { basename: baseHref },
);
