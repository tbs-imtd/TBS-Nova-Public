import { Outlet } from 'react-router-dom';
import useAuthRedirect from '../useAuthRedirect';

export default function DashboardRoute() {
  const { isAuthenticated } = useAuthRedirect();

  if (!isAuthenticated) {
    return null;
  }

  return <Outlet />;
}
