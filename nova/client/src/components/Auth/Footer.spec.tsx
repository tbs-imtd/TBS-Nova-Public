import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import type { TStartupConfig } from 'librechat-data-provider';
import Footer from './Footer';

const localizedText: Record<string, string> = {
  com_ui_data_handling_notice: 'Data handling & privacy',
  com_ui_terms_of_service: 'Terms of service',
};

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => localizedText[key] ?? key,
}));

jest.mock('../ui/DataHandlingNoticeModal', () => ({
  __esModule: true,
  default: ({ open }: { open: boolean }) =>
    open ? <div data-testid="data-handling-modal" /> : null,
}));

jest.mock('../ui/TermsAndConditionsModal', () => ({
  __esModule: true,
  default: ({ open }: { open: boolean }) => (open ? <div data-testid="terms-modal" /> : null),
}));

const startupConfig = {
  interface: {
    privacyPolicy: {},
    termsOfService: {},
  },
} as TStartupConfig;

describe('Auth Footer', () => {
  it('opens the data handling notice before sign-in', () => {
    render(
      <RecoilRoot>
        <Footer startupConfig={startupConfig} />
      </RecoilRoot>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Data handling & privacy' }));

    expect(screen.getByTestId('data-handling-modal')).toBeInTheDocument();
  });
});
