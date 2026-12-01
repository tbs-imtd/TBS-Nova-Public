import { Navigate } from 'react-router-dom';
import { useGetStartupConfig } from '~/data-provider';
import CommandCenterPage from './CommandCenterPage';

export default function CommandCenterRoute() {
  const { data, isLoading } = useGetStartupConfig();
  if (isLoading) return null;
  if (data?.commandCenter?.enabled !== true) return <Navigate to="/c/new" replace />;
  return <CommandCenterPage />;
}
