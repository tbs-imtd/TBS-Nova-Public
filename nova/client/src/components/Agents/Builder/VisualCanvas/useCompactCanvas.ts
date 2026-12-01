import { useEffect, useRef } from 'react';
import { useMediaQuery } from '@librechat/client';
import useLocalStorage from '~/hooks/useLocalStorage';

/**
 * Height query matches `Nav.tsx`'s existing "compact height" convention so the
 * app has one definition of a short viewport. The width query is added for the
 * canvas specifically: the graph needs horizontal room, and 1080p laptops at
 * 150% OS scaling land at roughly 1080x650.
 */
const COMPACT_HEIGHT_QUERY = '(max-height: 720px)';
const COMPACT_WIDTH_QUERY = '(max-width: 1280px)';
/** Below this the app switches to the overlay sidebar and collapsing is moot. */
const SMALL_SCREEN_QUERY = '(max-width: 768px)';

export function useIsCompactCanvas(): boolean {
  const isShort = useMediaQuery(COMPACT_HEIGHT_QUERY);
  const isNarrow = useMediaQuery(COMPACT_WIDTH_QUERY);
  return isShort || isNarrow;
}

/**
 * Collapses the app sidebar for as long as the visual canvas is mounted, then
 * restores whatever the user had before.
 *
 * The sidebar is 360px of a 1080px-wide window — a third of the screen — and the
 * canvas is the one surface that genuinely needs the width. `useLocalStorage`
 * broadcasts a `storage` event on write, so `Nav` picks the change up live.
 */
const SIDEBAR_COLLAPSED_KEY = 'sidebarCollapsed';

/** Reads the persisted value directly — see the note in the hook below. */
function readPersistedCollapsed(): boolean {
  try {
    return JSON.parse(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) ?? 'false') === true;
  } catch {
    return false;
  }
}

export function useCollapsedSidebarWhileMounted(): void {
  const [, setIsCollapsed] = useLocalStorage(SIDEBAR_COLLAPSED_KEY, false);
  const isSmallScreen = useMediaQuery(SMALL_SCREEN_QUERY);

  /** Read through refs so the effect runs once per mount, not per toggle. */
  const setIsCollapsedRef = useRef(setIsCollapsed);
  setIsCollapsedRef.current = setIsCollapsed;
  const isSmallScreenRef = useRef(isSmallScreen);
  isSmallScreenRef.current = isSmallScreen;

  useEffect(() => {
    if (isSmallScreenRef.current) {
      return;
    }

    /**
     * Deliberately not the value returned by `useLocalStorage`: that hook seeds
     * its state with the default and only reads storage in its own effect, which
     * has not yet landed when this one runs. Trusting it meant a sidebar the user
     * had collapsed was expanded again on leaving the tab.
     */
    const wasCollapsed = readPersistedCollapsed();

    if (!wasCollapsed) {
      setIsCollapsedRef.current(true);
    }

    return () => {
      if (!wasCollapsed) {
        setIsCollapsedRef.current(false);
      }
    };
  }, []);
}
