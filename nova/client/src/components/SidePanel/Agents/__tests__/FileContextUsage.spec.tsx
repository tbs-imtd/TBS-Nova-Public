import React from 'react';
import { render, screen } from '@testing-library/react';
import { useForm, FormProvider } from 'react-hook-form';
import { FileSources, mergeFileConfig } from 'librechat-data-provider';
import type { AgentForm, ExtendedFile } from '~/common';
import FileContext from '../FileContext';

let mockFileConfig = mergeFileConfig({ agentContextTokenLimit: 1000 });

jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => ({ data: {} }),
  useGetFileConfig: ({ select }: { select?: (d: unknown) => unknown }) => ({
    data: select != null ? select(mockFileConfig) : mockFileConfig,
  }),
  useGetStartupConfig: () => ({ data: { sharePointFilePickerEnabled: false } }),
}));

jest.mock('~/hooks', () => ({
  useAgentFileConfig: jest.requireActual('~/hooks/Agents/useAgentFileConfig').default,
  useLocalize: () => (key: string, options?: Record<string, string>) =>
    options ? `${key}:${options[0]}/${options[1]}` : key,
  useLazyEffect: (effect: React.EffectCallback, deps: React.DependencyList) =>
    jest.requireActual<typeof import('react')>('react').useEffect(effect, deps),
}));

jest.mock('~/hooks/Files/useFileHandling', () => ({
  useFileHandlingNoChatContext: () => ({ abortUpload: jest.fn(), handleFileChange: jest.fn() }),
}));

jest.mock('~/hooks/Files/useSharePointFileHandling', () => ({
  useSharePointFileHandlingNoChatContext: () => ({
    handleSharePointFiles: jest.fn(),
    isProcessing: false,
    downloadProgress: 0,
  }),
}));

jest.mock('~/components/SharePoint', () => ({ SharePointPickerDialog: () => null }));
jest.mock('~/components/Chat/Input/Files/FileRow', () => () => null);

jest.mock('@ariakit/react', () => ({ MenuButton: () => null }));

jest.mock('@librechat/client', () => ({
  HoverCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownPopup: () => null,
  AttachmentIcon: () => <span />,
  CircleHelpIcon: () => <span />,
  SharePointIcon: () => <span />,
  HoverCardPortal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  HoverCardContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  HoverCardTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const contextFile = (
  file_id: string,
  textTokens?: number,
  progress = 1,
): [string, ExtendedFile] => [
  file_id,
  { file_id, size: 1, progress, source: FileSources.text, textTokens },
];

function renderPanel(files: [string, ExtendedFile][]) {
  function Wrapper() {
    const methods = useForm<AgentForm>();
    return (
      <FormProvider {...methods}>
        <FileContext agent_id="agent-1" files={files} />
      </FormProvider>
    );
  }
  return render(<Wrapper />);
}

describe('FileContext token usage', () => {
  beforeEach(() => {
    mockFileConfig = mergeFileConfig({ agentContextTokenLimit: 1000 });
  });

  it('shows an empty meter before any file is uploaded', () => {
    renderPanel([]);
    const meter = screen.getByRole('meter', { name: 'com_agents_file_context_usage_label' });
    expect(meter).toHaveAttribute('aria-valuenow', '0');
    expect(meter).toHaveAttribute('aria-valuemax', '1000');
    expect(screen.getByRole('status')).toHaveTextContent('com_agents_file_context_remaining');
  });

  it('reports the combined token usage against the limit', () => {
    renderPanel([contextFile('a', 300), contextFile('b', 250)]);
    const meter = screen.getByRole('meter');
    expect(meter).toHaveAttribute('aria-valuenow', '550');
    expect(meter).toHaveAttribute(
      'aria-valuetext',
      `com_agents_file_context_usage:${(550).toLocaleString()}/${(1000).toLocaleString()}`,
    );
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('com_agents_file_context_remaining');
    expect(status).not.toHaveTextContent('com_agents_file_context_usage_partial');
  });

  it('warns in text when the context is nearly full', () => {
    renderPanel([contextFile('a', 850)]);
    expect(screen.getByRole('status')).toHaveTextContent('com_agents_file_context_near_limit');
  });

  it('warns in text and caps the meter when the files exceed the limit', () => {
    renderPanel([contextFile('a', 900), contextFile('b', 400)]);
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '1000');
    expect(screen.getByRole('status')).toHaveTextContent('com_agents_file_context_over_limit');
  });

  it('flags files stored without a count and skips files still uploading', () => {
    renderPanel([contextFile('a', 300), contextFile('legacy'), contextFile('pending', 500, 0.5)]);
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '300');
    expect(screen.getByRole('status')).toHaveTextContent('com_agents_file_context_usage_partial');
  });

  it('shows no meter when the limit is disabled', () => {
    mockFileConfig = mergeFileConfig({ agentContextTokenLimit: 0 });
    renderPanel([contextFile('a', 300)]);
    expect(screen.queryByRole('meter')).not.toBeInTheDocument();
  });
});
