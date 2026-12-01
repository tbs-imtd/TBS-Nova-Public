import { useNavigate } from 'react-router-dom';
import { Spinner, useToastContext } from '@librechat/client';
import type { TAdminAgentGovernanceUpdateRequest } from 'librechat-data-provider';
import {
  useAdminRestoreAgentMutation,
  useAdminUpdateAgentGovernanceMutation,
  useGetAdminAgentQuery,
} from '~/data-provider';
import { useLocalize } from '~/hooks';
import AgentBilingualMetadata from './AgentBilingualMetadata';
import AgentGovernanceActions from './AgentGovernanceActions';
import AgentGovernanceTimeline from './AgentGovernanceTimeline';
import AgentOwnershipTransfer from './AgentOwnershipTransfer';
import AgentSharingPanel from './AgentSharingPanel';
import AgentSensitiveDetailsPanel from './AgentSensitiveDetailsPanel';

type AgentExpandedRowProps = {
  agentId: string;
};

export default function AgentExpandedRow({ agentId }: AgentExpandedRowProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const navigate = useNavigate();
  const agentQuery = useGetAdminAgentQuery(agentId, { enabled: Boolean(agentId) });
  const updateGovernanceMutation = useAdminUpdateAgentGovernanceMutation();
  const restoreMutation = useAdminRestoreAgentMutation();

  const agent = agentQuery.data;

  const patchGovernance = (payload: TAdminAgentGovernanceUpdateRequest) => {
    updateGovernanceMutation.mutate(
      { agentId, payload },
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

  const restoreAgent = () => {
    restoreMutation.mutate(agentId, {
      onSuccess: () => {
        showToast({ message: localize('com_ui_admin_agents_restored') });
      },
      onError: (error) => {
        showToast({
          message: error instanceof Error ? error.message : localize('com_ui_error'),
          status: 'error',
        });
      },
    });
  };

  if (agentQuery.isLoading || !agent) {
    return (
      <div className="border-b border-border-light bg-surface-primary-alt px-6 py-8">
        <div className="flex justify-center">
          <Spinner className="h-5 w-5" />
        </div>
      </div>
    );
  }

  const governanceEvents = agent.governanceEvents ?? [];
  const isDeleted = agent.governance?.status === 'deleted';

  return (
    <div className="border-b border-border-light bg-surface-primary-alt px-5 py-4">
      <div className="space-y-4">
        <AgentBilingualMetadata
          agent={agent}
          onEdit={() => navigate(`/d/admin/agents/${encodeURIComponent(agent.id)}/edit`)}
          isEditDisabled={isDeleted}
        />

        <AgentGovernanceActions
          agent={agent}
          onAction={patchGovernance}
          onRestore={restoreAgent}
          isLoading={updateGovernanceMutation.isLoading || restoreMutation.isLoading}
        />

        <div className="grid gap-4 md:grid-cols-2">
          <AgentOwnershipTransfer agent={agent} />
          <AgentSharingPanel agent={agent} />
        </div>

        <AgentSensitiveDetailsPanel agentId={agentId} />

        <AgentGovernanceTimeline events={governanceEvents} />
      </div>
    </div>
  );
}
