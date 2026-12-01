import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import AdminCenterView from '../AdminCenterView';

const mockNotificationLabel = 'com_ui_notifications';
const modelPolicyContent = 'com_ui_admin_model_policy_title';

jest.mock('@librechat/client', () => ({
  Sidebar: (props: React.SVGProps<SVGSVGElement>) => <svg {...props} />,
  useMediaQuery: () => false,
}));

jest.mock('~/components/Notifications', () => ({
  NotificationsBell: () => <button type="button">{mockNotificationLabel}</button>,
}));

jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: { role: 'ADMIN' } }),
  useLocalize: () => (key: string) => key,
}));

describe('AdminCenterView', () => {
  it('contains the Admin shell in labelled landmarks', () => {
    render(
      <MemoryRouter initialEntries={['/d/admin/models']}>
        <Routes>
          <Route element={<AdminCenterView />}>
            <Route path="/d/admin/models" element={<p>{modelPolicyContent}</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'com_ui_admin_center' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent(modelPolicyContent);
  });
});
