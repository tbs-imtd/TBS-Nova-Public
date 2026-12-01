import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

const STORAGE_KEY = 'side:active-panel';
const DEFAULT_HISTORY_MIGRATION_KEY = 'side:default-history-panel:v1';
export const DEFAULT_PANEL = 'conversations';
const activePanelRequestListeners = new Set<(id: string) => void>();
let pendingActivePanelRequest: string | null = null;

export function requestActivePanel(id: string): void {
  localStorage.setItem(STORAGE_KEY, id);

  if (activePanelRequestListeners.size === 0) {
    pendingActivePanelRequest = id;
    return;
  }

  pendingActivePanelRequest = null;
  activePanelRequestListeners.forEach((listener) => listener(id));
}

function getInitialActivePanel(): string {
  if (localStorage.getItem(DEFAULT_HISTORY_MIGRATION_KEY) !== 'true') {
    localStorage.setItem(DEFAULT_HISTORY_MIGRATION_KEY, 'true');
    localStorage.setItem(STORAGE_KEY, DEFAULT_PANEL);
    return DEFAULT_PANEL;
  }

  const saved = localStorage.getItem(STORAGE_KEY);
  return saved ? saved : DEFAULT_PANEL;
}

interface ActivePanelContextType {
  active: string;
  setActive: (id: string) => void;
}

const ActivePanelContext = createContext<ActivePanelContextType | undefined>(undefined);

export function ActivePanelProvider({ children }: { children: ReactNode }) {
  const [active, _setActive] = useState<string>(getInitialActivePanel);

  useEffect(() => {
    const handleRequest = (id: string) => _setActive(id);
    activePanelRequestListeners.add(handleRequest);

    if (pendingActivePanelRequest != null) {
      const pending = pendingActivePanelRequest;
      pendingActivePanelRequest = null;
      _setActive(pending);
    }

    return () => {
      activePanelRequestListeners.delete(handleRequest);
    };
  }, []);

  const setActive = useCallback((id: string) => {
    localStorage.setItem(STORAGE_KEY, id);
    _setActive(id);
  }, []);

  const value = useMemo(() => ({ active, setActive }), [active, setActive]);

  return <ActivePanelContext.Provider value={value}>{children}</ActivePanelContext.Provider>;
}

export function useActivePanel() {
  const context = useContext(ActivePanelContext);
  if (context === undefined) {
    throw new Error('useActivePanel must be used within an ActivePanelProvider');
  }
  return context;
}

/** Returns `active` when it matches a known link, otherwise the first link's id. */
export function resolveActivePanel(active: string, links: { id: string }[]): string {
  if (links.length > 0 && links.some((l) => l.id === active)) {
    return active;
  }
  return links[0]?.id ?? active;
}
