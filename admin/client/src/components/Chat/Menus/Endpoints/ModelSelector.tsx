import React, { useMemo, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { Pin, PinOff } from 'lucide-react';
import { TooltipAnchor, useToastContext } from '@librechat/client';
import { getConfigDefaults } from 'librechat-data-provider';
import type { ModelSelectorProps } from '~/common';
import {
  renderModelSpecs,
  renderEndpoints,
  renderSearchResults,
  renderCustomGroups,
} from './components';
import { ModelSelectorProvider, useModelSelectorContext } from './ModelSelectorContext';
import { ModelSelectorChatProvider } from './ModelSelectorChatContext';
import { getDisplayValue, getSelectedIcon } from './utils';
import { CustomMenu as Menu } from './CustomMenu';
import DialogManager from './DialogManager';
import { useAuthContext, useLocalize } from '~/hooks';
import { useUpdateUserPreferencesMutation } from '~/data-provider';
import { getNewChatDefaultFromSelection, isSelectedNewChatDefault } from '~/utils';
import store from '~/store';

function ModelSelectorContent({ onOpen }: { onOpen: () => void }) {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const { user } = useAuthContext();
  const { showToast } = useToastContext();

  const {
    // LibreChat
    agentsMap,
    modelSpecs,
    mappedEndpoints,
    endpointsConfig,
    // State
    searchValue,
    searchResults,
    selectedValues,
    // Functions
    setSearchValue,
    setSelectedValues,
    // Dialog
    keyDialogOpen,
    onOpenChange,
    keyDialogEndpoint,
  } = useModelSelectorContext();

  const selectedIcon = useMemo(
    () =>
      getSelectedIcon({
        mappedEndpoints: mappedEndpoints ?? [],
        selectedValues,
        modelSpecs,
        endpointsConfig,
      }),
    [mappedEndpoints, selectedValues, modelSpecs, endpointsConfig],
  );
  const selectedDisplayValue = useMemo(
    () =>
      getDisplayValue({
        localize,
        lang,
        agentsMap,
        modelSpecs,
        selectedValues,
        mappedEndpoints,
      }),
    [localize, lang, agentsMap, modelSpecs, selectedValues, mappedEndpoints],
  );
  const selectedDefault = useMemo(
    () => getNewChatDefaultFromSelection(selectedValues),
    [selectedValues],
  );
  const isSavedDefaultSelected = useMemo(
    () => isSelectedNewChatDefault(user?.newChatDefault, selectedValues),
    [user?.newChatDefault, selectedValues],
  );
  const updateUserPreferencesMutation = useUpdateUserPreferencesMutation({
    onSuccess: () => {
      showToast({
        message: localize('com_ui_preferences_updated'),
        status: 'success',
      });
    },
    onError: () => {
      showToast({
        message: localize('com_ui_error_updating_preferences'),
        status: 'error',
      });
    },
  });
  const handleMenuOpenChange = (open: boolean) => {
    if (open) {
      onOpen();
    }
  };

  const handleToggleNewChatDefault = () => {
    if (isSavedDefaultSelected) {
      updateUserPreferencesMutation.mutate({ newChatDefault: null });
      return;
    }

    if (!selectedDefault) {
      return;
    }

    updateUserPreferencesMutation.mutate({ newChatDefault: selectedDefault });
  };

  const trigger = (
    <TooltipAnchor
      aria-label={localize('com_ui_select_model')}
      description={localize('com_ui_select_model')}
      render={
        <button
          type="button"
          /* Match the shared header control shape (radius, border, spacing, hover). */
          className="inline-flex h-9 w-full max-w-[70vw] items-center justify-center gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm font-medium text-text-primary outline-none transition-all ease-in-out hover:bg-surface-hover focus:outline-none focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
          aria-label={localize('com_ui_select_model')}
          data-tour="model-selector"
        >
          {selectedIcon && React.isValidElement(selectedIcon) && (
            <div
              // Keep icon container unclipped so header focus visuals are never visually cropped.
              className="flex flex-shrink-0 items-center justify-center"
            >
              {selectedIcon}
            </div>
          )}
          <span className="flex-grow truncate text-left">{selectedDisplayValue}</span>
        </button>
      }
    />
  );

  return (
    <div className="relative flex w-full max-w-md flex-col items-center gap-2">
      <Menu
        values={selectedValues}
        onValuesChange={(values: Record<string, any>) => {
          setSelectedValues({
            endpoint: values.endpoint || '',
            model: values.model || '',
            modelSpec: values.modelSpec || '',
          });
        }}
        onOpenChange={handleMenuOpenChange}
        onSearch={(value) => setSearchValue(value)}
        combobox={<input id="model-search" placeholder=" " />}
        comboboxLabel={localize('com_endpoint_search_models')}
        trigger={trigger}
      >
        {searchResults ? (
          renderSearchResults(searchResults, localize, searchValue)
        ) : (
          <>
            {/* Render ungrouped modelSpecs (no group field) */}
            {renderModelSpecs(
              modelSpecs?.filter((spec) => !spec.group) || [],
              selectedValues.modelSpec || '',
            )}
            {/* Render endpoints (will include grouped specs matching endpoint names) */}
            {renderEndpoints(mappedEndpoints ?? [])}
            {/* Render custom groups (specs with group field not matching any endpoint) */}
            {renderCustomGroups(modelSpecs || [], mappedEndpoints ?? [])}
          </>
        )}
        {(selectedDefault || isSavedDefaultSelected) && (
          <div className="border-t border-border-light px-1 py-1.5">
            <button
              type="button"
              onClick={handleToggleNewChatDefault}
              disabled={updateUserPreferencesMutation.isLoading}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-text-primary transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSavedDefaultSelected ? (
                <PinOff className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <Pin className="size-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {isSavedDefaultSelected
                  ? localize('com_ui_new_chat_default_remove')
                  : localize('com_ui_new_chat_default_set')}
              </span>
            </button>
          </div>
        )}
      </Menu>
      <DialogManager
        keyDialogOpen={keyDialogOpen}
        onOpenChange={onOpenChange}
        endpointsConfig={endpointsConfig || {}}
        keyDialogEndpoint={keyDialogEndpoint || undefined}
      />
    </div>
  );
}

export default function ModelSelector({ startupConfig }: ModelSelectorProps) {
  const [enableAgentList, setEnableAgentList] = useState(false);
  const interfaceConfig = startupConfig?.interface ?? getConfigDefaults().interface;
  const modelSpecs = startupConfig?.modelSpecs?.list ?? [];

  // Hide the selector when modelSelect is false and there are no model specs to show
  if (interfaceConfig.modelSelect === false && modelSpecs.length === 0) {
    return null;
  }

  return (
    <ModelSelectorChatProvider>
      <ModelSelectorProvider enableAgentList={enableAgentList} startupConfig={startupConfig}>
        <ModelSelectorContent onOpen={() => setEnableAgentList(true)} />
      </ModelSelectorProvider>
    </ModelSelectorChatProvider>
  );
}
