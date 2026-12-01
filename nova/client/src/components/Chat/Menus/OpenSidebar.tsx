import { startTransition, useState } from 'react';
import { TooltipAnchor, Button, Sidebar } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Element ID for the close sidebar button - used for focus management */
export const CLOSE_SIDEBAR_ID = 'close-sidebar-button';
/** Element ID for the open sidebar button - used for focus management */
export const OPEN_SIDEBAR_ID = 'open-sidebar-button';

export default function OpenSidebar({
  navVisible,
  setNavVisible,
  className,
}: {
  navVisible?: boolean;
  setNavVisible?: React.Dispatch<React.SetStateAction<boolean>>;
  className?: string;
}) {
  const localize = useLocalize();
  const [uncontrolledNavVisible, setUncontrolledNavVisible] = useState(() => {
    const storedValue = localStorage.getItem('navVisible');
    return storedValue ? JSON.parse(storedValue) === true : true;
  });
  const isControlled = navVisible !== undefined && setNavVisible !== undefined;
  const currentNavVisible = isControlled ? navVisible : uncontrolledNavVisible;
  const updateNavVisible = isControlled ? setNavVisible : setUncontrolledNavVisible;

  const handleClick = () => {
    let nextNavVisible = currentNavVisible;
    // Use startTransition to mark this as a non-urgent update
    // This prevents blocking the main thread during the cascade of re-renders
    startTransition(() => {
      updateNavVisible((prev) => {
        nextNavVisible = !prev;
        localStorage.setItem('navVisible', JSON.stringify(nextNavVisible));
        return nextNavVisible;
      });
    });

    // Delay focus until after the sidebar animation completes (200ms)
    setTimeout(() => {
      if (nextNavVisible) {
        document.getElementById(CLOSE_SIDEBAR_ID)?.focus();
      }
    }, 250);
  };

  return (
    <TooltipAnchor
      description={localize('com_nav_open_sidebar')}
      render={
        <Button
          id={OPEN_SIDEBAR_ID}
          size="icon"
          variant="outline"
          data-testid="open-sidebar-button"
          aria-label={localize('com_nav_open_sidebar')}
          aria-expanded={currentNavVisible}
          aria-controls="chat-history-nav"
          className={cn(
            // Force icon button to the shared 36px header control height.
            // Override shared Button offset ring with inset ring for overflow-safe header focus.
            'size-9 rounded-xl border border-border-light bg-surface-secondary p-0 hover:bg-surface-hover focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy focus-visible:ring-offset-0 dark:focus-visible:ring-gc-navy-light',
            className,
          )}
          onClick={handleClick}
        >
          <Sidebar aria-hidden="true" />
        </Button>
      }
    />
  );
}
