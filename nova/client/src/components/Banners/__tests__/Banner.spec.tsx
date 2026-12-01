import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRecoilState } from 'recoil';
import type { ComponentProps } from 'react';
import useLowCreditsCheck from '~/hooks/useLowCreditsCheck';
import UsageLimitAdjustmentDialog from '~/components/Nav/UsageLimitAdjustmentDialog';
import en from '~/locales/en/translation.json';
import fr from '~/locales/fr/translation.json';
import { Banner } from '../Banner';

let mockLocale: typeof en = en;

jest.mock('~/store', () => ({ __esModule: true, default: { hideBannerHint: 'hideBannerHint' } }));
jest.mock('recoil', () => ({
  useRecoilState: jest.fn(() => [[], jest.fn()]),
}));

jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: () => ({ user: { accountType: 'Plus' } }),
}));

jest.mock('~/components/Nav/UsageLimitAdjustmentDialog', () => ({
  __esModule: true,
  default: jest.fn(() => <div role="dialog" aria-label="Usage limit adjustment" />),
}));

// Mock UI helpers so the banner can render without external UI dependencies.
jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

// Mock icon components to keep rendering minimal and deterministic.
jest.mock('lucide-react', () => ({
  AlertTriangle: (props: React.SVGProps<SVGSVGElement>) => (
    <svg data-testid="alert-icon" {...props} />
  ),
  XIcon: (props: React.SVGProps<SVGSVGElement>) => <svg data-testid="close-icon" {...props} />,
}));

// Mock data-provider banner query to avoid server banner interference.
jest.mock('~/data-provider', () => ({
  useGetBannerQuery: () => ({ data: null }),
  useGetUserBalance: () => ({
    data: { canResetUsage: false, usageResetCount: 1, usageResetLimit: 1 },
  }),
}));

// Mock localization to emulate i18next interpolation behavior.
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: keyof typeof en, options?: Record<number, string | number>) =>
    mockLocale[key].replace('{{0}}', String(options?.[0] ?? '{{0}}')),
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
  it.each([80, 90, 100])(
    'opens the adjustment dialog by keyboard at %s%% usage',
    async (percentage) => {
      jest.mocked(useLowCreditsCheck).mockReturnValue({
        isLowCredits: true,
        isVeryLowCredits: percentage >= 90,
        usagePercentage: percentage,
        usage: percentage * 10,
        quota: 1000,
        remaining: (100 - percentage) * 10,
      });
      const user = userEvent.setup();
      render(<Banner />);

      await user.tab();
      expect(
        screen.getByRole('button', { name: en.com_ui_usage_limit_adjustment_action }),
      ).toHaveFocus();
      await user.keyboard('{Enter}');

      expect(screen.getByRole('dialog', { name: 'Usage limit adjustment' })).toBeInTheDocument();
      const props: ComponentProps<typeof UsageLimitAdjustmentDialog> = jest
        .mocked(UsageLimitAdjustmentDialog)
        .mock.calls.slice(-1)[0][0];
      expect(props).toMatchObject({
        open: true,
        canResetUsage: false,
        canUpgradeToPro: true,
        usageResetCount: 1,
        usageResetLimit: 1,
      });
      expect(props.triggerRef.current).toBe(
        screen.getByRole('button', {
          name: en.com_ui_usage_limit_adjustment_action,
        }),
      );
    },
  );

  beforeEach(() => {
    mockLocale = en;
    jest.mocked(useRecoilState).mockReturnValue([[], jest.fn()]);
    jest.mocked(useLowCreditsCheck).mockReturnValue({
      isLowCredits: true,
      isVeryLowCredits: false,
      usagePercentage: 85,
      usage: 850,
      quota: 1000,
      remaining: 150,
    });
  });

  it('interpolates usage percentage in warning message', () => {
    render(<Banner />);

    expect(screen.getByText(/85% of your monthly usage/)).toBeInTheDocument();
    expect(screen.queryByText(/\{\{0\}\}/)).not.toBeInTheDocument();
  });

  it.each([en, fr])('explains the reset and free-model options at every threshold', (locale) => {
    mockLocale = locale;
    const { rerender } = render(<Banner />);
    for (const percentage of [80, 90, 100]) {
      jest.mocked(useLowCreditsCheck).mockReturnValue({
        isLowCredits: true,
        isVeryLowCredits: percentage >= 90,
        usagePercentage: percentage,
        usage: percentage * 10,
        quota: 1000,
        remaining: (100 - percentage) * 10,
      });
      rerender(<Banner />);
      const message =
        percentage === 100
          ? locale.com_ui_usage_warning_exhausted
          : (percentage >= 90
              ? locale.com_ui_usage_warning_very_high
              : locale.com_ui_usage_warning_high
            ).replace('{{0}}', String(percentage));
      expect(screen.getByRole('status')).toHaveTextContent(message);
      expect(screen.getByText(locale.com_ui_usage_reset_or_free_models)).toBeInTheDocument();
    }
  });

  it('shows the 100% notice even after the 90% warning was dismissed', () => {
    const month = new Date().toISOString().slice(0, 7);
    jest.mocked(useRecoilState).mockReturnValue([[`usage-warning-90-${month}`], jest.fn()]);
    jest.mocked(useLowCreditsCheck).mockReturnValue({
      isLowCredits: true,
      isVeryLowCredits: true,
      usagePercentage: 100,
      usage: 1000,
      quota: 1000,
      remaining: 0,
    });
    render(<Banner />);
    expect(screen.getByRole('status')).toHaveTextContent(en.com_ui_usage_warning_exhausted);
  });
});
