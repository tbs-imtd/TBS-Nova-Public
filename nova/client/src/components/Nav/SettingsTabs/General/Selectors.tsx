import React, { useCallback } from 'react';
import Cookies from 'js-cookie';
import { useRecoilState, useRecoilValue } from 'recoil';
import {
  Button,
  Dropdown,
  Spinner,
  ThemeSelector as SharedThemeSelector,
  useToastContext,
  useTheme,
} from '@librechat/client';
import ArchivedChats from './ArchivedChats';
import ToggleSwitch from '../ToggleSwitch';
import { useOnboardingTour } from '~/components/Tour';
import { useGetStartupConfig, useUpdateUserPreferencesMutation } from '~/data-provider';
import { useAgentsMap, useAuthContext, useLocalize } from '~/hooks';
import { useAgentsMapContext, useAssistantsMapContext } from '~/Providers';
import { getNewChatDefaultLabel } from '~/utils';
import store from '~/store';
import { normalizeSupportedLanguage } from '~/store/language';

const toggleSwitchConfigs = [
  {
    stateAtom: store.enableUserMsgMarkdown,
    localizationKey: 'com_nav_user_msg_markdown' as const,
    switchId: 'enableUserMsgMarkdown',
    hoverCardText: undefined,
    key: 'enableUserMsgMarkdown',
  },
  {
    stateAtom: store.autoScroll,
    localizationKey: 'com_nav_auto_scroll' as const,
    switchId: 'autoScroll',
    hoverCardText: undefined,
    key: 'autoScroll',
  },
  {
    stateAtom: store.keepScreenAwake,
    localizationKey: 'com_nav_keep_screen_awake' as const,
    switchId: 'keepScreenAwake',
    hoverCardText: undefined,
    key: 'keepScreenAwake',
  },
  {
    stateAtom: store.newChatSwitchToHistory,
    localizationKey: 'com_nav_new_chat_switch_to_history' as const,
    switchId: 'newChatSwitchToHistory',
    hoverCardText: undefined,
    key: 'newChatSwitchToHistory',
  },
];

export const ThemeSelector = ({
  theme: _theme,
  onChange: _onChange,
  portal: _portal = true,
}: {
  theme: string;
  onChange: (value: string) => void;
  portal?: boolean;
}) => {
  const localize = useLocalize();
  const labelId = 'theme-selector-label';

  return (
    <div className="flex items-center justify-between">
      <div id={labelId}>{localize('com_nav_theme')}</div>
      <SharedThemeSelector />
    </div>
  );
};

export const LangSelector = ({
  langcode,
  onChange,
  portal = true,
}: {
  langcode: string;
  onChange: (value: string) => void;
  portal?: boolean;
}) => {
  const localize = useLocalize();
  const isLanguageLoading = useRecoilValue(store.languageLoading);

  // TBS supports Canada's two official languages only.
  const languageOptions = [
    { value: 'en-US', label: localize('com_nav_lang_english') },
    { value: 'fr-FR', label: localize('com_nav_lang_french') },
  ];

  const labelId = 'language-selector-label';

  return (
    <div className="flex items-center justify-between">
      <div id={labelId}>{localize('com_nav_language')}</div>

      <div className="flex items-center gap-2">
        {isLanguageLoading && (
          <span
            role="status"
            aria-label={localize('com_ui_loading')}
            className="flex size-5 items-center justify-center text-text-secondary"
          >
            <Spinner className="size-4" />
          </span>
        )}
        <Dropdown
          value={langcode}
          onChange={onChange}
          sizeClasses="[--anchor-max-height:256px] max-h-[60vh]"
          options={languageOptions}
          className="z-50"
          aria-labelledby={labelId}
          portal={portal}
        />
      </div>
    </div>
  );
};

const NewChatDefaultSetting = () => {
  const localize = useLocalize();
  const { user, isAuthenticated } = useAuthContext();
  const { data: startupConfig } = useGetStartupConfig();
  const { showToast } = useToastContext();
  const contextAgentsMap = useAgentsMapContext();
  const lazyAgentsMap = useAgentsMap({
    isAuthenticated,
    enabled: user?.newChatDefault?.type === 'agent' || user?.newChatDefault?.type === 'spec',
  });
  const agentsMap = contextAgentsMap ?? lazyAgentsMap;
  const assistantsMap = useAssistantsMapContext();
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

  const defaultLabel = getNewChatDefaultLabel({
    newChatDefault: user?.newChatDefault,
    localize,
    modelSpecs: startupConfig?.modelSpecs?.list,
    agentsMap,
    assistantsMap,
  });

  return (
    <div className="pb-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div>{localize('com_ui_new_chat_default_label')}</div>
          <div className="mt-1 text-xs text-text-secondary">
            {localize('com_ui_new_chat_default_description')}
          </div>
          <div className="mt-2 truncate text-sm font-medium text-text-primary">{defaultLabel}</div>
        </div>
        <Button
          variant="outline"
          onClick={() => updateUserPreferencesMutation.mutate({ newChatDefault: null })}
          disabled={!user?.newChatDefault || updateUserPreferencesMutation.isLoading}
        >
          {localize('com_ui_new_chat_default_remove')}
        </Button>
      </div>
    </div>
  );
};

function General({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  // Localized labels for settings text.
  const localize = useLocalize();
  const { theme, setTheme } = useTheme();
  const [langcode, setLangcode] = useRecoilState(store.lang);
  const { canReplay, openLibrary } = useOnboardingTour();

  const changeLang = useCallback(
    (value: string) => {
      const userLang = normalizeSupportedLanguage(value);

      requestAnimationFrame(() => {
        document.documentElement.lang = userLang;
      });
      setLangcode(userLang);
      Cookies.set('lang', userLang, { expires: 365 });
    },
    [setLangcode],
  );

  const handleOpenTours = useCallback(() => {
    onOpenChange(false);
    window.requestAnimationFrame(() => openLibrary('settings'));
  }, [onOpenChange, openLibrary]);

  return (
    <div className="flex flex-col gap-3 p-1 text-sm text-text-primary">
      {/* Stacking contexts: theme row (z-20) must sit above the language row (z-10)
         so the theme dropdown menu doesn't get hidden behind the language Dropdown trigger (z-50).
         Wrapping both rows caps child z-indices within their respective contexts. */}
      <div className="relative z-20 pb-3">
        <ThemeSelector theme={theme} onChange={setTheme} />
      </div>
      <div className="relative z-10 pb-3">
        <LangSelector langcode={langcode} onChange={changeLang} />
      </div>
      <NewChatDefaultSetting />
      {toggleSwitchConfigs.map((config) => (
        <div key={config.key} className="pb-3">
          <ToggleSwitch
            stateAtom={config.stateAtom}
            localizationKey={config.localizationKey}
            hoverCardText={config.hoverCardText}
            switchId={config.switchId}
          />
        </div>
      ))}
      {canReplay && (
        <div className="pb-3">
          <div className="flex items-center justify-between">
            <div>{localize('com_ui_tour_library_title')}</div>
            <Button variant="outline" onClick={handleOpenTours}>
              {localize('com_ui_tour_library_open')}
            </Button>
          </div>
        </div>
      )}
      <div className="pb-3">
        <ArchivedChats />
      </div>
    </div>
  );
}

export default React.memo(General);
