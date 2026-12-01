import React from 'react';
import { render, screen } from '@testing-library/react';
import { Banner } from '../Banner';

// Mock Recoil state to avoid a real store setup in this focused banner test.
jest.mock('recoil', () => ({
  // Provide minimal Recoil primitives used by store initialization.
  atom: jest.fn((config: any) => ({ ...config })),
  atomFamily: jest.fn((config: any) => (_param?: any) => ({ ...config })),
  selector: jest.fn((config: any) => ({ ...config })),
  selectorFamily: jest.fn((config: any) => (_param?: any) => ({ ...config })),
  useRecoilCallback: jest.fn(),
  useRecoilState: jest.fn(() => [[], jest.fn()]),
}));

// Mock UI helpers so the banner can render without external UI dependencies.
jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

// Mock icon components to keep rendering minimal and deterministic.
jest.mock('lucide-react', () => ({
  AlertTriangle: (props: any) => <svg data-testid="alert-icon" {...props} />,
  XIcon: (props: any) => <svg data-testid="close-icon" {...props} />,
}));

// Mock data-provider banner query to avoid server banner interference.
jest.mock('~/data-provider', () => ({
  useGetBannerQuery: () => ({ data: null }),
}));

// Mock localization to emulate i18next interpolation behavior.
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<number, string | number>) => {
    if (key === 'com_ui_usage_warning_high') {
      return `You're at ${options?.[0] ?? '{{0}}'}% of your monthly usage.`;
    }
    if (key === 'com_ui_usage_warning_very_high') {
      return `You're at ${options?.[0] ?? '{{0}}'}% of your monthly usage. Requests will be blocked at 100%.`;
    }
    if (key === 'com_ui_usage_resets_monthly') {
      return 'Resets on the 1st of each month (UTC).';
    }
    return key;
  },
}));

// Mock usage thresholds so the banner always shows the high-usage warning.
jest.mock('~/hooks/useLowCreditsCheck', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    isLowCredits: true,
    isVeryLowCredits: false,
    usagePercentage: 85,
    usage: 850,
    quota: 1000,
    remaining: 150,
  })),
}));

describe('Banner', () => {
  it('interpolates usage percentage in warning message', () => {
    render(<Banner />);

    expect(screen.getByText(/85% of your monthly usage/)).toBeInTheDocument();
    expect(screen.queryByText(/\{\{0\}\}/)).not.toBeInTheDocument();
  });
});
