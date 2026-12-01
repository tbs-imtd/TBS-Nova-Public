import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import AdminCenterNav from '../AdminCenterNav';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) =>
    key === 'com_ui_admin_usage_requests' ? 'Usage & adjustments' : key,
}));

describe('AdminCenterNav', () => {
  it('links to usage adjustment requests from the admin menu', () => {
    render(
      <MemoryRouter initialEntries={['/d/admin/overview']}>
        <AdminCenterNav />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Usage & adjustments' })).toHaveAttribute(
      'href',
      '/d/admin/usage-requests',
    );
  });
});

it('links to the Command Center settings tab', () => {
  render(
    <MemoryRouter>
      <AdminCenterNav />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'com_ui_admin_command_center' })).toHaveAttribute(
    'href',
    '/d/admin/command-center',
  );
});

it('links to the Email tab', () => {
  render(
    <MemoryRouter>
      <AdminCenterNav />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'com_ui_admin_email' })).toHaveAttribute(
    'href',
    '/d/admin/email',
  );
});
