import { useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import { isAgentsEndpoint } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import type { SetterOrUpdater } from 'recoil';
import { useGetEndpointsQuery } from '~/data-provider';
import { EndpointIcon } from '~/components/Endpoints';
import { useAgentsMapContext } from '~/Providers';
import { useLocalize } from '~/hooks';
import { getLocalizedAgentName } from '~/utils';
import store from '~/store';
import ComposerSelectionChip from './ComposerSelectionChip';

export default function AddedConvo({
  addedConvo,
  setAddedConvo,
}: {
  addedConvo: TConversation | null;
  setAddedConvo: SetterOrUpdater<TConversation | null>;
}) {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const agentsMap = useAgentsMapContext();
  const { data: endpointsConfig } = useGetEndpointsQuery();
  const displayLabel = useMemo(() => {
    if (isAgentsEndpoint(addedConvo?.endpoint) && addedConvo?.agent_id) {
      const agent = agentsMap?.[addedConvo.agent_id];
      const localizedName = getLocalizedAgentName({ agent, lang });
      if (localizedName) {
        return localizedName;
      }
    }

    const endpointConfig = endpointsConfig?.[addedConvo?.endpoint ?? ''];
    const displayLabel =
      endpointConfig?.modelDisplayLabel || addedConvo?.modelLabel || addedConvo?.model || 'AI';

    return displayLabel;
  }, [addedConvo, agentsMap, endpointsConfig, lang]);

  if (!addedConvo) {
    return null;
  }
  const label = localize('com_ui_compare_with_var', { 0: displayLabel });

  return (
    <ComposerSelectionChip
      role="listitem"
      tone="comparison"
      icon={
        <EndpointIcon
          conversation={addedConvo}
          endpointsConfig={endpointsConfig}
          agentsMap={agentsMap}
          containerClassName="overflow-hidden rounded-full"
          context="menu-item"
          size={14}
        />
      }
      label={label}
      title={label}
      removeLabel={localize('com_ui_remove_comparison_var', { 0: displayLabel })}
      onRemove={() => setAddedConvo(null)}
    />
  );
}
