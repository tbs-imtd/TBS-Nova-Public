import { act, renderHook, waitFor } from '@testing-library/react';
import { RecoilRoot, useRecoilState } from 'recoil';
import type { ReactNode } from 'react';
import settings from '~/store/settings';
import { SettingsViews, auditUserSettingChange } from 'librechat-data-provider';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');

  return {
    ...actual,
    auditUserSettingChange: jest.fn().mockResolvedValue(undefined),
  };
});

const mockAuditUserSettingChange = auditUserSettingChange as jest.MockedFunction<
  typeof auditUserSettingChange
>;

const wrapper = ({ children }: { children: ReactNode }) => <RecoilRoot>{children}</RecoilRoot>;

const useSettingsHarness = () => {
  const [autoScroll, setAutoScroll] = useRecoilState(settings.autoScroll);
  const [currentSettingsView, setCurrentSettingsView] = useRecoilState(
    settings.currentSettingsView,
  );

  return {
    autoScroll,
    setAutoScroll,
    currentSettingsView,
    setCurrentSettingsView,
  };
};

describe('atomWithLocalStorage audit instrumentation', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
  });

  it('does not audit during initial hydration', async () => {
    localStorage.setItem('autoScroll', JSON.stringify(true));

    const { result } = renderHook(() => useSettingsHarness(), { wrapper });

    await waitFor(() => expect(result.current.autoScroll).toBe(true));
    expect(mockAuditUserSettingChange).not.toHaveBeenCalled();
  });

  it('audits real user-initiated changes with the current settings view', async () => {
    localStorage.setItem('autoScroll', JSON.stringify(true));

    const { result } = renderHook(() => useSettingsHarness(), { wrapper });

    await waitFor(() => expect(result.current.autoScroll).toBe(true));

    act(() => {
      result.current.setCurrentSettingsView(SettingsViews.advanced);
    });

    act(() => {
      result.current.setAutoScroll(false);
    });

    await waitFor(() => {
      expect(mockAuditUserSettingChange).toHaveBeenCalledWith({
        settingKey: 'autoScroll',
        oldValue: true,
        newValue: false,
        settingsView: SettingsViews.advanced,
        source: 'client-local-storage',
      });
    });
  });

  it('does not emit duplicate audits when the value is unchanged', async () => {
    localStorage.setItem('autoScroll', JSON.stringify(false));

    const { result } = renderHook(() => useSettingsHarness(), { wrapper });

    await waitFor(() => expect(result.current.autoScroll).toBe(false));

    act(() => {
      result.current.setAutoScroll(false);
    });

    await waitFor(() => expect(mockAuditUserSettingChange).not.toHaveBeenCalled());
  });
});
