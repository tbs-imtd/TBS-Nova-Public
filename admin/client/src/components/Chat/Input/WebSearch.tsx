import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import * as Ariakit from '@ariakit/react';
import { ChevronDown, Globe } from 'lucide-react';
import { CheckboxButton } from '@librechat/client';
import {
  Constants,
  LocalStorageKeys,
  Permissions,
  PermissionTypes,
  webSearchModes,
} from 'librechat-data-provider';
import type { TWebSearchMode } from 'librechat-data-provider';
import { useLocalize, useHasAccess } from '~/hooks';
import { useBadgeRowContext } from '~/Providers';
import { getTimestampedValue, setTimestamp } from '~/utils/timestamps';
import { cn } from '~/utils';

const DEFAULT_WEB_SEARCH_MODE: TWebSearchMode = 'default';

function isWebSearchMode(value: unknown): value is TWebSearchMode {
  return typeof value === 'string' && (webSearchModes as readonly string[]).includes(value);
}

function readStoredWebSearchMode(storageKey: string): TWebSearchMode {
  const rawValue = getTimestampedValue(storageKey);
  if (rawValue == null) {
    return DEFAULT_WEB_SEARCH_MODE;
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    return isWebSearchMode(parsed) ? parsed : DEFAULT_WEB_SEARCH_MODE;
  } catch {
    return DEFAULT_WEB_SEARCH_MODE;
  }
}

type BadgeRowContextValue = NonNullable<ReturnType<typeof useBadgeRowContext>>;

function WebSearchContent({ context }: { context: BadgeRowContextValue }) {
  const localize = useLocalize();
  const { webSearch: webSearchData, searchApiKeyForm } = context;
  const { toggleState: webSearch, debouncedChange, isPinned, authData } = webSearchData;
  const { badgeTriggerRef } = searchApiKeyForm;
  const key = context.conversationId ?? Constants.NEW_CONVO;
  const storageSuffix =
    key === Constants.NEW_CONVO && context.storageContextKey ? context.storageContextKey : key;
  const modeStorageKey = `${LocalStorageKeys.LAST_WEB_SEARCH_MODE_}${storageSuffix}`;

  const [storedMode, setStoredMode] = useState<TWebSearchMode>(() =>
    readStoredWebSearchMode(modeStorageKey),
  );
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);

  useEffect(() => {
    setStoredMode(readStoredWebSearchMode(modeStorageKey));
  }, [modeStorageKey]);

  const modeOptions = useMemo(
    () =>
      [
        {
          mode: 'lite' as const,
          label: localize('com_ui_web_search_depth_quick'),
        },
        {
          mode: 'default' as const,
          label: localize('com_ui_web_search_depth_standard'),
        },
        {
          mode: 'advanced' as const,
          label: localize('com_ui_web_search_depth_expanded'),
        },
      ] satisfies Array<{ mode: TWebSearchMode; label: string }>,
    [localize],
  );

  const isEnabled = webSearch === true || isWebSearchMode(webSearch);
  const selectedMode = isWebSearchMode(webSearch) ? webSearch : storedMode;
  const selectedModeLabel =
    modeOptions.find((option) => option.mode === selectedMode)?.label ??
    localize('com_ui_web_search_depth_standard');

  const modeStorageKeys = useMemo(() => {
    const keys = [modeStorageKey];
    if (context.storageContextKey) {
      keys.push(`${LocalStorageKeys.LAST_WEB_SEARCH_MODE_}${context.storageContextKey}`);
    }
    return [...new Set(keys)];
  }, [context.storageContextKey, modeStorageKey]);

  const persistMode = useCallback(
    (mode: TWebSearchMode) => {
      setStoredMode(mode);
      for (const storageKey of modeStorageKeys) {
        localStorage.setItem(storageKey, JSON.stringify(mode));
        setTimestamp(storageKey);
      }
    },
    [modeStorageKeys],
  );

  const handleToggle = useCallback(() => {
    if (isEnabled) {
      debouncedChange({ value: false });
      return;
    }
    persistMode(selectedMode);
    debouncedChange({ value: selectedMode });
  }, [debouncedChange, isEnabled, persistMode, selectedMode]);

  const handleSelectMode = useCallback(
    (mode: TWebSearchMode) => {
      persistMode(mode);
      debouncedChange({ value: mode });
      setIsPopoverOpen(false);
    },
    [debouncedChange, persistMode],
  );

  const buttonLabel = localize('com_ui_web_search_depth_button_var', {
    0: selectedModeLabel,
  });

  if (!isPinned && !(isEnabled && authData?.authenticated)) {
    return null;
  }

  return (
    <div className="flex">
      <CheckboxButton
        ref={badgeTriggerRef}
        className="@container-[900px]:min-w-[7.75rem] max-w-fit rounded-r-none border-r-0"
        checked={isEnabled}
        setValue={handleToggle}
        label={buttonLabel}
        isCheckedClassName="border-blue-600/40 bg-blue-500/10 hover:bg-blue-700/10"
        icon={<Globe className="icon-md" aria-hidden="true" />}
      />

      <Ariakit.MenuProvider open={isPopoverOpen} setOpen={setIsPopoverOpen}>
        <Ariakit.MenuButton
          className={cn(
            'flex h-9 w-7 items-center justify-center rounded-l-none rounded-r-full',
            'border border-l-0 border-border-medium bg-transparent shadow-sm transition-colors',
            'hover:bg-surface-hover hover:shadow-md active:shadow-inner md:w-6',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
            isEnabled && 'border-blue-600/40 bg-blue-500/10 hover:bg-blue-700/10',
          )}
          aria-label={localize('com_ui_web_search_depth')}
          title={localize('com_ui_web_search_depth')}
        >
          <ChevronDown
            className={cn(
              'h-4 w-4 text-text-secondary transition-transform duration-200',
              isPopoverOpen && 'rotate-180',
            )}
            aria-hidden="true"
          />
        </Ariakit.MenuButton>

        <Ariakit.Menu
          portal={true}
          modal={true}
          gutter={6}
          unmountOnHide={true}
          aria-label={localize('com_ui_web_search_depth')}
          className={cn(
            'z-50 flex min-w-[180px] flex-col rounded-xl',
            'border border-border-light bg-presentation p-1.5 shadow-lg',
            'origin-top opacity-0 transition-[opacity,transform] duration-200 ease-out',
            'scale-95 data-[enter]:scale-100 data-[leave]:scale-95 data-[enter]:opacity-100 data-[leave]:opacity-0',
          )}
        >
          <div className="px-2 pb-1 pt-1.5 text-xs font-medium text-text-secondary">
            {localize('com_ui_web_search_depth')}
          </div>
          {modeOptions.map((option) => {
            const isSelected = option.mode === selectedMode;
            return (
              <Ariakit.MenuItem
                key={option.mode}
                hideOnClick={false}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  handleSelectMode(option.mode);
                }}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2',
                  'bg-presentation text-sm text-text-primary outline-none transition-colors',
                  'hover:bg-surface-hover data-[active-item]:bg-surface-hover',
                  isSelected && 'bg-surface-active',
                )}
              >
                <span>{option.label}</span>
                <Ariakit.MenuItemCheck checked={isSelected} />
              </Ariakit.MenuItem>
            );
          })}
        </Ariakit.Menu>
      </Ariakit.MenuProvider>
    </div>
  );
}

function WebSearch() {
  const canUseWebSearch = useHasAccess({
    permissionType: PermissionTypes.WEB_SEARCH,
    permission: Permissions.USE,
  });
  const context = useBadgeRowContext();

  if (!canUseWebSearch || !context) {
    return null;
  }

  return <WebSearchContent context={context} />;
}

export default memo(WebSearch);
