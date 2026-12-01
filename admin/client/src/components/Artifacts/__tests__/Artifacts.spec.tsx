import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';

import Artifacts from '../Artifacts';

const mockUseMediaQuery = jest.fn();
const mockUseArtifacts = jest.fn();
const mockSetArtifactsVisible = jest.fn();
const mockResetCurrentArtifactId = jest.fn();
const mockSetActiveTab = jest.fn();
const mockSetCurrentArtifactId = jest.fn();

jest.mock('copy-to-clipboard', () => jest.fn());

jest.mock('recoil', () => {
  const actual = jest.requireActual('recoil');
  return {
    ...actual,
    useSetRecoilState: () => mockSetArtifactsVisible,
    useResetRecoilState: () => mockResetCurrentArtifactId,
  };
});

jest.mock('@radix-ui/react-tabs', () => ({
  Root: function MockTabsRoot({
    children,
    value,
  }: {
    children: React.ReactNode;
    value: string;
    onValueChange?: (value: string) => void;
    asChild?: boolean;
  }) {
    return <div data-active-tab={value}>{children}</div>;
  },
}));

jest.mock('@librechat/client', () => ({
  Button: function MockButton({
    children,
    size,
    variant,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    size?: string;
    variant?: string;
  }) {
    return (
      <button type="button" data-size={size} data-variant={variant} {...props}>
        {children}
      </button>
    );
  },
  Spinner: function MockSpinner() {
    return <span data-testid="spinner" />;
  },
  useMediaQuery: (query: string) => mockUseMediaQuery(query),
  Radio: function MockRadio({
    options,
    value,
    onChange,
    fullWidth,
    disabled,
  }: {
    options: Array<{ value: string; label: string; icon?: React.ReactNode }>;
    value: string;
    onChange: (value: string) => void;
    fullWidth?: boolean;
    disabled?: boolean;
    buttonClassName?: string;
  }) {
    return (
      <div
        role="tablist"
        data-testid="artifact-radio"
        data-full-width={fullWidth ? 'true' : 'false'}
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            disabled={disabled}
            aria-selected={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    );
  },
}));

jest.mock(
  '~/components/Messages/Content/CopyButton',
  () =>
    function MockCopyButton({ onClick }: { onClick: () => void }) {
      return <button type="button" aria-label="copy-artifact" onClick={onClick} />;
    },
);

jest.mock('~/Providers', () => ({
  useShareContext: () => ({ isSharedConvo: false }),
  useMutationState: () => ({ isMutating: false }),
}));

jest.mock('~/hooks/Artifacts/useArtifacts', () => ({
  __esModule: true,
  default: () => mockUseArtifacts(),
}));

jest.mock(
  '../DownloadArtifact',
  () =>
    function MockDownloadArtifact() {
      return <button type="button" aria-label="download-artifact" />;
    },
);

jest.mock(
  '../ExportPdfArtifact',
  () =>
    function MockExportPdfArtifact() {
      return <button type="button" aria-label="export-artifact-pdf" />;
    },
);

jest.mock(
  '../ArtifactVersion',
  () =>
    function MockArtifactVersion() {
      return <div data-testid="artifact-version" />;
    },
);

jest.mock(
  '../ArtifactTabs',
  () =>
    function MockArtifactTabs() {
      return <div data-testid="artifact-tabs" />;
    },
);

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

function setupArtifactPanel() {
  mockUseArtifacts.mockReturnValue({
    activeTab: 'preview',
    setActiveTab: mockSetActiveTab,
    currentIndex: 0,
    currentArtifact: {
      id: 'artifact-mobile-html',
      type: 'text/html',
      title: 'Mobile artifact',
      content: '<main>Mobile artifact</main>',
    },
    orderedArtifactIds: ['artifact-mobile-html'],
    setCurrentArtifactId: mockSetCurrentArtifactId,
  });
}

describe('Artifacts mobile panel', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockUseMediaQuery.mockReturnValue(true);
    setupArtifactPanel();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders artifacts as a mobile bottom sheet with a drag handle and full-width tabs', () => {
    const { container } = render(<Artifacts />);

    act(() => {
      jest.advanceTimersByTime(60);
    });

    expect(mockUseMediaQuery).toHaveBeenCalledWith('(max-width: 868px)');
    expect(container.querySelector('.cursor-grab')).not.toBeNull();
    expect(container.querySelector('div[style*="height: 90vh"]')).not.toBeNull();
    expect(screen.getByTestId('artifact-tabs')).toBeInTheDocument();
    expect(screen.getByTestId('artifact-radio')).toHaveAttribute('data-full-width', 'true');
    expect(screen.getByRole('tab', { name: 'com_ui_code' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'com_ui_preview' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('hides the mobile sheet on close without clearing the selected artifact', () => {
    render(<Artifacts />);

    act(() => {
      jest.advanceTimersByTime(60);
    });

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_close' }));

    expect(mockSetArtifactsVisible).not.toHaveBeenCalled();
    expect(mockResetCurrentArtifactId).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(250);
    });

    expect(mockSetArtifactsVisible).toHaveBeenCalledWith(false);
    expect(mockResetCurrentArtifactId).not.toHaveBeenCalled();
  });
});
