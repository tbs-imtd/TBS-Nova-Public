import React, { useMemo, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { LockKeyhole, Pin, PinOff } from 'lucide-react';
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
import { getDisplayValue, getSelectedIcon, getModelSelectorSections } from './utils';
import { CustomMenu as Menu, CustomMenuGroup, CustomMenuSeparator } from './CustomMenu';
import DialogManager from './DialogManager';
import { useAuthContext, useLocalize } from '~/hooks';
import { useUpdateUserPreferencesMutation } from '~/data-provider';
import { getNewChatDefaultFromSelection, isSelectedNewChatDefault } from '~/utils';
import store from '~/store';

function ModelSelectorContent({
  locked,
  onOpen,
  variant,
}: {
  locked: boolean;
  onOpen: () => void;
  variant: 'default' | 'composer';
}) {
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
    modelMetadataMap,
    // State
    searchValue,
    searchResults,
    selectedValues,
    dataClassification,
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
        modelMetadataMap,
      }),
    [localize, lang, agentsMap, modelSpecs, selectedValues, mappedEndpoints, modelMetadataMap],
  );
  const { recommendedSpecs, hasAllModelsSection } = useMemo(
    () => getModelSelectorSections(modelSpecs, mappedEndpoints ?? []),
    [mappedEndpoints, modelSpecs],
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

  const composerTriggerClass =
    'inline-flex h-9 w-full max-w-[12rem] items-center justify-center gap-1.5 rounded-l-full rounded-r-none !border-0 !bg-transparent px-2.5 text-sm font-medium text-text-primary !shadow-none outline-none transition-colors duration-200 hover:!bg-surface-hover focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy focus-visible:ring-offset-0 dark:focus-visible:ring-gc-navy-light';
  const triggerContent = (
    <>
      {selectedIcon && React.isValidElement(selectedIcon) && (
        <div className="flex flex-shrink-0 items-center justify-center">{selectedIcon}</div>
      )}
      <span className="min-w-0 flex-1 truncate text-left">{selectedDisplayValue}</span>
    </>
  );

  if (locked) {
    return (
      <TooltipAnchor
        description={localize('com_ui_protected_b_model_locked')}
        render={
          <div
            role="status"
            aria-label={localize('com_ui_protected_b_model_locked')}
            className={
              variant === 'composer'
                ? `${composerTriggerClass} cursor-default hover:!bg-transparent`
                : 'inline-flex h-9 max-w-[70vw] items-center justify-center gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 text-sm font-medium text-text-primary'
            }
          >
            {triggerContent}
            <LockKeyhole className="h-3.5 w-3.5 shrink-0 text-text-secondary" aria-hidden />
          </div>
        }
      />
    );
  }

  const trigger = (
    <TooltipAnchor
      aria-label={localize('com_ui_select_model')}
      description={localize('com_ui_select_model')}
      render={
        <button
          type="button"
          /* Match the shared header control shape (radius, border, spacing, hover). */
          className={
            variant === 'composer'
              ? composerTriggerClass
              : 'inline-flex h-9 w-full max-w-[70vw] items-center justify-center gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm font-medium text-text-primary outline-none transition-all ease-in-out hover:bg-surface-hover focus:outline-none focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light'
          }
          aria-label={localize('com_ui_select_model')}
          data-tour="model-selector"
        >
          {triggerContent}
        </button>
      }
    />
  );

  return (
    <div
      className={
        variant === 'composer'
          ? 'relative flex min-w-0 max-w-[12rem] flex-col items-center'
          : 'relative flex w-full max-w-md flex-col items-center gap-2'
      }
    >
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
            {recommendedSpecs.length > 0 && (
              <CustomMenuGroup label={localize('com_ui_model_selector_recommended')}>
                {renderModelSpecs(recommendedSpecs, selectedValues.modelSpec || '')}
              </CustomMenuGroup>
            )}
            {recommendedSpecs.length > 0 && hasAllModelsSection && <CustomMenuSeparator />}
            {hasAllModelsSection && (
              <CustomMenuGroup label={localize('com_ui_model_selector_all_models')}>
                {renderEndpoints(mappedEndpoints ?? [])}
                {renderCustomGroups(modelSpecs || [], mappedEndpoints ?? [])}
              </CustomMenuGroup>
            )}
          </>
        )}
        {dataClassification === 'unclassified' && (selectedDefault || isSavedDefaultSelected) && (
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

export default function ModelSelector({
  startupConfig,
  index = 0,
  locked = false,
  variant = 'default',
}: ModelSelectorProps) {
  const [enableAgentList, setEnableAgentList] = useState(false);
  const interfaceConfig = {
    ...getConfigDefaults().interface,
    ...(startupConfig?.interface ?? {}),
  };
  const modelSpecs = startupConfig?.modelSpecs?.list ?? [];

  // Hide the selector when modelSelect is false and there are no model specs to show
  if (interfaceConfig.modelSelect === false && modelSpecs.length === 0) {
    return null;
  }

  return (
    <ModelSelectorChatProvider index={index}>
      <ModelSelectorProvider enableAgentList={enableAgentList} startupConfig={startupConfig}>
        <ModelSelectorContent
          locked={locked}
          onOpen={() => setEnableAgentList(true)}
          variant={variant}
        />
      </ModelSelectorProvider>
    </ModelSelectorChatProvider>
  );
}
