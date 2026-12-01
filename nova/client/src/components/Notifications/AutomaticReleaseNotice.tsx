import { useContext, useEffect, useRef, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { useLocation } from 'react-router-dom';
import { useToastContext } from '@librechat/client';

import type { TNotification, AutomaticReleaseClaimResponse } from 'librechat-data-provider';

import {
  useAutomaticReleaseQuery,
  useClaimAutomaticReleaseMutation,
  useRenewAutomaticReleaseMutation,
  useReleaseAutomaticReleaseMutation,
  useAcknowledgeReleaseMutation,
} from '~/data-provider';
import NotificationDetailModal from './NotificationDetailModal';
import { useOnboardingTour, areBlockingTourSurfacesClosed } from '~/components/Tour';
import { AuthContext, useLocalize } from '~/hooks';
import store from '~/store';

export default function AutomaticReleaseNotice({ isStartupReady }: { isStartupReady: boolean }) {
  const auth = useContext(AuthContext);
  const userId = auth?.user?.id ?? '';
  const authenticated = auth?.isAuthenticated === true;
  const tour = useOnboardingTour();
  const submitting = useRecoilValue(store.anySubmittingSelector);
  const memoryOpen = useRecoilValue(store.memoryWizardState.show);
  const location = useLocation();
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const renew = useRenewAutomaticReleaseMutation().mutateAsync;
  const release = useReleaseAutomaticReleaseMutation().mutateAsync;
  const acknowledge = useAcknowledgeReleaseMutation().mutateAsync;
  const [claim, setClaim] = useState<AutomaticReleaseClaimResponse['claim']>(null);
  const [retry, setRetry] = useState(0);
  const [pageVisible, setPageVisible] = useState(document.visibilityState === 'visible');
  const attempted = useRef(false);
  const readyToDisplay = useRef(false);
  readyToDisplay.current =
    pageVisible &&
    authenticated &&
    isStartupReady &&
    !memoryOpen &&
    !submitting &&
    !tour.isBlockingIntros &&
    !/^\/(?:agents\/(?:new|[^/]+\/edit)|skills\/(?:new|[^/]+\/edit)|prompts\/[^/]+)\/?$/.test(
      location.pathname,
    );
  const entrySnapshot = useRef<{ notification: TNotification | null } | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const lease = useRef<string | null>(null);
  const snapshot = useAutomaticReleaseQuery(userId, authenticated);
  const { mutate } = useClaimAutomaticReleaseMutation();

  useEffect(() => {
    attempted.current = false;
    entrySnapshot.current = null;
    setClaim(null);
    return () => {
      if (lease.current) {
        void release(lease.current).catch(() => undefined);
        lease.current = null;
      }
    };
  }, [userId, release]);

  useEffect(() => {
    if (submitting) {
      attempted.current = true;
    }
  }, [submitting]);

  useEffect(() => {
    if (!entrySnapshot.current && snapshot.isSuccess) {
      entrySnapshot.current = snapshot.data;
      if (!snapshot.data.notification) {
        attempted.current = true;
      }
    }
  }, [snapshot.isSuccess, snapshot.data]);

  useEffect(() => {
    const notification = entrySnapshot.current?.notification;
    if (
      !authenticated ||
      !isStartupReady ||
      memoryOpen ||
      submitting ||
      tour.isBlockingIntros ||
      !snapshot.isSuccess ||
      !notification ||
      attempted.current
    ) {
      return;
    }
    // Wait for portal teardown and all higher-priority startup effects before claiming a modal.
    const timer = window.setTimeout(() => {
      if (
        !areBlockingTourSurfacesClosed() ||
        !readyToDisplay.current ||
        document.querySelector('[data-testid="stop-generating-button"]')
      ) {
        return;
      }
      const active = document.activeElement;
      if (
        (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) &&
        active.value.trim()
      ) {
        attempted.current = true;
        return;
      }
      attempted.current = true;
      previousFocus.current =
        document.activeElement instanceof HTMLElement && document.activeElement !== document.body
          ? document.activeElement
          : null;
      mutate(notification.id, {
        onSuccess: (response) => {
          if (response.claim && (!readyToDisplay.current || !areBlockingTourSurfacesClosed())) {
            void release(response.claim.leaseToken).catch(() => undefined);
            return;
          }
          lease.current = response.claim?.leaseToken ?? null;
          setClaim(response.claim);
        },
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [
    authenticated,
    isStartupReady,
    pageVisible,
    memoryOpen,
    submitting,
    tour.isBlockingIntros,
    snapshot.isSuccess,
    snapshot.data,
    mutate,
    release,
    location.pathname,
    retry,
  ]);

  useEffect(() => {
    if (attempted.current || !authenticated) {
      return;
    }
    const observer = new MutationObserver(() => {
      if (attempted.current) {
        observer.disconnect();
        return;
      }
      setRetry((value) => value + 1);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['role', 'data-state', 'style', 'class', 'hidden', 'aria-hidden'],
    });
    return () => observer.disconnect();
  }, [authenticated, claim]);

  useEffect(() => {
    if (!claim) {
      return;
    }
    const timer = window.setInterval(() => {
      void renew(claim.leaseToken)
        .then((response) => {
          if (!response.renewed) {
            setClaim(null);
            lease.current = null;
          }
        })
        .catch(() => {
          // Stop displaying after losing coordination; the abandoned lease expires server-side.
          setClaim(null);
          lease.current = null;
        });
    }, 60000);
    return () => window.clearInterval(timer);
  }, [claim, renew]);

  useEffect(() => {
    const visibilityChanged = () => {
      if (document.visibilityState !== 'visible') {
        setPageVisible(false);
        return;
      }
      if (!claim) {
        setPageVisible(true);
        return;
      }
      void renew(claim.leaseToken)
        .then((response) => {
          setPageVisible(response.renewed);
          if (!response.renewed) {
            setClaim(null);
            lease.current = null;
          }
        })
        .catch(() => {
          setClaim(null);
          lease.current = null;
        });
    };
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => document.removeEventListener('visibilitychange', visibilityChanged);
  }, [claim, renew]);

  return (
    <NotificationDetailModal
      notification={claim?.notification ?? null}
      open={!!claim && pageVisible}
      acknowledgeOnClose={false}
      onOpenChange={(open) => {
        if (open || !claim) {
          return;
        }
        setClaim(null);
        lease.current = null;
        void acknowledge(claim.notification.id).catch(() => {
          void release(claim.leaseToken).catch(() => undefined);
          showToast({
            message: localize('com_ui_notification_acknowledgement_error'),
            status: 'error',
          });
        });
        window.setTimeout(() => {
          const target = previousFocus.current?.isConnected
            ? previousFocus.current
            : document.querySelector<HTMLElement>('main, [role="main"]');
          if (target && !target.hasAttribute('tabindex')) {
            target.setAttribute('tabindex', '-1');
          }
          target?.focus();
        }, 0);
      }}
    />
  );
}
