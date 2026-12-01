import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import type { TNotification } from 'librechat-data-provider';
import NotificationDetailModal from '../NotificationDetailModal';
import store from '~/store';

const mockAcknowledge = jest.fn();
const mockCloseLabel = 'Close';
jest.mock('~/data-provider', () => ({
  useAcknowledgeReleaseMutation: () => ({ mutate: mockAcknowledge }),
}));

jest.mock('@librechat/client', () => ({
  useToastContext: () => ({ showToast: jest.fn() }),
  OGDialog: ({
    children,
    onOpenChange,
  }: {
    children: React.ReactNode;
    onOpenChange: (open: boolean) => void;
  }) => (
    <div>
      <button onClick={() => onOpenChange(false)}>{mockCloseLabel}</button>
      {children}
    </div>
  ),
  OGDialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  OGDialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  OGDialogTitle: ({ children }: { children: React.ReactNode }) => <h1>{children}</h1>,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => {
    const labels: Record<string, string> = {
      com_ui_notification_type_general: 'Notification',
      com_ui_notification_type_release_note: 'Release Note',
    };

    return labels[key] ?? key;
  },
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

jest.mock('~/components/Chat/Messages/Content/MarkdownLite', () => ({
  __esModule: true,
  default: ({ content }: { content: string }) => {
    const match = content.match(/\[([^\]]+)\]\(([^)]+)\)/);
    if (!match) {
      return <div>{content}</div>;
    }

    return (
      <div>
        <a href={match[2]}>{match[1]}</a>
      </div>
    );
  },
}));

const createNotification = (overrides: Partial<TNotification> = {}): TNotification => ({
  id: 'notification-1',
  status: 'published',
  type: 'general',
  source: 'agent_share',
  delivery: 'recipient',
  version: null,
  titleEn: 'Agent shared with you',
  titleFr: 'Agent partage avec vous',
  bodyEn: 'A colleague shared an agent.\n\n[Open agent](/c/new?agent_id=agent_abc123)',
  bodyFr: "Un collegue a partage un agent.\n\n[Ouvrir l'agent](/c/new?agent_id=agent_abc123)",
  recipientUserId: 'user-1',
  eventKey: 'agent_share:event',
  resourceType: 'agent',
  resourceId: '507f1f77bcf86cd799439011',
  actorUserId: 'user-2',
  actionPath: '/c/new?agent_id=agent_abc123',
  publishedAt: '2026-03-27T10:00:00.000Z',
  scheduledFor: null,
  expiresAt: null,
  createdBy: 'user-2',
  updatedBy: 'user-2',
  createdAt: '2026-03-27T09:00:00.000Z',
  updatedAt: '2026-03-27T10:00:00.000Z',
  isRead: false,
  readAt: null,
  ...overrides,
});

describe('NotificationDetailModal', () => {
  it('renders markdown links from targeted agent-share notifications', () => {
    render(
      <RecoilRoot initializeState={({ set }) => set(store.lang, 'en-US')}>
        <NotificationDetailModal
          notification={createNotification()}
          open={true}
          onOpenChange={jest.fn()}
        />
      </RecoilRoot>,
    );

    expect(screen.getByText('Agent shared with you')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open agent' })).toHaveAttribute(
      'href',
      '/c/new?agent_id=agent_abc123',
    );
  });
});

it('acknowledges a deliberate release dismissal but not an ordinary notification', () => {
  const view = render(
    <RecoilRoot>
      <NotificationDetailModal
        notification={createNotification({ type: 'release_note' })}
        open
        onOpenChange={jest.fn()}
      />
    </RecoilRoot>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(mockAcknowledge).toHaveBeenCalledWith('notification-1', expect.any(Object));
  mockAcknowledge.mockClear();
  view.rerender(
    <RecoilRoot>
      <NotificationDetailModal notification={createNotification()} open onOpenChange={jest.fn()} />
    </RecoilRoot>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(mockAcknowledge).not.toHaveBeenCalled();
});
