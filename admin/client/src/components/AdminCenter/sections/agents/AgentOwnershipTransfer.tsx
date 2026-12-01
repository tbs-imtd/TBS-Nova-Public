import { useState } from 'react';
import { Button, Input, useToastContext } from '@librechat/client';
import type { TAdminAgentListItem } from 'librechat-data-provider';
import { useAdminTransferAgentOwnershipMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

type AgentOwnershipTransferProps = {
  agent: TAdminAgentListItem;
};

export default function AgentOwnershipTransfer({ agent }: AgentOwnershipTransferProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [ownershipTarget, setOwnershipTarget] = useState(agent.owner?.id ?? '');
  const transferMutation = useAdminTransferAgentOwnershipMutation();

  const handleTransfer = () => {
    if (!ownershipTarget) {
      return;
    }

    transferMutation.mutate(
      { agentId: agent.id, ownerId: ownershipTarget },
      {
        onSuccess: () => {
          showToast({ message: localize('com_ui_admin_agents_saved') });
        },
        onError: (error) => {
          showToast({
            message: error instanceof Error ? error.message : localize('com_ui_error'),
            status: 'error',
          });
        },
      },
    );
  };

  return (
    <div className="bg-surface-secondary/30 space-y-3 rounded-xl border border-border-light p-4">
      <h4 className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
        {localize('com_ui_admin_agents_owner')}
      </h4>
      <div>
        <p className="text-sm text-text-primary">
          {agent.owner?.name || agent.owner?.email || localize('com_ui_unknown')}
        </p>
        <p className="mt-0.5 text-xs text-text-secondary">
          {agent.owner?.id ?? localize('com_ui_unknown')}
        </p>
      </div>
      <div className="flex gap-2">
        <Input
          value={ownershipTarget}
          onChange={(event) => setOwnershipTarget(event.target.value)}
          placeholder={localize('com_ui_admin_agents_owner_transfer_placeholder')}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!ownershipTarget || transferMutation.isLoading}
          onClick={handleTransfer}
        >
          {localize('com_ui_admin_agents_transfer_owner')}
        </Button>
      </div>
    </div>
  );
}
