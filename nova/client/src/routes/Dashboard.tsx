import { lazy, Suspense } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { NotificationsView, ReleaseNotesView } from '~/components/Notifications';
import DashboardRoute from './Layouts/Dashboard';

const LearningHubView = lazy(() => import('~/components/LearningHub/LearningHubView'));
const ConnectionStatusView = lazy(
  () => import('~/components/ConnectionStatus/ConnectionStatusView'),
);

function PromptsRedirect() {
  const { '*': splat } = useParams();
  const target = splat ? `/prompts/${splat}` : '/prompts/new';
  return <Navigate to={target} replace={true} />;
}

/** Legacy FAQ URLs land on the support section of the single Learning Hub route. */
function FAQRedirect() {
  const [searchParams] = useSearchParams();
  const params = new URLSearchParams(searchParams);
  params.set('section', 'support');
  return <Navigate to={`/d/learn?${params.toString()}`} replace={true} />;
}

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
      path: 'prompts/*',
      element: <PromptsRedirect />,
    },
    {
      path: 'notifications',
      element: <NotificationsView />,
    },
    {
      path: 'release-notes',
      element: <ReleaseNotesView />,
    },
    {
      path: 'connections',
      element: (
        <Suspense fallback={null}>
          <ConnectionStatusView />
        </Suspense>
      ),
    },
    {
      path: 'learn',
      element: (
        <Suspense fallback={null}>
          <LearningHubView />
        </Suspense>
      ),
    },
    {
      path: 'faq',
      element: <FAQRedirect />,
    },
    {
      path: '*',
      element: <Navigate to="/d/learn" replace={true} />,
    },
  ],
};

export default dashboardRoutes;
