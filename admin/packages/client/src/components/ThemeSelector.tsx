import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import { isDark, useTheme } from '../theme';

type ThemeMode = 'light' | 'dark' | 'system';

interface ThemeSelectorProps {
  className?: string;
  returnThemeOnly?: boolean;
}

const themeModes: ThemeMode[] = ['light', 'dark', 'system'];

function normalizeTheme(theme: string): ThemeMode {
  if (themeModes.includes(theme as ThemeMode)) {
    return theme as ThemeMode;
  }
  return 'system';
}

export default function ThemeSelector({ className, returnThemeOnly = false }: ThemeSelectorProps) {
  const localize = useLocalize();
  const { theme, setTheme } = useTheme();
  const normalizedTheme = normalizeTheme(theme);
  const effectiveDark = isDark(normalizedTheme);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', closeOnOutsideClick);
    return () => document.removeEventListener('mousedown', closeOnOutsideClick);
  }, []);

  const icon = useMemo(() => {
    if (normalizedTheme === 'system') {
      return <Monitor className="h-4 w-4" aria-hidden="true" />;
    }
    return effectiveDark ? (
      <Moon className="h-4 w-4" aria-hidden="true" />
    ) : (
      <Sun className="h-4 w-4" aria-hidden="true" />
    );
  }, [effectiveDark, normalizedTheme]);

  const themeLabels = useMemo(
    () => ({
      dark: localize('com_nav_theme_dark'),
      light: localize('com_nav_theme_light'),
      system: localize('com_nav_theme_system'),
      theme: localize('com_nav_theme'),
      toggle: localize('com_ui_toggle_theme'),
    }),
    [localize],
  );

  const getThemeLabel = (mode: ThemeMode) => {
    if (mode === 'dark') {
      return themeLabels.dark;
    }
    if (mode === 'light') {
      return themeLabels.light;
    }
    return themeLabels.system;
  };

  const renderThemeIcon = (mode: ThemeMode) => {
    if (mode === 'dark') {
      return <Moon className="h-4 w-4" aria-hidden="true" />;
    }
    if (mode === 'light') {
      return <Sun className="h-4 w-4" aria-hidden="true" />;
    }
    return <Monitor className="h-4 w-4" aria-hidden="true" />;
  };

  if (returnThemeOnly) {
    const nextTheme: ThemeMode = effectiveDark ? 'light' : 'dark';
    return (
      <button
        type="button"
        data-testid="theme-quick-toggle"
        onClick={() => setTheme(nextTheme)}
        aria-label={themeLabels.toggle}
        className={cn(
          'inline-flex items-center justify-center rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-text-primary transition-all ease-in-out hover:bg-surface-hover',
          className,
        )}
      >
        {icon}
      </button>
    );
  }

  return (
    <div className={cn('relative', className)} ref={containerRef}>
      <button
        type="button"
        data-testid="theme-selector"
        aria-label={themeLabels.theme}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        className="inline-flex min-w-[120px] items-center justify-between gap-2 rounded-md border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary shadow-sm transition-colors hover:bg-surface-hover focus:outline-none focus:ring-2 focus:ring-ring-primary"
      >
        <span className="truncate">{getThemeLabel(normalizedTheme)}</span>
        {icon}
      </button>
      {isOpen && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-44 overflow-hidden rounded-md border border-border-light bg-surface-primary shadow-xl"
        >
          {themeModes.map((mode) => (
            <button
              key={mode}
              type="button"
              role="menuitemradio"
              data-theme={mode}
              aria-checked={normalizedTheme === mode}
              onClick={() => {
                setTheme(mode);
                setIsOpen(false);
              }}
              className={cn(
                'flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors hover:bg-surface-hover',
                normalizedTheme === mode ? 'text-text-primary' : 'text-text-secondary',
              )}
            >
              <span>{getThemeLabel(mode)}</span>
              {renderThemeIcon(mode)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
