import React from 'react';
import { render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import StandardChatRetentionNotice from '../StandardChatRetentionNotice';

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: jest.fn(),
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    isTemporary: jest.requireActual<typeof import('recoil')>('recoil').atom({
      key: 'testIsTemporary',
      default: false,
    }),
    lang: jest.requireActual<typeof import('recoil')>('recoil').atom({
      key: 'testLang',
      default: 'en',
    }),
  },
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, options?: { defaultValue?: string; days?: number }) =>
      (options?.defaultValue ?? '').replace('{{days}}', String(options?.days ?? '')),
    i18n: {
      language: 'en',
      changeLanguage: jest.fn(),
    },
  }),
}));

const { useGetStartupConfig } = jest.requireMock('~/data-provider');
const store = jest.requireMock('~/store').default;

describe('StandardChatRetentionNotice', () => {
  beforeEach(() => {
    useGetStartupConfig.mockReturnValue({
      data: {
        retention: {
          standardConversationRetentionDays: 30,
        },
      },
    });
  });

  it('renders the configured retention notice for standard chats', () => {
    render(
      <RecoilRoot initializeState={({ set }) => set(store.isTemporary, false)}>
        <StandardChatRetentionNotice />
      </RecoilRoot>,
    );

    const notice = screen.getByText(
      'Conversations are available for 30 days only and are automatically deleted after that.',
    );

    expect(notice).toBeInTheDocument();
    expect(notice).toHaveClass(
      'border-b',
      'border-border-light',
      'bg-[#f7f7f8]',
      'text-text-secondary',
      'transition-colors',
      'dark:bg-surface-primary',
    );
  });

  it('does not render for temporary chats', () => {
    render(
      <RecoilRoot initializeState={({ set }) => set(store.isTemporary, true)}>
        <StandardChatRetentionNotice />
      </RecoilRoot>,
    );

    expect(
      screen.queryByText(/Conversations are available for 30 days only/i),
    ).not.toBeInTheDocument();
  });
});
