import React from 'react';
import { Route, Routes } from 'react-router-dom';
import { render, screen } from 'test/layout-test-utils';
import type { PropsWithChildren } from 'react';
import CommandCenterRoute from '../CommandCenterRoute';

let mockEnabled = true;
jest.mock('~/hooks/AuthContext', () => ({
  AuthContextProvider: ({ children }: PropsWithChildren) => children,
}));
jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({ data: { commandCenter: { enabled: mockEnabled } } }),
}));
jest.mock('../CommandCenterPage', () => ({
  __esModule: true,
  default: () => <div data-testid="dashboard" />,
}));

it.each([true, false])('guards direct navigation with enabled=%s', (enabled) => {
  mockEnabled = enabled;
  window.history.replaceState({}, '', '/command-center');
  render(
    <Routes>
      <Route path="/command-center" element={<CommandCenterRoute />} />
      <Route path="/c/new" element={<div data-testid="chat" />} />
    </Routes>,
  );
  expect(screen.getByTestId(enabled ? 'dashboard' : 'chat')).toBeInTheDocument();
  expect(screen.queryByTestId(enabled ? 'chat' : 'dashboard')).not.toBeInTheDocument();
});
