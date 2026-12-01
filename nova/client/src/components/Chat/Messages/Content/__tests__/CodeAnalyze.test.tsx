import React from 'react';
import { RecoilRoot } from 'recoil';
import { render, screen, waitFor } from '@testing-library/react';
import CodeAnalyze from '../CodeAnalyze';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => {
    const translations: Record<string, string> = {
      com_ui_analyzing: 'Analyzing',
      com_ui_analyzing_finished: 'Finished analyzing',
      com_ui_result: 'Result',
      com_ui_tool_failed: 'failed',
    };
    return translations[key] ?? key;
  },
  useProgress: (initialProgress: number) => initialProgress,
}));

jest.mock('~/Providers', () => ({
  useMessageContext: () => ({}),
}));

jest.mock('../MarkdownLite', () => ({
  __esModule: true,
  default: ({ content }: { content: string }) => <div data-testid="markdown-lite">{content}</div>,
}));

jest.mock('../ProgressText', () => ({
  __esModule: true,
  default: ({
    finishedText,
    inProgressText,
    progress,
  }: {
    finishedText: string;
    inProgressText: string;
    progress: number;
  }) => <div data-testid="progress-text">{progress < 1 ? inProgressText : finishedText}</div>,
}));

const renderCodeAnalyze = (outputs: Record<string, unknown>[]) =>
  render(
    <RecoilRoot>
      <CodeAnalyze initialProgress={1} code="print('hello')" outputs={outputs} />
    </RecoilRoot>,
  );

describe('CodeAnalyze', () => {
  it('shows a failed row state for traceback output logs', async () => {
    renderCodeAnalyze([
      {
        type: 'logs',
        logs: 'Traceback (most recent call last):\nNameError: bad',
      },
    ]);

    expect(screen.getByTestId('progress-text')).toHaveTextContent('failed');
    await waitFor(() => expect(screen.getByText(/Traceback/)).toBeInTheDocument());
  });

  it('keeps successful output logs in the finished row state', () => {
    renderCodeAnalyze([
      {
        type: 'logs',
        logs: 'hello',
      },
    ]);

    expect(screen.getByTestId('progress-text')).toHaveTextContent('Finished analyzing');
  });
});
