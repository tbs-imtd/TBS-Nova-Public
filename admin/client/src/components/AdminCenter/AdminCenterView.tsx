import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar, useMediaQuery } from '@librechat/client';
import { SystemRoles } from 'librechat-data-provider';
import AdminCenterNav from './AdminCenterNav';
import { NotificationsBell } from '~/components/Notifications';
import { useAuthContext, useLocalize } from '~/hooks';
import { cn } from '~/utils';
import AdminCenterUnauthorized from './sections/AdminCenterUnauthorized';

export default function AdminCenterView() {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const isSmallScreen = useMediaQuery('(max-width: 1024px)');
  const [panelVisible, setPanelVisible] = useState(!isSmallScreen);
  const openPanelRef = useRef<HTMLButtonElement>(null);
  const closePanelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setPanelVisible(!isSmallScreen);
  }, [isSmallScreen]);

  const togglePanel = useCallback(() => {
    setPanelVisible((prev) => {
      const next = !prev;
      requestAnimationFrame(() => {
        if (next) {
          closePanelRef.current?.focus();
        } else {
          openPanelRef.current?.focus();
        }
      });
      return next;
    });
  }, []);

  if (user?.role !== SystemRoles.ADMIN) {
    return <AdminCenterUnauthorized />;
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-surface-primary p-0 lg:p-2">
      <header className="flex items-center justify-between px-4 pt-4">
        <div className="flex items-center gap-2">
          {isSmallScreen && (
            <button
              ref={openPanelRef}
              type="button"
              onClick={togglePanel}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-light bg-surface-primary text-text-primary transition hover:bg-surface-hover"
              aria-label={localize('com_nav_open_sidebar')}
            >
              <Sidebar className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <h1 className="text-lg font-semibold text-text-primary">{localize('com_ui_tbs_nova')}</h1>
        </div>
        <NotificationsBell />
      </header>

      <div className="flex w-full flex-grow gap-3 px-4 pb-4 pt-3">
        {isSmallScreen && panelVisible && (
          <div
            className="fixed inset-0 z-40 bg-black/40"
            onClick={togglePanel}
            role="button"
            tabIndex={0}
            aria-label={localize('com_nav_toggle_sidebar')}
          />
        )}

        {(!isSmallScreen || panelVisible) && (
          <div
            className={cn(
              'transition-transform duration-300 ease-in-out',
              isSmallScreen
                ? 'fixed left-0 top-0 z-50 h-full w-[280px] bg-surface-primary p-4'
                : '',
            )}
          >
            <AdminCenterNav
              onClose={isSmallScreen ? togglePanel : undefined}
              closePanelRef={closePanelRef}
            />
          </div>
        )}

        <main className="flex min-w-0 flex-1 flex-col rounded-xl border border-border-light bg-surface-primary">
          <div className="p-4">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
