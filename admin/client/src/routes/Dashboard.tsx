import AdminCenterEmail from '~/components/AdminCenter/sections/AdminCenterEmail';
import { lazy, Suspense } from 'react';
import { Navigate } from 'react-router-dom';
import AdminCenterView from '~/components/AdminCenter/AdminCenterView';
import AdminCenterOverview from '~/components/AdminCenter/sections/AdminCenterOverview';
import AdminCenterUsers from '~/components/AdminCenter/sections/AdminCenterUsers';
import AdminCenterRoles from '~/components/AdminCenter/sections/AdminCenterRoles';
import AdminCenterUsage from '~/components/AdminCenter/sections/AdminCenterUsage';
import AdminCenterUsageLimitAdjustments from '~/components/AdminCenter/sections/AdminCenterUsageLimitAdjustments';
import AdminCenterSecurity from '~/components/AdminCenter/sections/AdminCenterSecurity';
import AdminCenterGuardrails from '~/components/AdminCenter/sections/AdminCenterGuardrails';
import AdminCenterFinOps from '~/components/AdminCenter/sections/AdminCenterFinOps';
import AdminCenterAgents from '~/components/AdminCenter/sections/AdminCenterAgents';
import AdminCenterAgentEdit from '~/components/AdminCenter/sections/AdminCenterAgentEdit';
import AdminCenterKnowledgeBases from '~/components/AdminCenter/sections/AdminCenterKnowledgeBases';
import AdminCenterNotifications from '~/components/AdminCenter/sections/AdminCenterNotifications';
import AdminCenterCommandCenter from '~/components/AdminCenter/sections/AdminCenterCommandCenter';
import AdminCenterWebServices from '~/components/AdminCenter/sections/AdminCenterWebServices';
import DashboardRoute from './Layouts/Dashboard';

const AdminCenterModels = lazy(() => import('~/components/AdminCenter/sections/AdminCenterModels'));

const dashboardRoutes = {
  path: 'd/*',
  element: <DashboardRoute />,
  children: [
    /*
    {
      element: <FileDashboardView />,
      children: [
        {
          index: true,
          element: <EmptyVectorStorePreview />,
        },
        {
          path: ':vectorStoreId',
          element: <DataTableFilePreview />,
        },
      ],
    },
    {
      path: 'files/*',
      element: <FilesListView />,
      children: [
        {
          index: true,
          element: <EmptyFilePreview />,
        },
        {
          path: ':fileId',
          element: <FilePreview />,
        },
      ],
    },
    {
      path: 'vector-stores/*',
      element: <VectorStoreView />,
      children: [
        {
          index: true,
          element: <EmptyVectorStorePreview />,
        },
        {
          path: ':vectorStoreId',
          element: <VectorStorePreview />,
        },
      ],
    },
    */
    {
      path: 'admin/*',
      element: <AdminCenterView />,
      children: [
        {
          index: true,
          element: <Navigate to="/d/admin/overview" replace={true} />,
        },
        {
          path: 'overview',
          element: <AdminCenterOverview />,
        },
        {
          path: 'users',
          element: <AdminCenterUsers />,
        },
        {
          path: 'roles',
          element: <AdminCenterRoles />,
        },
        {
          path: 'usage',
          element: <AdminCenterUsage />,
        },
        {
          path: 'usage-requests',
          element: <AdminCenterUsageLimitAdjustments />,
        },
        {
          path: 'security',
          element: <AdminCenterSecurity />,
        },
        { path: 'guardrails', element: <AdminCenterGuardrails /> },
        {
          path: 'finops',
          element: <AdminCenterFinOps />,
        },
        {
          path: 'models',
          element: (
            <Suspense fallback={null}>
              <AdminCenterModels />
            </Suspense>
          ),
        },
        {
          path: 'web-services',
          element: <AdminCenterWebServices />,
        },
        {
          path: 'command-center',
          element: <AdminCenterCommandCenter />,
        },
        {
          path: 'agents',
          element: <AdminCenterAgents />,
        },
        {
          path: 'agents/:agentId/edit',
          element: <AdminCenterAgentEdit />,
        },
        {
          path: 'knowledge-bases',
          element: <AdminCenterKnowledgeBases />,
        },
        {
          path: 'email',
          element: <AdminCenterEmail />,
        },
        {
          path: 'notifications',
          element: <AdminCenterNotifications />,
        },
      ],
    },
    {
      path: '*',
      element: <Navigate to="/d/admin/overview" replace={true} />,
    },
  ],
};

export default dashboardRoutes;
