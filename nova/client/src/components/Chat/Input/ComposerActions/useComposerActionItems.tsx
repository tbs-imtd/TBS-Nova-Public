import { BookCopy, MessagesSquare } from 'lucide-react';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import {
  Permissions,
  PermissionTypes,
  getConfigDefaults,
  isAssistantsEndpoint,
} from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import type { MenuItemProps } from '~/common';
import { getInteractionMode } from '~/common/interaction';
import { useGetConversation, useHasAccess, useLocalize, usePresets } from '~/hooks';
import { useGetStartupConfig } from '~/data-provider';
import store from '~/store';

const defaultPresetsEnabled = getConfigDefaults().interface.presets === true;

export default function useComposerActionItems(index: number): MenuItemProps[] {
  const localize = useLocalize();
  const { data: startupConfig } = useGetStartupConfig();
  const { visiblePresets, onSelectPreset } = usePresets(index);
  const getConversation = useGetConversation(index);
  const endpoint = useRecoilValue(store.conversationEndpointByIndex(index));
  const setAddedConvo = useSetRecoilState(store.conversationByIndex(1));
  const hasAccessToMultiConvo = useHasAccess({
    permissionType: PermissionTypes.MULTI_CONVO,
    permission: Permissions.USE,
  });
  const presetItems: MenuItemProps[] = (visiblePresets ?? [])
    .filter((preset) => preset != null)
    .map((preset) => ({
      label: preset.title ?? localize('com_endpoint_examples'),
      onClick: () =>
        onSelectPreset({
          ...preset,
          interactionMode: preset.interactionMode ?? getInteractionMode(getConversation()),
        }),
    }));
  const items: MenuItemProps[] = [];

  const presetsEnabled = startupConfig?.interface?.presets ?? defaultPresetsEnabled;
  if (presetsEnabled && presetItems.length > 0) {
    items.push({
      label: localize('com_endpoint_examples'),
      onClick: () => {},
      icon: <BookCopy className="icon-md" />,
      subItems: presetItems,
    });
  }

  if (index === 0 && hasAccessToMultiConvo && endpoint && !isAssistantsEndpoint(endpoint)) {
    items.push({
      label: localize('com_ui_add_multi_conversation'),
      description: localize('com_ui_add_multi_conversation_description'),
      onClick: () => {
        const currentConversation = getConversation();
        if (!currentConversation) {
          return;
        }
        const { title: _title, ...conversationWithoutTitle } = currentConversation;
        setAddedConvo({ ...conversationWithoutTitle, title: '' } as TConversation);
      },
      icon: <MessagesSquare className="icon-md" />,
    });
  }

  return items;
}
