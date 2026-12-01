import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';

import Artifacts from '../Artifacts';

const mockUseMediaQuery = jest.fn();
const mockUseArtifacts = jest.fn();
const mockSetArtifactsVisible = jest.fn();
const mockResetCurrentArtifactId = jest.fn();
const mockSetActiveTab = jest.fn();
const mockSetCurrentArtifactId = jest.fn();
let mockArtifactsState: Record<string, { id: string; title?: string; lastUpdateTime: number }> = {};

jest.mock('copy-to-clipboard', () => jest.fn());

jest.mock('recoil', () => {
  const actual = jest.requireActual('recoil');
  return {
    ...actual,
    useRecoilValue: () => mockArtifactsState,
    useSetRecoilState: () => mockSetArtifactsVisible,
    useResetRecoilState: () => mockResetCurrentArtifactId,
  };
});

jest.mock('@radix-ui/react-tabs', () => ({
  ...jest.requireActual('@radix-ui/react-tabs'),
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
  '../ArtifactFileSelector',
  () =>
    function MockArtifactFileSelector({
      artifacts,
      currentArtifact,
      onArtifactChange,
    }: {
      artifacts: Array<{ id: string }>;
      currentArtifact: { id: string; title?: string };
      onArtifactChange: (artifactId: string) => void;
    }) {
      return (
        <button
          type="button"
          aria-label="artifact-file-selector"
          data-artifact-count={artifacts.length}
          onClick={() => {
            const nextArtifact = artifacts.find((artifact) => artifact.id !== currentArtifact.id);
            if (nextArtifact) {
              onArtifactChange(nextArtifact.id);
            }
          }}
        >
          {currentArtifact.title}
        </button>
      );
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
  const currentArtifact = {
    id: 'artifact-mobile-html',
    type: 'text/html',
    title: 'Mobile artifact',
    content: '<main>Mobile artifact</main>',
    lastUpdateTime: 1,
  };
  mockArtifactsState = { [currentArtifact.id]: currentArtifact };
  mockUseArtifacts.mockReturnValue({
    activeTab: 'preview',
    setActiveTab: mockSetActiveTab,
    currentIndex: 0,
    currentArtifact,
    orderedArtifactIds: [currentArtifact.id],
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

describe('Artifacts guided-tour anchors', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockUseMediaQuery.mockReturnValue(false);
    setupArtifactPanel();
    const state = mockUseArtifacts();
    mockUseArtifacts.mockReturnValue({
      ...state,
      orderedArtifactIds: ['artifact-mobile-html', 'artifact-second-html'],
    });
    mockArtifactsState['artifact-second-html'] = {
      id: 'artifact-second-html',
      title: 'Second artifact',
      lastUpdateTime: 2,
    };
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('exposes the mounted view, actions, and output switcher without invoking them', () => {
    const { container } = render(<Artifacts />);

    act(() => {
      jest.advanceTimersByTime(40);
    });

    expect(container.querySelector('[data-artifact-view="switchable"]')).not.toBeNull();
    expect(container.querySelector('[data-tour-anchor="artifact-view-tabs"]')).not.toBeNull();
    expect(container.querySelector('[data-tour-anchor="artifact-actions"]')).not.toBeNull();
    expect(container.querySelector('[data-tour-anchor="artifact-output-switcher"]')).not.toBeNull();
    expect(mockSetActiveTab).not.toHaveBeenCalled();
    expect(mockSetCurrentArtifactId).not.toHaveBeenCalled();
  });

  it('switches files through the filename control', () => {
    render(<Artifacts />);

    act(() => {
      jest.advanceTimersByTime(40);
    });

    fireEvent.click(screen.getByRole('button', { name: 'artifact-file-selector' }));

    expect(mockSetCurrentArtifactId).toHaveBeenCalledWith('artifact-second-html');
  });

  it('hides the rendered-code download for file-backed previews', () => {
    const state = mockUseArtifacts();
    mockUseArtifacts.mockReturnValue({
      ...state,
      currentArtifact: {
        ...state.currentArtifact,
        type: 'application/vnd.librechat.spreadsheet-preview',
        title: 'project-tracker.xlsx',
      },
    });

    render(<Artifacts />);

    act(() => {
      jest.advanceTimersByTime(40);
    });

    expect(screen.queryByRole('button', { name: 'download-artifact' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'artifact-file-selector' })).toHaveTextContent(
      'project-tracker.xlsx',
    );
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('keeps the rendered-code download for native artifacts', () => {
    render(<Artifacts />);

    act(() => {
      jest.advanceTimersByTime(40);
    });

    expect(screen.getByRole('button', { name: 'download-artifact' })).toBeInTheDocument();
  });
});
