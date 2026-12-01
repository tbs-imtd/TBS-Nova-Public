import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { useToastContext } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import VersionUpdateNotifier from './VersionUpdateNotifier';

jest.mock('@librechat/client', () => ({
  useToastContext: jest.fn(),
}));

jest.mock('librechat-data-provider', () => ({
  dataService: {
    getReleaseInfo: jest.fn(),
  },
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const showToast = jest.fn();
const getReleaseInfo = dataService.getReleaseInfo as jest.MockedFunction<
  typeof dataService.getReleaseInfo
>;

function setDocumentReleaseId(releaseId: string) {
  const meta = document.createElement('meta');
  meta.name = 'nova-release-id';
  meta.content = releaseId;
  document.head.appendChild(meta);
}

describe('VersionUpdateNotifier', () => {
  beforeEach(() => {
    document.querySelector('meta[name="nova-release-id"]')?.remove();
    setDocumentReleaseId('release-a');
    showToast.mockReset();
    getReleaseInfo.mockReset();
    (useToastContext as jest.Mock).mockReturnValue({ showToast });
  });

  it('shows a localized refresh toast when the server release changes', async () => {
    getReleaseInfo.mockResolvedValue({ id: 'release-a', version: 'v1' });
    render(<VersionUpdateNotifier />);
    await waitFor(() => expect(getReleaseInfo).toHaveBeenCalledTimes(1));
    expect(showToast).not.toHaveBeenCalled();

    getReleaseInfo.mockResolvedValue({ id: 'release-b', version: 'v2' });
    act(() => window.dispatchEvent(new Event('focus')));

    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(showToast).toHaveBeenCalledWith({
      message: 'com_ui_new_version_available',
      status: 'info',
      duration: 60_000,
      action: {
        label: 'com_ui_refresh_now',
        onClick: expect.any(Function),
      },
    });
  });

  it('notifies only once for the same newer release', async () => {
    getReleaseInfo.mockResolvedValue({ id: 'release-b', version: 'v2' });
    render(<VersionUpdateNotifier />);
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));

    act(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(getReleaseInfo).toHaveBeenCalledTimes(2));

    expect(showToast).toHaveBeenCalledTimes(1);
  });

  it('uses the first successful check as the baseline when the shell has no injected ID', async () => {
    document.querySelector('meta[name="nova-release-id"]')?.remove();
    setDocumentReleaseId('__NOVA_RELEASE_ID__');
    getReleaseInfo.mockResolvedValue({ id: 'release-a', version: 'v1' });
    render(<VersionUpdateNotifier />);
    await waitFor(() => expect(getReleaseInfo).toHaveBeenCalledTimes(1));

    expect(showToast).not.toHaveBeenCalled();
  });

  it('ignores transient release-check failures', async () => {
    getReleaseInfo.mockRejectedValue(new Error('offline'));
    render(<VersionUpdateNotifier />);
    await waitFor(() => expect(getReleaseInfo).toHaveBeenCalledTimes(1));

    expect(showToast).not.toHaveBeenCalled();
  });
});
