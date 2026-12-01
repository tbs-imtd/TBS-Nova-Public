import { useEffect, useRef } from 'react';
import { useToastContext } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

const RELEASE_ID_PLACEHOLDER = '__NOVA_RELEASE_ID__';
const RELEASE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
const RELEASE_TOAST_DURATION_MS = 60 * 1000;

function getDocumentReleaseId(): string | null {
  const releaseId = document.querySelector<HTMLMetaElement>(
    'meta[name="nova-release-id"]',
  )?.content;
  if (!releaseId || releaseId === RELEASE_ID_PLACEHOLDER) {
    return null;
  }
  return releaseId;
}

export default function VersionUpdateNotifier() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const currentReleaseIdRef = useRef<string | null>(getDocumentReleaseId());
  const notifiedReleaseIdRef = useRef<string | null>(null);

  useEffect(() => {
    let isActive = true;

    const checkForRelease = async () => {
      try {
        const release = await dataService.getReleaseInfo();
        if (!isActive) {
          return;
        }
        if (!currentReleaseIdRef.current) {
          currentReleaseIdRef.current = release.id;
          return;
        }
        if (
          release.id === currentReleaseIdRef.current ||
          release.id === notifiedReleaseIdRef.current
        ) {
          return;
        }

        notifiedReleaseIdRef.current = release.id;
        showToast({
          message: localize('com_ui_new_version_available'),
          status: 'info',
          duration: RELEASE_TOAST_DURATION_MS,
          action: {
            label: localize('com_ui_refresh_now'),
            onClick: () => window.location.reload(),
          },
        });
      } catch {
        // A transient version-check failure must not interrupt the active session.
      }
    };

    const checkOnFocus = () => void checkForRelease();
    void checkForRelease();
    const intervalId = window.setInterval(checkForRelease, RELEASE_CHECK_INTERVAL_MS);
    window.addEventListener('focus', checkOnFocus);

    return () => {
      isActive = false;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', checkOnFocus);
    };
  }, [localize, showToast]);

  return null;
}
