import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Image as ImageIcon, Search, Upload } from 'lucide-react';
import { useToastContext } from '@librechat/client';
import { useFormContext, useWatch } from 'react-hook-form';
import { mergeFileConfig, fileConfig as defaultFileConfig } from 'librechat-data-provider';
import type { Agent, AgentAvatar, AgentVisualMode } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import { useGetAgentCategoriesQuery, useGetFileConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { AGENT_ICON_DEFINITIONS, cn, getCategoryIconKey, renderAgentAvatar } from '~/utils';

const VISUAL_MODES: AgentVisualMode[] = ['category', 'icon', 'image'];

function Avatar({ avatar }: { avatar: AgentAvatar | null }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { control, setValue } = useFormContext<AgentForm>();
  const currentAgent = useWatch({ control, name: 'agent' });
  const category = useWatch({ control, name: 'category' }) ?? 'general';
  const visualMode = useWatch({ control, name: 'visualMode' }) ?? 'category';
  const iconKey = useWatch({ control, name: 'iconKey' }) ?? '';
  const avatarPreview = useWatch({ control, name: 'avatar_preview' }) ?? '';
  const avatarAction = useWatch({ control, name: 'avatar_action' });
  const { data: categories = [] } = useGetAgentCategoriesQuery();
  const { data: fileConfig = defaultFileConfig } = useGetFileConfig({
    select: (data) => mergeFileConfig(data),
  });
  const [iconSearch, setIconSearch] = useState('');
  const [isIconPickerOpen, setIsIconPickerOpen] = useState(false);

  const hasRemoteAvatar = Boolean(avatar?.filepath);
  const effectiveCategoryIconKey = getCategoryIconKey(category, categories);

  useEffect(() => {
    if (avatarAction) {
      return;
    }

    if (avatar?.filepath && avatarPreview !== avatar.filepath) {
      setValue('avatar_preview', avatar.filepath, { shouldDirty: false });
    }

    if (!avatar?.filepath && avatarPreview !== '') {
      setValue('avatar_preview', '', { shouldDirty: false });
    }
  }, [avatar?.filepath, avatarAction, avatarPreview, setValue]);

  const previewAgent = useMemo(() => {
    const baseAgent: Partial<Agent> =
      typeof currentAgent === 'string' || currentAgent == null ? {} : currentAgent;

    return {
      ...baseAgent,
      category,
      visualMode,
      iconKey,
      avatar: avatarPreview || avatar?.filepath || baseAgent.avatar,
    } as Agent;
  }, [avatar?.filepath, avatarPreview, category, currentAgent, iconKey, visualMode]);

  const normalizedSearch = iconSearch.trim().toLowerCase();
  const visibleIcons = useMemo(() => {
    if (normalizedSearch.length === 0) {
      return AGENT_ICON_DEFINITIONS;
    }

    return AGENT_ICON_DEFINITIONS.filter((definition) => {
      const localizedLabel = localize(definition.labelKey).toLowerCase();
      return (
        localizedLabel.includes(normalizedSearch) ||
        definition.key.includes(normalizedSearch) ||
        definition.searchTerms.some((term) => term.includes(normalizedSearch))
      );
    });
  }, [localize, normalizedSearch]);

  const handleModeChange = useCallback(
    (nextMode: AgentVisualMode) => {
      setValue('visualMode', nextMode, { shouldDirty: true });
      setIsIconPickerOpen(nextMode === 'icon');
      if (nextMode === 'icon' && !iconKey) {
        setValue('iconKey', effectiveCategoryIconKey, { shouldDirty: true });
      }
    },
    [effectiveCategoryIconKey, iconKey, setValue],
  );

  const handleFileChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      const sizeLimit = fileConfig.avatarSizeLimit ?? 0;

      if (!file) {
        return;
      }

      if (sizeLimit && file.size > sizeLimit) {
        const limitInMb = sizeLimit / (1024 * 1024);
        const displayLimit = Number.isInteger(limitInMb)
          ? limitInMb
          : parseFloat(limitInMb.toFixed(1));
        showToast({
          message: localize('com_ui_upload_invalid_var', { 0: displayLimit }),
          status: 'error',
        });
        return;
      }

      const reader = new FileReader();
      reader.onloadend = () => {
        setValue('visualMode', 'image', { shouldDirty: true });
        setValue('avatar_file', file, { shouldDirty: true });
        setValue('avatar_preview', (reader.result as string) ?? '', { shouldDirty: true });
        setValue('avatar_action', 'upload', { shouldDirty: true });
      };
      reader.readAsDataURL(file);
    },
    [fileConfig.avatarSizeLimit, localize, setValue, showToast],
  );

  const handleReset = useCallback(() => {
    setValue('avatar_preview', '', { shouldDirty: true });
    setValue('avatar_file', null, { shouldDirty: true });
    setValue('avatar_action', hasRemoteAvatar ? 'reset' : null, { shouldDirty: true });
  }, [hasRemoteAvatar, setValue]);

  const selectedModeDescription = localize(`com_agents_visual_mode_${visualMode}_help`);
  const selectedIconDefinition =
    AGENT_ICON_DEFINITIONS.find((definition) => definition.key === iconKey) ??
    AGENT_ICON_DEFINITIONS.find((definition) => definition.key === effectiveCategoryIconKey) ??
    AGENT_ICON_DEFINITIONS[0];
  const SelectedIcon = selectedIconDefinition.Icon;

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-border-light bg-surface-secondary p-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="flex items-center gap-3">
            <div className="shrink-0">
              {renderAgentAvatar(previewAgent, { size: 'lg', categories })}
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium text-text-primary">
                {localize('com_agents_visual_heading')}
              </p>
              <p className="text-xs text-text-secondary">{selectedModeDescription}</p>
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="grid gap-2 sm:grid-cols-3">
              {VISUAL_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleModeChange(mode)}
                  className={cn(
                    'rounded-lg border px-3 py-2 text-left text-sm font-medium transition-colors',
                    visualMode === mode
                      ? 'border-gc-navy bg-surface-primary text-text-primary'
                      : 'border-border-light bg-surface-primary text-text-secondary hover:border-border-medium hover:text-text-primary',
                  )}
                >
                  {localize(`com_agents_visual_mode_${mode}`)}
                </button>
              ))}
            </div>
          </div>
        </div>
        {visualMode === 'category' && (
          <div className="mt-3 rounded-lg border border-border-light bg-surface-primary px-3 py-2">
            <p className="text-sm text-text-primary">
              {localize('com_agents_visual_category_default')}
            </p>
            <p className="mt-0.5 text-xs text-text-secondary">
              {localize('com_agents_visual_category_default_help', {
                icon: localize(
                  AGENT_ICON_DEFINITIONS.find(
                    (definition) => definition.key === effectiveCategoryIconKey,
                  )?.labelKey ?? 'com_agents_visual_icon_bot',
                ),
              })}
            </p>
          </div>
        )}

        {visualMode === 'icon' && (
          <div className="mt-3 space-y-2 rounded-lg border border-border-light bg-surface-primary p-3">
            {isIconPickerOpen ? (
              <>
                <label htmlFor="agent-icon-search" className="sr-only">
                  {localize('com_agents_visual_icon_picker_label')}
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
                  <input
                    id="agent-icon-search"
                    type="search"
                    value={iconSearch}
                    onChange={(event) => setIconSearch(event.target.value)}
                    placeholder={localize('com_agents_visual_icon_search_placeholder')}
                    className="w-full rounded-lg border border-border-light bg-surface-secondary py-2 pl-10 pr-3 text-sm text-text-primary outline-none transition focus:border-gc-navy"
                  />
                </div>
                <div className="grid max-h-48 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3 lg:grid-cols-4">
                  {visibleIcons.map((definition) => {
                    const isSelected = iconKey === definition.key;
                    return (
                      <button
                        key={definition.key}
                        type="button"
                        onClick={() => {
                          setValue('visualMode', 'icon', { shouldDirty: true });
                          setValue('iconKey', definition.key, { shouldDirty: true });
                          setIconSearch('');
                          setIsIconPickerOpen(false);
                        }}
                        className={cn(
                          'flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors',
                          isSelected
                            ? 'border-gc-navy bg-gc-navy/[0.06] text-text-primary'
                            : 'border-border-light bg-surface-secondary text-text-secondary hover:border-border-medium hover:text-text-primary',
                        )}
                        aria-pressed={isSelected}
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-primary text-text-primary">
                          <definition.Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 text-xs font-medium leading-tight">
                          {localize(definition.labelKey)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div
                className="flex flex-wrap items-center gap-3 rounded-lg bg-surface-secondary p-3"
                data-testid="selected-agent-icon"
                aria-live="polite"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-primary text-text-primary">
                  <SelectedIcon className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-text-secondary">
                    {localize('com_agents_visual_icon_selected')}
                  </p>
                  <p className="text-sm font-medium text-text-primary">
                    {localize(selectedIconDefinition.labelKey)}
                  </p>
                </div>
                <Check className="size-4 text-green-600" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => setIsIconPickerOpen(true)}
                  className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm font-medium text-text-primary transition hover:border-border-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                >
                  {localize('com_agents_visual_icon_change')}
                </button>
              </div>
            )}
          </div>
        )}

        {visualMode === 'image' && (
          <div className="mt-3 space-y-2 rounded-lg border border-border-light bg-surface-primary p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm font-medium text-text-primary transition hover:border-border-medium"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                {localize('com_ui_upload_image')}
              </button>
              {(avatarPreview || hasRemoteAvatar) && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm font-medium text-text-primary transition hover:border-border-medium"
                >
                  <ImageIcon className="h-4 w-4" aria-hidden="true" />
                  {localize('com_ui_reset_var', {
                    0: localize('com_agents_visual_mode_image'),
                  })}
                </button>
              )}
            </div>
            <p className="text-xs text-text-secondary">
              {localize('com_agents_visual_image_help')}
            </p>
            <input
              ref={fileInputRef}
              accept="image/png,.png,image/jpeg,.jpg,.jpeg,image/gif,.gif,image/webp,.webp"
              multiple={false}
              type="file"
              className="hidden"
              onChange={(event) => {
                handleFileChange(event);
                event.currentTarget.value = '';
              }}
              tabIndex={-1}
            />
          </div>
        )}
      </div>
    </div>
  );
}

const MemoizedAvatar = memo(
  Avatar,
  (prevProps, nextProps) => prevProps.avatar?.filepath === nextProps.avatar?.filepath,
);
MemoizedAvatar.displayName = 'Avatar';

export default MemoizedAvatar;
